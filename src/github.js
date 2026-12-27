'use strict';

// Data sources, kept honest and separate:
//
//   public    - GitHub REST API, public repositories, no token.
//               Rate limited by GitHub for unauthenticated callers.
//   connector - Sprites connector gateway. Inside a Sprite there is no
//               token and no credential environment variable: requests
//               go to the internal gateway and the connector injects
//               credentials outside this process. This code never sees
//               or stores a GitHub token, and sends no Authorization
//               header in connector mode.
//   sample    - Fictional offline data from sample.js, always labeled.
//
// Connector contract (verified from the Fly dashboard, 27 Dec 2026;
// the call from inside a Sprite is still UNTESTED):
//   GET http://sprite.internal/v1/gateway/github/{connection_id}/repos/{owner}/{repo}
//   GET http://sprite.internal/v1/gateway/github/{connection_id}/repos/{owner}/{repo}/actions/runs
//   ... and the same GitHub REST sub-paths used below. Responses are
//   GitHub-shaped JSON. The connection id comes from
//   SPRITES_GITHUB_CONNECTION_ID when set; otherwise it is discovered
//   from GET http://sprite.internal/v1/gateway/list (the same lookup
//   `sprite-env connectors find github` performs). For a demo or a
//   non-default gateway, SPRITES_GITHUB_GATEWAY_URL may hold the full
//   connection base URL and SPRITES_GATEWAY_BASE_URL may override the
//   gateway root. No connection id is hardcoded.

const DAY_MS = 24 * 60 * 60 * 1000;

