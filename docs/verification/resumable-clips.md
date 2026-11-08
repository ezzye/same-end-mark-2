# Resumable clips: local acceptance contract

Status: local continuation under development. GP-QUEUE remains open: partial transfer resumption alone does not establish a paced useful queue, cadence or end-to-end live-audio priority.

A qualifying implementation must demonstrate all of the following:

- A signed, unexpired card and full descriptors bind staged data to the room and source. An ordinary live-head epoch change does not revoke an otherwise authorised prior highlight. A leave, room or source reset, expiry, explicit deletion, cancellation or integrity failure removes the relevant staging and fences late callbacks.
- An audio-safety hold and ordinary same-room path/engine recovery retain previously authenticated pieces only when independently clean. A generic abort, unrelated close or concurrent integrity failure cannot be treated as a clean hold. A replacement operation cannot race the prior operation's outcome or its still-pending piece digests; an unsettled old owner cannot create an unbounded succession of arenas.
- Fresh authenticated metadata validates every reused piece. New pieces are validated before retention; whole-object integrity and complete clip validation precede playback, local-complete status and serving. Actual wire request indices and byte counts show that verified pieces are skipped and remaining pieces, including a short final piece, are retrieved.
- A previously progressing automatic clip remains the current choice across a live-audio hold and ordinary reconnect, with at most the newest later card deferred. Expired staging or an unavailable prior peer allows an available newer card to proceed. This bounded choice is not evidence of a fully paced queue.
- Reverified retained bytes advance verified progress without being counted as newly delivered remote bytes or capacity evidence. Automatic reservations remain charged and user-selected Play, Get, Stop, Skip and pause remain authoritative.
- Staged and committed room payloads together stay within the 32 MiB retained-payload limit. At reservation, oldest unprotected completed copies may be evicted, only after a peer is available; failed or disk-backed retrieval can therefore still have evicted a copy. Expiry and the five-minute wall/monotonic staging limit cannot be extended by retries or clock rollback. Engine cache and bounded assembly/hash/copy work have separate limits; actual browser and native peak memory require measurement.

The current continuation requires a connected supplier to authenticate metadata on resumption, even when all bytes are staged. If the last supplier disappears before final verification or room commit, those bytes cannot yet complete locally; local completion after canonical full re-verification remains follow-up work.

The source-level checks exercise these boundaries with controlled peers, mocks and delayed cryptographic operations. A controlled component browser trial can test real request indices and transfer behaviour; unless it supplies and observes real live PCM it cannot establish audio-priority continuity or audible playback. Release qualification requires independent review, paced queue/cadence evidence, the applicable release gates, and separate-device/network and owner acceptance where required. No public deployment follows from this local contract.

## Running the operator check

`npm run test:clip-resume` runs the controlled component browser check. It requires an installed, pinned Chrome for Testing binary and the `PILOT_BROWSER`, `PILOT_VERSION` and absolute private `PILOT_REPORT` environment variables. It uses the owned-browser resource guard; do not run it alongside another browser check. For release qualification, use the reviewed runner to bind the clean source, complete input inventory, full-suite result, browser and cleanup evidence.

The generated-video fixture, injected hold, real peer requests and muted playback establish the stated component behaviour. They do not establish live-audio continuity, automatic application policy, physical-device compatibility or a full event.
