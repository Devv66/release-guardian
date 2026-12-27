'use strict';

// Release Guardian — personal agent for GitHub release readiness.
// Zero dependencies. Runs locally and on a Fly Sprite with the same command:
//   node server.js
// Port comes from PORT (default 8080), which is how the Sprite exposes it.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const { buildReport, SOURCE_LABELS, validateMode, validateVariant, badRequest } = require('./src/report');
const { parseRepoRef } = require('./src/github');
const { loadWatchlistConfig, runWatchlist } = require('./src/watchlist');
const history = require('./src/history');

const PORT = Number(process.env.PORT || 8080);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535');
}
const INDEX = fs.readFileSync(path.join(__dirname, 'public', 'index.html'));
const WATCHLIST_FILE = process.env.WATCHLIST_CONFIG || path.join(__dirname, 'watchlist.json');

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'cross-origin-resource-policy': 'same-origin',
  'content-security-policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; " +
    "style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; " +
    "base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
};

function sendJson(res, status, body) {
  res.writeHead(status, Object.assign({
    'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store'
  }, SECURITY_HEADERS));
  res.end(JSON.stringify(body));
}

function sendText(res, status, contentType, body) {
  res.writeHead(status, Object.assign({
    'content-type': contentType, 'cache-control': 'no-store'
  }, SECURITY_HEADERS));
  res.end(body);
}

function param(url, name, maxLength) {
  const value = url.searchParams.get(name) || '';
  if (value.length > (maxLength || 200)) throw badRequest(name + ' is too long');
  return value;
}

function modeAndRepo(url) {
  const mode = validateMode(param(url, 'mode', 20) || 'sample');
  const repo = param(url, 'repo', 140);
  if (mode !== 'sample') parseRepoRef(repo);
  else if (repo) parseRepoRef(repo);
  const variant = validateVariant(param(url, 'variant', 20) || 'healthy');
  return { mode, repo, variant };
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('allow', 'GET, HEAD');
      sendJson(res, 405, { error: 'method not allowed' });
      return;
    }
    const url = new URL(req.url, 'http://localhost');
    const headOnly = req.method === 'HEAD';

    if (url.pathname === '/' || url.pathname === '/index.html') {
      sendText(res, 200, 'text/html; charset=utf-8', headOnly ? '' : INDEX);
      return;
    }

    if (url.pathname === '/health') {
      sendJson(res, 200, {
        ok: true,
        service: 'release-guardian',
        version: '2.0.0',
        // Explicit env config only. Inside a Sprite with no env set,
        // connector mode discovers the connection from the internal
        // gateway list instead, which health does not probe.
        connectorConfigured: Boolean(
          process.env.SPRITES_GITHUB_GATEWAY_URL || process.env.SPRITES_GITHUB_CONNECTION_ID),
        connectorDiscovery: !(process.env.SPRITES_GITHUB_GATEWAY_URL ||
          process.env.SPRITES_GITHUB_CONNECTION_ID)
      });
      return;
    }

    if (url.pathname === '/api/report') {
      const { mode, repo, variant } = modeAndRepo(url);
      const result = await buildReport(mode, repo, variant, {
        record: param(url, 'record', 4) === '1'
      });
      sendJson(res, 200, result);
      return;
    }

    if (url.pathname === '/api/brief') {
      const { mode, repo, variant } = modeAndRepo(url);
      const result = await buildReport(mode, repo, variant);
      sendText(res, 200, 'text/markdown; charset=utf-8', result.brief);
      return;
    }

    if (url.pathname === '/api/watchlist') {
      const config = loadWatchlistConfig(WATCHLIST_FILE);
      const modeOverride = param(url, 'mode', 20);
      if (modeOverride) config.mode = validateMode(modeOverride);
      const result = await runWatchlist(config, {
        record: param(url, 'record', 4) === '1'
      });
      if (param(url, 'format', 10) === 'brief') {
        sendText(res, 200, 'text/markdown; charset=utf-8', result.brief);
      } else {
        sendJson(res, 200, result);
      }
      return;
    }

    if (url.pathname === '/api/history') {
      const repo = param(url, 'repo', 140);
      if (repo) parseRepoRef(repo);
      const items = repo ? history.historyFor(repo) : history.readHistory().slice(-200);
      sendJson(res, 200, { repo, history: items });
      return;
    }

    sendJson(res, 404, { error: 'not found' });
  } catch (err) {
    const status = err && Number.isInteger(err.statusCode) ? err.statusCode : 502;
    sendJson(res, status, { error: String(err && err.message ? err.message : err) });
  }
});

server.headersTimeout = 10000;
server.requestTimeout = 30000;

if (require.main === module) {
  server.listen(PORT, () => {
    console.log('Release Guardian listening on http://localhost:' + PORT);
    console.log('Connector configured via env: ' + Boolean(
      process.env.SPRITES_GITHUB_GATEWAY_URL || process.env.SPRITES_GITHUB_CONNECTION_ID) +
      ' (otherwise gateway discovery inside the Sprite)');
  });
}

module.exports = { server, buildReport, SOURCE_LABELS };
