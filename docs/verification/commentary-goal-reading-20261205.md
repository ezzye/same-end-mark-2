# Commentary goal reading on real matches, 5 December 2026

Evidence for [ADR-131](../decisions/131-commentary-goal-reading.md). Run in a Linux workspace with Node 22. Nothing ran in a browser or on a device.

## Material

- SoccerNet-Echoes transcripts, `github.com/SoccerNet/sn-echoes`, cloned 5 December 2026. Whisper v1, v2 and v3 transcripts of each half.
- SoccerNet-v2 `Labels-v2.json`, from `huggingface.co/datasets/SoccerNet/SN-Labels`.
- 366 halves had English commentary in the broadcast; 26 had no labels; 340 halves of 170 matches were kept. A half is dropped for a run when its transcript has fewer than 150 lines or mostly repeats one line.
- Tuning: 214 halves. Held out: 126 halves. The split is by a hash of the fixture name.
- No broadcast audio or video was used. None of the material is in this repository.

## Repeat it

From `apps/family-pilot`, after `npm ci`:

```sh
node scripts/goal-tension-bench.mjs fetch   ~/goal-tension-data
node scripts/goal-tension-bench.mjs current ~/goal-tension-data
node scripts/goal-tension-bench.mjs cv      ~/goal-tension-data
node scripts/goal-tension-bench.mjs test    ~/goal-tension-data
```

`fit` rewrites the weights file. Run it only to change the detector, then review `cv` and `test` again.

## Cues in use before this change

| Matches | Detector | Goals | Found | Other reports per match |
|---|---|---|---|---|
| Tuning, 170 halves | `isGoalEventCue` | 276 | 35 (13%) | 1.5 |
| Tuning | Fused goal, a crowd surge at every real goal | 276 | 17 (6%) | 0 |
| Tuning | Fused goal, crowd always loud | 276 | 25 (9%) | 0.3 |
| Held out, 97 halves | `isGoalEventCue` | 156 | 34 (22%) | 1.9 |
| Held out | Fused goal, a crowd surge at every real goal | 156 | 19 (12%) | 0 |
| Held out | Fused goal, crowd always loud | 156 | 23 (15%) | 0.4 |

The crowd rows are not sound. They give the fusion the most a perfect sound cue could add, and a constant one.

## Three-fold check on the tuning matches

Goals found at each allowance of other reports per match, fitting on two thirds of the tuning matches and reading the rest:

| Other reports per match | Provisional | Confirmed |
|---|---|---|
| 1 | 33% | 55% |
| 2 | 49% | 69% |
| 4 | 61% | 77% |
| 8 | 74% | 80% |

Thresholds were taken from this table (provisional at four, confirmed at one) before the held-out matches were run.

## Held-out matches, the shipped detector run as the app runs it

| Heard by | Stage | Goals | Found | Reports | Not at a goal | Per match | Of those, at a shot |
|---|---|---|---|---|---|---|---|
| Whisper v1 | provisional | 156 | 90 (58%) | 245 | 141 | 2.8 | 43 |
| Whisper v1 | confirmed | 156 | 101 (65%) | 151 | 43 | 0.9 | 15 |
| Whisper v2 | provisional | 162 | 102 (63%) | 256 | 142 | 2.8 | 37 |
| Whisper v2 | confirmed | 162 | 112 (69%) | 160 | 44 | 0.9 | 13 |
| Whisper v3 | provisional | 162 | 84 (52%) | 312 | 204 | 4.0 | 54 |
| Whisper v3 | confirmed | 162 | 102 (63%) | 177 | 71 | 1.4 | 19 |

A provisional report came a median 30 seconds after the moment and a confirmed one 106 seconds after. "At a shot" means a marked shot or penalty within 20 seconds before to 45 seconds after the report. No `overturned` report fired on the held-out matches.

## One real recording with sound and the app's size of recogniser

Later on 5 December the owner supplied a private recording of Spain v England (2 h 47 min, with the build-up, half-time and the programme after the match) and the elapsed times of its five goals. Only its sound was read, as 16 kHz mono. Speech was recognised with Whisper `tiny.en` in independent ten-second windows, as the app does, though with a different runtime from the app's. The recording, its sound and its words are not in this repository. Five goals are too few to fit or tune anything, and nothing was changed after seeing them.

| Detector | Whole recording, five goals | Other reports | Owner's discovery passage, 25 minutes, four goals | Other reports |
|---|---|---|---|---|
| Sound cue alone (`src/audio-excitement.ts`) | a surge at 4 | 262 | a surge at 3 | 40 |
| Spoken goal cue in use | 0 | 3 | 0 | 1 |
| Fused goal in use, with the real surges | 2 | 0 | 1 | 0 |
| New reading, provisional | 3 | 10 | 2 | 0 |
| New reading, confirmed | 2 | 3 | 2 | 0 |
| Fused goal in use or new provisional, as the app would run with the setting on | 4 | 10 | 3 | 0 |

- The two paths found different goals. The fused goal found the two with a plain scoreline call and a surge; the new reading found the two the commentators talked through at length. The penalty was found by neither with `tiny.en`. With Whisper `small.en` on the discovery passage the fused goal found the penalty as well, and all four goals were found by one path or the other, with one other confirmed report.
- **The sound cue fires about 1.6 times a minute on this broadcast.** A surge is opened by the commentator starting to speak over a quiet crowd bed as readily as by the crowd. As a corroborating signal it currently says little. The third goal had no surge of its own because an earlier surge had closed 12 seconds before it.
- A different measure was tried on this recording and not adopted: the level of the quietest tenth of each second (what is left when the voice pauses) against its median over the previous 90 seconds. A rise of 8 dB held for 6 seconds was at 4 of the 5 goals with 52 other events, against 262. It should be tested on a recording it was not chosen on before it replaces anything.

## What was tried and set aside

- A single linear weighting of the families: 35% of goals at one other report a match in the three-fold check.
- A learned vocabulary of ordinary words in place of the families: 44 to 48%, and thousands of weights.
- The first time a scoreline is spoken, as a signal of its own: no measurable gain. It is kept as one family among the others.
- Pairs of families heard together, with the single families left unpenalised: 55%. This is the fitted model.

## Limits

- Whisper large is not the app's `tiny.en`. Expect fewer goals found in the app until that is measured.
- The labels mark goals that stood. A goal ruled out is not marked, so `overturned` cannot be scored from them.
- Some of the "other" reports are replays of an earlier goal and goals shown from other matches. They were not separated.
- A detector report within the window of a goal counts once for that goal; a second report for the same goal within ninety seconds is not counted against it.
- `goal-tension-bench.mjs sound` was exercised only on generated noise, to check that it runs. The one real recording above was read by a separate script outside the repository.
