# Saving the shot when a recording fails

17 December 2026. [ADR-147](../decisions/147-another-recording-of-the-play.md) describes the choice of footage. The reference release is `bc8bb4cfbf1be2f5628a077cf2130428bbefaed0`. The first playback review used application SHA-256 `80ff59d3cb622bf2049f72fd9990d993ba3d1c7906dbbb5ed23bc1409ecd4b64`. All times are UTC.

## Separate the recording clock from the fault

Two physical laptops on the reference release tested a long football replay. A follower entered while the host tab was hidden and watched the match. The first two goal posts included the shot before the changed score. The third goal had no playable post. A shorter showing produced a video of that goal that the follower played after sharing stopped. This does not identify the reason the earlier export failed.

Moving three valid recordings to twelve positions each, including late in a match, gave 36 successful exports. Next, use the second passage from the [delayed score test](match-action-and-follower-entry-20261216.md). Give each controller a successful recording followed by a scoring call on the same passage starting at 4,070 seconds. Alter a single fragment timestamp by 50 ms in each fault case. For the second input use an intact copy with a different origin. These are controlled faults.

| Recording case | Reference with sound | Reference silent | Replacement with sound |
| --- | --- | --- | --- |
| Unchanged | 1/1 | 0 | 1/1 |
| Sound in fragments 4, 5, 6, 18 or 19 | 5/5 | 0 | 5/5 |
| Sound in fragment 12 or 13 | 0/2 | 2 | 2/2 |
| Picture in fragment 4, 5 or 19 | 3/3 | 0 | 3/3 |
| Picture in fragment 13 across the shot | 0/1 | 0 | 1/1 |
| Total | 9/12 | 2 | 12/12 |

Three of the twelve revised cuts used the second input. The others kept the normal recording. The longest recovery in these cases took two attempts. As additional controls, break picture timing through the shot on both inputs, then break the sound on the first input and picture on the second. Both versions withheld the first control and shared only the intact picture in the second with a no-sound label.

All 25 resulting videos decoded through the end. Locate the known shot at 25 frames per second. Compare seven greyscale samples spaced one second apart with the source. Require a median correlation over 0.96, with the centre and at least five samples at or above 0.92. All passed. The minimum recorded lead was 11.72 seconds and the minimum remaining duration was 8.30 seconds.

## Reproduction without match footage

In `apps/family-pilot`, run `node --test checks/live-goal-window.test.mjs checks/longer-moments.test.mjs checks/clip-window-source.test.mjs checks/dual-picture-publisher.test.mjs checks/edge-stream-room.test.mjs checks/archive-peer-engine.test.mjs checks/editor-desk.test.mjs checks/replay-layout.test.mjs`. These include a simulated 68-minute clock, independent encoders, cache expiry, missing packets, replacement of the source, opt-out, advertising, loss of lead-in, controlled packet timing and joint scorer claims. The source recordings and private room details stay outside the repository.

## Can a follower play the recovered action?

In two isolated Chrome 156 browsers on one Mac, use the [delayed score passage](match-action-and-follower-entry-20261216.md) three times with different score graphics. One recorded action stands in for three changes. The footage and audio repeat deliberately. A simulated board is suitable for checking selection and timing, not for identifying the actual teams or testing a whole match. The host shared only the test tab, remained hidden and used no hosted transcription. A separate approved follower entered from the directory. An unrelated browser could not see the room.

For the fault run, drop the first recognition request and change one video timestamp at each finish in the recording input only. Keep the room picture intact. The host with the fault injection had SHA-256 `80697ba516fb84d35dec71ef4cffcc3b1efed933ad74db734faca84a716964ff`. The viewer used the first application unchanged.

An initial candidate gave four posts. Its extra 18-second score clip showed the celebration and failed the frame comparison. After extending the numeric selection, a separate automated check makes this reader arrive first, then sends a vote for the earlier shot. It checks the ordinary and the replacement recording. A genuinely different score still needs its own assessment.

From 01:08:00 to 01:18:47 the reader restarted once. The follower joined in 8.59 seconds. The live player reached 11,130 frames with no drops at the last sample. The host reported three successful recoveries from the live picture. Each produced one signed video. Check the stored fragment digests, open each from its own post and compare its frames with the source.

| Delay | Video length | Shot in clip | First playing sample after pressing Play | Frames at last sample | Dropped |
| --- | --- | --- | --- | --- | --- |
| 3 s | 38.04 s | 29.76 s | 0.88 s | 938 | 0 |
| 12 s | 38.04 s | 25.88 s | 0.88 s | 938 | 0 |
| 25 s | 38.03 s | 11.92 s | 0.88 s | 939 | 0 |

The three files decoded to the end. Each viewer play advanced to within one second of the end with audio decoded. The player restored the previous picture sound after playing a post. Playing each again and returning to the match left the posts quiet.

## Independent review

- **Read.** At 01:14:26–01:14:44 the Editor compared four scripted reports against their own signed test passages. At 390 pixels the follower saw the player who crossed named for the assist, and an explicit tap-in retained its named finisher. The joint call and the unsupported namesake each took one rewrite to remove individual credit. The headline and body repeated the direction of the cross. This minor repetition did not change the action. The scripted writer does not measure live provider accuracy.
- **Watch.** The Editor sampled the first and third recordings around the shot, including the change to the celebration. The reviewer saw the third post describe a possible goal and warn about incomplete context. A deliberate repeat can look like another event. The fixture supplies three different scores and cannot establish replay identification in an actual programme. The design critic checked the phone-width card before play, during the replay and after returning. The play button was distinct from the main picture controls. Chat can overlap peripheral actions while scrolling. Neither the active video nor the return button was obscured in the checked positions. This was a viewport test. No physical phone was used.
- **Listen.** The independent reviewers could not assess sound. The operator separately heard a whistle, a clear call and the crowd rise in local samples at 27–32, 23.5–28.5 and 8.8–15.8 seconds respectively. The samples do not establish full-length audio quality or sound at the remote laptop.

