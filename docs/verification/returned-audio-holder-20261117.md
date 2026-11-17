# Saved audio can be supplied by a returning viewer

## Scope and defect

A capture-free Mac browser test uses one room owner, a holding viewer and a fresh newcomer in three separate Chrome 157 contexts. The original owner publishes a signed 30-second generated AAC post. The holder receives and saves it, both source and holder close, the newcomer joins with no available audio, then the holder rejoins using its saved browser data.

The unchanged app passed initial signed peer receipt and committed storage, but the newcomer still had no playable audio after the returning holder rejoined and the 60-second wait expired. Disk restoration verified a local playback copy but did not put it back in the peer object cache or announce availability. This was a repeatable returned-holder defect, not evidence that Chrome capture or memory pressure stopped sharing.

## Change

After validating the signed parent and audio card, digest, media format and duration, restoration now attempts to seed the same object into the bounded peer cache. Only an exact descriptor that remains in that cache becomes available to peers. If the cache rejects or does not retain it, local playback remains available without a false availability announcement. Existing forwarding, parent and source admission checks remain in force. Cancellation, room rebinding, opt-out and changing authority are checked after asynchronous work; concurrent or replacement owners retain their objects.

This change does not relax additional-publisher admission, change recording/storage quotas, introduce a media server, start playback automatically, or change the displayed writing.

## Verification

The candidate passed all eight capture-free actual-app browser checks in 25.494 seconds. The original source was closed, the holder reopened, and the fresh newcomer received one post with its identical caption and 247,887 bytes of AAC over the peer connection. The returning holder sent 16 pieces totaling the full audio length; the player blob matched the original SHA-256. After a deliberate Play, native decoding advanced by 7,694 audio bytes. The draft survived and no audio started before Play. Inputs were unchanged and browser, contexts, server and temporary test resources closed cleanly.

The first test attempt had an incomplete whole-object-only receipt assertion; actual initial receipt used the signed fragment path. The test now validates the signed fragment manifest and every reconstructed fragment, or the exact whole object, and correlates holder sends with the requested hashes. An independent critic also caught an overescaped codec expression in the new test before it reached playback. These harness errors were fixed separately from the product defect. No failed run was recast as passing.

The focused audio suite passed 31 checks, including invalid bytes, full/unretained cache, forwarding disabled, parent loss, revocation, opt-out even if authority returns, overlapping writes, and replacement/shared-object protection. Type checking passed. The independent adversarial critic found no blocking issue in this narrow owner-source fix.

The full standard suite passed 2,203 tests with no skips. Build, type checking and documentation validation passed. The exact deployment is recorded separately after public verification.

## Boundaries and next work

This is owner-source audio on one Mac with local peer connections and generated tone, not speech recognition, DeepSeek quality, actual capture, physical speaker listening, cellular service, a whole event, or additional-publisher recovery. The additional-publisher retained-audio admission path and retained-image recovery remain separate open work. The full social-feed acceptance matrix remains open. Capture and physical-phone tests remain paused at the owner's request.

Private raw receipts stay in the operator evidence directory `work/retained-formats-n17`; room links, device identifiers and raw diagnostics are not copied into this repository.

## Published release

[PR #397](https://github.com/ezzye/same-end-mark-2/pull/397) merged as `3ec60cc2b1ac2c63f2a02213906d7b6bbaa578ef`. Pages commit `4c72bc07f32eda5f4fd96223902946777eba83f4` publishes app `app-b4eddcc1c4b72ea6.js`, the page and manifest. All 38 public assets, their hashes and content types, the previous fingerprinted app and unchanged control capabilities were verified. A first read during distribution still saw the preceding manifest; the subsequent complete check passed.

Two ordinary browser contexts loaded the exact production page and app, created and directly joined a private room, exchanged messages both ways and checked the conversation field beside settings. Cleanup passed. This public smoke check was text-only; the generated audio recovery result is the pre-release actual-app test above. The shipped app is the same tested build. No tab capture or physical-phone test was resumed. No AWS coordinator or gateway update was needed.
