# Experimental independent-audio packaging

Status: opt-in local proof passed its frozen local and independent critic gates. Normal app publishing does not enable this path. Independent sound during picture loss remains a later protocol, transport and playback feature. Exact release qualification remains separate.

## Boundary

The experiment taps the same already encoded AAC packets that feed the original muxed A/V output. It creates an auxiliary audio-only fragmented MP4 without adding an audio encoder or independent capture clock. Experimental objects are local evidence objects; they do not enter `semk2-pilot/1` descriptors, signed heads or peer transfers. Video-only capture skips the experiment explicitly.

The auxiliary path owns its startup, serial queue, failure and completion. Primary startup, final media delivery and Stop must not await a stalled auxiliary operation. The caller can separately await the experiment's settled status. Configuration and track-selection failures before ordinary startup must also settle that handle.

## Gates chosen before measurement

- Retain exact encoded AAC packet count, order and bytes, including the leading packets and decoder configuration. A default packet clone aliases buffers, so queued packet data, known side data and the configuration description require explicit copies that honor view offsets.
- Compare corresponding actual demuxed AAC timestamps and durations within two samples at the actual sample rate. This tolerance cannot excuse a missing prefix or a different time shift.
- For a deterministic shared-timestamp reference, require absolute flash/tone marker offset at or below 100 ms at the initial and later marker, and change in offset at or below 50 ms. Record video-frame, AAC-frame and decoded threshold resolution. This is a local engineering gate, not a claim about human perception, physical speakers or capture-clock alignment.
- Inspect real initialization and fragmented MP4 timing, including track time bases, decode times and edit lists. `onMoof` reports a fragment minimum across tracks; rounded object times and matching callback timestamps alone do not prove audio alignment.
- Preserve negative, zero and positive first-timestamp cases, a late-start control that detects omitted leading packets, four browser-generated audio input formats and the normal app's existing regression gates. These four format checks use canvas/Web Audio streams and the native encoder; they do not select a physical screen or exercise the browser's screen-sharing picker.

The marker gate applies to the nominal shared-timestamp reference. The deliberately shifted timestamp controls test matching muxed audio timelines, not an assertion that intentionally offset audio is aligned with unshifted video. The zero case calibrates priming in a separate encoder run before deriving its verification input; the resulting first timestamp must still pass a one-sample zero check. Earlier fixed-offset observations remain historical evidence.

The [MSE ISO BMFF initialization requirements](https://www.w3.org/TR/mse-byte-stream-format-isobmff/#iso-init-segments) specify support for a single rate-one edit mapping media composition to movie presentation time. That requirement is not a test of an installed browser. A later independent audio renderer must verify the actual native MSE edit/priming mapping and output; matching results from the library demuxer do not substitute for that playback qualification.

## Isolation findings

The critic identified and prompted fixes for waiting on auxiliary start and finish in the primary path, setup exceptions that could leave a false running status, incomplete buffer accounting and handles left idle when no audio or early source failure prevented startup. Independent regression probes challenge primary delivery under held auxiliary boundaries. Final frozen evidence and release checks are still pending.

## Resource and scope limits

The experiment is single-use and has explicit finite bounds: 256 queued packets, 2 MiB of queued packet/configuration bytes, five seconds of queue age, 256 KiB per packet including known side data, a 4 KiB decoder description and 16 MiB of retained output. Size checks precede packet copies. It supports validated indexed AAC-LC configuration and fails unsupported forms without changing primary media.

The retained output limit makes this an inspection experiment, not a long-event recording or production audio-delivery queue. Finished output remains locally available to its caller. Failure or cancellation releases branch-owned references; if a library operation ignores cancellation, its own references and cleanup are not proven released. In particular, a permanently held add can retain one bounded in-flight packet in the library, in addition to its own internals. Settled status is not a native-resource cleanup certificate. The encoder callback's ignored return does not supply backpressure.

Physical Apple-device sound, household networks, independent sound under picture loss, autoplay, clock drift over a full event and A/V recovery are not qualified by this experiment. Those require subsequent explicit profiles, bounded parallel transfer, independent playback and their own evidence.

## Frozen local evidence

The final candidate passed all twenty-seven checks at `.local/improvements/suite-2026-11-01T00-25-10-765Z/result.json`. TypeScript, twenty-two core tests, four peer checks, the pinned dependency build guard and document validation passed. The independent critic recomputed the raw timing and regression results and matched all eighteen runtime/build inputs to the frozen source manifest. Diagnostic selectors are cleared by the official runner.

The calibrated reference observed first AAC PTS -0.044 seconds in a separate encoder run and selected +0.044 seconds of input offset for the subsequent zero verification. Negative, nominal-marker, zero and positive cases each retained 238 callbacks, 238 primary packets and 238 auxiliary packets, with ten auxiliary fragments. Corresponding demuxed timestamps and durations differed by zero, inside the predeclared two-sample tolerance. The deliberate late-start control retained 238 primary packets and exactly 228 auxiliary packets, detecting the omitted ten-packet prefix. Nominal decoded flash/tone offsets were zero and -0.000667 seconds; change in offset was 0.000667 seconds. This reference has 50 ms video-frame spacing, 1 ms audio threshold windows and 21.333 ms AAC frames; its input timestamps are explicit, not physically captured clocks.

The four generated Web Audio input profiles also passed exact callback/demux/status counts: 48 kHz mono/stereo had 239/240 packets and 44.1 kHz mono/stereo had 220/221 packets. Final corresponding timestamp and duration differences were zero. Earlier candidate measurements, including a one-sample duration difference, remain retained rather than substituted for this final result.

The isolated publisher probe used five fresh Node/browser processes: no auxiliary, healthy auxiliary, and held auxiliary start, add or finalization. Every measured case delivered final primary objects, completed normal shutdown and had zero remaining descendants among those observed at its cleanup snapshot. Primary Stop took about 29–34 ms in those cases; this is a finite observation, not a general latency guarantee or whole-lifetime process inventory.

Grouped diagnostics remain **failed**: running multiple contexts in one browser exceeded the ten-second browser-server shutdown deadline, including a three-session control that never created the experimental handle. One fully instrumented baseline identified updater descendants; those verified owned processes were terminated and then absent from the audit. Some earlier grouped runs retained survivor counts without identities, so their eventual cleanup cannot be confirmed. This supports a non-auxiliary-specific shutdown condition, not proof that every auxiliary lifecycle is leak-free. The isolated-case gate does not replace clean repeated-session or full-event qualification.

The existing A/V regression passed 90/90 healthy intervals: at least 29 frames, 0.999575 seconds of playhead advancement, tone above -53.142 dB and zero waiting events. Head/object delays recovered, deliberate pause held while six objects arrived and Stop drained for 14.25 seconds to actual ended with both source tracks stopped. No page or cleanup errors occurred in that regression.
