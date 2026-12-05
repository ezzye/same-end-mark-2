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
- The sound cue was exercised only on generated noise, to check that `goal-tension-bench.mjs sound` runs. That is not evidence about sound.
