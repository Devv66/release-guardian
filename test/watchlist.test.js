'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { validateWatchlistConfig, runWatchlist } = require('../src/watchlist');
const { buildWatchlistBrief } = require('../src/brief');
const { fetchJson, fetchSignals, normalizeGitHub } = require('../src/github');
const { scoreSignals } = require('../src/score');
const { sampleSignals } = require('../src/sample');
const history = require('../src/history');
const { server } = require('../server');

const NOW = Date.parse('2026-12-27T12:00:00Z');

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'rg2-'));
}

test('watchlist config validates, dedupes and caps', () => {
  const config = validateWatchlistConfig({
    mode: 'sample',
    repos: [
      { repo: 'sample/a', variant: 'risky' },
      { repo: 'SAMPLE/A', variant: 'healthy' },
      'sample/b'
    ]
  });
  assert.equal(config.repos.length, 2);
  assert.throws(() => validateWatchlistConfig({ mode: 'sample', repos: [] }), /non-empty/);
  assert.throws(() => validateWatchlistConfig({ mode: 'nope', repos: ['a/b'] }), /mode must be/);
  assert.throws(() => validateWatchlistConfig({
    mode: 'sample',
    repos: Array.from({ length: 21 }, (_, i) => 'sample/r' + i)
  }), /capped at 20/);
  assert.throws(() => validateWatchlistConfig({
    mode: 'sample', repos: [{ repo: 'sample/a', variant: 'wild' }]
  }), /variant must be/);
});

test('watchlist sorts riskiest first and isolates per-repo errors', async () => {
  const historyFile = path.join(tempDir(), 'history.json');
  const config = validateWatchlistConfig({
    mode: 'sample',
    repos: [
      { repo: 'sample/healthy-service', variant: 'healthy' },
      { repo: 'sample/risky-service', variant: 'risky' },
      { repo: 'sample/caution-service', variant: 'caution' }
    ]
  });
  const result = await runWatchlist(config, { historyFile, record: true });
  assert.deepEqual(result.entries.map((e) => e.repo),
    ['sample/risky-service', 'sample/caution-service', 'sample/healthy-service']);
  assert.equal(result.summary.doNotShip, 1);
  assert.equal(result.summary.riskiest, 'sample/risky-service');
  assert.match(result.brief, /Riskiest first: \*\*sample\/risky-service\*\*/);
  assert.match(result.brief, /Sample data \(fictional, offline\)/);

  const withError = await runWatchlist(
    validateWatchlistConfig({ mode: 'public', repos: ['octo/ok', 'octo/gone'] }),
    {
      buildOne: async (mode, repo) => {
        if (repo === 'octo/gone') throw new Error('Repository not found or not public: octo/gone');
        const signals = sampleSignals('healthy', NOW, repo);
        const scored = scoreSignals(signals, NOW);
        return {
          report: Object.assign({}, scored, { repo: signals.repo, signals }),
          meta: { mode, sourceLabel: 'Live GitHub public API (no token)', at: '2026-12-27T12:00:00Z', delta: null },
          brief: '', history: []
        };
      }
    }
  );
  assert.equal(withError.entries[0].verdict, 'UNKNOWN');
  assert.equal(withError.entries[0].score, null);
  assert.match(withError.brief, /Could not be checked: Repository not found/);
  assert.equal(withError.summary.unknown, 1);
});

test('watchlist brief never dresses an error up as a score', () => {
  const brief = buildWatchlistBrief(
    [{ repo: 'octo/gone', verdict: 'UNKNOWN', score: null, delta: null, error: 'boom', topDeduction: null }],
    { total: 1, ship: 0, caution: 0, doNotShip: 0, unknown: 1, riskiest: 'octo/gone' },
    { at: '2026-12-27T12:00:00Z', sourceLabel: 'Live GitHub public API (no token)' }
  );
  assert.match(brief, /\| octo\/gone \| — \| UNKNOWN \|/);
  assert.doesNotMatch(brief, /octo\/gone.*\d+\/100/);
});

