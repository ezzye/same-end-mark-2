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

A trial that accepted an unpunctuated ribbon only beside a programme clock still read nothing, for the second and third reasons, and was not kept. The reader looks in the top and bottom 28% of the picture, across the full width; a scoreboard half-way up a side is outside it. In the app the reader runs unless the host unticks "Read the scoreboard or round number on this device"; the box is ticked when the page opens. (An earlier version of this note said the host had to tick it. That was wrong.) The live capture may be larger than these recordings, which would help small lettering; that was not measured.

## The score watch on the two recordings

6 December. Three changes, then the same frames again. This time the whole loop ran (`createScreenReading` with its own timing, on a simulated clock, taking the first saved frame at or after each time it asked to look), with `src/score-watch.ts` attached as the app attaches it. Frames: one every 30 seconds, and one every 10 seconds from a minute before each goal to a minute and a half after.

1. A ribbon with nothing between its totals (`CHE 1 0 LIV`) is read: letters, one digit, one digit, letters, with a letter O between the names taken as a zero. It is accepted when the uncleaned ribbon reads the same, and only passed to the score watch; the reader's own display still needs a programme clock in a box beside it. `parseScoreStrip` still requires a dash.
2. The score watch takes what the located ribbon reads at each sample and settles a score by vote: three of the last five readings, within ninety seconds. Team labels are the pair most samples read, and a near miss (`LI` for `LIV`) counts for the fixture. It reports a rise of exactly one, once, never a score at or below the most it has settled. While a new score has votes but not enough, the reader looks again within three seconds.
3. The left and right 30% of the picture between the two bands are searched for a ribbon in three overlapping tiles each. They are read only when neither band gave a score.

| Recording | Samples | Samples with a ribbon read | Changes the old strict chain cued | Changes the score watch reported | False or withdrawn |
|---|---|---|---|---|---|
| Chelsea v Liverpool | 277 | 218 | 0 of 3 | 3 of 3 | 0 |
| Spain v England | 449 | 203 | 1 of 5 | 5 of 5 | 0 |

Seconds into each recording:

| Goal | Last sample of old score | First of new | Settled | Clip asked for |
|---|---|---|---|---|
| Chelsea 1-0, board changed about 1179 | 1170 | 1190 | 1197 | 1160 to 1184 |
| Chelsea 2-0, about 6329 | 6320 | 6340 | 6347 | 6310 to 6334 |
| Chelsea 3-0, about 6659 | 6660 | 6670 | 6680 | 6650 to 6674 |
| England 0-1, ball in at 4912 | 4910 | 4918 | 4930 | 4900 to 4924 |
| England 0-2, 6353 | 6360 | 6363 | 6369 | 6350 to 6369 |
| England 0-3, 6626 | 6634 | 6650 | 6658 | 6624 to 6648 |
| Spain 1-3, 7113 | 7113 | 7117 | 7123 | 7103 to 7123 |
| Spain 2-3, 7671 | 7657 | 7730 | 7750 | none: settled 90 seconds after the goal |

On Spain v England, where the ball-in times are known, the ball went in from 8 seconds before the last sample of the old score to 14 after it. The clip is therefore placed on that sample (`scoreWatchCall`: two seconds after it, ten before to fourteen after), not on the first sample of the new score, which came 4 to 59 seconds after the goal. Seven of the eight goals would be asked for inside the 38 seconds the clip path allows. For the last, replays hid the board for 73 seconds; the watch reported the change but too late for a clip. For Chelsea v Liverpool only the time the board changed is known, not the ball-in time.

The side search was tried only on made-up frames: the Chelsea v Liverpool ribbon cut out and pasted at six places down the left and right of one frame. It was read at four (three on the right, one on the left). At the other two the pasted ribbon touched a white pitch line or a light stand and was not separated from it. The unaltered frame and a frame with no ribbon gave the same result as before. No recording with a scoreboard half-way up a side was available.

Nothing was posted or clipped in these runs: they show what the watch would ask for, not a clip made.

## Correction, 6 December evening: the score watch missed goals in live use

The owner ran the release on a live match. At 1-1 neither goal had been clipped.

The whole-loop runs above were wrong in one respect that mattered. The simulated clock did not move while a frame was read, and the loop was never told that speech was healthy. In the app a read takes time, and healthy speech rests the samples for 12 or 20 seconds (`relaxedPolling`). Hosted transcription was switched on by default in the same release, so the rest applied for the whole match. The clip path refuses a call older than 38 seconds.

Run again around each of the eight goals with a read taking 1.5 seconds of simulated time and the rest applied, as released:

| | Changes reported | Clip asked for in time, with the goal in it |
|---|---|---|
| As released | 8 of 8 | 2 of 8 |
| Samples not rested while the watch runs | 8 of 8 | 7 of 8 |
| The same, and the reach extended while Editor context is kept | 8 of 8 | 8 of 8 |
| The same, with reads taking 3 seconds | 8 of 8 | 5 of 8 with the ordinary minute; 7 of 8 with Editor context |

"Seven of the eight goals would be asked for inside the 38 seconds" above should read two of eight for the release as it shipped.

Two changes:

- `createScreenReading` takes `ribbonWatch`. While the score watch follows the ribbon, healthy speech no longer rests the samples.
- `observeGoalCut` accepts a call as old as the footage held allows: 38 seconds with the ordinary minute, 68 while the longer footage is kept for the Editor.

Not known: whether this is the whole reason for the live miss. The broadcast's scoreboard has not been seen. A dark scoreboard, or one the ribbon finder does not locate, would also give no clip, and nothing in the app says so to the host. The substitution clips came from another path and were not looked into here.

### PR review on 6 December

The original PR's 90-second test forced the Editor retention flag on. In the released app that flag required a non-football programme. The reviewed change enables the longer buffer directly for the football score watch, checks retained fragments before accepting a late call, and counts the time spent on OCR towards the next poll. The clip size and local memory limits still apply. A production-duration regression test follows a late call through clip publication and checks the interval in the result.

The archived Spain–England commentary also contained a reference to time elapsed since a red card, immediately before a substitution. The former speech rules treated the reference as a new sending-off. The revised rules distinguish earlier decisions, departing players' scoring records and time remaining from new action in the same transcript. A football substitution alone is excluded from the hosted selection prompt. The cause of the two goals missed on the host's separate live broadcast has not been established.

With the scoreboard, cached hosted commentary and crowd evidence offered together, the standard three-clip budget also excluded an independently voted score advance in each match. The continuous full-recording replay used the production polling, clip selection and publication budgets with simulated 2-second encoded fragments. A goal counted only if a goal-cued clip contained the reference ball-in timestamp. On the same two recordings #569 covered 6 of 8 with 1.5-second scoreboard reads and 5 of 8 with 3-second reads. With bounded admission for voted goals the reviewed code covered 8 of 8 at both speeds. Actual live behaviour depends on scoreboard readability, capture, device load and available retained media.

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
