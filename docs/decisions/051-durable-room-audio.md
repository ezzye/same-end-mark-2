# ADR 051: Durable room audio and an audible cursor

**Current status, 11 November 2026:** the R30 archive release is deployed. The original staged status and evidence statements below describe the source-time record before publication; the release identity and new restore-reserve correction are recorded at the end. Wider application, device, network and owner acceptance remain open.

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


## R30 release identity and cold-restore reserve correction — 11 November 2026

R30 merged in PR #128 as `f151404ab24579f9473130bc37ceefe8b2f2f31e` and was published through the existing AWS coordinator/functions and GitHub Pages frontend. The recorded application SHA-256 is `4c2727fd7f1b3dd69ea8f50d2ad51b26d6fa3010753410304db9674548361258`; both function packages used ZIP SHA-256 `110f1ee70604f07e41a9403322b90a689e65143e34123238a9f6e02bf4c58e0d`; Pages commit is `b38846206c25bacb0a2dfe14bb55abd068eb5da9`. Provider readback and 27 public assets, including five fonts, were verified. A later readback still matched the R30 public index and application. This supersedes the earlier not-deployed status; publication does not qualify the whole audio-and-clips experience.

A subsequent controlled two-context application baseline restored the correct source identity and saved cursor after the viewer page closed and reopened, but resumed with less than half a second of verified audio ahead. It failed its declared advance target. The observation does not establish how reception would have behaved after the trial stopped. Source inspection and modeled signed-history checks independently identified a cold-import readiness path which bypassed the normal starting reserve. The earlier source-audio/clip/return observations were scoped generated-content results, not a passing whole trial, physical hearing or separate-network acceptance.

A running cold restore must keep its saved cursor, continue authorised reception and repair, and withhold native start and advertised readiness until the normal contiguous verified starting reserve is present. Decoder readiness alone is insufficient. Apply the same gate to both direct legacy and adaptive retained-audio callers, so an early rejected start does not strand the Programme controller in a blocked state. A complete, normally ended short tail may still play below that reserve. A signed source error remains an error, retains the known bytes/cursor, and must not acquire the normal-ended exemption or be presented as successful completion.

The correction does not change storage, object, expiry, authority or network limits. Its source tests, final candidate build, actual application trial and release require their own evidence. Older failures remain failed; the cold-import source finding is not proof of every historical failure's cause. The same-context page-reopen test is distinct from a complete browser restart, automatic network recovery, physical devices, full-event endurance and owner acceptance.

## Saved-position repair traffic priority — 11 November 2026

The cold-restore reserve correction was released in PR #130 as `a80423385afe129189039a1d963b81a1f2bc0dab`. The recorded application SHA-256 is `30110183557e2b82d88ad51b13238eb163b68ce31d51dc7a046392034758e5b6`; Pages commit is `c3fe67609dff1388235c683706cd4370d25c1c8f`. Both AWS function packages and 27 public frontend assets, including five fonts, matched their prepared bytes. Its independently reviewed 151-second local generated-content peer trial qualified one sounding automatic clip, held source position with incoming audio continuing, normal-speed return, deliberate pause and viewer-page close/reopen in the same browser context. It did not qualify repeated clips, a complete browser restart, physical hearing/devices, separate networks, editorial quality, full-event endurance or owner acceptance.

The archive object's only current application download caller repairs the saved listening cursor. That service must use the existing essential shared-send class rather than compete with optional video. Proof hints remain metadata; this does not introduce bulk archive prefetch. Explicitly classified object payloads retain the existing small framing (at most 1,024 bytes including the frame header) so this priority change does not enlarge archive frames. Existing proof, membership, grant, expiry, hash, cancellation, storage and work limits remain authoritative.

The wire cannot authenticate a requester's subjective reason for requesting an authorised object. A future background bulk-download caller needs a separately optional policy before using this transport. The existing sender rotates essential work across peers and channels; strict essential priority can still defer optional clips under sustained essential backlog. This correction is local scheduling, not a guarantee of network QoS, saved-audio deadlines or useful clip cadence. Source, application playback and constrained-path evidence remain separate, and GP-AUDIO/GP-QUEUE remain open.

