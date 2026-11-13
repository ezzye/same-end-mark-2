# ADR 050: Repair retained programme audio with fresh peer-scoped authority

Status: implemented candidate; source checks pass; application/native qualification pending.

## Decision

Keep saved audio and its consumed cursor separate from the room connection.
A Wi-Fi/mobile handover or rolled live head must not silently seek to the
latest source. The source may keep a bounded temporary encoded-audio archive
and grant a current room peer permission to retrieve an older exact range.
Programme media remains on the existing WebRTC object transport. The hosted
coordinator does not serve audio, clips or archive objects.

A historical grant is new authority. An expired live head is never renewed
merely by keeping it in memory. Previously authenticated, locally verified
bytes remain playable after discovery or grant expiry.

## Control contract

`live-audio-history-request` binds a requester identity and random nonce to
one profile, recording and epoch, with either a first sequence or source-time
query. Profiles have independent sequence numbers; source-time requests must
include the predecessor needed for AAC pre-roll.

`live-audio-history-grant` is Ed25519 signed under a distinct domain. It binds
the room/source key, exact requester, nonce, query, mapping, initialization,
contiguous media descriptors and issue/expiry times. A grant contains at most
eight media objects, expires within fifteen seconds, and is bounded to 4 KiB.
The room checks the independent pending request before accepting a reply.
The receiver checks signed identity, immutable overlap, source envelope,
sequence/timing continuity, capacity and every object's hash before retention.

A fresh signed `live-audio-history-unavailable` response can identify a range
already produced but no longer retained. It is separate from a missing peer,
request timeout or future range that has not been produced. Temporary outages
remain retryable through bounded backoff; authoritative unavailability must
be visible rather than becoming a jump to latest.

## Waiting at the live edge

After verifying every announced object, wait for the next running head instead
of requesting an unproduced future fragment as history. Otherwise a healthy
source can incur the history timeout and retry delay on each catch-up cycle.
A verified repair can extend the local tail beyond the current head; draining
that tail also waits when the running head remains fresh. Previously verified
coverage establishes chronology, never new fetch permission.

A pending historical gap, explicit saved-position start or expired permission
still uses fresh repair authority. Duration capacity waits defer reception
without starting an unrelated history request. Signed receiver regressions
cover these distinctions, held clip reservations, new-head wakeup and terminal
completion. They use a simulated history transport; actual room qualification
remains separate.

## Serving and storage

The source archive is memory-only, with a 64 MiB logical payload/metadata
ceiling, 8,192 descriptor references and six recording/profile groups. Payload
hashes are deduplicated. Active grants pin their objects for their bounded
lifetime. A quota miss records the production frontier without preventing a
later contiguous stored run; no grant may bridge an unavailable hole.

Fresh historical serving is requester-specific. Object metadata, open,
individual pieces and queued sends recheck the authenticated peer and current
permission. Loading an archive object into the ordinary object cache does not
make it generally servable. The existing 8 MiB/30-second audio transport cache
is a separate store. These are logical accounting limits, not measured heap
or full-match endurance evidence.

The source bounds concurrent signatures, issued permissions, queued replies,
request replay records and one pending client request. Consumers retain the
existing 64 MiB, 4,096-entry and 3,600-second ledger limits. Expiry, cancellation,
retired source identities and late replies cannot revive an old session.

## Terminal facts and reconnection

A final boundary observed while its source signature is fresh remains a
chronological fact after its fetch permission expires. It cannot authorize
new network requests. Fresh repair grants must stay within that final
boundary; after all final objects are locally verified the receiver can finish
without treating old metadata as fresh.

Room ownership and transport availability are different. A stable room-owner
handle survives a verified same-room reconnect; socket generations do not own
the audio ledger. Suspension aborts/joins old transfers, preserves the local
cursor, unread bytes and exact clip lease, and retains the deadline checks.
Rebinding validates the same room/source and installs new peer/requester and
fetch callbacks. Playback resumes only through the existing Programme intent.
An intentional leave or source-replacement decision is separate from a network
outage. Notifications remain fenced to the active bridge and stable owner.

## Failed reconnection attempts

A failed attempt to rejoin the same owned room is transport cleanup, not an
intentional leave. Carry the exact room, source, retained bridge and owner
context through socket-ticket fallback. Preserve its paused ledger and intent
only while that attempt still owns the current session and socket, its signal
is active and no other teardown has begun. A different room, intentional leave,
cancelled attempt or superseding owner must not regain the old state.

Modeled full-app regressions cover synchronous socket construction failure,
pre-welcome failure, repeated retries and a deferred intentional teardown.
They exercise application bookkeeping with modeled media and peer boundaries;
actual reconnection and resumed native playback require separate evidence.

## Qualification boundary

Source checks cover signatures, request/peer binding, expiry, history holes,
terminal facts, pause/grant ordering, buffered-data recovery and transport
rebinding. Simulated rendering and peer boundaries remain labelled in those
checks. Actual private-room WebRTC transfer, rendered video, captured output,
network handover, resource lifetime and full-event behavior need independent
application/native evidence. Physical devices and listening are separate.

