# ADR 049: Preserve unheard programme audio across highlights

Status: accepted requirement; implementation and qualification in progress.

## Decision

The owner's 10 November 2026 clarification replaces the earlier automatic
return-to-latest behaviour. Continuous describes reception, not an advancing
silent playhead. A sounding highlight temporarily borrows the output. At its
successful takeover, save and pause the source-audio cursor. Keep receiving
audio. When the highlight ends or stops, resume that cursor at normal speed.
Repeated highlights deliberately accumulate delay. Never skip unheard audio,
accelerate it, or seek forward merely because a card arrived.

The updated goal and director/context documents are the requirements. Their
code comparisons are historical snapshots, not evidence of the running app.

## Separate responsibilities

1. The room authenticates fresh signed heads and enforces the existing remote
   object-fetch permission. Historical metadata must not grant a new expired
   remote fetch.
2. A bounded local ledger retains authenticated descriptors, source mapping,
   initialization, and independently verified encoded bytes. It distinguishes
   the received edge from the consumed cursor. Unread data is protected from
   ordinary peer-cache TTL and capacity eviction.
3. The renderer maintains a small decode-ahead window filled from that ledger.
   Its native MediaSource window is not the long-term audio store.
4. The sound owner prepares playable video without interrupting source audio.
   Only actual successful takeover captures the source cursor, pauses and
   silences it, then grants the clip output. Blocked or unplayable video leaves
   working source audio in place. Exactly one soundtrack is audible.
5. The director reserves storage headroom before admitting a clip. Admission
   uses supported duration and conservative encoded-ingest and index bounds,
   plus recovery allowance. Unknown or insufficient headroom defers the clip;
   it never evicts unread audio. Playback intent remains authoritative.

## Bounds and trust

All stores need explicit byte, entry and duration limits. Payload, retained
metadata and authentication proofs count toward those limits. A reservation
accounts for incoming growth; it must not make protected incoming audio less
likely to fit. It is not a network-capacity guarantee. Local replay after a
head's expiry uses previously authenticated, verified bytes, not an assertion
that the expired head is fresh or that a peer still serves the object.

Initialization, recording, rendition, epoch, mapping, sequence and exact timing
are part of the retained identity. Gaps, conflicting overlap, replacement
recordings, invalid signatures/hashes, exhausted capacity and storage failures
must be explicit. A timestamp alone is not proof that the audio can be resumed.
Releasing consumed bytes must not release the saved cursor's fragment or
required initialization. Pending operations are fenced against close and
identity changes. No additional HTTP media source is introduced.

An in-memory ledger alone does not qualify tab reload, browser eviction, peer
reparenting, event-length capacity or recovery beyond the fresh remote window.
Those need their own persistence, authorization and end-to-end evidence.

The initial ledger's admission contract assumes a caller-verified source
envelope: encoded bytes per second, per-fragment burst and minimum fragment
duration. Authenticated descriptors are checked against it, and reservation
includes pending payload, future metadata and entry slots. Those supplied
numbers alone do not prove that a real encoder obeys the envelope or that a
stalled clip finishes within its duration/recovery allowance. Publication and
playback integration must enforce both before production admission. The byte
counter bounds retained serialized records and payload; it is not a measured
JavaScript-heap limit. One bounded hashing copy and returned replay copies also
need operational resource accounting.

## Initial receiver foundation

The optional receiver drains at most sixteen serial objects per tick, with
one fetch/hash flight, independently of the held listening cursor. The room
fetch adapter must still enforce its exact current-descriptor permission;
the receiver checks its current authenticated discovery again at final
retention. Invalid or replayed metadata cannot replace healthy discovery.
Authenticated gaps or identity changes fail explicitly and preserve prior
local unread bytes. A clock high-water prevents observed expiry from being
reversed by a wall-clock rollback. Verified local replay does not need a fresh
head. Close aborts reception, and settlement joins the outstanding operation.
Ordinary consumed-cursor progress and admission-lease changes must not cancel
an unrelated incoming fragment's hash. Final retention checks the same entry,
identity, sequence, receive edge and current authorization, then recomputes
range and capacity against the current cursor and reservation before commit.

