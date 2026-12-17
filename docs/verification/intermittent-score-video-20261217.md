# Testing a shot behind a changing score

17 December 2026 · [ADR-148](../decisions/148-keeping-the-play-when-the-scoreboard-flickers.md). Reference source `71b82d91d85ee8d9ca6ebfac435be55a9c0ce516`.

## The symptom on two computers

The follower joined a background host and watched the first goal before the broadcast score changed. Neither computer showed a new video of it by the end of the half. A later chance post showed the finish in a half-time replay, too late and with too little build-up. The host also showed a warning about saving post details. That message did not identify the cause. The score counter on that version described readable pictures and did not count the separate votes used to request footage.

## Repeatable local failures

From `apps/family-pilot`, run `node --test checks/score-watch.test.mjs checks/longer-moments.test.mjs checks/football-picture.test.mjs checks/score-panel-votes.test.mjs checks/social-feed-disk.test.mjs`.

* Show 0–0 three times. Alternate 1–0, 0–0, 1–0, 0–0, 1–0. The previous implementation handed off a change with zero time between its bounding frames. Require a single request, two distinct observations in order and a single publication.
* Put a shot at 80 seconds. Start the alternating votes 3, 12 or 25 seconds later. A first attempted correction selected 88–126 seconds in the last case, missing the shot. Require at least four seconds before the shot and three after. Check the picture cue separately with a cut away from the pitch. These checks use synthetic fragments and a simulated exporter.
* Add an early misread before a pair of advancing clocks skips ahead by several minutes. The new baseline should settle without a goal post. Missing or frozen clocks cannot establish a seek. A suggested goal can still be wrong.
* Fill four separate rooms with 64 independently signed posts each. The reference refused a new insertion even after one post expired. The revision permits the insertion at expiry, keeps all live entries and refuses another insertion while all 256 places are in use.

## Independent checks on the digits

After building, run `node checks/score-panels-browser.mjs` with the usual test Chrome. On the test Mac, digit pairs centred and offset 19 pixels either way in a 400-pixel panel passed 300 of 300 checks. None of 5,400 substitutions passed. Across the seven generated scoreboards the watch reported all 21 one-goal changes with no wrong numeric votes.

A separate local comparison used 12 generated panels with five JPEG samples of each of four successive scores. Variations included font, background, fractional position, image quality and dimensions from 640 × 360 to 1920 × 1080. The reference had 215 usable numeric votes and 32 changes. Widening a failed digit cell yielded 235 votes and 36 changes. Neither run produced an incorrect numeric vote. The stricter reading used for display was unchanged at 32 of 240 images. This measures those generated boards only.

## Export when the picture starts between sound samples

The follower watched the last goal live. The host reported uneven picture timing and that its second copy also failed. There was no saved play in either feed. The precise packet histories are unknown.

A separate local comparison used 950 H.264 and 1,636 AAC packets from an earlier controlled recording. Use starting offsets of 0, 4,058 or 4,096 seconds, then start the 25 fps picture 0, 5, 19.999, 20, 20.001 or 35 milliseconds after audio. Truncate video capture timestamps to integer microseconds. For each combination keep all input frames or omit frame 399, 678 or 699 before muxing. Check the resulting window with the normal exporter.

The former timing passed 48 of 72 cases. Eight failed for a gap or overlap and 16 for the last boundary. Six failures involved no omitted frame. The finer recording clock passed 72 of 72. This is an isolated comparison on the same source. It does not establish why the second copy failed on the original machine.

Run `node --test checks/clip-frame-timing.test.mjs checks/clip-window-source.test.mjs checks/dual-picture-publisher.test.mjs`. The new fragmented MP4 test failed before the change at the half-frame offset. Check all three origins, the separate publisher settings and continued rejection of a shifted timeline. The media validation limits are unchanged.

## When the caption invents an equaliser

A physical viewer saw a shot tipped over for a corner while the score was 2–0. A post called it an equaliser. The complete original inputs to the writer were unavailable. In a local reconstruction, an unsupported claim survived a save and an unresolved flag. The short caption checker also accepted a paraphrase implying a level score. Treat the text and the recording separately.

Run `node --test checks/editor-desk.test.mjs checks/goal-event-cue.test.mjs checks/highlights.test.mjs checks/clip-caption.test.mjs`. Check the full citation, identity, revision, current passage, disputed score and repeated claim. A rebound question previously counted as a new moment when the punctuation was stripped. A question followed by a distinct affirmative call still permits the new call.

In isolated Chrome rooms a scripted writer supplied five cases. The host and follower showed the same result in each.

| Commentary supplied | Result in the two feeds |
| --- | --- |
| A shot turned over, then a corner | The rewrite described the save |
| A save followed by a confirmed rebound | The visitors drew level |
| Unresolved offside, then another call 0.9 seconds later | No equaliser appeared |
| A cited ruling that the goal stands after that flag | The equaliser appeared |
| A separate new attack after 80.9 seconds | The new equaliser appeared |

