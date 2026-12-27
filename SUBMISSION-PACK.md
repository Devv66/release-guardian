# Release Guardian - Hack-mas submission pack

Prepared 27 Dec 2026. This is a local draft pack only. Nothing in this
file has been posted or submitted yet.

## Honest status right now

- Local build v2.0.0 is complete and tested: `npm test` passes 22/22
  (re-run 27 Dec 2026, including connector gateway path, discovery
  and no-Authorization-header tests with a fake gateway).
- Sample mode works offline and is labeled fictional everywhere.
- Live public mode works against the real GitHub REST API with no
  token. Verified 27 Dec 2026 on `Devv66/scangate`: score 81, verdict
  CAUTION, biggest receipt -15 "No CI runs found", second receipt -4
  "No published release yet". Source label in the API response is the
  live public GitHub API, not sample data.
- The Fly account is verified (27 Dec 2026): Free Plan, $1 welcome
  credit active with no card, expires 3 Jan 2027. The GitHub
  connector has been created in the dashboard, with its access
  policy limited to Sprites named `release-guardian`. The dashboard
  offered no scope picker: the granted scope is `repo` + `read:org`,
  which is broader than read-only, and the user approved it knowing
  that. The token itself stays with the connector.
- Connector mode follows the real gateway contract verified from
  the dashboard: inside a Sprite there is no token or credential
  environment variable, calls go to
  `http://sprite.internal/v1/gateway/github/{connection_id}/` plus
  the GitHub REST path, with no Authorization header. The connection
  id is discovered from `http://sprite.internal/v1/gateway/list` or
  set via `SPRITES_GITHUB_CONNECTION_ID`; nothing is hardcoded.
- The call from inside a Sprite is still UNTESTED. No Sprite exists
  yet (creation is via flyctl/API, there is no dashboard form), so
  no repository has been read through the connector. Outside a
  Sprite, connector mode fails loudly at gateway discovery.

Every line below that describes the Sprite or the connector is marked
[UPDATE AFTER SPRITE PROOF]. Do not submit those lines as written
until the proof exists; replace them with what actually happened.

## Evidence on hand

- Tests: 22/22 pass (`npm test`, Node 18+, zero dependencies).
- Dashboard screenshot (sample mode, fictional data labeled in the
  image itself): `screenshots/dashboard-sample-2026-12-27.png`,
  captured from the local server on 27 Dec 2026.
- Live public check: `Devv66/scangate` scored 81 CAUTION on
  27 Dec 2026 through `GET /api/report?mode=public&repo=Devv66/scangate`.
- Health check: `GET /health` returns version 2.0.0,
  `connectorConfigured: false` (no explicit env config locally) and
  `connectorDiscovery: true` (inside a Sprite the connection is
  discovered from the gateway list), which is the honest state.

## Submission description draft

Short version (for the submission form):

> Release Guardian is a personal agent that watches my GitHub
> repositories and answers one question for each of them: is this safe
> to ship today? It checks CI status, open and stale issues and pull
> requests, commit activity, README, license, test files and releases,
> then produces a deterministic score from 0 to 100 with a verdict of
> SHIP, CAUTION or DO NOT SHIP. Every deducted point comes with a
> receipt: the rule, the points, the reason and a link to the
> evidence. A failing CI run is a hard block that no arithmetic can
> override. It keeps a score history per repository and writes a
> morning brief for the whole watchlist, riskiest repository first,
> that I can read in 30 seconds.
>
> [UPDATE AFTER SPRITE PROOF] It runs on a Fly Sprite and reads
> GitHub through the Sprites GitHub connector, so my GitHub
> credentials stay with the connector and never enter the agent
> process. [Replace this paragraph with the verified facts: Sprite
> name, connector attached, one real repository checked through the
> connector, and the score it returned.]
>
> The scoring is deliberately deterministic. An AI summary can sound
> confident and still be wrong, so plain rules in `src/score.js`
> produce the numbers: the same signals always give the same score,
> a signal that cannot be read scores as unknown instead of a healthy
> zero, and sample data is always labeled fictional and never passed
> off as live. Zero dependencies, Node 18+, 22 tests.

Longer version (if the form allows more room, add after the short
version):

> Why I built it: I ship several small projects at once and kept
> losing track of which repository was actually in a releasable
> state. Checking CI, stale pull requests and missing releases by
> hand across five repositories is exactly the kind of chore a
> personal agent should own. Release Guardian turns that chore into
> one ledger page: riskiest repository first, the biggest receipt
> named, and the next action written out.
>
> How it works: `server.js` serves the dashboard and API with no
> dependencies. `src/report.js` is the single report builder shared
> by the dashboard, the watchlist and the CLI, so the sample, public
> and connector labels can never drift apart. `node cli.js brief`
> writes a dated morning brief file and exits 1 when any watched
> repository is DO NOT SHIP or could not be checked, which makes it
> usable from cron on the Sprite. History is stored per repository
> with atomic locked writes, and score deltas only compare checks
> from the same source mode, so an offline sample run never moves a
> live repository's trend.
>
> Honest limitations: issue and pull request counts sample the first
> 100 open items; test detection proves test files exist, not that
> they pass (CI status covers the passing part); public mode is
> rate limited by GitHub and says so with the reset time instead of
> inventing a score.

## X post draft (do not post yet)

Post only after the demo video exists and the Sprite proof is real.
Tag @flydotio as the rules require.

Option A (short):

> I built Release Guardian for Hack-mas: a personal agent on a Fly
> Sprite that watches my GitHub repos and tells me if each one is
> safe to ship today. Deterministic 0-100 score, a receipt for every
> deducted point, failing CI is a hard block. Demo below. @flydotio
> [demo link] [code link]

Option B (with a concrete result, fill in after proof):

> My agent just checked my own repos and refused to ship one of them:
> [repo] scored [score] because [biggest receipt]. Release Guardian
> runs on a Fly Sprite, reads GitHub through the connector so my
> credentials never enter the agent, and writes me a 30-second
> morning brief, riskiest repo first. Built for Hack-mas. @flydotio
> [demo link] [code link]

## Submission checklist

Deadline: submit before midnight PST 1 Jan 2027, which is
2 Jan 2027 13:00 PKT. Internal target: 1 Jan 2027 evening PKT.

- [x] Fly account confirmed, no card added, $1 welcome credit active
      (verified 27 Dec 2026, expires 3 Jan 2027)
- [ ] Sprite created (flyctl/API, name `release-guardian`) and
      Release Guardian running on it
- [x] GitHub connector created, access limited to the
      `release-guardian` Sprite (scope `repo` + `read:org`, the only
      scope the dashboard offered, user approved)
- [ ] Real connector proof: one real repository checked through the
      connector from inside the Sprite, score and source label
      captured
- [x] Gateway contract in `src/github.js` corrected to the real one
      (internal gateway URL, discovery, no Authorization header),
      tests re-run 22/22
- [ ] [UPDATE AFTER SPRITE PROOF] lines in this pack and the README
      replaced with verified facts
- [ ] Code link public and matching the version running on the Sprite
- [ ] Demo video recorded from the real dashboard (see demo-script.md)
- [ ] X post published with @flydotio tag and demo link
- [ ] Submission form filled: code link, demo link, description
- [ ] Submitted before the internal target, confirmation saved

## Still blocked on the user

- Any decision about a payment card: current decision is no card,
  and the $1 welcome credit needs none.
- Creating the Sprite via flyctl/API (no dashboard form exists);
  the GitHub connector is already created and approved.
- Optionally Box connector OAuth approval, only if the Box partner
  prize is pursued after GitHub proof works.
- Approving the final X post and pressing submit.