The receiver and ledger are source foundations. Their tests model held cursors
and clip reservations with generated signed byte objects; they do not play a
soundtrack. They are not yet wired to the native viewer or app defaults. Native
saved-position return, real P2P integration and recovery remain separate work.

## Local playback foundation

The optional retained-audio player uses the existing native AAC renderer with
a small forward window. It reads verified local ledger objects; an expired
discovery head does not invalidate those bytes. Closing the renderer leaves
the receiver and its unread backlog intact. Consumed-data pruning keeps one
preceding fragment, including its proof and byte charge, for bounded decoder
pre-roll. A late join cannot save a cursor requiring a predecessor that was
never received; the ledger exposes an eligible join point once one exists.

Native play requires an explicit caller attestation of exclusive, continuously
audible software ownership, an owned media element, positive unmuted output
and normal playback speed. An absent or lost grant cannot authorize a start
or deletion of unheard bytes. A seek, impossible progress or an unconfirmed
silent interval fails closed. Callers must supply truthful ownership history;
a sampled current boolean does not prove that an intervening interval was
audible. This component does not support starting the native player muted as
a preparation step. The existing programme owner's muted-start flow needs a
coordinated adapter before this player can become a default.

Pause freezes the native cursor before committing its final position, under
the preceding continuous-owner attestation. The caller retains that truthful
authority through pause commit. Reentrant callbacks, pending starts and close
are fenced to the exact native session. Its read-only ownership query uses the
native renderer's existing session and URL checks, rather than another owner
registry. A queued fill after close must not create or replace a renderer.
Normal-speed progress is timed from the native play request, because media may
advance before the acknowledgement reaches JavaScript. A late acknowledgement
must not turn legitimate granted progress into an apparent forward seek.

Tests of this foundation use the real signed ledger and receiver with fake
native and MP4-inspection boundaries. They model cumulative delay and retained
coverage, but do not establish decoded output or hearing. The actual sounding
clip handoff, graph/owner adapter, source-envelope enforcement, native
qualification and default application integration remain unfinished.

## Time and presentation

Context follows the currently audible source position, or the active clip's
source time. Latest external scores remain distinctly labelled because they
may be ahead. Continuous-video promotion requires retained matching video at
the preserved programme position. If it is unavailable, retain audio and clips.
Source audio may repeat action shown in a highlight; do not remove that repeat
by skipping unheard audio.

The wider goal also includes automatic fixture identification, programme/feed
alignment, persistent phone/desktop context, shared bounded DeepSeek direction,
smaller media variants, residual enrichment and whole-event private P2P
reliability. A ledger or manual scoreboard does not close those requirements.

## Required evidence

- Thirty seconds of lag plus a twenty-second highlight becomes approximately
  fifty seconds of lag. Two highlights accumulate delay, with the saved source
  sequence resuming at normal speed and no missing segment.
- Download, pending native playback, rejection and missing soundtracks do not
  interrupt working source audio. End, error and stop restore the saved cursor
  unless the user deliberately paused or muted playback.
- Reception continues during highlights. Aged-out signed heads, peer-cache
  eviction and native decode-window limits cannot silently remove retained
  unread bytes. Capacity exhaustion refuses further highlights honestly.
- Signature, hash, gap, quota, source replacement and reentrant asynchronous
  cases fail safely. No two audible soundtracks and no late callback can
  overwrite a newer owner's state.
- Source tests, native output, private P2P delivery, physical listening,
  full-event endurance, deployment and owner acceptance are separate gates.

## Migration

