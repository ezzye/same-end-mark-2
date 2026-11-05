# ADR-031: Continuous local recording for contextual video cards

Status: implemented; generated-media source/native qualification recorded below. Deployment and owner acceptance are separate gates.

## Problem

Independent ten-second drafts can cut a commentator's description or the action in half. A selected draft can overlap an event without showing enough of its build-up or outcome. The card stream needs playable video containing that context while retaining one simple sharing flow.

## Decision

Keep one screen-and-sound selection and one continuous local encoder. Retain its finalized, keyframe-aligned fragments in a bounded rolling ring. Share the first short baseline and later regular baselines without requiring transcription. Optional transcript cues request approximately ten seconds before and after their uncertain source interval. A local exporter copies consecutive AVC/AAC packets from the same recording into an independent clip, using one common presentation origin. There is no media upload, server-side encoder, new viewing mode or wire format.

The exporter validates actual packet continuity, track configuration, edits and keyframes. The producer checks the actual exported duration and bytes before publication: at most forty seconds and three MiB, including manifest headroom. Unsupported recordings switch internally to the existing short-draft producer after the continuous encoder and its in-flight work settle. Terminal fallback failure ends sharing and releases the master capture.

The local source clock is a bounded interval, not a match clock. Selection expands the cue interval rather than inventing an exact capture instant. Captions identify the approximate beginning of the selected recording. Missing lead-in, missing follow-through or a context window limited by duration is labelled partial. A clip recorded near the start of sharing cannot claim a full ten-second lead-in. Cues and their labels remain fallible audio hints, not confirmed goals or scores.

For optional AI clip descriptions, the source samples up to twenty seconds of the completed clip's decoded audio around the selected cue. The exact sample ranges and parent manifest remain in the existing signed evidence. Invalid local focus data falls back to the established bookend sampling. AI still receives sampled transcript text only; it does not see or verify the picture.

## Ownership and bounds

- The user-selected master stream belongs to the controller; encoder and fallback streams are clones. Stop, source loss and room expiry release owned capture tracks.
- The retained ring, queued selections, pinned export input and ready export output share a six-MiB logical `MediaInput` payload budget, at most sixty seconds and sixty-four media fragments. This is not a whole-browser or peak-allocation limit: demuxer, encoder and exporter working buffers are separate.
- Only one export/publication runs at a time, with at most two waiting selections and bounded cue deduplication. Old asynchronous work blocks restart until it actually settles; it cannot publish into a later source session.
- Continuous and fallback publication share the existing six-attempt rolling five-minute allowance across stop/restart. Viewer automatic-download allowances, parent/audio/image caches and optional disk retention remain separate.
- Selected clips use the normal source-signed card, manifest, hash verification and direct peer data channels. Availability does not guarantee a connected supplier still has the bytes.

## Qualification

Source tests cover missing and early context, packet discontinuities, unsupported edits, strict actual output bounds, delayed cancellation, fallback termination, memory ownership, shared attempt limits and focused-caption lifecycle. Generated-media native checks must establish actual uninterrupted frames, decoded sound, source-clock association and real peer transfer; structural MP4 parsing and fake media elements do not establish playback.

Retain failed receipts and their explanations. The candidate is not a released improvement until its exact source, built artefact and deployed public checks pass independent review. One-Mac browser contexts do not establish physical Android/Windows/Mac compatibility, separate household networks, physical speaker audibility, a full match or owner acceptance.


## Retained diagnostics

The initial generated-window prototype decoded its three scenes but failed cleanup, then stronger checks exposed capture setup and test-observer errors. The observed tab capture was 1280 × 520 although the page viewport was 1280 × 720: the test had read a black letterbox as its barcode. Corrected coordinates use measured capture geometry. The frequency observer also initially inverted the FFT bin formula; measured waveform energy alone did not establish the expected tones. Those failed receipts remain failed.

The first actual-controller peer runs revealed a production validation error: publisher fragment times and demuxed presentation times differ by a validated AAC edit offset. A measured 2,112-sample edit at 44.1 kHz produced a first presentation packet at about −47.9 ms while the declared fragment began at zero. Validation now compares raw packet time using the edit bound to each MP4 track ID and timescale; remuxing retains one common presentation origin. Nonzero video edits are rejected, avoiding an unsupported cue-clock mapping. No acceptance tolerance was increased to accommodate the error.

The candidate passed 945 component checks and 74 coordinator checks. The first successful generated peer fixture used the actual continuous controller, signed clip room and peer data channels; its selected window lasted 26.051 seconds, with an 80 ms maximum observed media-frame gap and two 40 ms measured A/V transitions. The transcript cue was deliberately synthetic. That first report predates the final video-edit guard. Fresh final-source controller/peer verification passed all six checks after the guard. The normal app passed all eight automatic-video checks and all nine generated-football checks. Its selected recording covered approximately 7.25–41.26 seconds of the fixture, including the known 24–36-second scene; sampled speech supported a reported score, without recognizing a goal announcement or new lead. Deployment qualification remains a separate receipt.


## Visible playback and long sessions

An app-level cadence test found a second video advancing normally below the phone viewport. A shorter diagnostic traced focus and scrolling through replay and resume. Visibility had been inferred from the entire card even when its actual video remained visible; large card content could therefore disable automatic following. The stage now reveals and measures the actual media element. The failed receipts are retained. After the narrow correction, three consecutive automatic videos appeared visibly with sound, at 60.021- and 60.443-second intervals. Tests also preserve explicit reading/typing and an unexplained reader scroll queued before a no-op card update. A broader proposal to mark every update's scroll position as owned was rejected and reverted because it could mask reader intent.

Mediabunny 1.65.0 releases encoded sample payloads after each fragment, but retains finalized chunk/sample metadata until capture ends. The logical six-MiB recording ring does not cap that cumulative indexing metadata. Local and deployed rooms normally expire within four hours, and capture validity checks both wall and monotonic deadlines. There is no measured per-sample heap cost, full-match memory soak or demonstrated device failure. Full-match readiness requires longer-session evidence; periodic encoder rotation or a smaller recording lifetime would need their own seam, cue-clock and lifecycle qualification. This release's generated clips and short family trial do not establish that acceptance.
