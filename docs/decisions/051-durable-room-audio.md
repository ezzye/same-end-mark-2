# ADR 051: Durable room audio and an audible cursor

Status: staged source and controls; final integrated qualification pending. This decision does not assert an R30 native trial, deployment or owner acceptance.

## Decision

Under the existing default-on temporary browser copies preference, a room participant may retain verified programme-audio initialization and media objects, source-signed archive records and the latest committed audible listening position in IndexedDB. The preference also controls the existing clip copies. Turning it off or deleting this room's copies initiates scoped deletion and fences late writes; failures remain visible. Closing a page attempts a best-effort flush and close without treating page close as deletion. Private signing keys remain in host memory.

An audible cursor follows a real, owned, unmuted playback advance, not arrival or a speculative play command. Cursors have a store-assigned room-wide commit order. On a verified same-room rejoin, inspect the latest committed cursor before allowing a fresh head to choose a starting position. Restore the matching verified audio, including the predecessor required for AAC pre-roll. If the latest cursor or storage cannot be restored, do not silently select an older cursor or jump to live: offer retry, bounded peer repair, or an explicit choice of current shared sound. The existing Programme grant and sound-activation policy remain authoritative. A saved terminal fact is distinct from a new native end-of-stream event.

## Authority and transport

A source-signed archive record authenticates the room/source, recording, rendition epoch and profile, timebase, object descriptors and room-bound forwarding policy; it is publication evidence, not an enduring right to fetch. Fresh coordinator membership, the current chat incarnation, capability negotiation, the archive lane and a short-lived peer-specific permission authorize each exchange. Socket loss, roster removal, forwarding opt-out, channel replacement, expiry and deletion fence old work. A stable local room owner is separate from the network session and can preserve already verified local playback until the independently checked room deadline; rebind may briefly pause it. Explicit leave, expiry or source choice retires the relevant owner. Use the existing peer-to-peer object path, including encrypted TURN-assisted peer links when selected; no HTTP programme-media origin or CDN is introduced.

A peer may advertise and serve only proofs and objects it actually holds and can verify. Discovery and coverage are untrusted hints; signed proof, exact descriptor, hashes, current membership and serving consent are checked before commit or delivery. Repair targets the known missing cursor group and is bounded; exhaustion is visible and a later eligible peer or an explicit retry may start another bounded attempt. A missing, corrupted, unavailable or unverified object is not a successful restoration. Other participants can retain copies independently.

## Bounds and retention

The audio archive has a separate logical budget of **64 MiB per room and 128 MiB across rooms**, in addition to the existing clip store's **32 MiB per room and 128 MiB across rooms**. These are additive logical limits, not measured process memory or a browser storage guarantee. Audio is not automatically evicted to admit new audio: quota, metadata-capacity, storage or integrity failures produce a visible gap or unavailable state while live operation remains independent. The audio metadata limit is six groups and 8,192 references per room. Browser storage may be denied, filled or removed by the browser; copies may remain after room authority ends until scoped deletion or browser removal.

Network sharing requires current membership and ends when that authority or the room deadline ends. Already verified local listening can survive a temporary network loss under its separate room owner, until the room deadline or explicit retirement; an invitation does not create an offline library. This increment does not save every room item or a complete original programme recording, and cannot guarantee a complete recording, a supplier, continuous connectivity or gap-free sound. Existing short-lived live/history grants remain separate from durable publication evidence.

## Evidence and remaining qualification

The staged implementation and modeled checks are identified in the [wire and readiness contract](../../apps/family-pilot/docs/audio-archive-wire-readiness.md). Final source composition and its exact checks must be recorded separately. Actual R30 native restart, source-gone peer recovery, rendered and audible playback, deletion/late-write fencing, independent networks, memory pressure and cleanup remain unqualified until observed against the frozen integrated candidate. R30 has not been deployed. Physical family devices, physical hearing, full-match stability and owner acceptance are separate gates.

R29's scoped clip-family trial and release evidence are historical context in [ADR 046](046-parent-bound-clip-renditions.md), not evidence that R30 audio persistence works.

## Playback readiness follow-up — 11 November 2026

Assigning the saved native position can leave the element seeking after the encoded data and decoder are ready. New-start readiness now also requires the actual active element not to be seeking; the adaptive candidate boundary uses the same requirement. An exact renderer and local-room-owner-fenced seek transition notifies the existing Programme selection path, with a heartbeat fallback for a missed event. Paused intent, genuine autoplay blocks and the existing audibility/ownership checks remain authoritative. Deterministic source checks reproduced the earlier premature start. Two controlled browser trials remain failed; the second recorded a playback preflight refusal but did not capture which native condition failed, so this source finding is not retrospective proof of its cause. Fresh native qualification remains required.