The unfinished R20 latest-return bridge was preserved verbatim in local
evidence before restoring the committed source. It is not the implementation
of this decision. The existing source-only exclusive-sound module remains a
useful starting point, but its latest-return path and pre-play interruption
must change before default integration. The live website remains separately
identified until a complete candidate is qualified and deployed.

## Qualification checkpoint, 10 November

The local R22 experiment generated 124 seconds of identifiable AAC and held
programme playback twice for 20 seconds while reception continued. Its third
capture passed execution, resource and independently reviewed cleanup checks.
All twelve marker bursts occurred once, in order, including material beyond
the original native playback window. Measured delay increased from about
30 to 50 to 70 seconds.

This is qualified component evidence under a **post-observation revised
analysis**, not an unchanged pre-registered pass. The original false verdict
and both earlier failed runs remain in local evidence. The reference decoder
uses an explicitly scoped two-microsecond timestamp-quantisation assumption.
The analysis also distinguishes the periodically committed ledger cursor
from the native source clock: normal cursor refresh may remove permitted
sampling lag, while actual source advancement remains bounded. The evidence
review is `.local/improvements/long-session-20261105/` followed by
`r22-component-qualification-review-v1.json` (SHA-256
`1ebf6739d50732a7d4b3b406a7b0cb6423597f3fe69a37159e36f4a3fad2700e`).
Generated audio and simulated silent interludes do not establish sounding
video ownership, real P2P delivery, physical listening or full-event stability.

The R23 controller candidate provides an opt-in `preservedLive` contract.
It grants provisional live permission before native start, keeps that grant
through final pause/commit, and prepares a recorded video muted while source
audio remains owned. A shared cancellation path invalidates pending picture
requests without interrupting source audio. Reservation preview is
non-mutating; actual reservation rechecks capacity and returns a handle bound
to the exact receiver and lease. Confirmed source replacement requires an
explicit continuity decision, and picture pause remains separate from full
programme pause and source availability recovery.

The bridge must independently confirm its element, output permission and
same-source paused cursor, retain the old bridge until handoff completes, and
enforce finite clip expiry. Those caller obligations are not proofs supplied
by the controller. Recorded audio clips are safely deferred in this opt-in
path. Production publisher-envelope enforcement, receiver/graph integration
and an actual sounding-video handoff still need qualification. The public
application continues to use the legacy path; this checkpoint does not change
its default or record a deployment.


## Publisher and long-clip checkpoint, 10 November

The R24 source candidate enforces a common publication envelope before object
storage: 32,768 bytes per source second plus an 8,192-byte per-fragment burst,
with the existing 512 KiB whole-object ceiling. Ordinary fragments must last
at least half a second. One positive shorter flush may end an epoch; later
media in that epoch is rejected. This permits finalization to advertise its
last fragment under a running head before the ended head arrives. A new epoch
resets the rule. An unexpectedly short intermediate encoder fragment therefore
stops further publication explicitly; genuine capture compatibility remains a
required check.

Both the primary publisher and the optional rendition publisher validate owned
byte and timing snapshots. Optional rendition metadata is validated before
storage and revalidated against the actual stored descriptor before committing
publisher state. A rejected discontinuous short fragment cannot seal an
otherwise valid source.

The retained reader independently checks signed descriptors, remembers a short
terminal sequence beyond consumed-entry pruning, and commits that state only
after all bounds and capacity checks pass. The new production envelope also
requires a bounded maximum fragment size. Admission accounts for a terminal
slot, per-fragment bursts and metadata, and a whole object crossing the planned
hold boundary. The original caller-supplied envelopes retain their existing
semantics.

Reservations remain finite estimates, not unconditional promises that every
clip will complete. A signed discovery can batch objects past the planned
boundary. Exceeding the clip reservation while the unreserved ledger still
has room raises a distinct recoverable reservation-exhaustion signal without
mutating the head or discarding unread bytes. The receiver preserves its state;
the output owner must stop the clip, release that exact lease, and retry the
same still-authorized update. Actual ledger capacity, authorization, source
duration and identity failures remain separate errors. Finite clip expiry,
pressure handling and source-window recovery must be wired and qualified in
the application before this path becomes a public default.

