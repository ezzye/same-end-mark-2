# ADR-029: Frequent clips with a rolling private room window

Status: source/native gate passed; exact merged deployment and public gates remain separate.

## Goal and cadence

A first video followed by five-minute gaps does not provide the intended match experience. Automatic moments now aim for a ten-second clip about once a minute, with a first complete draft after ten seconds. A selected speech-event clip replaces the next periodic beat. A shared six-publication-attempt rolling five-minute allowance survives capture restarts. This is bounded selection, not a guaranteed delivery rate or reliable goal detection. The existing viewer limits of 3 MiB per automatic clip and 6 MiB per five minutes remain; larger or unavailable clips can require manual selection.

A normal full window must not prevent replacement capture or silently stop at twelve cards. The source retains its existing six-MiB draft bound and single publication slot. It delegates retained-room admission to the rolling room owner.

## Retention and ownership

The room retains at most 64 signed clip cards, with signed expiry no later than thirty minutes. It stages RAM and metadata victims before asynchronous publication, protects the active operation and selected playing clip, and commits admission only after a final session check. Oldest unprotected retained payloads are replaced under a 32 MiB room-payload budget. Signed cards can remain when their local payload has gone; they are playable only while some participant has a verified copy. Still and caption metadata follows the admitted parent window. Pictures remain separately bounded and independently retrievable.

The 32 MiB limit is retained room payload, not the whole browser process. The existing 64 MiB engine cache, bounded capture drafts, active transfers, playback Blob, local speech model and enrichment buffers have separate ownership and limits. Cache eviction does not invalidate the buffer reference already held by an active transfer or player. A pure ownership predicate avoids dropping a shared hash or recursive purge calls. Old asynchronous cleanup must never mutate the replacement room or engine.

Optional browser storage enforces 32 MiB and 64 headers per room within the existing 128 MiB global quota. Replacement deletes old same-room headers and parts and installs the new clip in one fenced IndexedDB transaction, excluding caller and local read pins. It does not evict a different room merely to solve global pressure. Reads recheck write IDs; another tab cannot see local in-memory pins, so cross-tab replacement is detected, not prevented.

A successful IndexedDB commit is its linearization point. Abort before commit preserves old headers and parts. If cancellation follows a successful replacement commit, the old temporary copy may already have been replaced; no cross-module rollback is promised. Removed bytes must be withdrawn honestly while signed metadata remains available. Cleanup for a stale write ID cannot delete a newer copy. Metadata removal uses write-ID-safe disk deletion and bounded tombstones against failed-deletion restoration.

## Last-known availability and repair

Availability is a hint, not proof of playback. Small have frames renew every ten seconds; each known clip claim expires after thirty seconds measured with wall and monotonic elapsed time. Withdrawals remove claims sooner. Delayed or dropped messages can leave a stale hint until expiry. Fetch still requires verified objects. The existing ordered queue revalidates cards, have and withdrawal frames against current ownership immediately before send.

A peer's inventory spans at most 64 IDs in frames of at most twelve IDs, below the 4,096-byte UTF-8 message bound. Metadata snapshots are paced and retried periodically, with generation cancellation and bounded peer/job/frame counts. Repair handles history arriving before its parent and locally admitted frames lost during congestion. Known repeatable history uses at most 56 of the existing 64 queued frames and 112 of 128 KiB per peer, reserving capacity for chat, receipts and withdrawals. Queue admission still does not mean delivery. The existing queue and peer rate bounds remain.

Late joiners see newest video metadata first. Automatic playback ignores an older historical card arriving later; the earlier item remains manually selectable and explicit replay still works. Layout anchoring during the gap between clips must not disable following. Deliberate scrolling, reader focus, typing and pause remain authoritative.

Older clients do not understand withdrawal/expiry handling or the larger window. All participants should refresh for this rolling experience. The small legacy have frames remain parseable, but complete mixed-version convergence and immediately accurate inventories are not promised.

## Verification and limits

The independently authored eight-person simulation uses the real shared queue and room/still/caption modules, 64 signed parents with images and captions, deliberate backpressure and 58 lost admitted frames. All seven viewers converged after recovery; chat admission/delivery, zero receiver-rate closures, UTF-8 bounds, reordered-have expiry and generation cancellation passed. The successful test took about eleven seconds with bounded exact-signature memoization. A pre-memo run stopped after more than three minutes is retained, not a completed timing comparison or a physical-device benchmark.

The signature memo caches only successful verification of exact canonical signed bytes, signature and source key, at most 64 entries with a bounded key size. Structure, room, source, expiry and future-time checks still run on every call. Warm-cache mutation, wrong context/signature, time changes, bounded eviction and uncached oversized inputs are tested with actual signatures.

The first real cadence attempt delivered its second clip but failed the in-viewport playback gate. That failure is retained; following through layout changes and explicit resume was corrected before the repeat. Native sustained capture, real IndexedDB rollback/quota/read-generation checks and exact public tests are required before release claims. A bounded synthetic cadence or eight-context simulation is not full-match, physical-device, separate-network, audible-speaker or owner acceptance. Playable audio-only cards are the next separately reviewed feature; this decision does not claim they exist.

### Final local feature gate, 5 November 2026

Type checking, build, 846 component checks and 74 core checks passed. The final strict native run used one real generated tab capture: the first clip arrived at 10,082 ms and the next two at intervals of 60,153 and 60,192 ms. All three played in their cards with advancing video and decoded synthetic tone; host preview, replay, pause intent, privacy and normal owned-browser cleanup passed. This is two minutes of cadence, not a full match or proof of speaker audibility.

All six real IndexedDB cases passed in an owned Chrome profile, including 32 MiB replacement and preserved protected copy, precommit quota/abort rollback of old headers and all parts, 64 headers, write-generation rejection, postcommit callbacks/rebind cleanup, and concurrent global-quota contention across namespaces. All nine integrated fictional-football cases passed with local ASR and four local fixture-provider requests alternating clip caption and commentary. The AI request queue now alternates waiting purposes so frequent clip-caption demand cannot indefinitely suppress commentary; consent, request count, text-only payload and shared pacing remain unchanged.

Retained failures include the initial cadence viewport-follow failure and an initial IndexedDB test that registered its completion observer too late. The corrected read test verifies the persisted replacement write ID before releasing the suspended old read. The first aggregate unit attempt included the expensive convergence scenario and exceeded its 120-second aggregate limit; convergence now has its own required command. A later full 846-case aggregate completed within that limit. These corrections did not remove the acceptance requirements.


## Room deadline for published clips — 15 November 2026

Each new clip in a Mark 2 room uses the closing time supplied by the coordinator, four hours from room creation. A late clip has only the remaining time. Smaller renditions inherit their parent's signed deadline. Existing signed cards remain valid only until their own recorded expiry. Receivers check the room deadline when accepting cards from peers, the coordinator and browser storage. The [cross-room collector](015-temporary-clip-storage.md) uses the verified signed deadline when deleting complete copies.

Availability still depends on a device holding the bytes. Per-device storage, the room's 64-card limit and the publisher index limits (32 committed posts per additional publisher and 64 across additional publishers) continue to apply. Drafts and incomplete transfers retain their shorter lifetimes.
