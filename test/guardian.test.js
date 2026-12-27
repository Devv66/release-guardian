'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { scoreSignals } = require('../src/score');
const { sampleSignals } = require('../src/sample');
const { normalizeGitHub, parseRepoRef, fetchSignals, resolveConnectorBase } = require('../src/github');
const { buildBrief } = require('../src/brief');
const history = require('../src/history');

const NOW = Date.parse('2026-12-27T12:00:00Z');

test('healthy sample ships with a high score and few receipts', () => {
  const result = scoreSignals(sampleSignals('healthy', NOW), NOW);
  assert.equal(result.verdict, 'SHIP');
  assert.ok(result.score >= 85, 'score was ' + result.score);
  for (const d of result.deductions) {
    assert.ok(d.points < 0);
    assert.ok(d.label.length > 0);
    assert.ok(d.detail.length > 0);
  }
});

test('risky sample is blocked by failing CI regardless of arithmetic', () => {
  const result = scoreSignals(sampleSignals('risky', NOW), NOW);
  assert.equal(result.verdict, 'DO NOT SHIP');
  assert.equal(result.hardBlock, 'Latest CI run failed');
  assert.ok(result.score < 65);
  const ids = result.deductions.map((d) => d.id);
  for (const expected of ['ci-failing', 'readme-missing', 'license-missing', 'tests-missing', 'commits-dormant']) {
    assert.ok(ids.includes(expected), 'missing receipt ' + expected);
  }
});

test('caution sample lands in the middle band', () => {
  const result = scoreSignals(sampleSignals('caution', NOW), NOW);
  assert.equal(result.verdict, 'CAUTION');
  assert.ok(result.score >= 65 && result.score < 85, 'score was ' + result.score);
});

test('scoring is deterministic and clamped to 0..100', () => {
  const signals = sampleSignals('risky', NOW);
  const a = scoreSignals(signals, NOW);
  const b = scoreSignals(signals, NOW);
  assert.deepEqual(a, b);
  assert.ok(a.score >= 0 && a.score <= 100);
});

test('every deduction carries an evidence link when the source provides one', () => {
  const result = scoreSignals(sampleSignals('risky', NOW), NOW);
  for (const d of result.deductions) {
    assert.ok(d.evidenceUrl && d.evidenceUrl.startsWith('https://'),
      'receipt ' + d.id + ' has no evidence link');
  }
});

test('normalizeGitHub maps a GitHub-shaped payload into signals', () => {
  const signals = normalizeGitHub({
    repo: {
      full_name: 'octo/demo', html_url: 'https://github.com/octo/demo',
      default_branch: 'main', pushed_at: '2026-12-26T10:00:00Z',
      stargazers_count: 10, forks_count: 2, archived: false,
      license: { spdx_id: 'Apache-2.0' }
    },
    runs: { workflow_runs: [
      { name: 'CI', status: 'completed', conclusion: 'failure', created_at: '2026-12-26T09:00:00Z', html_url: 'https://github.com/octo/demo/actions/runs/1' }
    ] },
    issues: [
      { updated_at: '2026-12-20T00:00:00Z', labels: [{ name: 'bug' }] },
      { updated_at: '2026-10-01T00:00:00Z', labels: [] },
      { updated_at: '2026-12-26T00:00:00Z', labels: [], pull_request: {} }
    ],
    pulls: [{ updated_at: '2026-12-01T00:00:00Z' }],
    commits: [{ commit: { committer: { date: '2026-12-26T10:00:00Z' } } }],
    releases: [{ tag_name: 'v2.0.0', published_at: '2026-12-01T00:00:00Z' }],
    readme: { size: 3000, html_url: 'https://github.com/octo/demo#readme' },
    tree: { tree: [{ path: 'src/index.js' }, { path: 'test/index.test.js' }] }
  }, NOW);

  assert.equal(signals.repo.fullName, 'octo/demo');
  assert.equal(signals.repo.license.spdx, 'Apache-2.0');
  assert.equal(signals.repo.hasTests, true);
  assert.equal(signals.ci.status, 'failure');
  assert.equal(signals.issues.open, 2, 'pull requests must not count as issues');
  assert.equal(signals.issues.bugLabeled, 1);
  assert.equal(signals.issues.stale30, 1);
  assert.equal(signals.pulls.stale14, 1);
  assert.equal(signals.releases.latestTag, 'v2.0.0');

  const scored = scoreSignals(signals, NOW);
  assert.equal(scored.verdict, 'DO NOT SHIP');
});