The separate stream Editor read the posts and sampled the follower screens. The results preserved the order of the play. The restriction on the wording of a ruling can omit a valid reversal. These scripted checks do not test speech recognition or the accuracy of a live writing service. No listening or viewing of match footage was needed to assess these five text cases.

## Candidate and scope

The TypeScript check, production build, 6,500 automated tests and generated scoreboard checks passed on the test Mac. Candidate SHA-256 `694ca0d5dd7e9f0da0840219bd0ecafaa56182057d8d7b795c59c4b0688d6fc6`. The scripted text cases ran on this browser bundle from 03:51:55 to 03:52:10 UTC on 17 December. This is a browser release. The client checks evidence before binding a caption. No hosted writing or transcription service was deployed or evaluated.

Two separate runs use two Chrome browsers per run on one Mac, a local coordinator and private rooms, with hosted services and transcript input off. The follower is connected to a hidden host. A third, unrelated profile checks visibility. The local fixture is a 162-second football excerpt, SHA-256 `fc9bace1cd429c1a3b0945fbaf1b1dabda1807f404aa8bcd6b3fca4ee47d1aa8`. Play it three times with a generated score in the picture changing 3, 12 and 25 seconds after the same finish. The score and clock are test inputs. This is one repeated goal, not three different attacks.

The ordinary run uses the candidate bytes throughout. In the other, the host harness drops a recognition request and shifts the timing in the recording fragment over each shot. The instrumented host SHA-256 is `5c81df510718244e841fad541380c81932f16102baa28d66d5c0a7bbaba1aac2`. The follower runs unchanged code. No match media, private keys or room references are part of the change.

| Hidden host | UTC range | Admission | Finish positions with 3, 12 and 25 seconds of delay | Live frames | Live drops | Replay drops |
| --- | --- | --- | --- | --- | --- | --- |
| Ordinary | 03:53:21–04:04:06 | 4117 ms | 31.72 s, 23.80 s, 13.96 s | 11,271 | 0 | 1 |
| Forced picture faults | 03:53:24–04:04:08 | 4129 ms | 29.72 s, 23.80 s, 7.92 s | 11,270 | 0 | 0 |

The follower used a shortcut to reach a signed post, played the saved video and opened it again. Each run delivered three videos and both hosts stayed hidden. The comparison located the finish by matching frames at the source shot and at one-second intervals up to three seconds on each side. For the 25-second delay, the normal clip ended before the new score. The recovered clip showed the play with the original score still on screen.

## Independent review

* Reading. The stream Editor checked the five scripted results again on the final app, including the order of the flag, ruling and fresh attack. A possible goal and a scoreboard observation make different claims. Both leave room to check the actual football. Routine informative copy was clear. These trials cannot establish the quality of unscripted writing.
* Watching. The Editor checked the third saved post on the follower, selected frames and contact sheets at the finish in both runs. The approach, penalty area and celebration were visible. The warning about an incomplete clip was appropriate. Repeating one move makes comparisons useful but can suggest several events if viewed out of context. No full-match pacing or entertainment judgment follows.
* Listening. The Editor's playback interface did not present the sample, so that reviewer could not assess sound. A separate listener checked five seconds around each of the six saved finishes. The whistle, the call of the player's name and the crowd were audible together. This sample does not establish continuous audio quality or physical speaker output.
* Usability. An independent critic checked the phone and laptop layouts, shortcuts, replay and return controls. The 390-pixel view can put Chat over part of a secondary details link. The central video, seek and return controls remained available. The host's possible-goal and recorder counts were reviewed in source. Touch, assistive technology and a physical phone were not tested here.

These are bounded local checks on one fixture. The result of a fresh two-computer trial with a continuous match is a separate qualification.

## Re-check with two calls in one request

Review of the first candidate found that a flag and its reversal could reach the writer together. The live desk refused the entire request before checking for a later decision. A short ruling without a separate shot description could also disappear when the room showed only key moments.

At 04:14:16–04:14:46 UTC, two local Chrome browsers compared the first candidate with revised bundle `71eaa010540b0adabe64af12aba9ec3b8ccabf0d241f1cf7552c60c0e1b2fea8`. The first signed entry lasted 8.1 seconds. The second began at 9 seconds. Both references were fresh in a single request. The earlier bundle omitted the result in both the short and extended versions of the decision. The revised bundle showed one confirmed equaliser to both readers in each case. Neither an unresolved flag nor a citation that left out the ruling was accepted. The five separate-request scenarios also passed again.

The controller test now checks the same timing, a conditional ruling and a further offside call. A ruling must follow the earlier flag. A simultaneous or newer dispute in the live batch still blocks the result. This makes the report eligible without creating a second automatic recording from the decision alone.

The independent Editor re-read the displayed results and sampled the follower screens. No false publication was seen in these cases. A true ruling omitted by the writer from the cited evidence can still be withheld. This review concerns the text. The watch and listen observations above apply to the earlier candidate.
