# Pinned Mediabunny cancellation fix

The browser pilot imports Mediabunny's ESM build. Version 1.65.0 can construct a native video or audio encoder after its source has already been closed: a pending browser capability query, or audio priming query, resolves late. Independent browser faults reproduced both encoders remaining open after Cancel. Track ownership and the absence of delivered media did not prove encoder cleanup.

`scripts/patch-mediabunny.mjs` adds a closed-state guard at native video/audio encoder construction and checks the closed state before asserting initialization after an asynchronous wait. It runs on installation and before the application build. The version and exact unmodified source hashes are checked; an unknown version or changed source stops the operation for review. Repeated execution reconstructs and verifies the upstream files before reapplying the same changes. The ESM runtime and its matching TypeScript source are patched together. CommonJS bundles are not used by this application and are not patched.

The shared AAC priming measurement also has one ten-second deadline spanning its encoder and decoder flushes. A held-flush browser fault previously left both codecs open indefinitely. Timeout enters the existing `finally` cleanup, closes both codecs and clears the timer; the existing rejected-promise eviction allows a later publisher to retry. Cancelling one publisher does not cancel this shared measurement for other publishers, so temporary blank-media preparation may continue up to that resource deadline after the caller leaves. This is distinct from capture consent: caller-owned capture tracks are stopped immediately by the app.

The dependency remains pinned to 1.65.0 with its original MPL-2.0 license and attribution. This script publishes the exact reproducible source modifications; the rest of the dependency is obtained from the pinned package. No upstream issue or external message has been submitted by this programme.

On an upgrade, review the upstream implementation and run `checks/live-encoder-late-browser.mjs` for both video and audio. Abort while the actual live capability check is held, release it, and require no newly open encoder, delivered media or unhandled rejection. Remove this patch only when those faults and the playback/audio-format regression gates pass against the replacement dependency.

Also run `checks/audio-priming-cancel-browser.mjs`: hold the shared priming flush, cancel, require both codecs to close within the overall resource deadline, then release the held operation and start another publisher. No late codec use or unhandled error is allowed, and the new publisher must successfully initialize.

## Programme encoder profile adapter

The preparation step deliberately imports the pinned 1.65.0 internal `buildVideoEncoderConfigs` and `Quality` from the same installed ESM module as the live source. The postinstall/build guard checks their source and runtime dependencies, including codec selection and the square-pixel transform. A MediaBunny upgrade requires reviewing the transform, candidate selection, returned configuration, cancellation patch and corresponding guarded hashes together; do not update hashes alone. The warm-up encodes one blank frame at the transformed programme dimensions before capture starts. It is a separate temporary encoder, not a second programme lane.

## Audio capture backpressure

The pinned source and ESM patches request a 64-frame native processor buffer for audio tracks only and return the encoder's completion promise from the audio writable-stream callback. This lets native stream backpressure wait for pending encoding and muxing instead of immediately accepting more audio. The existing eight-entry overload guard remains, as do the timestamp and silence-padding rules; the AudioContext fallback has no writable stream and retains that guard. Capture can still lose audio under sustained overload, and a requested native buffer size does not prove what a browser actually retains. This change has not established physical listening quality or full-session reliability.

After installation, run `node --test checks/mediabunny-audio-backpressure.test.mjs` from `apps/family-pilot`. It exercises the actual shipped class with controlled native capture and encoder gates, including the earlier callback behavior, closure, pause, rejection and the fallback. Run the existing cancellation and audio-format gates as well; qualify browser behavior separately.
