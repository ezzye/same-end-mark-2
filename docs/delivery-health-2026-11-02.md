# Viewer delivery health candidate — 2 November 2026

The owner reports one fresh-page Android session recovered after switching from Wi-Fi to 5G, and stuttering while watching. This is a single reported case, not proof that Wi-Fi caused the problem or a broad handover qualification.

The candidate displays local viewer measurements once a second. Received data rate uses the same peer engine's incoming BitTorrent wire bytes, excluding the five-byte application frame; it is not a test of available connection capacity. Cast payload rate is calculated from the latest roughly ten media seconds of authenticated descriptor lengths and positive durations, excluding initialization. The independent-audio profile adds the separately transferred audio and muxed track rates. Each track must advance recently for that rate to be available. The rates cover different windows: cached objects, source pauses, backfill and chunk bursts can change their relationship.

The display also shows picture buffer and its trend, and dropped frames when the browser supplies the playback-quality API. The low and shrinking buffer indication requires a warmed-up window and a low, shrinking picture buffer. It does not identify the cause. Pauses and changes in source activity reset the measurement window. Playback issues can have other causes; dropped frames do not establish CPU as the cause. If the low-buffer indication persists, the host can choose Use Less Data before a new cast. The existing preset and sound settings are unchanged.

Copy report is an optional local user action using a fixed selection of aggregate fields; it does not include invitations, URLs, addresses, peer identifiers, keys or hashes. No probe, automatic quality change, analytics, transport or media path is added. Browser/API availability, controlled tests, deployment and physical-device acceptance are separate evidence gates.

## Controlled candidate evidence

Type checking, build, 395 unit checks and 46 coordinator/authority checks passed. The first restricted core run could not listen on localhost; the permitted rerun passed. Two native harness attempts remain failed (first unspecified assertion; second completed ordinary mode but toggled the retained details panel closed before the v2 Copy action). After an idempotent panel-open correction, both generated native UI cases passed: measured rates, copied fixed fields, Pause/Play, stopped-source demand unavailability, Leave reset and phone viewport fit, with unchanged test inputs and normal owned-process cleanup. This uses two Chrome contexts on one Mac with phone hints, not separate networks or physical Android. A subsequent explanatory HTML sentence and deployed-release readout assertions are reviewed separately and will be checked in the public release gate. No automatic picture recovery is part of this slice.

The owner subsequently confirmed Sound priority preview was enabled in a sound-only state and that manual Rejoin restored picture. That follow-up is the next bounded recovery slice; neither the symptom nor successful manual Rejoin diagnoses bandwidth.

## Release evidence

PR 27 merged as `3ca1c94`. Independent receipt review found 1,652 clean release inputs matched, the deployed ZIP and served assets matched the release, and public ordinary and sound-priority preview each passed 12 of 12 A/V windows with a healthy source, zero unexpected HTTP requests and normal cleanup. The numerical readout fields were verified in the public check. The earlier native UI cases used the prior HTML; the later explanatory sentence was reviewed separately and included in the public release. Earlier failed harness attempts above remain part of the record. These checks do not establish the cause of the Android report or physical-device acceptance.