Focused source checks passed 150 of 150 in R24, including signed rolling-head
reception during modelled 120- and 180-second holds within the unchanged
64 MiB and 4,096-entry limits, short-final-fragment handling, rejected-object
atomicity, and retry after reservation exhaustion. These are source-level
storage and ownership checks, not evidence of long video playback, network
capacity or physical listening. The initial failures and corrected test-peer
hash fixture are preserved in local evidence. No R24 deployment is recorded.

A whole fragment crossing the retained-duration limit is deferred before peer
fetch or hashing. The receiver reports a distinct capacity-wait state, retains
the saved cursor and existing audio, and retries once ordinary playback makes
room. The owner must return from a held clip on this pressure as well. This
avoids turning a temporary duration boundary into an irreversible receiver
failure; it does not extend fresh remote authorization or repair a missed
source window. A selected profile can also be fixed in the authenticated
ledger so mismatched discovery is rejected before it changes state.


## Session bridge candidate

The optional retained-programme-audio bridge owns one room/profile, its receive
lifetime, a bounded native renderer and a 200 ms heartbeat. Initial playback
starts only at a verified eligible join point with the profile's startup
reserve; a completely received ended source may start with a shorter reserve.
The selected profile is checked inside bounded authenticated discovery, rather
than by a second unbounded metadata validator.

A held clip has a monotonic finite deadline derived from its admitted duration
and recovery allowance. The bridge checks expiry before discovery updates,
each peer fetch, continuation after fetch, and final post-hash retention.
Its owner callback must stop the clip and release the exact current lease.
Until that happens, expired ownership defers incoming work without committing
unverified bytes or discarding the existing source backlog. These are
JavaScript execution-boundary checks, not a hard real-time scheduler guarantee.
Consumed source playback remains separate from incoming reception.

Operational failure pauses under the preceding audible-owner grant before
revoking that grant, stops owned work and retains verified unread audio until
intentional session close. A separate intermediate failure guard rejects
reentrant discovery and receive starts during final pause. Cleanup verification
and operational error reporting are separate.

The bridge checks use the real signed-head, ledger and receiver implementation;
MP4 inspection and native rendering remain simulated boundaries. Held fetches
and hashes exercise expiry and retry, and a reproduced synchronous callback
case exercises final-pause reentry. This is an opt-in source candidate, not a
qualified default application path. Existing recorded-audio cards, room source
replacement, signed-window repair, automatic smaller-profile migration, actual
native completion and private P2P delivery still need application integration
and qualification. The public application has not been switched to this bridge.


The R25 candidate connects this receiver/player to private-room Programme
ownership and adds recorded-audio reservations. Fresh requester-scoped audio
repair and same-room transport lifetime are described in
[ADR 050](050-audio-history-repair.md). Source checks remain separate from the
new application's native/P2P qualification and public deployment.

Natural completion now signals native EOS after the complete verified source
has been queued, propagates asynchronous native errors, and commits the final
heard position before a pause revokes output permission. Ordinary underrun at
the final decoded buffer endpoint waits for more media. Terminal source-clock
coordinates can be canonicalised only after authenticated completion, native
EOS and the actual decoded endpoint agree, within one authenticated track/common
tick capped at 125 microseconds. This does not seek the native clock or claim
physical hearing. IEEE-754 roundoff near the saved cursor has a much smaller
bounded comparison; larger unconfirmed progress still fails and retains data.
Native evidence for these cases remains required.


### Initial signed edit and native presentation origin

The first automatic join now excludes only samples trimmed by the authenticated edit list. A source coordinate can be negative while its native presentation is positive, so the source coordinate alone is never clamped. When the edit point falls inside a later fragment or exactly at a fragment boundary, verified coverage and the immediate decoder predecessor must exist before joining. Init and compressed pre-roll bytes remain retained. Explicit initial positions, saved cursors and transport rebinds do not use this automatic adjustment.

