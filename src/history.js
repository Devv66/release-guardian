'use strict';

// Score history on disk. Writes are atomic (temp file + rename) and
// guarded by a lock file, so the server and the CLI brief command
// running at the same moment cannot tear or lose each other's checks.

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_FILE = path.join(__dirname, '..', 'data', 'history.json');
const MAX_PER_REPO = 90;
const LOCK_TIMEOUT_MS = 5000;

function isValidEntry(item) {
  return item && typeof item.repo === 'string' && item.repo.length > 0 &&
    typeof item.score === 'number' && Number.isFinite(item.score) &&
    !Number.isNaN(Date.parse(item.at || ''));
}

function readHistory(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file || DEFAULT_FILE, 'utf8'));
    return Array.isArray(parsed) ? parsed.filter(isValidEntry) : [];
  } catch {
    return [];
  }
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function withLock(target, fn) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const lockFile = target + '.lock';
  const deadline = Date.now() + LOCK_TIMEOUT_MS;
  let fd = null;
  while (fd === null) {
    try {
      fd = fs.openSync(lockFile, 'wx');
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      try {
        if (Date.now() - fs.statSync(lockFile).mtimeMs > LOCK_TIMEOUT_MS) {
          fs.unlinkSync(lockFile);
          continue;
        }
      } catch { /* lock vanished; retry */ }
      if (Date.now() > deadline) throw new Error('History file is locked by another process');
      sleepSync(25);
    }
  }
  try {
    return fn();
  } finally {
    try { fs.closeSync(fd); } catch { /* already closed */ }
    try { fs.unlinkSync(lockFile); } catch { /* already removed */ }
  }
}

function recordHistory(entry, file) {
  if (!isValidEntry(entry)) throw new Error('Invalid history entry');
  const target = file || DEFAULT_FILE;
  return withLock(target, () => {
    const history = readHistory(target);
    history.push(entry);
    const byRepo = new Map();
    for (const item of history) {
      const key = item.repo + '\n' + (item.mode || '');
      if (!byRepo.has(key)) byRepo.set(key, []);
      byRepo.get(key).push(item);
    }
    const trimmed = [];
    for (const items of byRepo.values()) {
      items.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
      trimmed.push(...items.slice(-MAX_PER_REPO));
    }
    trimmed.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const tmp = target + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(trimmed, null, 2) + '\n');
    fs.renameSync(tmp, target);
    return trimmed;
  });
}

function historyFor(repo, file) {
  return readHistory(file)
    .filter((item) => item.repo === repo)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

function deltaFor(repo, currentScore, file, mode) {
  const past = historyFor(repo, file)
    .filter((item) => mode === undefined || item.mode === mode);
  if (!past.length) return null;
  return currentScore - past[past.length - 1].score;
}

module.exports = { readHistory, recordHistory, historyFor, deltaFor, DEFAULT_FILE };
