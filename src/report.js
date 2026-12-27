'use strict';

// One report builder shared by the server, the watchlist and the CLI,
// so sample / public / connector labeling can never drift between them.

const { scoreSignals } = require('./score');
const { sampleSignals, SAMPLE_VARIANTS } = require('./sample');
const { fetchSignals, parseRepoRef } = require('./github');
const { buildBrief } = require('./brief');
const history = require('./history');

const SOURCE_LABELS = {
  sample: 'Sample data (fictional, offline)',
  public: 'Live GitHub public API (no token)',
  connector: 'Live via Sprites GitHub connector gateway'
};

function badRequest(message) {
  const err = new Error(message);
  err.statusCode = 400;
  return err;
}

function validateMode(mode) {
  if (!Object.prototype.hasOwnProperty.call(SOURCE_LABELS, mode)) {
    throw badRequest('mode must be sample, public, or connector');
  }
  return mode;
}

function validateVariant(variant) {
  const value = variant || 'healthy';
  if (!SAMPLE_VARIANTS.includes(value)) {
    throw badRequest('variant must be one of: ' + SAMPLE_VARIANTS.join(', '));
  }
  return value;
}

async function buildReport(mode, ref, variant, options) {
  const opts = options || {};
  validateMode(mode);
  let signals;
  if (mode === 'sample') {
    signals = sampleSignals(validateVariant(variant), Date.now(), ref || undefined);
  } else {
    parseRepoRef(ref);
    signals = await fetchSignals(ref, mode, opts.env, opts.fetchImpl);
  }
  const scored = scoreSignals(signals);
  const at = new Date().toISOString();
  // Delta only ever compares against checks from the same source mode,
  // so a sample run can never move a live repo's trend line.
  const delta = history.deltaFor(signals.repo.fullName, scored.score, opts.historyFile, mode);
  const report = Object.assign({}, scored, {
    repo: signals.repo,
    signals: {
      ci: signals.ci, issues: signals.issues, pulls: signals.pulls,
      commits: signals.commits, releases: signals.releases
    }
  });
  const meta = { mode, sourceLabel: SOURCE_LABELS[mode], at, delta, sample: mode === 'sample' };
  if (opts.record) {
    history.recordHistory({
      repo: report.repo.fullName, at, score: report.score, verdict: report.verdict, mode
    }, opts.historyFile);
  }
  return {
    report,
    meta,
    brief: buildBrief(report, meta),
    history: history.historyFor(report.repo.fullName, opts.historyFile)
      .filter((item) => item.mode === mode)
  };
}

module.exports = { buildReport, SOURCE_LABELS, validateMode, validateVariant, badRequest };