The native position conversion canonicalises only equality with the forward-mapped signed presentation origin, without widening the playback tolerance. Nine signed 44.1 kHz model checks cover trimmed prefixes, boundaries, missing pre-roll and unchanged explicit cursors. Against the previous committed runtime five join regressions fail and four controls pass. These checks model native ranges; they do not prove the cause or resolution of the earlier real-browser non-start. The test-only snapshot exposes the signed map and native target for the next controlled run.


### Queued volume changes during provisional live start

Browser volume-change events may be delivered after the synchronous mute setter returns. A live start already has a provisional Programme grant while its native play promise is pending. The app now recognises only that current retained, viewer-owned live grant while sound remains enabled and intent remains live. The same rule is used when applying the sound toggle. Source replacement, revoked grants, paused intent, host preview and non-retained playback receive no exception. Prepared video and audio clips remain muted until their playback and saved-source reservation establish their actual owner.

Seven full-app model checks use task-queued volume events and a deferred native acknowledgement, covering the valid provisional start and stale, user-off and clip-reservation cases. Against the previous committed app two cases fail while five controls pass. These modelled events establish a source regression; they do not yet prove the cause or resolution of the fourth native run. Its decoder reached the verified presentation origin and buffered range, but live sound never acquired ownership in the recorded trace.

### Quantized readback of an authenticated seek

An initial or explicit saved seek can read back a nearby representable native
time while its signed source coordinate remains exact. After verifying the
original target is natively buffered, record that one assigned readback only
within the smaller signed track/common tick, capped at 125 microseconds.
Recognize it as the original cursor while the readback, cursor, source and
native element ownership remain unchanged. The first observed native movement
permanently removes this correspondence. Existing grant, running-clock and
subsequent-position checks continue to apply; retained pre-roll stays owned.

Thirteen signed-ledger model cases cover 44.1/48 kHz rounding in both directions,
negative source coordinates, explicit saved cursors, missing or insufficient
native ranges, out-of-bound readback, one-tick ungranted movement and changed
native ownership. The prior runtime fails seven valid-start/play cases while
six protection controls pass. These model checks do not identify the cause of
the earlier native startup failure or establish physical audio output.


### Receive-only fence for a future profile handover

A bridge can fence and settle reception independently of native playback. The
receiver aborts its current generation and settles its request, fetch and hash
work before returning the last contiguous byte-verified media boundary. The
immutable snapshot includes the authenticated identity and map, with the exact
source coordinate represented as an integer numerator and denominator. It is
historical local evidence, not fetch permission, a sound grant or source EOS.

Playback, unread bytes and an existing clip reservation remain owned. Heartbeat
checks continue to enforce its deadline. Explicit reception resume retains the
bridge abort signal; transport suspension, rebind and close supersede an
in-progress fence. An empty tail is refused and reception can be resumed.

The next profile-switch design drains the old retained audio to this boundary
while receiving the smaller profile. Local drain completion, aggregate memory
admission, atomic sound ownership and policy integration remain unfinished.
The receive fence alone does not implement or qualify automatic switching.

The earlier source at `1eb943c` passed a controlled same-Mac private-room trial:
two peer-delivered 30-second clips held and resumed the saved source position,
and a paused coordinator reconnect obtained fresh history and resumed after an
explicit action. Resource and cleanup records were independently reviewed.
This scoped result does not qualify the new fence, continuous PCM output,
physical hearing, automatic audible outage recovery, separate devices or
networks, full-match stability, or production deployment. Earlier failed
trials remain preserved in the operator's local evidence.


### Local drain is distinct from source completion

