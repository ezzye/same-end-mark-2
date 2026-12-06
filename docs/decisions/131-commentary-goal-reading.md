# ADR-131 · A goal is heard in the shape of the commentary, measured on real matches

5 December 2026. The owner described how he knows a goal has been scored from commentary alone. The words place the ball. Tension builds as it nears the goal and is released when it goes in. There can be a wait for a ruling, which builds and releases it again. Then play restarts, from a free kick if there was no goal and from the centre circle if there was. He asked for this to be planned, implemented and tested on real commentary with real results, and iterated. The test material is for testing only and is never published.

## What was measured first

`apps/family-pilot/scripts/goal-tension-bench.mjs` joins two public research sets: Whisper transcripts of broadcast commentary (SoccerNet-Echoes) and hand-marked times of every goal, shot and kick-off (SoccerNet-v2). Only halves whose commentary was English in the broadcast are used: 340 halves of 170 matches. A third of the matches, chosen by a hash of the fixture name, are held out and were not read while the detector was written or fitted. Neither set is kept in this repository.

A report counts for a goal from twenty seconds before it to a minute after. On the held-out matches, as Whisper v1 heard them (97 usable halves, 156 goals):

| Detector | Goals found | Other reports per match | Of its reports, at a goal |
|---|---|---|---|
| Spoken goal cue in use (`isGoalEventCue`) | 22% | 1.9 | 30% |
| Fused goal in use, given a crowd surge at every real goal and nowhere else | 12% | 0 | 100% |
| New reading, provisional (about 30 seconds after the moment) | 58% | 2.8 | 42% |
| New reading, confirmed (about 106 seconds after) | 65% | 0.9 | 72% |

The cues in use were written against generated commentary such as "Goal for Green United". Real commentators rarely announce a goal that way. They say "and turned in", "he's off the mark for the season", "one back", "2-0!", and then spend a minute on the finish, the scoreline and the defending. No single phrase carries it. The evidence is spread over the minute and a half.

## Decision

1. **A reading of the transcript, in the owner's shape.** `apps/family-pilot/football-goal-tension.mjs` scores every two seconds of the programme on what was said in four windows around it: the twenty seconds before (build-up, and the commentator going quiet), the call, the next half minute, and the half minute after that. It counts nineteen families of wording (scoring verbs, the net, the finish, the lead, a scoreline, a tally, praise, the keeper beaten, defending at fault, a miss, a ruling, a restart and others) and the first time each scoreline is spoken. It holds no names and no teams.
2. **Four reports.** `provisional`: the words at the moment sound like a goal. `confirmed`: the talk that followed sounds like a goal was scored; it names the provisional call it settles. `overturned`: a provisional call followed by a ruling against it. `unconfirmed`: a provisional call the following talk did not bear out, which is often a chance or a save. None of them is a score.
3. **Weights are data, fitted on the tuning matches.** `football-goal-tension-weights.mjs` is written by `goal-tension-bench.mjs fit`. The fit is a sparse logistic model over the families and pairs of families heard together, on the tuning matches as three Whisper models heard them. Thresholds allow about four other provisional reports a match and about one confirmed, chosen by a three-fold check by match before the held-out matches were run.
4. **In the app it can only ask for footage, and it is switched off.** `createProgrammeEventFusion` takes `goalTension`. When that answers true a provisional report asks for a clip through the existing `onScoringHighlight`, which selects footage and does not tell the room a goal was scored. Replays, advertising and a ruling near the moment are excluded as they are for the other cues. `highlights.goalTension` in `streaming-config.json` is `false`. A goal still reaches the feed only through the corroborated paths of ADR-072 and ADR-130.

5. **The crowd, heard underneath the commentary (6 December).** `apps/family-pilot/src/crowd-bed.ts` takes the quietest tenth of each second as the crowd bed and reports when it stands 8 dB above its median for the previous 90 seconds for 6 seconds or more. With `highlights.crowdBed` true it replaces the level listener of ADR-072 as the sound that corroborates a spoken goal in football. It is `false`. The level listener keeps its other work either way.
6. **A page to measure recognisers in the browser.** `experiments/stt-browser-speed/index.html` times Moonshine Base, Moonshine Tiny and Whisper `tiny.en` on ten-second pieces of a chosen sound file, in the browser it is opened in. It is an experiment, loads its library and models from public hosts, and is not part of the app.

The Editor does not yet use `confirmed` or `overturned`. Marking a post "Updated" from them is the next step and needs its own review of delivered content.

## Why it is switched off