test('CLI writes a dated morning brief file and exits 1 on DO NOT SHIP', () => {
  const dir = tempDir();
  const configFile = path.join(dir, 'watchlist.json');
  const outFile = path.join(dir, 'brief.md');
  fs.writeFileSync(configFile, JSON.stringify({
    mode: 'sample',
    repos: [{ repo: 'sample/risky-service', variant: 'risky' }]
  }));
  let status = 0;
  try {
    execFileSync(process.execPath,
      [path.join(__dirname, '..', 'cli.js'), 'brief', '--config', configFile, '--out', outFile],
      { encoding: 'utf8' });
  } catch (err) {
    status = err.status;
  }
  assert.equal(status, 1);
  const brief = fs.readFileSync(outFile, 'utf8');
  assert.match(brief, /# Morning release brief/);
  assert.match(brief, /DO NOT SHIP/);
});

test('rate limit errors say so, with the reset time', async () => {
  const fakeFetch = async () => ({
    ok: false,
    status: 403,
    headers: {
      get: (name) => ({
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': String(Date.parse('2026-12-27T13:00:00Z') / 1000)
      })[name] || null
    },
    json: async () => ({})
  });
  await assert.rejects(
    () => fetchJson('https://api.github.com/repos/octo/demo', {}, fakeFetch),
    /rate limit reached.*Resets at 2026-12-27T13:00:00/
  );
});

test('a failed sub-resource scores as unknown, never as a healthy zero', async () => {
  const signals = normalizeGitHub({
    repo: {
      full_name: 'octo/demo', html_url: 'https://github.com/octo/demo',
      default_branch: 'main', pushed_at: '2026-12-26T10:00:00Z',
      license: { spdx_id: 'MIT' }
    },
    runs: { workflow_runs: [
      { name: 'CI', status: 'completed', conclusion: 'success', created_at: '2026-12-26T09:00:00Z' }
    ] },
    issues: [], pulls: [], commits: [{ commit: { committer: { date: '2026-12-26T10:00:00Z' } } }],
    releases: [], readme: { size: 3000 }, tree: { tree: [{ path: 'test/a.test.js' }] },
    errors: { issues: 'GitHub request failed with HTTP 500', releases: 'boom' }
  }, NOW);
  assert.equal(signals.issues.open, null);
  const scored = scoreSignals(signals, NOW);
  const ids = scored.deductions.map((d) => d.id);
  assert.ok(ids.includes('issues-unknown'));
  assert.ok(ids.includes('release-unknown'));
  assert.ok(!scored.strengths.some((s) => s.id === 'issues-low'));
});

test('cancelled CI is unknown, not a hard block', () => {
  const signals = normalizeGitHub({
    repo: { full_name: 'octo/demo', html_url: 'https://github.com/octo/demo', pushed_at: '2026-12-26T10:00:00Z' },
    runs: { workflow_runs: [
      { name: 'CI', status: 'completed', conclusion: 'cancelled', created_at: '2026-12-26T09:00:00Z' }
    ] },
    issues: [], pulls: [], commits: [], releases: [], readme: null, tree: null
  }, NOW);
  assert.equal(signals.ci.status, 'unknown');
  assert.equal(scoreSignals(signals, NOW).hardBlock, null);
});

test('history writes survive concurrent recorders and delta is mode-scoped', async () => {
  const file = path.join(tempDir(), 'history.json');
  const writers = Array.from({ length: 12 }, (_, i) => new Promise((resolve, reject) => {
    const child = require('node:child_process').spawn(process.execPath, ['-e',
      'const h=require(process.argv[1]);h.recordHistory({repo:"octo/demo",at:new Date().toISOString(),score:' +
      (50 + i) + ',verdict:"CAUTION",mode:"public"},process.argv[2]);',
      path.join(__dirname, '..', 'src', 'history.js'), file]);
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error('writer exit ' + code))));
  }));
  await Promise.all(writers);
  assert.equal(history.historyFor('octo/demo', file).length, 12);
  history.recordHistory(
    { repo: 'octo/demo', at: '2026-12-27T13:00:00Z', score: 99, verdict: 'SHIP', mode: 'sample' }, file);
  assert.equal(history.deltaFor('octo/demo', 100, file, 'sample'), 1);
  assert.notEqual(history.deltaFor('octo/demo', 100, file, 'public'), 1);
  assert.throws(() => history.recordHistory({ repo: '', score: 'x' }, file), /Invalid history/);
});

test('server sends security headers and validates input with 400s', async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const base = 'http://127.0.0.1:' + server.address().port;
    const home = await fetch(base + '/');
    assert.equal(home.status, 200);
    assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
    assert.match(home.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    const html = await home.text();
    assert.match(html, /Watchlist/);
    assert.match(html, /prefers-reduced-motion/);

    const badMode = await fetch(base + '/api/report?mode=nope');
    assert.equal(badMode.status, 400);
    const badVariant = await fetch(base + '/api/report?mode=sample&variant=nope');
    assert.equal(badVariant.status, 400);
    const badRepo = await fetch(base + '/api/report?mode=public&repo=..%2Fetc');
    assert.equal(badRepo.status, 400);
    const post = await fetch(base + '/api/report', { method: 'POST' });
    assert.equal(post.status, 405);

    const watch = await (await fetch(base + '/api/watchlist')).json();
    assert.equal(watch.entries[0].repo, 'sample/risky-service');
    assert.equal(watch.meta.sample, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('connector gateway URL is validated before any request', async () => {
  await assert.rejects(
    () => fetchSignals('octo/demo', 'connector', { SPRITES_GITHUB_GATEWAY_URL: 'ftp://x' }),
    /must be an http\(s\) URL/
  );
  await assert.rejects(
    () => fetchSignals('octo/demo', 'connector', { SPRITES_GITHUB_CONNECTION_ID: '../escape' }),
    /unexpected characters/
  );
});