A fenced bridge can drain its verified old audio to the captured boundary.
Native EOS is signalled only after every fragment through that boundary has
been queued and the decoded endpoint agrees with the signed map. Completion
requires the current audible grant, normal clock, native end and committed
source cursor. The playback result distinguishes local drain from source end;
it does not alter the receiver's authenticated source state. A proved local
completion can be muted safely for a future ownership transfer.

Cancelling before native EOS can resume reception. Once EOS has been signalled,
in-place reception resume and transport rebind are refused: safe rollback
requires a fresh native player at the retained cursor, with verified coverage
and required pre-roll. That reconstruction and the complete profile switch
remain unfinished. Component models and static review do not qualify browser
audio continuity or an automatic quality handover.


### Verified retained-audio cost evidence

Retained reception now records successful media verification count and the
payload bytes per source second over the last eight verified objects. Init,
pending transfers and rejected hashes are excluded. The weighted calculation
uses total payload divided by total signed source duration and survives pruning
of consumed objects. It measures media cost, not network capacity.

A separate monotonic observation marks freshness. A missing, throwing or
regressed observation clock invalidates freshness while leaving reception and
playback governed by their existing clocks. Closed or superseded receivers do
not publish fresh evidence after that callback. Policy and shared room-delivery
integration remain part of the unfinished automatic rendition handover.


### Shared retained-audio accounting foundation

An optional session pool applies one logical 64 MiB and 4096-entry ceiling
across participating ledgers. Each ledger charges retained payload, descriptor
and proof metadata, and unused clip reservations. A receive claim reserves two
declared payload copies before a future fetch; successful append atomically
converts one copy into retained ownership. The remaining temporary claim must
be released only after its caller has settled the operation.

One incoming claim, an init read and a media read can overlap per ledger. Read
claims include the copied descriptor and proof metadata. Closing a ledger keeps
its unsettled claims charged until their exact handles are released. Callback
reentrancy is checked again before an incoming claim allocates an account.

This is accounting for owned data and capacity reservations, not physical V8,
MediaSource or process memory. Receiver pre-fetch admission, playback read
lifetimes, bridge injection and rollback capacity remain integration work;
shared mode must not be enabled before those boundaries are connected.


### Native reconstruction after local drain

An explicit asynchronous restart can recover after local native EOS without
replacing the retained ledger. It commits and silences the old native output,
verifies its closure and settlement, then prepares a new player at the same
confirmed cursor. At an exact tail boundary it waits for the next authenticated
fragment and retained predecessor; it never seeks to a newer range.

The replacement stays muted and does not acquire a sound grant automatically.
A clip lease prevents restart. Close, owner retirement and transport changes
fence pending reconstruction; a fresh transport may explicitly retry after
cleanup settles. Restart is registered before callback-capable work begins,
and bridge settlement includes reconstruction and the current player.
These component models do not qualify the complete automatic handover.


### Shared accounting at the receive and playback boundaries

Opt-in shared ledgers now claim capacity before live or authorized-history
fetches, retain the claim across hashing, and release it only after the exact
operation settles. Temporary capacity shortage waits without failing the
source. Descriptor authorization precedes the trusted intake permission
attestation before fetch and verified commit; lifecycle fences follow it.

Native preparation and append hold scoped read claims. Each accounts for both
the ledger read copy and the native helper copy, plus copied metadata. Init
claims remain charged until native closure and operation settlement; unknown
cleanup keeps the charge. Presence checks no longer create throwaway copies.
The bridge accepts a shared pool and an intake-only permission gate.

Failed slots can quiesce and settle reception while retaining a historical
verified tail. This proves retained data, not renewed authorization, readiness
or playback health. A failed slot asks the current clip owner to release its
lease; otherwise its deadline heartbeat remains alive without receiving or
playing. Owner retirement and close fence even reentrant clock callbacks.

This connects the pool to the real receiver and playback components. The
automatic two-slot controller and application policy integration remain
unqualified. Component checks and static review do not establish native
profile continuity, physical listening or a deployed automatic switch.


### Adaptive retained controller component

