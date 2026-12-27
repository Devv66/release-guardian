# Release Guardian

A personal agent that watches a list of GitHub repositories and answers
one question honestly for each of them: is this safe to ship today?

It produces a deterministic readiness score from 0 to 100, a verdict of
SHIP, CAUTION, or DO NOT SHIP, and a receipt for every deducted point with
a link to the evidence. It keeps a score history per repository and
writes a morning brief for the whole watchlist, riskiest repository
first, that you can read in 30 seconds.

Built during Fly.io Hack-mas (26 Dec 2026 – 1 Jan 2027). The intended
deployment is a Fly Sprite with the GitHub connector, so repository
credentials stay outside the agent process.

## Status (27 Dec 2026)

Local build v2.0.0 is complete: `npm test` passes 22/22, sample mode
works offline with fictional data labeled everywhere, and public mode
has been verified against the real GitHub API (for example
`Devv66/scangate` scored 81 CAUTION on 27 Dec 2026, biggest receipt
-15 for having no CI runs). The Fly account exists (Free Plan, $1
welcome credit, no card) and the GitHub connector has been created
in the dashboard with its access policy limited to Sprites named
`release-guardian`. Connector mode now follows the real gateway
contract from the dashboard (see below), but the call from inside a
Sprite is still UNTESTED: no Sprite exists yet, so no repository has
been read through the connector. Outside a Sprite, connector mode
fails loudly at gateway discovery instead of faking live data. The
submission draft, demo script and evidence notes live in
`SUBMISSION-PACK.md` and `demo-script.md`.

## Why deterministic

An AI summary can sound confident and still be wrong. Release Guardian
scores with plain rules in `src/score.js`: the same signals always produce
the same score, every deduction names its reason, and a failing CI run is
a hard block no arithmetic can override. A model can rephrase the brief
later; it can never change the numbers.

## Signals checked

- Latest CI workflow status (success, failure, pending, missing, unknown)
- Open issues, stale issues (30 days), bug-labeled issues
- Open pull requests and stale pull requests (14 days)
- Commit activity and dormancy
- README presence and size, license detection, test files in the tree
- Release history

## Data sources, labeled honestly

| Mode | Source | Notes |
| --- | --- | --- |
| `sample` | Fictional offline data | Always labeled as sample in the UI, API and brief |
| `public` | GitHub REST API, no token | Public repositories only, unauthenticated rate limits apply |
| `connector` | Sprites connector gateway | Connector created in the dashboard; call from inside a Sprite still UNTESTED; credentials stay with the connector, never in this process |

Inside a Sprite there is no token and no credential environment
variable. Connector mode calls the internal gateway with the GitHub
REST path appended, and sends no Authorization header:

```
GET http://sprite.internal/v1/gateway/github/{connection_id}/repos/{owner}/{repo}
```

The connection id is discovered from
`GET http://sprite.internal/v1/gateway/list` (the same lookup
`sprite-env connectors find github` performs), or set explicitly with
`SPRITES_GITHUB_CONNECTION_ID`. `SPRITES_GITHUB_GATEWAY_URL` may hold
the full connection base URL, and `SPRITES_GATEWAY_BASE_URL` may
override the gateway root. No connection id is hardcoded. Connector
mode fails loudly when discovery finds no GitHub connector. It never
falls back to sample data and calls it live.

## Run it

Locally or on the Sprite, same command, no dependencies to install:

```sh
node server.js
```

Then open `http://localhost:8080`. The port comes from `PORT` when set,
which is how the Sprite exposes the agent. On the Sprite, connector
mode needs no environment at all (gateway discovery); to pin the
connection explicitly:

```sh
SPRITES_GITHUB_CONNECTION_ID=<id from: sprite-env connectors find github> node server.js
curl 'http://localhost:8080/api/report?mode=connector&repo=owner/name'
```

API:

```sh
curl 'http://localhost:8080/api/report?mode=sample'
curl 'http://localhost:8080/api/report?mode=public&repo=owner/name&record=1'
curl 'http://localhost:8080/api/brief?mode=public&repo=owner/name'
curl 'http://localhost:8080/api/watchlist'
curl 'http://localhost:8080/api/watchlist?mode=public&record=1&format=brief'
curl 'http://localhost:8080/api/history?repo=owner/name'
curl 'http://localhost:8080/health'
```

## Watchlist and morning brief

`watchlist.json` lists the repositories to watch. The shipped default is
sample mode with three fictional repositories so the dashboard and brief
can be reviewed offline; `watchlist.example.json` shows a live public
watchlist. Copy it over `watchlist.json` and edit the names:

```json
{ "mode": "public", "repos": ["owner/name", "other/project"] }
```

Sample entries may carry a `variant` of `healthy`, `caution`, or
`risky`. A watchlist run checks repositories one at a time (public mode
is rate limited), sorts riskiest first, and isolates failures: a
repository that cannot be checked is reported as UNKNOWN with the exact
error, never as a score.

The CLI writes the morning brief to a dated file, ready for cron on the
Sprite. It exits 1 when any watched repository is DO NOT SHIP or could
not be checked:

```sh
node cli.js brief                      # watchlist.json, briefs/<date>-morning-brief.md
node cli.js brief --mode public --record
node cli.js brief --repo owner/name --repo other/project --out brief.md
```

`record=1` appends the check to `data/history.json` (last 90 checks per
repository) so the dashboard can show the trend and the score delta.

## Tests

```sh
npm test
```

The suite covers the scoring bands, the CI hard block, determinism,
evidence links on every receipt, GitHub payload normalization, the
connector gateway path with no Authorization header, connection
discovery from the gateway list, connector misconfiguration errors,
brief contents, history deltas,
watchlist validation, riskiest-first sorting and error isolation, the
CLI brief file, rate-limit reporting, unknown-signal scoring, concurrent
history writers, and server security headers and input validation.

## Layout

```
server.js          HTTP server and API (zero dependencies)
cli.js             Morning brief command for cron or manual runs
watchlist.json     Repositories to watch (sample default, edit for live)
src/report.js      Shared report builder for server, watchlist and CLI
src/watchlist.js   Watchlist config validation and riskiest-first runs
src/score.js       Deterministic scoring rules and receipts
src/github.js      Public API client, connector gateway client, normalization
src/sample.js      Labeled fictional sample data (healthy, caution, risky)
src/brief.js       Daily and watchlist morning brief generators
src/history.js     Score history, atomic locked writes
public/index.html  Dashboard (single file, no build step)
test/              node:test suite
data/history.json  Recorded checks (created on first recorded run)
briefs/            Dated morning briefs written by the CLI (created on first CLI run)
screenshots/       Dashboard captures, labeled by mode in the image
SUBMISSION-PACK.md Hack-mas submission draft, evidence and checklist
demo-script.md     30-60 second and 2-3 minute demo scripts
```

## Honest limitations

- Issue and pull request counts sample the first 100 open items; very
  large backlogs are reported from that sample.
- Test detection scans file paths in the repository tree. It proves test
  files exist, not that they pass; CI status covers the passing part.
- Public mode is rate limited by GitHub; when the limit is hit the error
  says so with the reset time instead of inventing a score. On the
  Sprite, connector mode is the intended route.
- A signal that cannot be read (issues, pull requests, README, releases)
  scores as unknown with a deduction, never as a healthy zero.
- Score deltas only compare checks from the same source mode, so sample
  runs never move a live repository's trend.