function parseRepoRef(ref) {
  const value = String(ref || '').trim();
  const match = value.match(/^([A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?)\/([A-Za-z0-9_.-]{1,100})$/);
  if (!match || match[2] === '.' || match[2] === '..' || value.length > 140) {
    const err = new Error('Repository must look like owner/name');
    err.statusCode = 400;
    throw err;
  }
  return { owner: match[1], repo: match[2] };
}

function isStale(iso, days, now) {
  const t = Date.parse(iso || '');
  return !Number.isNaN(t) && now - t > days * DAY_MS;
}

// Pure normalization from GitHub-shaped payloads into scoring signals.
// Kept separate from fetching so it can be tested with fixtures.
function normalizeGitHub(payloads, now = Date.now()) {
  const repo = payloads.repo || {};
  const runs = (payloads.runs && payloads.runs.workflow_runs) || [];
  const issueItems = Array.isArray(payloads.issues) ? payloads.issues : [];
  const pullItems = Array.isArray(payloads.pulls) ? payloads.pulls : [];
  const commitItems = Array.isArray(payloads.commits) ? payloads.commits : [];
  const releaseItems = Array.isArray(payloads.releases) ? payloads.releases : [];
  const tree = (payloads.tree && payloads.tree.tree) || null;

  const completed = runs.find((r) => r.status === 'completed');
  const running = runs.find((r) => r.status !== 'completed');
  let ciStatus = 'none';
  if (running && (!completed || Date.parse(running.created_at) > Date.parse(completed.created_at))) {
    ciStatus = 'pending';
  } else if (completed) {
    if (completed.conclusion === 'success') ciStatus = 'success';
    else if (['failure', 'timed_out', 'action_required', 'startup_failure'].includes(completed.conclusion)) ciStatus = 'failure';
    else ciStatus = 'unknown';
  }

  const realIssues = issueItems.filter((i) => !i.pull_request);
  const latestCommit = commitItems[0] &&
    commitItems[0].commit && commitItems[0].commit.committer
    ? commitItems[0].commit.committer.date : repo.pushed_at;

  let hasTests = null;
  if (Array.isArray(tree)) {
    const found = tree.some((entry) =>
      /(^|\/)(test|tests|spec|__tests__)(\/|$)/i.test(entry.path || '') ||
      /\.(test|spec)\.[a-z]+$/i.test(entry.path || ''));
    hasTests = found ? true : (payloads.tree && payloads.tree.truncated ? null : false);
  }

  return {
    repo: {
      fullName: repo.full_name || '',
      url: repo.html_url || null,
      description: repo.description || '',
      defaultBranch: repo.default_branch || 'main',
      pushedAt: repo.pushed_at || null,
      stars: repo.stargazers_count || 0,
      forks: repo.forks_count || 0,
      archived: Boolean(repo.archived),
      license: repo.license && repo.license.spdx_id && repo.license.spdx_id !== 'NOASSERTION'
        ? { spdx: repo.license.spdx_id, url: repo.html_url ? repo.html_url + '/blob/' + (repo.default_branch || 'main') + '/LICENSE' : null }
        : null,
      readme: payloads.errors && payloads.errors.readme
        ? { present: null, size: 0, url: null }
        : payloads.readme
          ? { present: true, size: payloads.readme.size || 0, url: payloads.readme.html_url || null }
          : { present: false, size: 0, url: null },
      hasTests,
      testsEvidenceUrl: repo.html_url || null
    },
    ci: {
      status: payloads.runsError ? 'unknown' : ciStatus,
      url: repo.html_url ? repo.html_url + '/actions' : null,
      latestRunName: (running || completed || {}).name || null,
      latestRunUrl: (running || completed || {}).html_url || null
    },
    issues: {
      open: payloads.errors && payloads.errors.issues ? null : realIssues.length,
      error: (payloads.errors && payloads.errors.issues) || null,
      stale30: realIssues.filter((i) => isStale(i.updated_at, 30, now)).length,
      bugLabeled: realIssues.filter((i) =>
        (i.labels || []).some((l) => /bug/i.test(typeof l === 'string' ? l : l.name || ''))).length,
      url: repo.html_url ? repo.html_url + '/issues' : null,
      sampled: issueItems.length >= 100
    },
    pulls: {
      open: payloads.errors && payloads.errors.pulls ? null : pullItems.length,
      error: (payloads.errors && payloads.errors.pulls) || null,
      stale14: pullItems.filter((p) => isStale(p.updated_at, 14, now)).length,
      url: repo.html_url ? repo.html_url + '/pulls' : null,
      sampled: pullItems.length >= 100
    },
    commits: {
      last7d: commitItems.filter((c) => { const d = c.commit && c.commit.committer && c.commit.committer.date; return d && !Number.isNaN(Date.parse(d)) && !isStale(d, 7, now); }).length,
      last30d: commitItems.filter((c) => { const d = c.commit && c.commit.committer && c.commit.committer.date; return d && !Number.isNaN(Date.parse(d)) && !isStale(d, 30, now); }).length,
      latestAt: latestCommit || null,
      url: repo.html_url ? repo.html_url + '/commits' : null
    },
    releases: {
      unknown: Boolean(payloads.errors && payloads.errors.releases),
      error: (payloads.errors && payloads.errors.releases) || null,
      latestTag: releaseItems[0] ? releaseItems[0].tag_name : null,
      latestAt: releaseItems[0] ? releaseItems[0].published_at : null,
      url: repo.html_url ? repo.html_url + '/releases' : null
    }
  };
}

function rateLimitMessage(res) {
  const remaining = res.headers.get('x-ratelimit-remaining');
  const retryAfter = res.headers.get('retry-after');
  if ((res.status === 403 || res.status === 429) && (remaining === '0' || retryAfter)) {
    let when = '';
    const reset = Number(res.headers.get('x-ratelimit-reset'));
    if (reset > 0) when = ' Resets at ' + new Date(reset * 1000).toISOString() + '.';
    else if (retryAfter) when = ' Retry after ' + retryAfter + 's.';
    return 'GitHub rate limit reached (HTTP ' + res.status + ').' + when +
      ' Public mode is unauthenticated; on the Sprite use the connector route.';
  }
  return null;
}

async function fetchJson(url, headers, fetchImpl) {
  const doFetch = fetchImpl || fetch;
  let res;
  try {
    res = await doFetch(url, {
      headers: Object.assign({ accept: 'application/vnd.github+json', 'user-agent': 'release-guardian' }, headers || {}),
      signal: AbortSignal.timeout(10000)
    });
  } catch (err) {
    throw new Error('GitHub request failed: ' + (err && err.name === 'TimeoutError'
      ? 'timed out after 10s' : String(err && err.message ? err.message : err)));
  }
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(rateLimitMessage(res) || ('GitHub request failed with HTTP ' + res.status));
  }
  return res.json();
}

// A sub-resource that fails must surface as unknown, not as an empty
// list that scores like a healthy zero. Rate limits abort the whole
// check: every later call would fail the same way.
async function fetchOptional(url, headers, fetchImpl, errors, key) {
  try {
    return await fetchJson(url, headers, fetchImpl);
  } catch (err) {
    if (/rate limit/i.test(err.message)) throw err;
    errors[key] = err.message;
    return null;
  }
}

const DEFAULT_GATEWAY_BASE = 'http://sprite.internal/v1/gateway';

