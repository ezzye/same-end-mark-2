# Goal event cues without score-recap selection

Status: released in PR 59 at `27e996811cc7835f1398a0607104579daaeb1068`; exact deployed release and all sixteen fresh public cases passed independent review.

## Observed problem

The first three fictional-football attempts used a silent test recording and cannot diagnose transcription behavior. After replacing it with an energy-checked audible recording, native attempt four exposed a real source-selection defect. The opening “level at one goal each” recap selected the first roughly ten-second recording, outside the known goal scene at 24–36 seconds. The old keyword rule treated every occurrence of “goal” as an event hint. Its selection consumed the sixty-second cooldown; later suppression was a code-derived risk, not an observation from that early-stopped run.

## Decision

Use a small, explicit speech-cue policy for goal announcements instead of a bare keyword. Score recaps alone and common negated, restart or historical/statistical phrases are excluded. Explicit replay commentary about an earlier goal remains eligible. Numeric scores and equalizer recaps following a clear event announcement do not themselves suppress that announcement. A separate conservative score-report hint accepts bounded present-tense “now … by N goals to N” wording, excluding common negations, predictions, historical and quoted reports. This supports imperfect recognition without adding a special correction for the generated fixture’s “Gulfo” or “let” errors. It is labelled `audio hint: score`, not a detected goal, and does not update the scoreboard. A score report can still be a recap or an ASR error and consume the existing cooldown. Other cue types and all recording, publication, storage, rate, expiry and capture-ownership limits remain unchanged.

This is a conservative English heuristic. It can miss valid wording and misclassify imperfect speech recognition. It neither verifies a goal nor updates the score. Published captions continue to say “audio hint”; the supplied scoreboard remains separate. Regular baseline updates still work without a detected cue.

## Verification requirements

The controller regression must reject the opening recap without reserving a selection, then select a draft overlapping the later goal scene. It must fail against the old keyword rule. The first audible run after the goal-only rule missed the known scene: local recognition produced “Gulfo Green United, Green United now let Blue City by two goals to one.” Native attempts six and seven are retained as failures. The revised acceptance may select a goal or score hint, but must still bind the selected recording and its signed sampled audio to the known scene; a score-related pass does not prove that the classifier understood a goal.

The full component/core suites and independent critic review must pass. The fictional-match browser acceptance must use the checked audible, non-looping source, real local speech recognition, clip-bound signed sampled audio covering the known goal scene, automatic video and picture-only viewers, separate supplied score/editorial/chat, older-highlight replay, bounded text-only AI, layout, stopping and cleanup. The public gate must use the exact merged/deployed package and actual configured DeepSeek service.

Automated success does not establish understanding of arbitrary football commentary, physical-device compatibility, separate-network reliability, full-match coverage or a family’s subjective experience.


## Source/native gate

The focused suite passed 30 tests, the complete component suite passed 792, the core suite passed 74, and documentation validation passed. The original recap/cooldown regression failed against the old keyword rule as expected. Native fictional-story attempt eight passed all nine checks with all 123 recorded inputs unchanged and independently recomputed, no page errors and normal owned-browser cleanup.

The selected recording covered 20.246–30.277 seconds of the source, overlapping the known scene at 24–36 seconds. Its signed, clip-bound audio sample supported the reported scene score; it did not recognize a goal announcement or new lead. The selection was labelled `audio hint: score`. The test also passed automatic video, picture-only reception, supplied score/editorial/chat, clip-bound captions, labelled older replay, layout, stopping and cleanup. Its three AI calls used deterministic local responses; actual DeepSeek and the deployed service remain a separate public gate. Phone and desktop browser screenshots were visually inspected, without claiming physical-device or household acceptance.


## Exact deployed/public gate

The clean merged release has 1,810 frozen inputs matching its reviewed candidate. The actual downloaded packages for both functions contain the same seventeen unique file payloads as the reviewed package. Served assets, public configuration, CSP and server-only provider-key isolation passed. An authorized fictional-text request returned HTTP 200 with supported evidence, and its duplicate returned HTTP 409. A bounded sample of 117 server log events across two groups contained neither the tested key nor generated transcript markers; more pages existed, so this is not an exhaustive log audit.

All sixteen fresh public cases passed: fictional football story, earlier replay, automatic source moments, progressing clip retrieval, automatic viewing, peer pictures, pictures with AI, supplied match context, own-clip captions, commentary, combined timeline, temporary storage, selectable clips, chat recovery and both continuous casting profiles. The independent critic recomputed every recorded input, checked before/after stability, served identity, errors and cleanup with zero mismatches. No later documentation-only update changes those runtime files.

The deployed fictional story selected a recording at 20.825–30.880 seconds, overlapping the known scene at 24–36 seconds. Its signed sampled audio supported the reported scene score; goal-announcement and new-lead observations were false. Three AI gateway posts were observed, not a provider invocation count. This is bounded fictional-scene evidence on one Mac, not proof of reliable semantic understanding, a real match, physical devices, household networks, long-run stability, a hundred-viewer room or owner acceptance.
