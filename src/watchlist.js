'use strict';

// Multi-repo watchlist: the morning check across every repository the
// owner cares about, riskiest first. One repository failing (rate
// limit, renamed, private) never sinks the rest; its error is carried
// in the result and printed in the brief exactly as it happened.

const fs = require('node:fs');
const { parseRepoRef } = require('./github');
const { SAMPLE_VARIANTS } = require('./sample');
const { buildReport, validateMode, badRequest } = require('./report');
const { buildWatchlistBrief } = require('./brief');

const MAX_REPOS = 20;

function validateWatchlistConfig(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw badRequest('Watchlist config must be a JSON object');
  }
  const mode = validateMode(raw.mode || 'sample');
  if (!Array.isArray(raw.repos) || raw.repos.length === 0) {
    throw badRequest('Watchlist config needs a non-empty "repos" array');
  }
  if (raw.repos.length > MAX_REPOS) {
    throw badRequest('Watchlist is capped at ' + MAX_REPOS + ' repositories per run');
  }
  const seen = new Set();
  const repos = [];
  for (const entry of raw.repos) {
    const item = typeof entry === 'string' ? { repo: entry } : entry;
    if (!item || typeof item.repo !== 'string') {
      throw badRequest('Each watchlist entry needs a "repo" string like owner/name');
    }
    parseRepoRef(item.repo);
    if (item.variant !== undefined && !SAMPLE_VARIANTS.includes(item.variant)) {
      throw badRequest('variant must be one of: ' + SAMPLE_VARIANTS.join(', '));
    }
    const key = item.repo.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    repos.push({ repo: item.repo, variant: item.variant || 'healthy' });
  }
  return { mode, repos };
}

function loadWatchlistConfig(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    throw badRequest('Cannot read watchlist config at ' + file + ': ' + err.message);
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw badRequest('Watchlist config is not valid JSON: ' + err.message);
  }
  return validateWatchlistConfig(parsed);
}

function riskRank(entry) {
  if (entry.error) return -1;
  return entry.report.score;
}

async function runWatchlist(config, options) {
  const opts = options || {};
  const buildOne = opts.buildOne || ((mode, repo, variant) =>
    buildReport(mode, repo, variant, opts));
  const entries = [];
  // Sequential on purpose: public mode is unauthenticated and rate
  // limited, so the watchlist must not burst eight calls per repo.
  for (const item of config.repos) {
    try {
      const result = await buildOne(config.mode, item.repo, item.variant);
      entries.push({
        repo: result.report.repo.fullName,
        requestedRepo: item.repo,
        variant: config.mode === 'sample' ? item.variant : undefined,
        score: result.report.score,
        verdict: result.report.verdict,
        hardBlock: result.report.hardBlock,
        delta: result.meta.delta,
        topDeduction: result.report.deductions[0] || null,
        report: result.report,
        meta: result.meta,
        brief: result.brief,
        history: result.history
      });
    } catch (err) {
      entries.push({
        repo: item.repo,
        requestedRepo: item.repo,
        variant: config.mode === 'sample' ? item.variant : undefined,
        score: null,
        verdict: 'UNKNOWN',
        hardBlock: null,
        delta: null,
        topDeduction: null,
        error: String(err && err.message ? err.message : err)
      });
    }
  }
  entries.sort((a, b) => riskRank(a) - riskRank(b) || a.repo.localeCompare(b.repo));
  const at = new Date().toISOString();
  const summary = {
    total: entries.length,
    ship: entries.filter((e) => e.verdict === 'SHIP').length,
    caution: entries.filter((e) => e.verdict === 'CAUTION').length,
    doNotShip: entries.filter((e) => e.verdict === 'DO NOT SHIP').length,
    unknown: entries.filter((e) => e.verdict === 'UNKNOWN').length,
    riskiest: entries.length ? entries[0].repo : null
  };
  const meta = {
    mode: config.mode,
    sourceLabel: entries.find((e) => e.meta) ? entries.find((e) => e.meta).meta.sourceLabel
      : 'No repository could be checked',
    at,
    sample: config.mode === 'sample'
  };
  return { entries, summary, meta, brief: buildWatchlistBrief(entries, summary, meta) };
}

module.exports = { validateWatchlistConfig, loadWatchlistConfig, runWatchlist, MAX_REPOS };