This review is limited to the observed examples. A damaged recording and a healthy alternate copy are a controlled comparison. Both encoders may share a failure. The physical long-run retest and owner assessment remain separate.

## Correcting where a saved player opens

In a second run with the same application and no artificial fault, three clips contained the shot. The desktop playback check at 01:22:47 failed. When a button turned into a saved video the 640 × 360 player opened at y = 557 in a 900-pixel window. Its bottom edge was at 917 and the navigation covered part of its controls. The test stopped after the first playback.

A deliberate play now follows the post across the change from a feed row to a saved row, then corrects an obstructed player once. Intervening input cancels that correction. The new test in `checks/replay-layout.test.mjs` first failed at this displacement. The comparison in Chrome covered saved and changing rows, an intervening wheel movement and a fully visible video at 1,440 × 900, 1,280 × 720 and 390 × 820. With the same displacement the revised 1,440-pixel layout placed the video between y = 270 and 630. The controls were clear. The fully visible and interrupted examples did not move. Only the test geometry and controls were simulated in this comparison.

## Last run on the revised player

The application SHA-256 was `dad6a74bc08e0046f58f92893ef606e995cd3bc1f067eeb75eb9ec0ab3c2c053`. The control used these bytes at both ends from 01:25:08 to 01:35:55. The fault run used them on the viewer and a host instrumented to break the usual recording at each shot from 01:25:29 to 01:36:15. The instrumented host SHA-256 was `7e60ba46f7455952771ead36257c86c79f5c30929a66b76dd0febe08e927cdb6`. Its live copy stayed intact.

Each hidden host produced exactly three videos of the same goal with the three different delays. The follower played each saved post to within the last second, then started it again. These are file positions in seconds, matched to the original. The last two columns time playback start in milliseconds.

| Scoreboard delay | Shot, normal | Shot, recovered | Normal start | Recovered start |
| --- | --- | --- | --- | --- |
| 3 | 31.72 | 29.68 | 872 | 866 |
| 12 | 23.76 | 23.92 | 870 | 881 |
| 25 | 11.92 | 7.92 | 875 | 883 |

All six videos were about 38 seconds long. The lowest mean frame correlation was 0.927. Each played with decoded sound and zero reported dropped frames. The operator heard the whistle, commentary and crowd in five-second samples centred at each recovered shot. The picture, player and return control were clear of fixed navigation in the playback checks at 1,440 × 900 and 390 × 820. A separate visual review noted that the navigation could still overlap the bottom edge of a post below the video. A narrow browser window does not qualify a phone.

The follower joined in 8.730 and 4.154 seconds respectively. At the last live samples the browsers reported 11,128 and 11,280 frames and zero drops. Six separate admission checks with fresh rooms alternated builds in the order reference, revised, revised, reference, reference, revised. Reference times were 11.637, 11.615 and 11.619 seconds. Revised times were 11.612, 11.623 and 11.615 seconds. These include the observation interval. They show no clear difference in speed. All hosts were hidden, the follower connected, an unrelated profile did not see a listing and the temporary rooms were removed.

The four commentary cases were repeated at 01:27:47–01:28:04 with the same decisions. The TypeScript check and all 6,484 local tests passed. These controlled results do not establish the rate of successful detection on different matches or prove why the original long run failed.

## Scorer review and repeat on the release candidate

The review of the preceding build found that “finished off target” could remove the scorer safeguard after a joint goal call. A new regression test failed on that sentence. The evidence now has to contain the words that make “finished” a scoring call. A shortened citation cannot erase a miss. The test covers off-target and blocked attempts, a match ending, shortened evidence, clear scoring phrases and a later independent goal.

Six scripted examples were checked in both the host and follower feeds at 01:45:17–01:45:53. A supplied cross and two explicit finishes kept their names. Three other examples went back for revision. An ambiguous call, a shared surname and a missed shot each produced a team goal with no guessed scorer. The goal and cross were independently stated. A separate Editor read the delivered text and found no blocker. These checks did not test speech recognition, picture or sound. An initial 125-character fixture citation exceeded the 120-character limit and produced no post. The repeat used a valid shorter passage without changing the validator.

TypeScript and 6,485 local tests passed. The first sandbox run could not listen on loopback or obtain the native system sample. The full rerun allowed both. The revised application SHA-256 was `fb76e43731d7a605783bd39f0008aa1c510702b27120413ab737fbcbd4bffad4`. The fault-injected host used `2bb8e54e5630763b55a0362bd73feea8b2f745e9f240e698c9c6fc951bf3adc6`.

| Hidden host | UTC range | Admission | Finish positions for 3, 12 and 25 seconds of delay | Live frames | Live drops | Replay drops |
| --- | --- | --- | --- | --- | --- | --- |
| Normal | 01:43:34–01:54:19 | 8684 ms | 31.76 s, 23.88 s, 11.84 s | 11141 | 0 | 7 |
| Forced picture faults | 01:43:56–01:54:42 | 4140 ms | 29.76 s, 23.84 s, 13.92 s | 11276 | 0 | 3 |

Both runs delivered exactly three posts. The follower played each saved video and opened it again. Matching the seven adjacent frames located the finish in each. On the recovered 25-second delay, the viewer showed players lining up for the corner, play in the area and the run to celebrate. The score change fell beyond the selected clip. Five-second sound samples centred on all six matched shots carried the whistle, call and crowd. The live and replay frame counters measure separate players. This exercise deliberately repeated a known shot on one computer. It cannot substitute for observing a complete match on two laptops.
