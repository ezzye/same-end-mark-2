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
