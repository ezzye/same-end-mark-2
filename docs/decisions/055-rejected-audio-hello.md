# ADR 055: Retry rejected audio hello admissions

Date: 12 November 2026

**Status: accepted design after independent source review; full source checks and actual application qualification remain pending.** This supports [ADR 041](041-audio-first-goal-pyramid.md), especially GP-AUDIO and GP-PLAYBACK, without changing saved-position playback or its safeguards.

Audio peer setup begins with a hello sent through the existing bounded room-message budget. If that budget immediately rejects the hello, the audio room retains one bounded retry state for that peer. Its existing tick retries no faster than once every three seconds while the room and peer remain current. Successful admission clears the retry; accepted queued messages are not repeated by this mechanism. Peer removal or room close removes the state. A missing or invalid clock delays retries until a valid clock and a full interval are available. The existing seven-peer bound and message admission limits remain in force. This adds no independent timer or transport.

A controlled paired-module reproduction filled both message queues and observed rejected initial hellos; after the queues drained, the old audio rooms did not retry and no signed audio head reached the viewer until a later ready event. The revised paired test recovers and delivers a verified signed head after the same controlled queue pressure. The test uses a substituted lower peer engine and synthetic queue traffic. It does not establish that saturation occurred in a native trial or explain that trial's rejoin failure. Actual browser, separate-network, constrained-path, physical hearing and owner acceptance remain open.
