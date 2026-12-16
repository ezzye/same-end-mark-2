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
