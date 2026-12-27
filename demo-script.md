# Release Guardian - demo script

Two versions: a 30-60 second cut and a 2-3 minute cut. Record the
real dashboard in a real browser with the address bar visible. Do not
stage numbers: whatever score the real check returns is the score in
the video.

Honesty rules for the recording:

- If a shot uses sample mode, the sample label stays on screen and
  the voiceover says it is fictional sample data.
- Connector mode is UNTESTED until the agent has run on a real Sprite
  with the GitHub connector attached. Lines marked
  [UPDATE AFTER SPRITE PROOF] are recorded only after that proof, and
  they must describe what actually happened.
- If the voiceover is generated, disclose it in the video description.
  Never present a generated voice as the builder's own voice.

## Version 1: 30-60 seconds

Goal: one problem, one live check, one receipt, one verdict.

| Time | On screen | Voiceover |
| --- | --- | --- |
| 0-5s | Dashboard open, watchlist visible, riskiest first | "I ship several projects at once, and I kept losing track of which repository was actually safe to release." |
| 5-15s | Click the riskiest repository row, report opens | "Release Guardian checks every repository I watch: CI, issues, pull requests, commits, README, license, tests and releases." |
| 15-30s | Score ring and verdict, then scroll to deduction receipts | "It gives a deterministic score out of 100 and a verdict: SHIP, CAUTION or DO NOT SHIP. Every deducted point has a receipt with the reason and a link to the evidence." |
| 30-45s | Click an evidence link, GitHub page opens, come back | "This one lost 15 points because it has no CI runs at all. Nothing verifies its build, so the agent says CAUTION instead of guessing." (Use the real biggest receipt from the recorded check.) |
| 45-60s | Morning brief section, then end card with code link | "Every morning it writes me one brief, riskiest repository first, that I read in 30 seconds. [UPDATE AFTER SPRITE PROOF] It runs on a Fly Sprite and reads GitHub through the connector, so my credentials never enter the agent." |

End card text: "Release Guardian - built for Fly.io Hack-mas" plus
the code link. No score claim on the end card unless it is the score
shown in the recording.

## Version 2: 2-3 minutes

Goal: the full workflow, including the hard block, history, the CLI
brief and the honest failure modes.

1. The problem (0-20s)
   - On screen: watchlist with several repositories, riskiest first.
   - Voiceover: "Five repositories, five different states. One has
     failing CI, one has no CI at all, one is ready. Checking all of
     that by hand every morning is the chore I gave to an agent."

2. One live check (20-55s)
   - On screen: type a real `owner/repository`, select Live GitHub,
     run the check, let the score and signals render.
   - Voiceover: "This is a live check against the real GitHub API.
     The source label says exactly where the data came from. Sample
     mode exists for offline review, and it is always labeled
     fictional, like this." (Flash sample mode briefly so the label
     is visible, then return to the live report.)

3. Receipts and the hard block (55-95s)
   - On screen: deduction receipts, click one evidence link.
   - Voiceover: "Every deduction is a receipt: rule, points, reason,
     evidence. And some things are not arithmetic. A failing CI run
     is a hard block: the verdict is DO NOT SHIP no matter what the
     other signals say." (Show the sample risky repository for the
     hard block and say clearly that this one is sample data, or use
     a real repository with failing CI if one exists at record time.)

4. History and delta (95-120s)
   - On screen: score history chart and the delta line.
   - Voiceover: "It remembers every check, so I can see whether a
     repository is getting healthier or quietly rotting. Deltas only
     compare checks from the same source, so a sample run never
     moves a live trend."

5. Morning brief and CLI (120-150s)
   - On screen: daily brief in the dashboard, then a terminal running
     `node cli.js brief` and the dated brief file it writes.
   - Voiceover: "The same engine writes a morning brief for the
     whole watchlist. From cron it exits with an error code when
     anything is DO NOT SHIP or could not be checked, so silence
     means everything is fine, and a failure is never dressed up as
     a score."

6. Sprite and connector (150-175s) [UPDATE AFTER SPRITE PROOF]
   - On screen: the agent running on the Sprite, connector mode
     selected, a real repository checked through the connector.
   - Voiceover, rewritten after proof with the real facts: "It runs
     on a Fly Sprite. GitHub access goes through the Sprites
     connector, so the credential stays with the connector and never
     enters the agent process. This check just came through that
     connector." Only say the last sentence if the recording shows
     exactly that.

7. Close (175-180s)
   - On screen: dashboard wide shot, then end card with code link.
   - Voiceover: "Release Guardian. Deterministic scores, receipts
     for every point, and no guessing. Built for Hack-mas."

## Recording checklist

- [ ] Real browser, address bar and tab visible, real cursor and clicks
- [ ] Scores in the voiceover match the scores on screen
- [ ] Sample shots labeled and called sample in the voiceover
- [ ] [UPDATE AFTER SPRITE PROOF] segment recorded only after real
      connector proof, wording matched to what happened
- [ ] Background music low under the voice, no claim of native
      high-frame-rate capture
- [ ] Title, description and thumbnail honest, code and demo links in
      the description, generated voiceover disclosed if used
- [ ] Video public before the X post and the submission form link it
