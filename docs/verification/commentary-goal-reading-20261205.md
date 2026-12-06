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

## A second recording, not seen before the run

On 6 December the owner supplied a tab recording of Chelsea v Liverpool (2 h 1 min, three goals) with its key moments by match minute. The detectors were run exactly as committed. Goal times were taken from the second the score changed in the on-screen scoreboard, which follows the ball by a few seconds. Sound and recogniser as for the first recording. Nothing from it is in this repository.

| Detector | Three goals | Other reports |
|---|---|---|
| Sound cue alone (`src/audio-excitement.ts`) | a surge at 3 | 225 |
| Crowd-bed measure chosen on the first recording (8 dB for 6 s) | an event at 3 | 35 |
| Spoken goal cue in use | 0 | 1 |
| Fused goal in use, with the real surges | 0 | 0 |
| New reading, provisional | 1 | 5 |
| New reading, confirmed | 1 | 2 |

- Three of the five other provisional reports fell in the half-time programme. Two fell in play.
- The two goals the new reading missed scored 0.70 and 0.73 against a provisional threshold of 1.5. The `tiny.en` text at both was badly garbled.
- The crowd-bed measure held on a recording it was not chosen on: every goal, with about a sixth of the other events of the cue in use. Across both recordings it was at 7 of 8 goals.
- Looked at afterwards, and therefore not a test: requiring a crowd-bed event and a provisional score of 0.5 or more gave 5 of the 8 goals across both recordings with 10 other events in match play. Either that or the shipped provisional threshold gave 6 of 8. These thresholds were read off the same eight goals.

## Other small models on the two recordings

Run on 6 December on the same sound, after both recordings had been seen. Moonshine is an English recogniser built for small devices; it was run through its ONNX package in ten-second windows, each sentence placed through its window in proportion to where it falls in the text. Other reports are counted in match play only. Eight goals in all.

| Recogniser | Speed on two processor cores | Fused goal in use | New provisional | Other provisional | Fused or provisional |
|---|---|---|---|---|---|
| Whisper `tiny.en` | about 21 times real time | 2 | 4 | 9 | 5 |
| Moonshine Tiny | about 38 times | 2 | 4 | 7 | 5 |
| Moonshine Base | about 18 times | 2 | 5 | 6 | 7 |

- Moonshine Base, at about the cost of `tiny.en`, found one more goal by the new reading with fewer other reports. With the fused goal in use it found seven of the eight. Moonshine Tiny matched `tiny.en` and was nearly twice as fast.
- YAMNet, a 4 MB sound-event model with Cheering, Crowd and Applause classes, was not useful on a broadcast mix. It scored Speech at 0.94 or more at every goal and the crowd classes at 0.06 or less. At its best low setting it was at 6 of 8 goals with 269 other events; the crowd-bed measure was at 7 of 8 with 87.
- These are eight goals in two matches. The weights were not refitted for any recogniser.

## The crowd-bed listener in the app, and recogniser speed in a browser

6 December. `src/crowd-bed.ts` was run over the sound of both recordings in the blocks the app delivers. It reported the same events as the measurement script, second for second: 56 on Spain v England and 38 on Chelsea v Liverpool, with an event at 7 of the 8 goals. It read 2 h 47 min of sound in 1.3 seconds.

Given to the fused goal in use as its crowd signal in place of the level listener, it found no more goals: two of eight either way, and a different two. The level listener fires so often that it is nearly always true, so the words decide. The crowd-bed measure is the tighter signal, but nothing here yet turns that into goals found. That is why the setting is off.

`experiments/stt-browser-speed/index.html`, opened from the file in headless Chrome 158 on two processor cores in a Linux workspace, 12 ten-second pieces of commentary, WebAssembly:

| Recogniser | Typical piece | Slowest piece | Times faster than live |
|---|---|---|---|
| Moonshine Base | 1.76 s | 2.05 s | 5.9 |
| Moonshine Tiny | 0.96 s | 1.07 s | 10.7 |
| Whisper `tiny.en` | 2.21 s | 2.39 s | 5.0 |

This is the recogniser alone in an idle tab, through a different runtime from the app's own. It has not been run on the owner's Mac or beside a live capture.

## The scoreboard reader on the two recordings

6 December. `src/screen-reading.ts` with its pinned recogniser was run in headless Chrome over saved frames of both recordings: one every 30 seconds, and one every 2 seconds from 40 seconds before each goal to a minute after. The recordings are 1280 pixels wide. The reader was not changed.

| Recording | Scoreboard | Frames | Frames with a score | Wrong scores in match play | Score changes read |
|---|---|---|---|---|---|
| Spain v England | top left, `ESP 0-1 ENG`, clock before | 602 | 257 | 0 of 495 | 5 of 5, first read 4 to 10 seconds after the marked goal |
| Chelsea v Liverpool | bottom left, `CHE 1 0 LIV` in two boxes, clock after | 386 | 0 | 0 | 0 of 3 |

On Chelsea v Liverpool the reader found the ribbon in every frame looked at and then withheld it, for three reasons seen on single frames:

- The totals have no punctuation between them, and `parseScoreStrip` requires a dash. That rule is deliberate.
- After the ribbon is cleaned to black and white the small lettering was misread (`LIV` as `LW`, `0` as `O`), in one case at a confidence the reader accepts. The uncleaned ribbon read correctly at a confidence it does not accept.
- The clock beside the ribbon was not taken as a clock: its thin digits fall outside the gap the search allows, and when the search was widened the colon was not read.

A trial that accepted an unpunctuated ribbon only beside a programme clock still read nothing, for the second and third reasons, and was not kept. The reader looks in the top and bottom 28% of the picture, across the full width; a scoreboard half-way up a side is outside it. In the app the reader runs only when the host ticks "Read the scoreboard or round number on this device". The live capture may be larger than these recordings, which would help small lettering; that was not measured.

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
