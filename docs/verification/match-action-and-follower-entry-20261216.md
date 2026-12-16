# Match action, clip copies and background entry

16 December 2026 · [ADR-143](../decisions/143-match-action-and-background-entry.md) · macOS, Chrome for Testing 156.0.8078.4. Browser trials use disposable profiles on a local coordinator. Original programmes, invitations, transcripts, page contents, private receipts and match media remain outside the repository.

## Comparison

The published app from source `0ad12d0084b5985ca1187f78df0e5fa02a3f8b4d` matched SHA-256 `540be1b5a36adf725ed247b7fcfb567b75bc68138e4159631dc543a544995fd1` on the site and in the comparison checkout. The final app tested here has SHA-256 `336a1f7c539b760f7b1460c038aefe7038c7dc574ec30d1faf2cc3e0c04b80cd`. All intermediate builds below use that same source base with the changes under review.

### Selection on a fixed source timeline

Replay the same cached 10-second commentary windows, previously decoded sound features and scoreboard observations through both versions. Use the original source times and a simulated recorder. Sample pitch fractions from the source for the new camera timing path. Compare the default publication limits. Count a reference when the source time is inside the requested interval. Score goal-labelled footage against goal references separately from any kind of clip covering any reference. Reference matches here are Chelsea–Liverpool and Spain–England. They were used in development.

| Score reader | Build | Goal windows covering a goal | Other goal windows | Duplicates | Any marked moment covered | Total selections |
| --- | --- | --- | --- | --- | --- | --- |
| 1.5 seconds | Published | 8/8 | 9 | 0 | 18/25 | 42 |
| 1.5 seconds | Candidate | 8/8 | 0 | 0 | 20/25 | 33 |
| 3 seconds | Published | 8/8 | 9 | 1 | 18/25 | 43 |
| 3 seconds | Candidate | 8/8 | 0 | 0 | 20/25 | 33 |
| Off | Published | 2/8 | 11 | 0 | 11/25 | 38 |
| Off | Candidate | 8/8 | 0 | 0 | 20/25 | 33 |

Every selected candidate goal here includes at least four seconds on both sides of the reference. The other five uncovered moments are four saves and a near miss. Three of those saves had candidate intervals in a diagnostic run with the pacing limits lifted. We retained the limits. The score reader made 1,893 versus 1,880 reads at 1.5 seconds and 1,445 in both builds at 3 seconds. This comparison cannot establish physical capture cost, an accuracy rate on new games or that any video was saved. The labels do not exhaust all interesting play or decisions.

### Testing the video itself

Choose a time from the source before looking at the candidate. Run the video file as normal, with no hosted transcription or Editor. Verify the actual JS delivered, retrieve committed clip parts from the host’s object store, reconstruct the file and decode it end to end. Compare seven greyscale frame fingerprints from three seconds before to three seconds after the marked action against 25 candidate offsets per second. Require a median normalised correlation above 0.96, the centre at least 0.92 and at least five samples above 0.92. Inspect the matched sequence. A celebration, caption or a changing score on its own fails this test.

* The delayed-board fixture (SHA-256 prefix `fc9bace1cd429c1a`) is a 162-second match excerpt. The play occurs at 102 seconds. The test deliberately keeps the score unchanged for 25 seconds after it. With speech off, the published JS produced no clip in two complete trials. The new path located the play at 8.04 and 6.04 seconds of two 38-second exports on build `858b9a65`, then at 6.04 on `c271e1c7`. On `556e8c9a` the play was 7.88 seconds in, the mean frame match was 0.997 and the browser played 37.05 of 38.04 seconds with 931 frames and zero reported drops. The card appeared at 140.9 seconds of the file.
* For the single-camera match (SHA-256 prefix `1a423515f99b7ca1`) turn off scoreboard reading. A local recogniser can hear a shot and an explicit finish yet the room can miss the acoustic cue. Two earlier attempts produced no video. We added support for the separate spoken time of a goal following that finish. On `556e8c9a`, a 150-second trial produced a 32-second video. The shot at approximately 81 seconds appears 17.08 seconds into the clip. Mean frame correlation was 0.999. The card appeared at 103.8 seconds. Playback advanced to 31.08 seconds and 780 frames with zero reported drops. Both trials used the fixture title alone.

### A real goal played by a guest

