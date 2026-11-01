# Soundless screen capture

This is the first bounded audio-resilience slice. It supports a cast that starts without a shared sound track. Independent audio delivery during picture loss, audio-only fallback and quality adaptation remain separate features.

## Need and comparison

The preceding Mark 2 runtime (`f3b67ef13ccc150a81c3706b21b480be5e06d822`) requires both live video and live audio. Browsers may return a screen or window without shared sound, so that requirement prevents a useful picture-only cast. Absence of a track is different from a sound track whose samples are currently quiet, or a selected track that has ended.

The pinned Mark 1 source (`762cf3dc667afa4377e3b559cd3218c83084d42a`) supports soundless input in `resilience-capture.js` by making a synthetic silent audio clock. Its capture module also supports video-only outputs. Mark 2's intended behavior is a genuine video-only H.264/fMP4 stream, with no audio encoder or synthetic audio clock required. This is a functional comparison of the stated code paths, not a measured stability ranking.

## Acceptance boundary

- Choose and retain the initial video/audio track objects before startup waits. An initially absent audio track permits picture-only publishing; a selected but ended audio track fails. Later track additions do not silently change the cast profile.
- Preserve capture-ended cancellation, late-operation ownership, ordinary Stop/finalization and Leave/cancel behavior. A selected audio track ending remains a failure of that selected A/V capture.
- Explain picture-only capture to the source and viewers. Viewer profile declarations come from the accepted source-signed initialization format; they do not assert decoded or audible sound. Unknown declarations must not be labelled soundless.
- Retain the existing metadata version, signature/integrity checks, immutable peer objects and bounded caches/queues. The existing `muxed` track identifies the MP4 container timeline; its actual codec declaration distinguishes video-only from A/V.
- Qualify actual generated capture, peer delivery and rendered frames, with separate pause, rejoin, final drain, cancellation and teardown evidence. Keep baseline failures and all pre-existing regression gates.

## Capture selection and consent ownership

Encoding uses a frozen selection of the initial video and optional audio track objects. Preview receives a separate stream, and later additions cannot silently change the encoding profile. The app separately retains consent ownership through an idempotent release function. It stops every initially returned track, event-observed addition and track still present at release, and removes the observer. The standalone publisher API continues to leave caller-owned tracks to its caller.

The critic reproduced a cancellation leak when the selected track was removed from the mutable returned stream. Stopping only current stream members missed that still-live selected screen track. The fixed owner retains the initial set independently. Additional probes cover an initially extra track later removed, a selected track removed, a later track still present and a simulated browser-event addition later removed, plus listener release and repeated cleanup.

There is a precise synthetic-mutation limit: script can add and remove a never-selected caller track without emitting `addtrack`, so the app cannot observe that track after removal. The [Media Capture and Streams event summary](https://www.w3.org/TR/mediacapture-streams/#event-summary) explicitly excludes direct script modifications from those events. The separate negative probe preserves this behavior, labels that unobserved caller track outside the consent owner and stops it in the test. The product does not wrap browser mutation methods or claim to discover arbitrary invisible caller tracks. This limit does not excuse failing to stop the initially granted capture.

## Focused evidence before the final regression gate

The baseline actual-UI attempt failed before joining with the requirement for screen and shared sound. The new generated-tab check uses actual `getDisplayMedia` with audio excluded, normal local peer connections and three Chrome contexts on one Mac. Host audio encoder and audio context constructors are blocked during this path. Each of two viewers passed all thirty one-second samples: minimum 29 rendered frames and 1.0018 seconds of playhead advancement, with zero waiting events, pauses or errors. The check's predefined minimums are 15 frames and 0.8 seconds in every interval, not an aggregate frame count. An earlier weaker aggregate-only candidate is retained separately.

Both viewers received objects 2 through 17 during the observation and at least one viewer forwarded verified objects. Deliberate pause and rejoin passed. After Stop, the source tracks ended and the continuing viewer reached native `ended` at current time equal to duration, 39.866666 seconds. This is native media-element evidence, not a claim that every frame reached a physical display.

The independent critic demuxed the actual initialization and media bytes with a separate MP4 input and found exactly one video track and zero audio tracks. That publisher ignored audio added after a held capability check while its audio APIs were denied. Other probes check already-ended selected audio, selected audio ending during held startup and after encoding starts, and video ending during held startup. Signed-profile checks use the actual signature verifier and UI with synthetic signaling: invalid signatures cannot change the profile, unknown formats stay unknown, Leave resets it and an old-room head cannot overwrite a replacement room's profile.

## Status

The final frozen candidate passed all twenty-three regression checks at `.local/improvements/suite-2026-10-31T23-42-56-176Z/result.json`, plus TypeScript, twenty-two core tests and four peer checks. The independent critic found no open reproduced blocker within this slice.

The final run is separate from the earlier focused example above. Each viewer again passed 30/30 intervals: minimum 29 and 30 frames respectively, both at least 1.0015 seconds of playhead advancement, zero waits/errors and fifteen additional received objects. Native playback ended at current time equal to duration, 39.799999 seconds, with source tracks stopped and no cleanup error.

The existing A/V regression passed 90/90 healthy intervals: at least 29 frames and 0.998075 seconds of playhead progress, tone above -53.742 dB and zero waiting events. Injected head/object delays recovered, pause held exactly while six objects arrived and Stop drained for 14.27 seconds to actual ended with both source tracks stopped. No page or cleanup errors occurred.

Exact merged/deployed files and both public-service smoke profiles remain separate release gates. This is generated content in Chrome contexts on one Mac; no new physical-device or separate-network claim is made. The optional owner iPhone test could not yet be attempted; Apple-device sound remains unqualified.

## Release qualification

[PR 10](https://github.com/ezzye/same-end-mark-2/pull/10) merged as `277e08e20b276b1b0cc5bd34897f7e00bd35c0d9` and was deployed. An independent reconstruction of the handler, HTML and browser bundle, including complete bundled license notices, matched every file in the downloaded Lambda archive. The public HTML and JavaScript hashes matched those same files.

The two release profiles ran separately against the deployed app:

| Profile | Recorded gate | Result |
|---|---|---|
| A/V | At least 10/12 simultaneous picture/time/tone samples, independent source health, objects, Stop, startup deadline and cleanup | 11/12 A/V and 12/12 source health. The initial tone was -62.628 dB, below -60 dB, despite 60 frames and 2.0033 seconds of progress; that miss remains retained. Waiting counter 1→1, duration unmeasured. |
| Picture only | Host audio APIs absent; one browser-video capture track, signed-profile notice, advancing picture/time, source health, native final drain, Stop, deadline and cleanup | 12/12 picture and 12/12 source health, twelve additional objects. Native `ended` at current time equal to duration, 28.933333 seconds. |

Both profiles had zero sampled errors or observed unexpected HTTP requests; capture termination, timeout and normal cleanup passed. The independent release critic found no open blocker in this slice. The picture-only result is not an audio pass. Neither profile establishes uninterrupted full-event playback, physical Apple-device sound or a new separate-network qualification.
