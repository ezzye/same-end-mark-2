# Bounded signalling batches for independent sound

The independent-sound preview uses separate picture and sound connections. In the ninth paid network attempt, the desktop-hint viewer's retained startup trace showed four descriptions followed by four routed ICE candidates at roughly half-second intervals. The last candidate was observed at about 4.25 seconds; picture and sound were playing after about 5.3 seconds. This sequence is consistent with the existing signalling pace contributing to startup time, but it does not establish a precise cause of the playback result. The trace uses browser-reported events, not physical device or listening measurements.

The candidate allows the coordinator to advertise an optional v2-only batching capability. When advertised, the sender coalesces signals for 150 ms when idle, then sends up to eight current signals for one participant in a single envelope. Actual writes remain at least 500 ms apart. The existing per-target priority and ordering, expiry, ownership, queue-count, byte and message-size limits still apply. The coordinator validates every item before forwarding any of them and checks current membership again before each individual post. Recipients receive the existing ordinary signal frames, so an older receiver need not understand the batch envelope. The local coordinator and older cloud configurations leave batching off; ordinary v1 signalling remains unchanged.

A batch is not an atomic delivery or acknowledgement. Earlier valid items may have been delivered if a later post fails, and concurrent coordinator invocations do not promise network FIFO. The change does not alter media transfer, create a cloud media origin, relax playback thresholds or guarantee faster recovery on every network. A ready supplier or a stable signal order is not a substitute for successful ICE negotiation and actual playback.

## Controlled evidence

The candidate passed 383 unit checks, 44 control and authority checks, type checking and build. Its focused queue, authenticated backend and app checks passed 78 tests. In a controlled test of the actual queue and authenticated backend, two recipients each needed picture and sound descriptions and routed candidates: the original queue delivered three of eight signals by one second; the batching candidate delivered all eight using writes at 150 and 650 milliseconds. This is simulated control-path evidence, not a native playback or WAN result. The original queue fails that new regression test.

The fresh frozen local regression, native capture/forwarding, native UI and peer gates are in progress at this checkpoint. Merged release, public-service qualification and a fresh separate-network test on this candidate remain pending. Their results must be recorded separately rather than inferred from the controlled signalling test.

## Retained network evidence

The eighth and ninth paid attempts remain failed overall. In the eighth, ordinary A/V passed both remote viewers, while both preview viewers exceeded the consecutive-gap gate after Leave and Join. In the ninth, ordinary A/V passed both viewers at 87/90 sampled windows with at most two consecutive gaps. The preview mobile-hint viewer passed 86/90 with at most two gaps and a 4.009-second sampled recovery; the desktop-hint viewer had 84/90 with four consecutive gaps and an 8.007-second sampled recovery, so the whole preview failed. Source-health coverage recorded 94 and 93 observations for the two cases. All nine attempts' temporary resources were independently verified removed.

The remote viewers were Linux browsers, including an emulated mobile hint; they do not establish performance on physical family devices, physical audibility or full-event reliability. The paid allowance is cumulative, and actual invoice cost remains unavailable at this checkpoint.


## Owner-requested manual handoff

The candidate passed 383 unit checks, 44 coordinator/authority checks, type checking and building. The fresh native diagnostic component passed against its exact classifier. The owner then requested manual testing instead of further automated app/paid testing. The running full regression was stopped before completion; no full/native/public/WAN pass or release is claimed for this candidate. The code is preserved on the separate `fix/signal-batching-20261101` branch. The currently deployed app remains PR 22, `d734c9a` / `4de30f3c`; the [manual family trial](manual-family-trial-2026-11-01.md) uses ordinary mode with the preview off.