Automatic rendition handover at the preserved source position and a clear
user decision for replacement recordings remain unfinished. This decision
must not be cited as a completed deployment or as 100-viewer qualification.

## Durable archive increment — 11 November 2026

The memory-only source archive and requester-specific short-lived history grants described above remain the historical live/history path. The separately staged durable audio increment adds browser retention, source-signed publication records and current-member peer exchange; it does not turn an old grant into network authority. Its limits, saved-position rules and current evidence boundary are specified in [ADR 051](051-durable-room-audio.md) and the [wire and readiness contract](../../apps/family-pilot/docs/audio-archive-wire-readiness.md).


## Current media metadata recovery — 12 November 2026

A successful local room-queue admission is not a wire send or a receiving peer's acceptance. A valid hello, subscription or signed audio head could expire in that queue without being retried. A chat interruption can also discard queued frames before expiry; profile duplicate suppression could then withhold an unchanged, still-valid terminal audio head after the peer becomes ready again. Clip rendition hello/ack negotiation had corresponding expiry and re-ready cases.

The queue now reports only still-current expirations back to the existing audio and clip owners. Each owner retries eligible current metadata through its existing tick, with three-second pacing and bounded per-peer/profile state. Removed peers, replaced captures, obsolete subscriptions and expired signed heads remain ineligible. Re-ready reoffers current audio metadata while retaining existing pacing; it does not recreate the capture, change a listening cursor, extend a signature or claim delivery. Clip negotiation retries and repeated responses are paced; signed smaller-copy cards remain bound to the current source and parent, and pre-ack availability is not trusted.

The repair preserves the current queue, membership, object, expiry and history limits. It does not replace source-audio retention or authorise skipping missing sound. Source checks use the production room queue and actual receiving room modules with a stubbed object transport. An ordinary-app native profile separately declares actual metadata send refusals, queue expiry, protected sounding-video handoff and recovery; its measured outcome and resource cleanup must be recorded against the frozen candidate. Neither these checks nor publication establish physical phone, separate-network, human-listening or full-event acceptance. The unclassified durable archive gap reported during R56 remains a separate investigation.


### Locally lost negotiation signals

Audio negotiation can remain in `new` or `connecting` after a locally queued SDP or ICE message expires without a native failure event. Current-round signal/reset expiry and chat re-ready now schedule a fresh negotiation through the existing reset protocol, rather than replaying old SDP. Three-second pacing coalesces duplicate expiry notices. Up to three local recovery credits can each replace one spent attempt: at most six aggregate reset/request attempts in an uninterrupted unconnected episode, instead of silently describing the old three-attempt budget as unchanged. Successful connection starts a new episode; explicit path recovery remains separately bounded. Peer identity, round/generation and connection fences still apply. Changing captured content does not invalidate recovery of the same peer transport. It does not change signed media authority, saved positions or playback intent.

Module checks use the production message queue and explicitly fake negotiation peers, including both ID orders, clock recovery, queue discard, duplicate expiry, capture replacement and removed/closed peers. Native qualification uses declared peer order, actual send refusal, typed expiry observations and the dashboard closed; it must separately demonstrate protected source sound, two visible automatic sounding clips and their normal-speed saved returns. A failed native run remains failed even when one of those stages succeeds.


Automatic clip completion now keeps the synchronous programme return, player removal and resulting layout inside the existing scroll-ownership guard. A matching app-owned starting position may adopt the resulting reflow; a preceding reader movement remains authoritative. The native regression still requires two distinct in-view sounding clips and saved normal-speed source returns. Incoming retention is measured as the same-recording contiguous verified encoded frontier, which may extend through an overlapping begun rendition while the older rendition remains audible; it is not native playable reserve, an archive completeness claim or permission to skip unheard sound. Each attempt journals its observations before assertions, including failed attempts.

### History request dispatch pacing — 13 November 2026

The source already limits history requests from one peer to one per 250 ms.
Fast local reads can exhaust an eight-fragment grant and trigger another request
inside that interval. A controlled real-room test reproduces the source ignoring
the second valid request; a later request succeeds. This does not retrospectively
identify every timeout observed in a browser trial.

The existing shared room request slot now waits 250 ms before dispatch, including
its first request after a rebind. The original five-second deadline starts at
invocation. Abort, close and resolution clear the dispatch timer; membership,
source, signature, expiry and grant checks remain authoritative. The source rate
limit, request size and timeout are unchanged. Independent rooms and variable
network timing still require qualification; sender pacing is not a universal
guarantee about arrival spacing.

The instrumented baseline and candidate must retain the same automatic sounding
clips, held source positions, normal-speed returns, verified audio coverage and
completed-cursor rejoin. Fixed test-mode counters describe receiver-lifetime
attempts, not current admission or hearing. Empty local reads can include hidden
store errors. Native buffer and media-event observations must distinguish real
waiting from delayed cursor reporting before claiming a pacing improvement.
