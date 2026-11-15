# ADR-061 — Bounding the capture origin by observation

Status: patch on `63eaa5a` (PR #306), 15 November 2026. Not merged, deployed or released. Component checks only. **Not run on a real capture**: the Linux VM has no Chrome with an H.264 encoder. The two Mac Chrome captures that showed the fault must be repeated before this is relied on.

## Problem

The contextual recorder (`src/clip-context-moments.ts`) keeps a retained video window only if it can place media time zero on the capture clock to within four seconds (`CAPTURE_CLOCK_MAX_SPAN_MS`). It took the lower bound before the publisher was created and the upper bound when the first object arrived. That span included encoder preparation, pipeline start and the wait for the first two-second fragment. On the Mac the first fragment arrived 4.61 s after startup, the recorder declared the clock uncertain, fell back, and never established its retained window.

## Decision

Keep the four-second limit. Measure the origin more closely instead of allowing more uncertainty.

`PublisherOptions.onMediaOrigin` (`src/contracts.ts`) reports two moments from `src/media-source.ts`: `earliest`, immediately before the encoder pipeline starts reading the tracks, after encoder preparation; and `latest`, when the first encoded video packet is seen. Media time zero was captured between them. The recorder uses them as the bounds, less a 250 ms margin on the lower one for a frame the browser had already buffered. The lower bound never moves before the recording began, each bound is taken once, and a publisher that does not report them is handled exactly as before.

A tighter span also reduces the uncertainty carried in signed programme positions, which is derived from the same two bounds.

## Checks

`checks/clip-context-moments.test.mjs`: a start shaped like the Mac trial (2.1 s preparation, first packet 0.31 s later, first fragment 2.2 s after that) keeps its retained window with bounds 1,850 ms and 2,410 ms; the same start without the observations still falls back; a first packet more than four seconds after pipeline start still falls back; the margin does not precede the recording.

## Not established

Whether real Chrome delivers the first encoded packet promptly after `output.start()`; the 250 ms margin against real buffered frames; a playable one-minute history; the memory budget under motion. The existing limits (60 seconds, 6 MiB) are unchanged. Local retention is not extended.