On 2 December 2026 the [live bandwidth decision](126-streaming-mode.md#sharing-bandwidth-with-room-objects-2-december-2026) gives an active live picture priority over repairing an earlier listening position. A saved-position repair still precedes ordinary object copying when live traffic has room to spare.


## Public coordinator startup compatibility — 12 November 2026

The archive membership validator accepted only the local coordinator's 22-character room identifier. The AWS coordinator issues a slot (0–31), a hyphen and the same 22-character random suffix. An authenticated public welcome therefore failed archive-session construction before the separate audio store opened. On a viewer with default storage enabled, this left saved-position status unknown, held incoming sound heads and could also hold automatic video through the protected-audio policy. A connected room and a working clip store did not establish that programme audio could start.

The validator now accepts precisely both coordinator formats while retaining exact room/source/role/profile matching, membership and expiry checks. It does not treat an unavailable saved position as an empty one, skip unheard audio or choose current sound automatically. Regression tests exercise all 32 public slots, malformed and mismatched identities, and actual AWS-adapter-generated host and viewer welcomes. The recovery panel also uses explicit solid colours so the photo-overlay styles cannot obscure its text or source-choice button.

This is a source-level startup repair, not a retrospective diagnosis of every interrupted capture or playback failure. Fresh native two-peer capture, source audio, automatic sounding video and saved-position return have their own qualification run; public byte identity, physical phones, separate networks, prolonged capture and human listening remain distinct gates. The private browser fixture changes only the local coordinator's ID generation to the declared public format; it does not qualify AWS signalling or traversal. Earlier failures remain failed.


## Startup alias repair and qualification probes — 13 November 2026

When the archive store is still opening, the primary audio producer can emit identical objects for the legacy and AAC96 signed groups. The startup buffer now shares one owned byte copy only for an exact descriptor/map/recording/epoch match across those two profiles. Each group retains its own producer fence and signed publication. A stale original does not discard a still-current alias. The two-physical-object and 512 KiB startup limits, expiry, publication limits and room authority remain unchanged. Real-module regression tests cover initialization and media in both orders, independent stale owners and mismatched data.

The controller preserves one bounded typed first-gap description without treating subsequent sticky status renders as new losses. Test-mode-only probes can inspect the actual saved cursor window and a bounded same-recording time range using the production verified store. Range qualification authenticates init/media bytes and overlapping source intervals; concurrent inventory changes, bounds or missing data remain non-passes. These probes do not flush queues, import a player, seek, advance the cursor or expose media/room identities. Actual peer delivery, on-disk continuity during clips, fresh receiving-page playback, source-ended tail, full-event retention and physical-device acceptance require their respective runtime evidence; module checks alone do not establish them.


### Receiver pairing and bounded missing-proof demand

The sharer's own retained playback may report an object already admitted by its publisher. The controller bypasses duplicate receiver admission only for an exact group/map/descriptor match whose producer fence remains current; publication still owns and reports any write failure. If retained verification arrives first, a later successful current publication admission releases only its exact matching non-busy receiver copy; busy commits and mismatches remain under their existing lifecycle. Distinct mono and primary initialization objects may occupy the two existing physical startup slots, while duplicate group/kind admissions and a third physical object remain bounded.

Verified viewer objects can request missing records through the existing authenticated coverage and proof exchange. Two bounded demand jobs start with the controller, before transport binding, and expire after 4.5 seconds; one signed media record can satisfy its matching initialization and media jobs. No wire format, media buffer, storage quota or object lifetime is enlarged. Existing peer requests may occupy their lane until its five-second timeout, so slow or unavailable paths can still produce a real gap. Fast paired-transport regressions are not a claim that every path meets the deadline. Runtime qualification must inspect actual saved intervals and saved-position playback, retaining failed and inconclusive runs.

The later two-peer qualification showed a viewer receiver-capacity gap while its two proof-demand jobs referred to earlier sequences. Accepted signed proofs now retire matching pending demand whether they arrived via a hint, repair or a direct demand, and a bounded identity cache prevents re-requesting proofs already accepted by this controller. Matching includes the recording group, exact timing map and full initialization or media descriptor; an unrelated signed record cannot retire a job. Retiring a logical job does not claim to cancel an in-flight peer request, whose own transport limit remains in force. The two demand slots and 4.5-second demand deadline remain unchanged; a slow or unavailable peer can still leave an honest gap. A separate qualification probe now projects the room and source fields into the strict store scope before reading; it does not weaken the store's scope validation. These are source-level fixes and require a fresh native qualification run.

A negotiated archive-chat capability can carry a bounded signed proof directly after a supplier has independently verified it in its local store. The recipient validates the room/source authority, policy, record signature and digest before forwarding it to the existing archive controller. Peers that do not advertise the capability continue to receive digest hints and use the existing proof lookup; audio payloads remain peer delivered. Push queues and message sizes remain bounded, and neither a push nor a proof guarantees delivery or durable continuity. Native qualification remains necessary.

To keep proof pushes within the existing per-peer send budget, a viewer advertises at most two audio groups actually observed by its retained receiver, restricted to one recording. A sender with that interest sends pushes only for those groups; other groups remain available through explicit archive lookup. Repeated callbacks for a warmed profile do not evict its companion. On receiving pushed records, a six-token burst allowance absorbs network jitter while replenishing at the existing four-verifications-per-second rate; invalid signatures consume the same tokens. Interest and push exchange do not authorize media or prove storage continuity, and older peers retain their existing hint and lookup path.


### Negotiated peer proof delivery and ended-tail qualification

Fetching a verification record through two sequential metadata requests can leave the two-object receiver queue full even when programme sound still plays. Peers can now separately negotiate signed archive-record delivery over the existing authenticated peer chat. A source sends only records verified in its local store. A receiver verifies room/source identity, membership, policy, expiry, signature and digest before the existing controller accepts a record. Programme media remains on the existing peer object paths. Older peers retain the digest-hint and explicit coverage/proof exchange.

Supporting viewers request at most two groups actually observed for one recording, allowing the old and warming audio profiles together without requesting the duplicate legacy representation. The sender retains its six-message queue and four-per-second service; the receiver permits a six-record jitter burst while replenishing one verification token per 250 milliseconds and retaining the global six-verification bound. Invalid signatures consume the same rate allowance. These limits do not promise successful retention on every path; existing object, storage, deadline and room-authority limits remain.

The continuing-source native range probe can return `changed` while healthy capture appends to the inventory; that is inconclusive, not proof of missing audio. A separately declared ended-tail profile runs two automatic clips with their sound and saved-position returns, then uses the ordinary stop-capture control while keeping the room open. It requires ended reception, a verified saved terminal, actual contiguous disk ranges and a fresh receiving page that decodes at the saved position at normal speed. A pass of that profile would qualify its ended-source case only. Continuing-source rejoin, live inventory auditing, constrained and separate-network delivery, physical-device listening and full-event retention remain separate gates. The phone recovery control has a large solid touch target and a concise visible skip warning; its layout fixture does not establish sound recovery.

After importing a saved cursor window, the retained receiver may need objects beyond that window which are already present in its own archive. It now tries the exact group, mapping and descriptor in the current room's verified store before the existing authorized peer fetch. The store rechecks the signed proof and bytes; the receiver checks the owner and deletion generation before use and again before suppressing duplicate archive admission. Missing, corrupt, mismatched, quarantined or stale data takes the existing peer path. This does not grant a new remote fetch permission or enlarge any buffer, and a fresh native source-ended restore remains a separate qualification.

### Receiver admission backpressure

A reconnect can deliver verified audio faster than its matching archive records
arrive. The two existing receiver slots can fill before the next object arrives,
even when the sound itself remains usable. The receiver now permits its existing
synchronous observation callback to return an admission-settlement promise.
The byte-copy port remains valid only during that callback. Current verified
audio is made available to playback and its incoming scratch reservation is
released before waiting; the wait paces the next remote fetch.

Settlement uses the admitted object's original lifetime and releases on commit,
expiry, abort or archive shutdown. For media, the receiver also limits pacing to
the fragment's source duration minus time already spent fetching and verifying;
slow but non-expiring storage must not indefinitely throttle reception. A
reported archive gap remains an incomplete
storage state; it must not impose a fresh full wait on every subsequent fragment.
Memory reception remains subject to its existing limits. No object count, byte
quota, lifetime, room permission or saved listening position is enlarged or
silently changed. Signed proofs and verified bytes remain necessary for durable
archive admission and later restore.

Fast delayed-proof, repeated missing-proof, tight shared-memory, cancellation and
close cases require focused tests. Actual playback, incoming coverage, useful
clip cadence and saved-position rejoin require the separate native and network
qualification gates; a passing callback test does not establish them.
