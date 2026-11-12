# ADR 054: Prepare idle programme players during a sound gesture

Date: 12 November 2026

**Status: accepted design after independent source review; actual application qualification remains a separate gate.** This decision supports [ADR 041's goal pyramid](041-audio-first-goal-pyramid.md), especially GP-PLAYBACK and GP-AUDIO, alongside the retained-position protections in [ADR 052](052-saved-audio-deadlines.md) and [ADR 053](053-native-audio-reconstruction.md).

A viewer's first Join gesture prepares the four persistent programme elements: primary and alternate live audio, recorded video, and recorded clip audio. An explicit sound-enable gesture may make the same best-effort preparation. Each eligible element is played and immediately paused synchronously in the gesture; a rejected play is handled. Only paused elements without a source attribute, current source, source object or source child are eligible. Loaded or active media is left alone, and preparation does not change source, position, mute or volume. Existing programme ownership, deliberate pause, sound preference, saved cursor and return reservation remain authoritative.

## Evidence and limits

The earlier browser operators used Playwright page evaluations for passive observation. The pinned Playwright implementation supplies user activation to those evaluations, so their observations cannot establish behavior without renewed activation. This corrects that interpretation; the earlier run records remain preserved.

A separate strict-policy diagnostic used a fresh context per case and non-gesture observations. After more than six seconds and observed inactive user activation, the primary-only initial gesture was followed by a video pause on unmute and an alternate-audio play rejection. In the other case, synchronous play and pause of all four source-less elements during the initial gesture was followed by successful unmuted video and alternate-audio attempts. This is evidence for a local browser mechanism, not proof of the cause of any particular application failure. The diagnostic's elements were initially unmuted; application players can be muted, so the diagnostic does not prove the application change will work.

The source candidate passed focused module and application-control tests and type checking. Independent review found no reproduced native event-order defect; queued preparation events and ownership changes still require actual application observation. Actual application playback under the corrected observer remains pending, including repeated sounding clips, retained incoming audio and normal saved-position return. Separate networks, physical hearing and devices, sustained constrained service, editorial quality and owner acceptance remain open. This change adds no new user control and does not by itself satisfy the full goal.
