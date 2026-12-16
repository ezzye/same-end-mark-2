# Reading a football ending in context

16 December 2026. See [ADR-145](../decisions/145-when-a-match-ends.md). The observation that prompted this comparison was an early end-of-match heading on two laptops. The closing report repeated statistics and a prediction of a draw. The viewer did not have the triggering words. The following experiment uses invented speech and a scripted writer in a disposable local room.

## Same passage, two browsers

Chrome for Testing 156.0.8078.4 on one Mac. Two separate profiles joined by a private invitation. The host window was 1280 pixels wide and the viewer was 390 pixels wide. Each run loaded the stated script in both browsers. The local control server used the existing signed transcript fixture and a fictional football listing. A 320 ms settling period and a four-word minimum shortened the wait. The test disabled timed summaries to isolate the two announced breaks. Both profiles blocked external HTTP requests. The experiment used no production room data, provider calls or media.

The fictional commentary first gives each team five attempts. It predicts that the defenders will keep chasing a player to the end of the game, with the prediction split between two adjacent speech passages. Ada scores a header for Halden. The commentary announces half-time at one nil. Marsh Town equalise, then Ada scores again. The last two excerpts announce the final whistle and a 2–1 win.

| Browser evidence | After the prediction | After the interval call | After the whistle |
| --- | --- | --- | --- |
| Released app at 20:41:56 UTC | Full-time heading with a possible draw | Original prediction only | Original prediction only |
| Candidate at 20:42:08 UTC | No report | Half-time summary and Ada’s header | Both summaries, ending with the 2–1 win |
| Revised candidate at 20:47:46 UTC | No report | Half-time summary and Ada’s header | Both summaries, ending with the 2–1 win |

The original script was built from `ce3d59a5976125836e42a0197db533ecfcca016b`, SHA-256 `eecd9f3c02c65187bed896139dd5bb81e6661258ed68c68284de34ca83d86e5f`. The first local revision was `dcda29a4df6fccf517e2037b63d78f658c842d47b71bc70c287bb3f92a4425d3` and the second was `ed3cff412bfe5066699439a8e297bf624cd8fc68c1b29e37d3c19c4886497645`. The first attempt inspected the viewer too soon, while the incorrect report was visible only on the host. The comparison waits for the expected viewer post at each positive step.

## What was checked

* **Read.** A separate Editor read the signed-fixture text and the displayed posts. The prediction under a final headline was misleading. In the revised viewer the two reports were concise, clear and in order, including both changes after the break. The story identifies the scorer and the outcome. There was no independent audience assessment of entertainment.
* **Layout.** A separate design reviewer inspected the initial image pair and the viewer text. The host and narrow reader showed legible summary text and controls. The fixed navigation can overlap some footer content while scrolling. Physical touch and assistive technology were outside the trial.
* **Watch and listen.** No video or audio was included in this text-only comparison. The video selection tests use recorder fragments and check what the controller asked to publish. Neither test establishes the contents of a real broadcast clip.

## Failures retained

The two new break tests failed on the published code. An earlier draw forecast could also pass as evidence of a drawn match. That test failed before the correction. The first correction missed a direct whistle followed by a prediction of the celebrations. The regression test reproduced that omission. A further check prevents questions, predictions and a whistle elsewhere from taking a scarce football clip slot. The suite retains the successful case for the present fixture.

The three static site checks initially lacked the pinned transcription model in the comparison checkout. The build can run without that model for preview but the static checks require it. The checked copy uses the original model and the build verifies its digest.

This comparison cannot establish the cause of every early ending, recognition of arbitrary wording, a provider’s writing quality or continuous playback on family devices.

## Ordinary waiting times

The final local script `080c913283a60fc21ad9fa638b43547bba8e8a84c15bcb61e405e631d8b1d971` repeated the shortened comparison at 20:53:46 UTC and ran again from 20:54:25 UTC with all report pacing overrides removed. After 40 seconds the preview had produced no summary. At 20:55:45 the viewer showed the half-time report. At 20:56:20 it also showed the 2–1 report. The two profiles each had exactly two reports in order and neither reported a page error. The test used signed fictional passages with the same scripted local writer. The input was delivered in batches.

In the first full test run 6,454 checks passed, the three checks needing the pinned model failed, and one previous-release check lacked its historical source. The comparison used the model already on this Mac and imported the referenced historical commit locally. The build and TypeScript check passed. A fresh run passed all 6,458 tests, including the historical test. Offline documentation checks passed. The Editor rechecked both the predicted draw and the affirmative whistle followed by a future celebration. These were local results.