- **The app's recogniser has not been measured.** The transcripts are from large Whisper models. The app runs `tiny.en` on the sharer's laptop, which hears worse. The fitted weights were also run on Whisper v2 and v3 transcripts of the held-out matches: confirmed found 69% and 63% of goals, with 0.9 and 1.4 other reports a match.
- **The sound has not been measured.** No broadcast audio was available to this work. The sound cue of ADR-072 (`src/audio-excitement.ts`) is still untested on real matches. `goal-tension-bench.mjs sound` runs it over the SoccerNet broadcast videos and reports it alone and with the words. Those videos are released by their owners under a signed agreement.
- **Rulings are rare in the data.** `overturned` fired three times or fewer in the tuning matches. Its behaviour is proved on written passages only.
- **The data's terms.** Both sets are published for research and education. The weights are fitted to them. Before the reading is switched on in anything commercial, ask the sets' owners or refit on recordings the project may use.

## One real recording, later the same day

The owner supplied a private recording of Spain v England with five marked goals. With a `tiny.en` recogniser in ten-second windows the spoken cue in use found none, the fused goal in use found two, and the new provisional reading found three, with ten other reports in 2 h 47 min that included the studio programmes. Together the two paths found four. The sound cue opened 267 surges, about 1.6 a minute. The [evidence page](../verification/commentary-goal-reading-20261205.md) has the table. This is one match: it does not settle the reasons above, and nothing was tuned on it.

## The score watch, 6 December

The host is not always there to press a button, and on the second recording the scoreboard reader read nothing: its ribbon has no dash between the totals, and the reader's checks for showing a score (a dash, a clock in a box beside it, four clocked samples in a row) are stricter than a clip needs.

Decision: a second, looser use of the same located ribbon, for footage only.

- `src/score-strip.ts` also reads a ribbon whose totals are separated by space alone. Such a reading never reaches the display or the score-change cue unless a boxed programme clock sits beside it.
- `readScreenReadingFrame` returns what every located ribbon read (`ribbons`), whether or not the frame passed the display checks. The left and right of the picture between the bands are searched too, and read when the bands give nothing.
- `src/score-watch.ts` settles a score by vote across samples and reports a rise of one. The app turns that into `moments.observeScoringCall`, the same footage-only path as a spoken call: no score is posted, no goal is reported, and the existing reader's checks are unchanged.
- `highlights.scoreWatch` is on unless the config says false. It runs only with the football profile and with "Read the scoreboard or round number on this device" ticked, which is the default.

It is on by default, unlike the commentary reading, because on both recordings it reported every change and nothing else (8 of 8, none false, none withdrawn), and a wrong report costs one unneeded clip.

During football score tracking the host retains up to 90 seconds of media under the existing 6 MiB and fragment limits. A late change can request footage up to 68 seconds after the estimated goal, provided the cue is still coverable. The sample interval includes the time taken to read the previous picture. A slow reader always gives the encoder time before its next scheduled read. The host sees whether the watch has recently established a score on the current capture.

## Checks

- `checks/football-goal-tension.test.mjs`, on passages written for the check: the families; spoken scorelines; ordinary play reports nothing; a goal is called within about half a minute and confirmed; a save is not confirmed; a goal ruled out is overturned; two goals are two calls; the live reading equals scoring the finished transcript; late, repeated and malformed lines; memory over a long programme; in the fusion it asks for one clip only when switched on and never reports a goal; the setting is off unless the config says true.
- `checks/crowd-bed.test.mjs`, on generated sound: steady commentary is not an event; a roar under the commentary is one event; a commentator who gets louder over the same crowd is not, though the level listener reports it; a short roar is not; nothing before a minute and a half; a crowd that stays up is reported once; times follow the programme clock and a break starts again; bad input; the setting is off unless the config says true.
- `checks/highlights.test.mjs`: the settings now carry `goalTension: false` and `crowdBed: false`.
- TypeScript and the build pass. The Node suite in a Linux workspace: 5,908 tests. The failures are in files that fail the same way on unchanged `main` there (the pinned transcription model is absent, and load-dependent timeouts): run alone, four fail with and without this change.

- `checks/score-watch.test.mjs`, on invented fixtures: a rise of one is reported once with the samples either side; unread samples and a stray misreading; each goal of a match; one or two readings are not enough; a jump of two, a lower score and another fixture; a later replay; a change never seen again is withdrawn; labels by vote; two ribbons that disagree; old readings, bad input and a failing listener; the unpunctuated ribbon; the setting; where the clip is placed. `checks/score-change-detector.test.mjs` now expects the `ribbons` field on a frame that shows nothing.
- With the score watch: TypeScript and the build pass; the Node suite in the Linux workspace ran 5,876 tests, 5,858 passing. None of the failures is in a scoreboard file; the four that fail when run alone fail the same way without this change, and the rest are sixty-second timeouts under load.

## Not verified

The score watch has not run in the app against a live capture, and no clip has been cut by it. The side search has not seen a real scoreboard at a side. Nothing else here ran in a browser, on the Mac or on a phone. No provider call was made. No clip was cut by the new path outside the fusion check. Mac release qualification (AGENTS.md) has not been run. [Evidence and how to repeat it](../verification/commentary-goal-reading-20261205.md).
