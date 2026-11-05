# Automatic private card delivery — 5 November 2026

Status: candidate qualification passed its stated local scopes; merge and public deployment checks remain pending.

The owner requires a single automatic stream, rather than a quality-mode choice or a separate speech-model preparation step. [ADR-032](decisions/032-automatic-delivery-defaults.md) records the policy and privacy boundaries.

## Implemented candidate

- A local, optional peer-engine observer reports unique hash-verified remote payload over monotonic time. It excludes cache-only delivery from rate learning and rejects stale engine/path observations. It does no per-fetch work when disabled.
- The delivery policy separates successful rate observations, adaptive tokens and a conservative 30 MiB whole-object automatic-admission ceiling over five minutes. Failed started downloads remain charged. This is not a wire-traffic, device, ISP-capacity or manual-download cap.
- Automatic video can wait and retry rather than disappearing after a slow probe. At an idle automatic boundary, the app can select available sound from that moment or an earlier card. Pictures and text continue independently. Automatic audio releases the video hold at its natural boundary; it does not resume a user pause or interrupt a manual choice.
- Audio and image failures retry with bounded backoff on the same supplier. An aborted operation holds its real download slot until underlying work settles. Local-only retrieval rejects if the copy disappeared.
- Selecting a live tab with sound starts the disclosed local English model preparation automatically. Host controllers apply default preferences; chosen opt-outs survive reconnect/leave. Two delayed retries handle transient preparation failures. Caption catch-up is bound to the same selected source and sampled clip audio, not a retained clip from another source.
- The shared sound control remains accessible during audio-only playback and starts both players muted. It invokes the currently owned ready element within the trusted gesture, while respecting deliberate pauses.

## Recorded candidate evidence

The final component aggregate passed 1,040 tests, and the coordinator/API aggregate passed 74. A prior aggregate failed one obsolete audio-reset assertion; the updated requirement preserves that opt-out and the full aggregate was rerun. An app cancellation fixture was also corrected to use an immutable card, matching signed production cards.

The third generated peer-component trial passed with 1,968 frozen inputs unchanged, one owned Chrome for Testing 156.0.8078.73, closed server and empty final shaper queue. A shared bounded application-channel queue began at 30 KiB/s; this is not an ISP simulation. Its results include:

| Observation | Recorded result |
| --- | --- |
| Cold video probe | Timed out after 20.369 seconds; 573,440 verified partial bytes; no playback URL or complete cached clip |
| 300 KiB audio | Decoded waveform peak 0.3662 and advancing muted playback |
| Same-peer rate improvement | Automatically retried video decoded non-black pixels and advanced |
| Peer picture | Decoded 160×90 JPEG with verified remote completion |
| Cache replay | Zero remote bytes and unchanged rate estimate |
| Delivery rate change | About 262,144 → 58,856 → 160,500 bytes/s across high/low/high phases |
| Ownership and path | User pause/manual choice survived; path reset observed; stale generation left zero estimate |

One queued shaper message was discarded; this is not loss-free evidence. The first component attempt failed before media because the fixture chose the wrong initiator. The second completed its early media cases but failed a fixture pause race; the third waits for the actual native pause event. Failed receipts remain separate.

A separate full-app default-flow trial passed all twelve checks with 1,983 complete external frozen inputs unchanged. Candidate app bundle SHA-256 was `07e177aaf2d771d97b5898aa8eb95324c11c9650c358a61e91af0ff04d2fc208`. It selected a generated canvas tab and synthetic narration through real display capture, without checking enrichment options or preparing the model manually. Host ASR asset requests were eleven; viewer requests were zero, and no model request occurred before capture. Real local speech produced peer-delivered video/image/audio/transcript/commentary cards. The commentary provider was deterministic and local.

The first and a different later automatic video were visible within a 1280×720 viewport. Decoded video was 640×360 with changing pixels and advancing time; the trusted sound control produced analyser RMS 0.1902 with a running audio context. Both clip-caption and commentary requests carried validated signed text proofs. Capture tracks stopped and the owned browser cleanup audit passed. These measurements do not establish physical speaker output.

## Full-app slow-path and shared-pause correction

The third full-app shaping run passed fifteen checks with all 1,984 external frozen inputs unchanged, zero reported errors and owned browser/server cleanup. Its final candidate app bundle SHA-256 was `dc3a7ff8f11037240a3c6bebd39adcd0bea69704e2eed2209dc20c5ab6748684`. The test used a changing high-entropy generated canvas to establish a real size separation: first video 579,175 bytes plus a 2,246-byte manifest; corresponding audio 47,182 bytes. Both are actual encoded assets, within existing object bounds.

All host data channels shared a test-only 4 KiB/s application-send allowance. A cold video probe showed positive piece-verified progress and timed out. The app selected and played unmuted audio by itself, with advancing time and analyser RMS 0.0176. The test then changed only the shared send rate to 2 MiB/s. Audio ended naturally and the stream automatically showed fully visible moving 640×360 video, with no observed simultaneous video/audio playback and the same single peer connection. The recovered video is not independently attributed to fresh post-change remote video bytes; this is automatic playback resumption after a rate change, alongside the separate actual remote-object component evidence. Both local deterministic AI purposes and all five media/text card types were observed. Host model requests remained eleven and viewer requests zero.

The shaper recorded zero queued bytes before restoration and zero discarded bytes in this run, with a peak queued payload of 25,090 bytes. Its general restore operation may discard pending work; an empty final queue alone is cleanup evidence, not delivery evidence.

The prior full-app shaping attempt timed out waiting for automatic sound. Its original simple canvas may have compressed enough to deliver video without needing fallback, but its failure diagnostics were unusable, so the cause remains inconclusive. Its failed receipt was preserved. The corrected fixture records actual media sizes and bounded five-second state samples and uses an independent failure-diagnostic deadline.

A confirmed image deadline mismatch was also corrected: normal policy-admitted automatic images now have sixty seconds, while image probes and manual loads retain ten. Tests include a valid normal image completing after eleven seconds and a stalled image stopping at sixty.

The critic identified a shared pause edge: expiry of paused audio could release video back to automatic play. Owned native/explicit audio-pause callbacks now preserve the viewer pause across expiry, removal and reconnection. Only an explicit playback action restores automatic viewing, and video stays held until audio releases. The actual app-wiring test and paired-player tests cover resume, expiry/removal and ordinary natural completion.

## Reproduction and remaining gates

Run `npm run check` and `node checks/independent-unit-suite.mjs`. The component native runner is `checks/adaptive-media-browser.mjs`, with absolute `ADAPTIVE_BROWSER` and exact `ADAPTIVE_BROWSER_VERSION`. The default app runner is `checks/automatic-stream-browser.mjs`, with absolute `PILOT_BROWSER`, exact `PILOT_VERSION` and a fresh absolute `PILOT_REPORT`. Build and verify all pinned ASR assets first. `PILOT_SHAPED=1` selects the separate full-app application-channel shaping configuration. The operator must freeze every source, dependency, vendor, model and built input externally, verify after the run, and retain terminal reports and owned-process cleanup.

The existing audio/storage/cadence/reader regression fixtures use explicit speech/AI opt-outs to retain their isolated-media configurations; their results do not establish the new default experience.

Deployed public checks and live generated-text provider proof are pending for this candidate. The longer resource-growth target, recurring source publication/availability gaps, phone viewport behavior, physical devices/networks/speakers and owner enjoyment remain open. Publisher limits and missing peer copies are separate from bandwidth and must not be labelled as capacity failures. The queued moment-focused still feature is separate and unreleased. No paid test computers or cloud-media fallback were added.