The separately owned controller accepts two signed renditions of one recording
and shares their logical byte/entry pool. It fences the old receiver at verified
source boundary E, prepares the other rendition muted at E, and lets the old
output finish that exact tail at normal speed. Sound ownership moves only after
the old heard cursor reaches E and the target is prepared; old cleanup remains
tracked until verified. Pausing commits the final heard interval before revoking
the old grant. Clip reservations and finite deadlines remain independently owned.

Rollback parks verified unheard future media until confirmed listening covers
it. A failed old output can instead prepare the other rendition at protected
cursor C while retaining old C..E. Reception edges may be combined only with
verified overlapping coverage of the same recording; this encoded frontier is
separate from native playable reserve. Suspension and asynchronous rebind fence
transactions and preserve both ledgers. A bounded owner heartbeat drives state
transitions; notifications do not recursively tick receivers.

The rare case of an old failure after the candidate already owns future media
keeps both ledgers and blocks further automatic replacement. The component does
not promise unlimited retries within finite retained capacity. An explicit
viewer choice is required before intentionally discarding that saved backlog.
The default application integration, that recovery choice and actual native
handover qualification remain unfinished. These component tests model native
rendering even when they use the real signed receiver, ledger and bridge.


### Default app integration and explicit source choice

The private-room app now routes both rendition heads through the adaptive
controller, selects the configured smaller initial rendition with a bounded
older-publisher fallback, and supplies verified retained payload cost to its
existing delivery policy. Its two native elements share the same Programme
intent and sound controls; inactive events cannot unmute or change global
intent. Connection membership is installed before asynchronous audio rebind.
Page teardown clears the controller, pending initial timer and source choice.

The displayed reception frontier can span verified overlapping retained
renditions, while native playable reserve and the active ledger remain separate.
Source status requires the exact attached recording, epoch and profile; a new
room head cannot relabel the saved audio. Long normal tail drains still permit
properly reserved highlights. A separate bounded heartbeat drives transitions.

A new source, a late transition from an older unbound legacy clock, or blocked
failed-source recovery offers an explicit viewer choice. Existing audio is not
discarded by the offer. The warning explains that confirming releases unheard
saved commentary; fresh exact-source authority is checked before and after
verified all-slot retirement, and activation preserves pause and sound intent.
A current new-source offer takes priority over failed-old-source recovery.
Repeated same-source updates do not invalidate a pending explicit confirmation.

Source checks exercise the actual choice functions with real Programme control
and modeled room/native boundaries. This default integration still requires
actual native room qualification before release; source checks do not establish
audible continuity, separate-network or physical-device acceptance. The rare
automatic recovery limit above is exposed as an intentional manual resolution,
not an unlimited resource or retry guarantee.


### Rendition discovery is separate from downloading

Enabled viewers subscribe to both signed rendition-head announcements as soon
as the room is created. Discovery prioritizes the configured initial rendition
or the preserved active/candidate slot on reconnect. During a handover the
candidate receives priority while both head interests remain available. The
room suppresses identical subscription updates. Object downloads and their
authorization, shared-budget claims and audible ownership stay separate.

A prelaunch static audit found that the default room interest was main-only;
the former graph owner had supplied the missing subscription. The retained app
now binds it explicitly. The actual sync-function regression observes both
interests and candidate priority without starting a second quality transaction.
The prepared trial was superseded before any browser launch; it supplies no
native evidence for this fix.


### Clip preflight precedes the committed pause

Programme prepares a sounding clip muted and previews retained capacity while
commentary is still playing. That preview is observational: it must not require
a pause that Programme has not yet attempted. Only the actual reservation
requires the confirmed paused source cursor. Both stages check the shared byte
and entry pool; candidate admission also preserves rollback headroom. Actual
reservation rechecks the selected target and pause, and retains the existing
post-admission check. A preview is not a promise against later capacity changes.

