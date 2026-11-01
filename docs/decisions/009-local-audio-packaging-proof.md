# 009 — Local proof before independent audio delivery

Date: 1 November 2026. Status: released in PR 11 at `61917f545a42638bd6c50c32d88d87910ed71f62`; opt-in local experiment only.

Independent sound delivery needs a common source timeline before adding separate signed tracks, transfer scheduling and playback. This stage reuses the primary publisher's encoded AAC packets, explicitly copying their data and configuration into one bounded auxiliary audio-only MP4 muxer. It adds no capture clock or audio encoder. Normal app publishing supplies no experimental handle and retains the existing muxed profile.

The primary publisher never waits for auxiliary startup or finalization. Experimental failure settles its own outcome, and absence of audio or early primary failure must settle a supplied handle. Each publisher requires a new single-use handle. Finite queues/output and unsupported-configuration failure are explicit; settled status does not certify release of a library operation that ignores cancellation.

Experimental objects remain local and never enter the existing `semk2-pilot/1` object or signing path. A later live profile requires a new decision covering signed track identity, per-track sequence spaces, time mapping, priorities, late join and playback. No independent live-audio or physical-device claim follows from this proof.

The [foundation evidence](../audio-remux-foundation-2026-11-01.md) records packet/count, priming/edit, decoded marker, fault, source-isolation and normal-path regressions, including retained grouped browser-shutdown failures and process-observation limits.