In the final two-profile test at 11:41 UTC, both browsers received the candidate JS above. A 390 × 820 guest joined a private test room and received the actual delayed-board cut. The host announced the clip at 146.7 seconds of the source. The 38.05-second movie contained the header at 6.04 seconds with a mean frame correlation of 0.997. The shortcut reached the same signed clip without autoplay. A copy was already available to the guest. On Play, the guest advanced to 37.05 seconds with 930 video frames, no reported dropped frames and nonzero decoded audio bytes. The host independently played through 37.05 seconds. The local test has no external media or transcription service. It establishes a peer handoff in these conditions only.

### Entry and persistence

Run `node checks/follow-browser.mjs` in the family pilot after building. With a hidden owner, the baseline failed to admit the returning follower by 40 seconds. The candidate admitted the follower in 9.97 seconds using the controlled visibility check. A separate Chromium run removed test focus emulation and restored normal background timer behaviour. A real covering tab left the owner hidden throughout the signed request. The same check passed in 19.91 seconds. A prior windowed trial passed in 9.89 seconds. Some later windowed trials stopped on an initial foreground click. The Mac was subsequently found locked. They do not measure entry.

The stranger did not gain access. Removal in one owner tab stopped automatic admission by another tab. The browser still checks the current follower key and blocks, and a join still needs an invitation from the owner. Two profiles on one machine do not verify wake from sleep, sustained capture in all browsers or a connection between two physical Macs. This fix requires the updated owner page.

Run `RETURN_MATCH_CLIPS=1 node checks/listed-room-return-browser.mjs` locally. This uses a signed generated six-second movie with a test pattern and tone. The 390 × 820 guest selects the match shortcut, requests the copy and plays it. The host closes the tab, returns without new capture and plays the saved movie. The shortcut targets the right signed ID and does not autoplay. An independent directory observer does not see the private clip. This test also exercises away, chat, recapture and withdrawal. It cannot assess football recognition.

## Independent Editor and design review

The reviews are separate from release qualification. Times below are UTC on 16 December. They identify private local evidence without including the media.

* The first Editor and design review used the guest and owner screenshots and displayed text in `member-f` (11:15, build `ab20a13e`, generated clip) and `new-late-3/card.png` plus its sequence (11:09 trial, build `858b9a65`, delayed-board fixture). No unsupported scorer, team or confirmed goal was asserted by the shortcut. The Editor flagged a poster with an earlier score. Design noted the floating chat and navigation and ambiguity about Get video.
* Re-review at 11:42 used build `556e8c9a057b2a859aece85f7e8a7082c564b735c33e7c594c48e24717543054`, `member-clock/guest-index.png`, guest and owner viewport and tap evidence, `fox-clock/card.png`, `clock-late/card.png` and both `clip-001-goal.jpg` contact sheets. The later decision filters did not change these controls. The independent reviewers found no blocker to discovery, wording or visibility. The index identifies shared time. Help now explains scoreboard delay. After scrolling, the guest's Get video and owner's Play video each passed a centre-point hit test. The fixed controls can temporarily cover lower content. Get video can still leave the next step unclear until Play video appears.
* **Read.** Generic, grammatical wording distinguishes a possibility from a score report. A player or minute cannot be inferred from the shared time. Names in the local recognition were unreliable. No new prose or match-report accuracy claim was tested.
* **Watch.** The Editor examined stills and sequences, including the lead-up and goalmouth action. A crowd poster or 0–0 graphic does not verify the score. Playback counters and matched frames provide technical evidence. The independent reviewer did not watch continuously.
* **Listen.** The implementer listened separately to seconds 3–18 of the delayed-board clip and 14–26 of the single-camera clip. The corner and goal call were audible over the crowd and the quieter match contained the shot call and cheers. The independent Editor did not listen. No continuous sound quality, real-device playback, independent score acceptance or owner enjoyment assessment is claimed.

A full match can still have no usable evidence, a missed decision, an unrecognised language, late or wrong recognition, a full local store or no remaining peer copy. No test infers a new score from a single acoustic peak. No historical footage is reconstructed from text. Mac status and public deployment require separate readback against the corresponding Git commits.

## Follow-up on hidden shared tabs and saved replacements