A local native trial reached the smaller audio rendition but could not start
the first sounding clip. A focused test using real Programme, signed receiver,
ledger and bridge code reproduces the incompatible old preflight condition.
The corrected models cover clip takeover, continued reception while the heard
cursor is held, exact source return, candidate leases and refusal without
pausing when joint capacity is insufficient. Native rendering is modeled in
those tests; the earlier actual trial remains failed pending a fresh run.


### Local drain does not waive clip retention

The app waives a clip reservation only after verified receive end, native end
and exact confirmation that the final source edge has been heard. A local
rendition drain also has an ended native player, but can still have unheard
audio in the other slot. It therefore keeps the reservation requirement, as
does a source-end announcement whose final bytes have not yet been heard.
The actual preserved-live getter is exercised through its parsed TypeScript
body and the real terminal predicate; missing-after-seen protection and the
never-retained legacy case remain distinct.

### Subscription refresh follows room transport ownership

The room exposes its existing active predicate as `isActive()`. Retained audio
notifications may still update Programme and playback state after the room's
coordinator connection has become inactive. Those updates now skip transport
subscription refreshes until there is an active room. Verified saved audio,
the heard cursor and playback intent remain independent of that connection.

The subscription method keeps its existing lifecycle and argument validation;
there is no general catch or ignored error. A current replacement room still
discovers both renditions and prioritizes the active or candidate profile.
Source tests exercise the actual application refresh function with the real
room and a modeled peer. A new native run must verify this correction; earlier
runs that completed playback but reported subscription errors remain failed.

### Historical handover evidence in test mode

The optional controller diagnostic records one frozen handover from the
readiness snapshots already used by the sound-ownership guard. It adds no
status, native clock, owner or grant reads. Fixed element labels are supplied
by the app only in explicit test mode; production diagnostics stay disabled.
Acknowledgement is recorded only after the existing target-play operation
resolves and its generation, ownership and grant checks pass. Failed operations
clear their record, and close or generation changes hide it.

This is historical evidence of a control decision. It does not establish
current ownership, waveform continuity or hearing. An independent observer
must associate the exact recording, generation and elements with actual DOM
end, rate and first-playing events. Modeled tests compare enabled and disabled
call counts and handover order; native profile qualification remains separate.


## Repeated saved-source return requests — 12 November 2026

A video skip can already start the saved-source return before its caller requests
Back to sound. Repeating that request reuses the exact retained live grant when
live intent is current, live is already pending or owns sound, and there is no
selection, reservation lease, visual activity, transfer, unsafe output, sound
error or blocked source change. Other requests retain their existing cancellation
and ownership checks; a later explicit pause remains authoritative.

An actual programme/receiver/retained-bridge module reproduction lets native
playback advance 0.01 seconds before its play acknowledgement. The duplicate
return previously cancelled it and produced the same pause-commit error class
recorded during the browser's early-stop sequence. Reusing the pending grant
passes that reproduction without changing pause-commit, cursor, admission or
retention rules. This is a reproduced race matching the observed boundary, not
proof of the native run's exact scheduling or the earlier intermittent failure's
cause. Actual peer mute/end/unmute/early-stop and the ordinary repeated-clip
journey must be qualified separately on the repaired build.

## Native ending event order — 13 November 2026

The media element can report `ended` before the native renderer has handled its
`ended` event. At an authenticated source ending or current verified local drain,
playback may wait up to one second for that event while the same audible owner,
grant and playback intent remain valid. This wait does not commit source progress.
An absent event or lost authority fails closed, including when the native clock
already equals the signed endpoint exactly. Close and failure cancel the wait.

After the event, the existing final buffered range, authenticated timestamp tick,
source-position and heard-progress checks still govern completion. This changes
event ordering, without widening the timing tolerance or skipping unheard audio.
Playback-module regressions use a fake native adapter and cover missing events,
invalid endings and lost intent or ownership. Real peer playback through the saved
tail and reopening a completed cursor must be qualified separately.