function fakeResponse(status, body) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: () => null },
    json: async () => body
  };
}

test('connector mode without a connector fails loudly instead of faking live data', async () => {
  const noConnectors = async () => fakeResponse(200, { connectors: [] });
  await assert.rejects(
    () => fetchSignals('octo/demo', 'connector',
      { SPRITES_GATEWAY_BASE_URL: 'http://gateway.test/v1/gateway' }, noConnectors),
    /No GitHub connector found/
  );
  const unreachable = async () => { throw new Error('getaddrinfo ENOTFOUND sprite.internal'); };
  await assert.rejects(
    () => fetchSignals('octo/demo', 'connector', {}, unreachable),
    /Connector discovery failed.*sprite-env connectors find github/s
  );
});

test('connector mode uses the real gateway path and sends no Authorization header', async () => {
  const seen = [];
  const fakeFetch = async (url, options) => {
    seen.push({ url, headers: options.headers });
    if (url.endsWith('/repos/octo/demo')) {
      return fakeResponse(200, {
        full_name: 'octo/demo', html_url: 'https://github.com/octo/demo',
        default_branch: 'main', pushed_at: '2026-12-27T00:00:00Z'
      });
    }
    return fakeResponse(404, {});
  };
  const signals = await fetchSignals('octo/demo', 'connector',
    { SPRITES_GITHUB_CONNECTION_ID: 'conn_123-abc' }, fakeFetch);
  assert.equal(signals.repo.fullName, 'octo/demo');
  assert.equal(seen[0].url,
    'http://sprite.internal/v1/gateway/github/conn_123-abc/repos/octo/demo');
  assert.ok(seen.every((call) => !('authorization' in call.headers)),
    'connector mode must not send an Authorization header');
});

test('connector connection id is discovered from the gateway list', async () => {
  const fakeFetch = async (url) => {
    assert.equal(url, 'http://sprite.internal/v1/gateway/list');
    return fakeResponse(200, {
      connectors: [
        { provider: 'box', id: 'box-conn' },
        { provider: 'github', connection_id: 'gh-conn' }
      ]
    });
  };
  assert.equal(await resolveConnectorBase({}, fakeFetch),
    'http://sprite.internal/v1/gateway/github/gh-conn');
  assert.equal(
    await resolveConnectorBase(
      { SPRITES_GITHUB_GATEWAY_URL: 'http://sprite.internal/v1/gateway/github/full-conn/' },
      fakeFetch),
    'http://sprite.internal/v1/gateway/github/full-conn');
});

test('parseRepoRef rejects malformed input', () => {
  assert.deepEqual(parseRepoRef('octo/demo'), { owner: 'octo', repo: 'demo' });
  assert.throws(() => parseRepoRef('just-a-name'));
  assert.throws(() => parseRepoRef('a/b/c'));
  assert.throws(() => parseRepoRef(''));
});

test('brief states verdict, receipts, source and next actions', () => {
  const signals = sampleSignals('caution', NOW);
  const scored = scoreSignals(signals, NOW);
  const report = Object.assign({}, scored, { repo: signals.repo });
  const brief = buildBrief(report, {
    at: '2026-12-27T12:00:00Z',
    sourceLabel: 'Sample data (fictional, offline)',
    delta: -4
  });
  assert.match(brief, /Verdict: \*\*CAUTION\*\*/);
  assert.match(brief, /Sample data \(fictional, offline\)/);
  assert.match(brief, /-4 since last check/);
  assert.match(brief, /## Next actions/);
  assert.match(brief, /Evidence: https:\/\//);
});

test('history records, trims and computes delta', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rg-')), 'history.json');
  history.recordHistory({ repo: 'octo/demo', at: '2026-12-26T00:00:00Z', score: 70, verdict: 'CAUTION', mode: 'sample' }, file);
  history.recordHistory({ repo: 'octo/demo', at: '2026-12-27T00:00:00Z', score: 82, verdict: 'CAUTION', mode: 'sample' }, file);
  history.recordHistory({ repo: 'octo/other', at: '2026-12-27T00:00:00Z', score: 40, verdict: 'DO NOT SHIP', mode: 'sample' }, file);
  assert.equal(history.historyFor('octo/demo', file).length, 2);
  assert.equal(history.deltaFor('octo/demo', 90, file), 8);
  assert.equal(history.deltaFor('octo/never-seen', 90, file), null);
});
