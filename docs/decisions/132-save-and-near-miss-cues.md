# ADR-132: Saves and near misses are clipped from the commentary, with the rules MOTD developed

6 December 2026. Status: on branch `goal-tension-reading`, not merged.

## What was measured first

MOTD (github.com/ezzye/MOTD) is the owner's separate test bed: it scans a saved recording after the match and labels clips Goal, Save or Near miss. Its v0.5.0 was compared with the Mark 2 release and with this branch on the two development recordings, against MOTD's own reference lists (8 goals, 14 saves, 3 near misses) and with MOTD's rule: the action is inside the clip and within 12 seconds of a prediction of the same type.

| | Goals | Saves and near misses | Needs |
|---|---|---|---|
| Mark 2 release | 3 of 8 | 0 of 17 | nothing; live |
| This branch before this decision | 8 of 8 | 0 of 17 | nothing; live |
| MOTD v0.5.0 | 8 of 8 | 17 of 17 | offline captions from a large Whisper, a drawn score box, a chosen replay graphic |

The release's chance cue (`football-chance-outcome.mjs`) matched none of the 17 on the lines the app's recogniser produced. MOTD's rules, on the same lines:

| Lines from | Release chance cue | MOTD's rules |
|---|---|---|
| Whisper `tiny.en`, the app's recogniser | 0 of 17, 7 passages asked for | 4 of 17, 14 passages |
| Moonshine Base | 2 of 17, 7 passages | 10 of 17, 20 passages |
| Whisper large-v3-turbo, offline (MOTD's captions) | 2 of 17 | 15 of 17 from the words; 17 of 17 with MOTD's picture check |

The recogniser is the limit. The same rules find four times as much on a large recogniser's words as on the app's.

## Decision

- `apps/family-pilot/football-chance-commentary.mjs` carries MOTD's `commentaryChance` (its `src/chances.js`), with two phrasings added in both places because smaller recognisers produce them: "save by" after a shot, and "straight forward for".
- `momentSpeechHint` on the football page returns `chance` for a line it reads as a save or a near miss, taking the line before it when the two ran together. That asks for a clip, as the existing chance cue does.
- Nothing else changes. `isFootballMomentCue` and `isFootballChanceCue` are untouched, so what the Editor may post, and what it is asked about, is as before. A save heard this way is footage, not a report.

## Not taken from MOTD

- Its ranked review queue, double saves, rebound saves and replay pairing work on a finished recording. Mark 2 clips as the match is played.
- Its picture check for keeper saves was tuned on one broadcast's kit and ball colours.

## Checks

`checks/football-chance-commentary.test.mjs`, on invented lines: the common ways a save is called; near misses; talk that is not live play; a shot and its stop across two lines; the hint only on the football page and only with the line's timing; the Editor's evidence rule unchanged; the trigger and its time.

## Not verified

No clip has been cut by this cue in the app. The 4 of 17 is a count of lines that would ask for a clip, taken from transcripts made outside the app with the same model and window. Both recordings were used to develop MOTD's rules, so this is not a test on an unseen match. Mac release qualification has not been run.
