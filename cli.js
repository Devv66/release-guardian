'use strict';

// Morning brief from the command line, for cron on the Sprite or a
// manual run anywhere Node 18+ exists:
//
//   node cli.js brief
//   node cli.js brief --mode public --record
//   node cli.js brief --repo owner/name --repo other/project --out brief.md
//
// Writes a dated markdown brief and prints where it landed. Exit code
// is 1 when any watched repository is DO NOT SHIP or could not be
// checked, so a scheduler can alert on it.

const fs = require('node:fs');
const path = require('node:path');

const { loadWatchlistConfig, runWatchlist, validateWatchlistConfig } = require('./src/watchlist');
const { validateMode } = require('./src/report');

function parseArgs(argv) {
  const args = { command: argv[0] || 'brief', repos: [], record: false };
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--record') args.record = true;
    else if (arg === '--config') args.config = argv[++i];
    else if (arg === '--mode') args.mode = argv[++i];
    else if (arg === '--out') args.out = argv[++i];
    else if (arg === '--repo') args.repos.push(argv[++i]);
    else throw new Error('Unknown argument: ' + arg);
  }
  return args;
}

async function main(argv) {
  const args = parseArgs(argv || process.argv.slice(2));
  if (args.command !== 'brief') {
    throw new Error('Usage: node cli.js brief [--config watchlist.json] [--mode sample|public|connector] [--repo owner/name ...] [--record] [--out file.md]');
  }
  let config;
  if (args.repos.length) {
    config = validateWatchlistConfig({ mode: args.mode || 'public', repos: args.repos });
  } else {
    config = loadWatchlistConfig(args.config || path.join(__dirname, 'watchlist.json'));
    if (args.mode) config.mode = validateMode(args.mode);
  }
  const result = await runWatchlist(config, { record: args.record });
  const date = result.meta.at.slice(0, 10);
  const outFile = args.out || path.join(__dirname, 'briefs', date + '-morning-brief.md');
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, result.brief);
  const s = result.summary;
  console.log('Morning brief written to ' + outFile);
  console.log(s.total + ' repositories: ' + s.ship + ' SHIP, ' + s.caution +
    ' CAUTION, ' + s.doNotShip + ' DO NOT SHIP, ' + s.unknown + ' unchecked. ' +
    'Source: ' + result.meta.sourceLabel + '.');
  if (s.riskiest) console.log('Riskiest first: ' + s.riskiest);
  return s.doNotShip > 0 || s.unknown > 0 ? 1 : 0;
}

if (require.main === module) {
  main()
    .then((code) => { process.exitCode = code; })
    .catch((err) => {
      console.error('release-guardian: ' + err.message);
      process.exitCode = 2;
    });
}

module.exports = { main, parseArgs };
