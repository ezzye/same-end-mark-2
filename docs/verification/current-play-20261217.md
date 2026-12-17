# Keeping the headline with the play

17 December 2026 · [ADR-149](../decisions/149-reporting-the-current-play.md)

## Failure and scope

In a two-computer trial, all three automatically saved goal videos showed the finish before the score changed. The follower replayed each after the test share stopped, while the peers remained connected. One separate video showed a shot and a save, yet the headline on both computers referred to a goal from about fifteen match minutes earlier. This is a serious error for someone browsing highlights. There was no additional scoreboard suggestion at the save. The original service input and the exact cause are unknown.

The comparison below uses invented names, scripted commentary and a scripted writer. It tests which claims the host sends and which reach the reader. It does not measure the likelihood of that mistake in an actual provider response.

## Two local Chrome readers

The published reference was source `8d731c060db27d87a8dc8d66c0ea9824800a12a5`, application SHA-256 `71eaa010540b0adabe64af12aba9ec3b8ccabf0d241f1cf7552c60c0e1b2fea8`. The revised build on that base was `d3271d618c93d5feb7b19775c2fb259cbec1124c5585ec218e4b9f532d68e677`. Chrome 156.0.8078.4 loaded each pinned application in a 1280-pixel host and a 390-pixel follower context on one Mac. Each case started an isolated room on loopback. Both verified the bundle digest. No public listing or remote writing service was used.

For each signed 8.1-second sample the writer first offered the headline “Ward goal doubles the lead”. On a revision request it could describe the save, or repeat its original claim. The run saved the displayed card text and a screenshot of both readers for every case. The times below are UTC.

| Signed sample | Published build, 06:07:46–06:08:08 | Revision, 06:10:06–06:10:29 |
| --- | --- | --- |
| Earlier first-half goal, then the visiting keeper turns the ball over the bar | Old goal presented as current | Both readers saw “Keeper tips the ball over” and a corner after one retry |
| Visitors shoot and the goalkeeper saves for a corner | Invented goal | Same correction on both readers |
| Ward scores on the rebound and doubles the lead | Goal published | Goal retained on both readers with one request |
| A volley is saved, writer insists on the goal | Invented goal | Two requests, no unsupported card on either reader |

## Regression checks

From `apps/family-pilot`, run `npm run check`, `npm run build` and `node --test checks/editor-desk.test.mjs checks/async-reports.test.mjs checks/clip-caption.test.mjs checks/highlights.test.mjs`. Include a whole signed sentence that the writer quotes only in part. Try the save and goal in both orders, within one sample and across entries. Check a stale revision, an unresolved flag, a cited later decision, a historical summary and an urgent retry that switches to a simpler goal claim.

An intermediate revision still accepted a past finish followed by a save in the same sample. The added order check rejects this case and accepts a cited rebound after the save. All 512 tests in the wider focused run passed, including the speech, football, moment, commentary, report and caption suites. The cut selector also returned the same results as the reference on 432 simulated timelines. These cover 336 scoreboard cases and 96 speech and crowd cases. Agreement includes previous misses. Those timelines do not encode or play media.

## Independent editorial and usability review

* Reading. The Editor rejected an earlier fixture that assigned the corner to the visitors and the lead to the hosts without evidence. The scripted replies now leave out the side. The repeated comparison includes play in opposite directions. The Editor confirmed that both revised save cards describe the current action, that the clear rebound survives, and that a repeated mistake stays out of the feed. The short sentences explain the outcome and restart. They add useful detail for someone following a match. This exercise makes no claim about audience enjoyment or automatic team identification.
* Layout. The independent critic found the displayed titles and text legible at both widths. The source control and host editing controls remained available. The withheld case showed no card. These screenshots do not test touch or screen reader announcements.
* Watching and listening. The text comparison contained no video or sound. The reviewers assessed reading and stills only. A new provider run, full-match editorial accuracy and a listener's assessment remain open.
