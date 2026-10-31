# Device and startup guidance

The family device mix includes phones, Windows laptops, Macs and iPads, with some older Apple devices whose models and system versions are unknown. This slice improves explanations and cleanup. It adds no decoder, media transport or device-support claim.

## Observable behavior

- Static, accessible startup instructions remain visible until the main app and configuration load successfully. Blocked, unparseable or failed app code cannot leave unexplained disabled buttons. The fallback itself needs no JavaScript.
- Unavailable or malformed configuration leaves startup instructions visible, with a refresh explanation. Refresh retains the invitation fragment. Configuration accepts the actual local rooted-path and production absolute WebSocket-URL shapes, including the AWS adapter that supplies no `signalPath`. Invalid supplied addresses, credentials/fragments, insecure WebSocket URLs on HTTPS, unsupported auth modes and participant bounds are rejected.
- Before a viewer joins, missing media-source, peer/socket, secure-context and required hash/randomness APIs produce a plain explanation without starting a join. Viewer checks do not require source encoders or native Ed25519. A source without screen-capture support receives a separate hosting explanation.
- The actual initialization MIME is checked only after source-signature, freshness, sequence and epoch checks. An unsupported signed format is rejected before media fetch or forwarding; room/peer resources are closed and the invitation remains available for retry. No HTTP media or native-HLS fallback is introduced.
- Managed and regular Media Source implementations are tried against the actual MIME. A rejecting or throwing preferred implementation can fall back to the other one. A capability declaration alone does not establish successful decode or audible output.

The welcome head is authenticated and checked before linking peers. Asynchronous fetch, append, play and peer errors retain their session generation, so an old operation cannot replace useful guidance or overwrite a replacement room's state.

## Adversarial findings and checks

The first startup validator required the local server's `signalPath`, but production supplies `signalUrl`. The critic identified that this would prevent the deployed app from opening. The corrected validator accepts both real adapter shapes. A second critic probe showed that an empty signalling URL still enabled Join; malformed-address, HTTPS and bounds cases were added and corrected before release.

The focused startup check covers blocked/syntax/evaluation failures, unavailable configuration, both real config shapes and malformed inputs, fragment-preserving refresh, missing required APIs, accessible status, 390-pixel layout, independent constructor availability, rejection and throwing-preferred fallback. These are controlled capability simulations, not physical older-device tests.

The separate critic initially supplied eight actual-UI scenarios: invalid signature before MIME probing; signed unsupported format in a welcome or later head; ordinary coordinator failure; and held fetch, append or play rejection after cleanup, including a rejected old fetch after joining a replacement room. Signed heads and UI handling are real; the held-operation tests explicitly substitute the peer/playout boundaries. They do not claim that a native decoder was forcibly stalled. The initial pass used an empty supplier fixture for some rejection scenarios. Parent review tightened it to include a host and signed media descriptors, count direct peer fetches, and exercise native peer-connection closure rather than inferring it from absent peers.

A simulated playback-close rejection then exposed an unhandled background promise: resources were partly closed but the UI remained joined without guidance. Leave now detaches its old resources and player before awaiting cleanup, handles that adapter failure, and limits final effects to its own generation. A native peer test exposed a second regression in the test-mode analyser/context detach order; those references are now cleared together before synchronous cleanup callbacks. Old statistics and media-intent events are generation-owned, and the replacement player does not inherit the old blob URL. A separately held old close is checked after a replacement join. These additional findings remain part of the final gate; the first nineteen-check pass predates them and is retained as an earlier candidate result.

## Final local acceptance

The frozen final candidate passed all nineteen checks at `.local/improvements/suite-2026-10-31T23-05-37-829Z/result.json`, including all eleven strengthened guidance scenarios, the native peer case, rejected and held close, original crypto/peer/capture/codec gates, and actual-fragment inspection. The official runner clears the diagnostic `GUIDANCE_CASE` selector so it cannot silently narrow this gate.

The independent critic recomputed all ninety healthy playback intervals: at least 29 frames and 0.99864 seconds of playhead advancement, tone above -53.752 dB and no window waiting events. Head/object delivery faults recovered; pause held exactly while six objects arrived; Stop drained for 14.275 seconds to actual ended, with both capture tracks ended and no page or cleanup error. Source checking, twenty-two core tests and four peer checks passed as well. The earlier nineteen-check candidate is retained separately and is not substituted for this later ownership fix.

The final critic found no open reproduced blocker within this slice. Exact merged/deployed-asset and public-smoke evidence remain separate release checks. Existing physical Apple-device sound remains [unqualified](portable-receiver-2026-10-31.md#additional-webkit-probe-av-not-qualified); these messages do not resolve that separate test result.

## Release evidence

[PR 9](https://github.com/ezzye/same-end-mark-2/pull/9) merged as `f3b67ef13ccc150a81c3706b21b480be5e06d822`. The downloaded Lambda archive contained exactly the reviewed handler, HTML and browser bundle. Independent reconstruction and public response hashes matched those files, including the bundled license notices.

The public generated-tab smoke passed 11 of 12 A/V samples and all 12 source-health samples, with zero sampled viewer errors or unexpected HTTP requests. The first tone sample was -62.603 dB, below its -60 dB threshold, despite 60 frames and 2.0027 seconds of playhead advancement. That miss remains recorded. Objects advanced by twelve; Stop, the 14.998-second room-start timeout, capture-track termination and normal cleanup passed. The waiting counter was already one at the first sample and remained one; its duration was not measured. This proves the stated smoke gate, not uninterrupted playback.

The release critic found no open blocker within this slice. Its scope is one generated captured tab and two Chrome contexts on one Mac, using the public control service. It does not repeat the earlier separate-network qualification or establish physical Apple-device sound. The owner could not yet try the optional iPhone test; physical-device acceptance remains pending.