function validateGatewayUrl(value, name) {
  let url;
  try { url = new URL(value); } catch { throw new Error(name + ' is not a valid URL'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error(name + ' must be an http(s) URL without embedded credentials');
  }
  return String(value).replace(/\/+$/, '');
}

// The gateway list shape is not documented in the dashboard, so accept
// the plausible shapes: an array of entries, an object wrapping one
// (connectors/connections/data/items), or a map keyed by provider.
// An entry counts as GitHub when a provider/type/name/service field
// says so; its id may be id, connection_id or connectionId.
function findGithubConnectionId(payload, depth) {
  if (!payload || typeof payload !== 'object' || (depth || 0) > 6) return null;
  if (typeof payload.github === 'string' && payload.github) return payload.github;
  if (payload.github && typeof payload.github === 'object') {
    const nested = findGithubConnectionId(payload.github, (depth || 0) + 1) ||
      payload.github.id || payload.github.connection_id || payload.github.connectionId;
    if (nested) return String(nested);
  }
  const label = [payload.provider, payload.type, payload.name, payload.service]
    .filter((v) => typeof v === 'string').join(' ').toLowerCase();
  const id = payload.id || payload.connection_id || payload.connectionId;
  if (id && /(^|[^a-z])github([^a-z]|$)/.test(label)) return String(id);
  for (const value of Object.values(payload)) {
    if (value && typeof value === 'object') {
      const found = findGithubConnectionId(value, (depth || 0) + 1);
      if (found) return found;
    }
  }
  return null;
}

// Resolve the connector base URL for GitHub REST paths, e.g.
// http://sprite.internal/v1/gateway/github/{connection_id}
async function resolveConnectorBase(env, fetchImpl) {
  const environment = env || process.env;
  if (environment.SPRITES_GITHUB_GATEWAY_URL) {
    return validateGatewayUrl(environment.SPRITES_GITHUB_GATEWAY_URL, 'SPRITES_GITHUB_GATEWAY_URL');
  }
  const gatewayBase = validateGatewayUrl(
    environment.SPRITES_GATEWAY_BASE_URL || DEFAULT_GATEWAY_BASE, 'SPRITES_GATEWAY_BASE_URL');
  const connectionId = String(environment.SPRITES_GITHUB_CONNECTION_ID || '').trim();
  if (connectionId) {
    if (!/^[A-Za-z0-9_-]+$/.test(connectionId)) {
      throw new Error('SPRITES_GITHUB_CONNECTION_ID contains unexpected characters');
    }
    return gatewayBase + '/github/' + encodeURIComponent(connectionId);
  }
  let list;
  try {
    list = await fetchJson(gatewayBase + '/list', {}, fetchImpl);
  } catch (err) {
    throw new Error('Connector discovery failed at ' + gatewayBase + '/list (' + err.message + '). ' +
      'Connector mode only works inside a Sprite with the GitHub connector attached; ' +
      'set SPRITES_GITHUB_CONNECTION_ID (see: sprite-env connectors find github), ' +
      'or use public mode for a public repository.');
  }
  const discovered = findGithubConnectionId(list);
  if (!discovered) {
    throw new Error('No GitHub connector found in the gateway list at ' + gatewayBase + '/list. ' +
      'Attach the GitHub connector to this Sprite, or set SPRITES_GITHUB_CONNECTION_ID ' +
      '(see: sprite-env connectors find github).');
  }
  return gatewayBase + '/github/' + encodeURIComponent(discovered);
}

async function fetchSignals(ref, mode, env, fetchImpl) {
  const { owner, repo } = parseRepoRef(ref);
  const environment = env || process.env;

  let base;
  let headers = {};
  if (mode === 'connector') {
    // No Authorization header: the connector holds the credential and
    // the internal gateway identifies this Sprite by where the call
    // comes from, not by anything this process sends.
    base = await resolveConnectorBase(environment, fetchImpl);
  } else if (mode === 'public') {
    base = 'https://api.github.com';
  } else {
    throw new Error('Unknown mode: ' + mode);
  }

  const root = base + '/repos/' + encodeURIComponent(owner) + '/' + encodeURIComponent(repo);
  const repoPayload = await fetchJson(root, headers, fetchImpl);
  if (!repoPayload) throw new Error('Repository not found or not public: ' + owner + '/' + repo);

  const branch = repoPayload.default_branch || 'main';
  const errors = {};
  const [runs, issues, pulls, commits, releases, readme, tree] = await Promise.all([
    fetchOptional(root + '/actions/runs?per_page=10', headers, fetchImpl, errors, 'runs'),
    fetchOptional(root + '/issues?state=open&per_page=100', headers, fetchImpl, errors, 'issues'),
    fetchOptional(root + '/pulls?state=open&per_page=100', headers, fetchImpl, errors, 'pulls'),
    fetchOptional(root + '/commits?per_page=30', headers, fetchImpl, errors, 'commits'),
    fetchOptional(root + '/releases?per_page=5', headers, fetchImpl, errors, 'releases'),
    fetchOptional(root + '/readme', headers, fetchImpl, errors, 'readme'),
    fetchOptional(root + '/git/trees/' + encodeURIComponent(branch) + '?recursive=1', headers, fetchImpl, errors, 'tree')
  ]);

  return normalizeGitHub({
    repo: repoPayload,
    runs,
    runsError: runs === null,
    issues: issues || [], pulls: pulls || [], commits: commits || [],
    releases: releases || [], readme, tree,
    errors
  });
}

module.exports = {
  parseRepoRef, normalizeGitHub, fetchSignals, fetchJson, rateLimitMessage,
  resolveConnectorBase, findGithubConnectionId, DEFAULT_GATEWAY_BASE
};
