# First improvement: live playback stability

This is the first sequential feature in the [Mark 2 improvement programme](improvement-programme.md). Baseline: merged/deployed pilot `2451e9e948c4740f331b08ff7beb44d79cafcb9c`. The final local acceptance gate passed; release revision and public-service evidence are recorded separately after deployment. Mark 1 and the router runtime are outside this change.

## Reproduced cause and correction

Matching local real-tab capture traces reproduced the old empty-buffer interruption without any cloud media path. Complete fragments arrived in bursts with gaps up to 6.97 seconds. Video encoding remained regular while audio packets were released in five-second batches. The installed Mediabunny 1.65.0 resampler allocates a five-second conversion buffer whenever an audio format transform is requested, even when the captured format already matches it. The muxer waits for both open tracks.

Removing the forced stereo/48 kHz audio transform produced approximately two-second complete fragments and no post-start waiting in the matching 30-second trace. The one-second playback-start reserve was unchanged. Actual AAC support is checked against the first captured sample rather than a fixed preflight format or possibly inaccurate track settings.

A separate native-format test revealed a cold video encoder problem. On this Mac, the first realtime H.264 encoder accepted eight frames, then held its queue until about 2.78 seconds wall time. The live adapter dropped frames while its queue was full, leaving a video timestamp gap from about 0.40 to 2.75 seconds. Reversing the audio-format order reproduced the problem with a different format first, excluding an audio-rate-specific explanation. Removing video resizing and frame-rate sampling did not remove the gap. Preferring software encoding and separately preparing an encoder each avoided it in the diagnostic; software preference was not adopted.

The chosen correction prepares the browser H.264 path using one small blank native frame before the live capture clock begins. The app owns this encoder directly and closes it even when its flush never settles. This adds an explicit baseline AVC preparation requirement (`avc1.42001e`, 320×180) and a measured cold-start cost; it does not change the actual live codec selection or hardware preference. It is evidence for this browser/device, not a universal hardware guarantee.

## Findings from the independent critic

- Capability checks and source startup could remain pending after Cancel. Each startup phase now has an abort-aware deadline; late work cannot deliver objects into an abandoned session.
- Aborting a pending source start could queue finalization before cancellation. Cancellation now records its reason before cleanup, and the held-source regression requires cancellation with zero finalization calls.
- A fulfilled `play()` promise could falsely report playing during starvation. State now follows actual media events, including buffering, native resume and completion after buffered drain.
- Pausing while a play request was pending could later display an autoplay error. Pause/close invalidates that pending request; incoming objects cannot override pause.
- The first preparation implementation used a hidden library encoder whose finalization could not be cancelled. It was replaced by the explicitly owned native encoder.
- The dependency could create live video/audio encoders after a late capability result even though their source had already closed. A version- and source-hash-pinned installation patch prevents that construction and checks closure before initialization assertions.
- Shared AAC priming could retain both temporary codecs indefinitely when a browser flush stalled. One ten-second resource deadline now spans both flushes, closes both codecs on failure and permits retry. Cancelling one caller does not cancel another caller sharing the measurement.
- If the temporary AAC decoder constructor throws, the already-created encoder now closes too.

The exact patch, lifecycle distinction and upgrade/removal checks are documented in [the dependency note](../apps/family-pilot/docs/mediabunny-cancellation.md). Clean offline `npm ci` reproduced the patch and the existing full `npm run verify` passed.

## Acceptance evidence

All reports are private and ignored by Git. They contain numeric timing and synthetic-media diagnostics, not user capture, hosting capabilities, invitations or raw network addresses. Diagnostics are disabled by default, have a 4,096-entry cap and are available only when explicitly enabled through test mode. Test mode must stay on loopback and must never be publicly proxied; it is not an authentication boundary. Clock comparisons here are between contexts on one Mac; unrelated machines need clock-offset treatment.

The final native-audio candidate passed mono/stereo at 44.1/48 kHz, including missing or misleading track settings. Parsed MP4 metadata matched the first actual encoder configuration; live frames and decoded tone progressed; finalized recordings played; final fragments arrived; active source duration drift stayed below the unchanged two-second bound; initial audio/video packets had no gaps over 80 ms. The cold first case took about 4.80 seconds to start, and subsequent cases about 2.05–2.09 seconds. Evidence: `.local/pilot/audio-native-owned-preparation-result.json`.

The independent fault checks passed held/failed/unsupported native preparation, late capability release without new encoders, live H.264/AAC cancellation, held encoder/decoder AAC priming with cleanup and fresh retry, shared-probe ownership, and decoder-construction failure. App-level unsupported AAC and midstream format-change checks separately established visible failure and capture-track cleanup. These are distinct checks; a native-format matrix alone does not cover unsupported or changing formats.

Earlier candidate reports are preserved separately and do not certify a later runtime change. The final formatted runtime and corrected cancellation ordering passed the complete `npm run test:stability` suite: all thirteen sequential checks, with zero native-format failures and normal cleanup. Evidence: `.local/improvements/suite-2026-10-31T20-03-32-040Z/result.json` and its two detailed media reports. The full run took about 328 seconds.

The final real-tab playback gate observed three 30.11–30.15-second healthy windows, all ninety one-second intervals advancing at least 0.999 seconds with at least 29 rendered frames and fresh decoded 440 Hz tone above -53.75 dB. There were zero waiting events in those windows. Encoded-timeline lag was 3.32–4.16 seconds; that is not physical capture-to-speaker latency. Actual one-second metadata and four-second ordered-object delays recovered; the latter displayed buffering then playing. During an additional eight-second starvation fault, pause remained authoritative while five more objects arrived (playhead delta zero). Stop drained another 14.23 seconds to real media completion and ended both capture tracks. Browser errors were empty and cleanup passed.

The first aggregate attempt failed at browser-server teardown despite passing all media assertions. The startup fault harness now uses a separate serial Chrome process per fault, restores its mocks and verifies actual late resume completion. The final aggregate passed without forced browser termination. This does not establish the cause of the earlier remote shutdown interaction. In the forced fallback-source checks, the dependency's audio context was observed suspended, not closed; this is not a claim that every underlying browser object supports cancellation.

The sequential suite writes a new evidence directory for every run. Its six-minute per-check supervisor timeout stops a stuck check and fails the suite, but does not guarantee cleanup of descendant browsers if that harness never reaches its own cleanup. Normal and injected-failure teardown are checked within the browser harnesses; a supervisor timeout needs a separate owned-process cleanup audit. This local runner does not create paid cloud resources.

## Limits and next step

Local fixtures and fault injection do not establish separate-network/NAT coverage, physical Windows/iPhone acceptance, relay readiness, long-event endurance or owner acceptance. Overall superiority to Mark 1 requires matched sources, participants, quality and faults with interruption/recovery/resource measurements; passing more tests is insufficient. This feature introduces no CDN, HTTP programme-media handler, cloud media server, quality adaptation, social storage or DRM bypass.

The next feature may begin only after this feature's final critic, regression and release gates close. It will isolate session ownership and recovery boundaries before adding independent audio resilience and the authorized social capabilities.