A real tab revealed a failure after the first release. A follower could join and play, yet the hidden sharer could produce no clip. In the local instrumented test, taking an immutable picture lasted 1–8 ms. Preparing its crops took 3,084–5,108 ms. We were discarding that work as if the shutter had taken more than a second. The new tests separate acquisition, processing cost, age, opt-out and source identity. They also reject a second vote from rescaling a single frame.

The base is `a5960ddadc43813beb688ee891e2e31c85f5e9e5` (PR #589). Its public app matched `bf995dc1116c7d735e5d043a8bdd764d4b2a5c6ba7507f71cff1692b3bb15389`. The reviewed build on that base is `fa1aaa215c9c86c50ec04443e4f63cc1a94488f992cd037b68376db4378f08e3`. All times below are UTC on 16 December 2026. Trials used Chrome for Testing 156.0.8078.4, separate temporary browser profiles on one Mac, a private local coordinator and a covered owner tab with ordinary background timers. The sharer captured a real tab with programme sound. The viewer had a 390 × 820 viewport. No hosted transcription or external Editor was available.

### Timing and small pictures

* In development an 800 × 418 trial saved a later camera angle. The original passage failed the frame comparison, even though the video played. Other intermediate trials made late cuts or no cut. On 61 selected small panels the original crop yielded 30 paired scores. Trying a lower magnification and then preserving individual pixels brought the total to 56. No incorrect totals were observed in that sample. Letters could still be wrong. These images were used to develop the change.
* For the eight reference goals, vary the time to the score change (3, 9, 18, 25 or 32 seconds), the preceding read (1, 4, 8 or 15 seconds before), the next read (0, 2, 5, 8, 10, 15 or 20 seconds after) and the wait for confirmation (7, 14 or 23 seconds). Use one pitch sample per second and an assumed 38-second interval. Count an interval only if it contains the marked action with at least three seconds on each side.
* Grouping nearby camera changes retained all 2,403 earlier passes and covered 2,729 of 3,360 cases. At a 25-second delay, coverage increased from 372 to 494 of 672. At 32 seconds it went from 135 to 255. These correlated simulations exercise timing only. They give neither a new-game success rate nor proof of exports.
* The three fixed match comparisons above reproduced on the reviewed bundle. Type checks and 83 focused tests passed. The browser read seven positive and rejected twelve negative panels. The grid browser test passed including the saved replacement, stale-row and cross-post focus cases.

### Actual video with a late scoreboard

Use the same 162-second delayed-board source above. Turn speech recognition off for these trials. Require the exact signed clip when following the shortcut and leave playback paused until the viewer chooses it. Compare the decoded file against the marked source passage and independently compare samples decoded by the guest against the host file.

| Local trial and start | Follower entry | Live frames and drops at about 160 s | First card | Action in exported file | Guest playback |
| --- | ---: | ---: | ---: | --- | --- |
| hidden-video-original589, 12:58, 1280 × 670 | 9.048 s | 3,156 / 0 | None | No movie | Unavailable |
| hidden-video-v7-small, 13:00, 800 × 418 | 9.107 s | 3,178 / 0 | 145.11 s | 19.56 of 38.02 s, mean 0.994 | 37.23 s, 935 frames, 0 drops |
| hidden-video-v7-hd, 13:01, 1280 × 670 | 9.123 s | 3,176 / 0 | 141.72 s | 7.64 of 38.06 s, mean 0.997 | 37.28 s, 936 frames, 6 drops |

Both new trials matched 18 of 18 sampled guest frames. The shortcut reached a saved replacement for the same post. Both private rooms in each trial were closed. This is a functional comparison on this Mac. Timings vary and neither cross-network admission nor consistent performance follows from it.

### Additional recordings on the same app

* In `hidden-video-v7-both` (13:04, both enabled) the viewer received a single “Possible goal” clip. The original header at 102 s was 11.76 s into 38.05 s, with a mean frame correlation of 0.997. The card appeared at 144.44 s. The guest played 37.30 s, with 936 frames and five drops. This trial cannot identify which signal contributed most.
* In `hidden-video-v7-save` (13:04, score reading off, fixture digest prefix `a3173255da8f`) the passing move and block at 80.2 s were in a “Chance or save” post by 101.36 s. The block was at 17.96 s in 38.05 s, mean 0.991. The guest reached 37.33 s with 937 frames and zero drops. All 18 sampled guest frames matched in each of these two tests.
* In `hidden-video-v7-fox` (13:06, single-camera match, score reading off) the viewer received a “Possible goal” at 102.80 s. The shot was at 16.68 s in 32.06 s. The initial comparison failed at 0.753. The 16:9 programme was scaled into a 1280 × 670 shared tab and then into a 640 × 360 recording. Applying that known fit to the reference frames gave 0.997, with the same thresholds. All 15 sampled guest frames matched the export. Playback reached 31.32 s with 786 frames and zero drops.
* The implementer checked the three action sequences and listened to seconds 7–17, 13–23 and 13–23 respectively. The corner and reaction, the call of a big save and the quieter shot and goal call were audible. These are short samples. Sampled sound landmarks and video matches do not establish continuous synchronisation.

### Independent follow-up review at 13:05 UTC

The design critic and the separate adversarial Editor used `shortcut.png`, `guest.png` and the two `clip-001-goal.jpg` sequences in the v7 folders above. Browser assertions are in each local `evidence.json`. Review covered the delivered clips only.

* **Design.** The repaired shortcut brought the visible saved card and its picture into view. In both samples, choosing it left playback to the viewer. The pinned picture controls were separate. Fixed chat and navigation take space below. No visual blocker was identified. Screen-reader announcement and physical touch remain untested.
* **Read.** The Editor found “Possible goal” suitably cautious. “Shared” indicates arrival rather than the match minute. These were separate trials of the same goal. Different posting times must not be interpreted as distinct goals. “Partial context” is vague. No score, scorer or match-minute accuracy was inferred.
* **Watch.** The sampled attack, goalmouth incident and celebration in both cuts give useful context consistent with the heading. Neither the shortcut poster nor the sample alone establishes a goal. The Editor did not watch a continuous playback.
* **Listen.** The implementer listened to seconds 15–25 in the small export and 3–14 in the larger one. The corner, call and cheering were audible in both. The Editor could not hear sound in their interface. Independent listening, continuous sound quality, transcript accuracy and overall audience enjoyment remain unreviewed.

## Follow-up on uninterrupted live playback and the action in a post

The point of comparison was release `754e91a1f28f9dfe99778d09fca180fb48f27d15`. Its published application matched SHA-256 `fa1aaa215c9c86c50ec04443e4f63cc1a94488f992cd037b68376db4378f08e3`. The trials below used disposable local browser profiles and private source recordings. Source footage, transcripts, signed post identifiers and room details stay outside this repository.

### Two ways to reproduce the buffer reset

For each comparison, two isolated Chrome pages ran the same generated moving picture and sound through real encoders and players. One page used the release and one used the change. We forced either an uncertain recording start or a failure during playback. Delivery was in process and excluded WebRTC and the public service. The measurements below come from the third local trial of each condition.

| Condition | Released player | Updated player |
| --- | --- | --- |
| Start on short drafts, 106 s | Four stream starts. The first three supplied about 26 s each. Playback never began. | One stream start. Play began at 32.46 s, reaching 73.65 s and 1,843 frames. |
| Lose the continuous recorder while watching, 123 s | Four starts. Initial play ceased at 49.16 s. No subsequent start reached the buffer target. | One start. Playback continued to 90.63 s and 2,268 frames. |

All four paths made a test clip. After shutdown all reported zero active live publishers and zero remaining tracks. This identifies one reproducible failure mode. These measurements cannot establish the cause of an individual remote stall. The fallback on hardware that only supports one encoder has no such continuity guarantee.

### What was selected

Repeat the two archived timelines above with the real selection code, precomputed recogniser readings, sound and picture samples, simulated delivery and remuxing. At both 1.5 and 3 seconds per read, the release and the final selector included all eight marked finishes in goal windows. Disabling screen reads also retained all eight with the recorded spoken cues. Across all 25 marked events, coverage moved from 20 to 21 with the same number of publications, 15 and 18 per recording. Four marked non-goals remained outside the clips. This small set was used in development. It cannot estimate accuracy on unseen broadcasts or the proportion of suggestions that are correct.

A ball driven straight at an outfield player was displacing a genuine save. Removing that false cue alone traded one save for another. Giving a waiting chance a timestamp without pinning a draft kept both. A repeated head count had initially given the new save a red-card cue. Keeping the original dismissal and waiting for the shot produced the chance label. Overlapping commentary around one goal also created a second post in one intermediate build. The final comparison showed no extra publication.

Use the eight annotated times with five scoreboard lags (3, 9, 18, 25 and 32 seconds), seven reading delays, four gaps, three confirmation times and four fragment alignments. Plan on the real window selector with 2-second fragments of 113,000 bytes and 350 ms origin uncertainty. Grade the proposed media for at least three seconds on each side of the marked action. The release passed 10,887 of 13,440 synthetic combinations. The change passed 11,016, adding 129 with no previously passing combination lost. At 32 seconds of lag only 1,066 of 2,688 passed. The timing assumptions and repeated use of the same eight events limit this result.

An earlier change gave a fast scoreboard only 1.6 seconds of reaction in one archived run. Allowing for a cut to a close-up immediately after a quick score fixed it. With the final timing rule the smallest margins across the archived runs were 13.66 seconds of lead-up and 4.30 seconds of reaction. These are window predictions, separate from the exported video checks below.

### Actual saved and live posts

Each trial established following with a one-use test link, created a new unlisted room and checked it did not appear for an unrelated profile. The host ran hidden in its own Chrome process. A follower in a second process joined from the listing, watched, used Match clips and deliberately played the identified post. No hosted speech service was available. These are successive development builds on one Mac.

| Trial and application digest prefix | What the host saved | What the viewer received |
| --- | --- | --- |
| v9, `f3deae02146d` | A real corner with a 25-second delayed score display and transcription off. Mark at 17.72 of 38.03 seconds. | Joined in 8.64 s. Saved player matched 18 of 18 sampled frames. |
| v10key, `57a8c874d5fb` | Passing move, first-time attempt and block. Screen reading off. Mark at 15.96 of 36.01 seconds. | Joined in 8.67 s. Saved player matched 17 of 17 samples. |
| v11speech, `07f661efac13` | Different single-camera recording with screen reading off. Reference at 16.76 of 32.06 seconds. | Joined in 8.65 s. Saved player matched 15 of 15 samples. |
| v14restore, `9a0b0e19d0e4` | Both inputs enabled. Mark at 7.76 of 38.09 seconds. | Page verification recovered after 4.82 s. The ordinary feed player matched 18 of 18 samples, paused, then returned to the picture. |
| v16restore, `d1aa41264938` | Both inputs enabled. Mark at 11.52 of 38.05 seconds. | Joined in 8.53 s. Page verification recovered after 5.20 s. The feed player matched 18 of 18 samples. The wait notice cleared. |
| v16board, `d1aa41264938` | 25-second delayed graphic, transcription off. Mark at 11.68 of 38.05 seconds. | Joined in 8.67 s. Saved player matched 18 of 18 samples and decoded 937 frames by 37.29 seconds with no recorded drops. |

The source checks compared seven samples from three seconds before through three seconds after the marker. Mean correlations were 0.996, 0.997, 0.994, 0.997, 0.997 and 0.997 respectively. The single-camera check used the known 960 by 540 picture inside the captured 1280 by 670 tab. A reference time indicates a passage. The video still needs visual review for the ball entering the goal. The automatic poster alone is not evidence.

With the page service returning a test 503 throughout, the viewer still joined and saw the picture. No Match clips entry was exposed while the latest signed list could not be verified. The next trial restored the service, with no refresh, and tested keyboard selection, repeat playback and return. This checks recovery without allowing an unverified copy to play.

### Independent editorial and design review

* **Read.** The independent Editor examined the goal, save and single-camera samples above. “Possible goal” and “Chance or save” matched the available evidence and made no unsupported scorer claim. Sharing time is distinct from the clock in the recording. The vague context label was changed to “This clip may start late or end early.” for limited match posts.
* **Watch.** Sampled approaches, goalmouth sequences and celebrations made the associations plausible. The Editor could not independently verify the single-camera goal from stills. There was one indexed clip per isolated trial. Full-match pacing, entertainment value and continuous viewing remain unreviewed.
* **Listen.** The implementer heard short excerpts covering seconds 13–23 of the corner, 11–21 of the save and 13–25 of the single-camera clip. The calls and audience responses were audible. The independent Editor could not hear the samples in their interface. No independent audio acceptance is claimed.
* **Design.** The separate critic found no visual blocker in the three saved examples. The pinned preview left Talk reachable. A shortcut could be obscured by the pinned picture. In the follow-up keyboard trial the focused button sat eight pixels below the picture. The critic noted possible ambiguity between Back to picture and Go to live. Return restores the picture without requesting a jump to the live edge. Touch on physical phones and assistive technology were not qualified here.

### Final browser review

The tested application digest was `d1aa4126493839bcb21b9ab760dfd979fa376bc7e06b47f93c83c9b3ee070756`. The local trial start times in UTC and source SHA-256 prefixes were 16:43:44 (`fc9bace1cd429c1a`), 16:51:41 (`a3173255da8f3d20`), 16:55:24 (`1a423515f99b7ca1`), 17:03:36, 17:10:07 and 17:17:01 (all three `fc9bace1cd429c1a`). The local records retain the full source and application digests. Each run used its own `clip-001.mp4` and sampled follower screenshots.

* **Read and watch.** In v16restore the independent Editor checked `phone-start.png` and `clip-001-goal.jpg`. “Possible goal” accompanied a corner, play at the near goal and a celebration. The range 1:29–2:08 was identified as recording time. The delayed score was still visible. The selection makes sense for the sampled post. No continuous editorial viewing was claimed.
* **Listen.** The implementer heard the corner call, kick, whistle, excited commentary and cheering in seconds 6–16 of both v16 exports. Independent listening remains open.
* **Interaction.** The independent critic also inspected `waiting-page.png`, `keyboard.png`, `play-again.png` and `returned.png`. Focus and the position control were clear in the samples. Pausing retained a route back. Return resumed the live picture with the prior sound choice and stopped post sound. At phone width Chat can cover some lower download details until scrolling. The restored player can briefly obscure content. No blocker was found for deliberate playback. The separate layout suite passed 25 cases in each of Chromium, WebKit and Firefox. This does not qualify touch or assistive technology.

The v16board saved card said “Possible goal” and “This clip may start late or end early.” Its sampled frames showed the same play. The follower’s live player advanced 126.10 seconds by the 158.77 second sample. Both v16 hosts remained hidden. The actor who verified the association in v16board was the implementer. The earlier independent verdict applies only to its named samples.

The first complete local suite found two failures because the pre-join test element lacked the browser’s `toggleAttribute` operation. An intermediate test wrongly expected the route back to disappear on a native pause. The corrected test checks that it stays available during the pause, leaves the clip paused when screen capture starts and clears on exit. All 16 preference cases then passed. The full local run passed 6,436 tests with none skipped. The application under test did not change.

### A return message can outlive a connection problem

16 December · Compare `8054b14ee9b09257b0c2c83352422b659af45bb2` (application `d1aa41264938`) with the message correction (application `df43e863866dbf080579667fdc5c435dc2aa5b7c5215a84bd276dea4a9af8600`). In the controlled membership fixture, the room had one usable chat connection but continued to display both “Reconnecting to the same room…” and “Back in the room. Reconnecting to other people…”. The initial four tests all detected an obsolete notice. The correction passed all four. The room notice can clear on chat readiness, an empty room or departure of the outstanding peer. A newer warning stays. The player’s wait ends after the verified return even with automatic preparation off. No part of this UI fix changes a retry, access or playback decision.

The browser comparison used local Chrome 156.0.8078.4, a real covering tab, a returning follower and a separate profile without access. Close only the test connection on the loopback coordinator with code 1012. Verify the old member was removed. Wait for ready chat on both devices, send a generated post from the follower and verify it appears on the hidden host. Repeat after closing the host connection. Each elapsed time includes post receipt.

| Application | Entry | Follower interrupted | Hidden host interrupted | Result after both posts arrived |
| --- | --- | --- | --- | --- |
| Previous, 17:37:24 UTC | 9.26 s | 4.02 s | 3.00 s | Follower still reported reconnecting to other people. |
| Correction, 17:38:05 UTC | 9.22 s | 4.28 s | 3.00 s | Both wait notices cleared. |

Earlier tests routed both legs through a browser test proxy. That setup left a host registered at the coordinator after simulating a close. Re-entry timed out at 35 seconds in both trials and 110 seconds in a diagnostic run. Those results do not establish recovery time after an actual disconnect. The direct coordinator trials verified removal and left no test pages behind. Each duration is a single observation. These trials establish chat recovery and notice behaviour on loopback. They do not establish faster recovery, capture continuity or recovery from laptop sleep.
