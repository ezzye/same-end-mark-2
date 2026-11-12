# ADR-056: Present received content, prepare media in the background

Status: accepted implementation contract; integrated browser and family qualification are recorded separately.

## Problem

A receiver reported a long feed of announced videos, loading pictures and reported
audio copies, with no usable video or audible sound. Announcements had been drawn
as media cards before the receiver could use them. A separate module reproduction
also showed that an unfinished audio download could hold automatic video. That
mechanism is verified; it is not a proven diagnosis of the reported session.

## Decision

- Keep media announcements and verified transfer state available to the delivery
  code. Present a video, replay or audio card only after its exact selected source
  reaches native playback readiness. A reported copy or complete byte count alone
  does not prove decoding or playback. Hidden keyed rows remain staging targets.
- Prepare verified video silently while reading or editorial presentation holds
  playback. Preparation does not claim audible ownership, stop source sound or
  cancel the current editorial item. A later safe focus/release can present it.
  Background discovery cannot depend on a visible placeholder.
- Reveal pictures after the actual image loads successfully. Keep an approved
  active media node through a temporary buffer hold only while its source and
  signed asset identity still match. Changed, failed or expired sources do not
  inherit readiness. Preserve pause, fullscreen, reading position and drafts.
- Remove the artificial play-tile poster and public missing-media progress chips.
  Keep transfer details outside the content feed. Suppress the decorative waiting
  programme panel when there is no usable media; preserve actionable source-change
  choices and ordinary playback/permission controls.
- Make the native hidden state win over author layout rules, and let the actual
  video reserve its own layout space. A hidden property in a DOM fixture does not
  prove rendered invisibility; qualify computed styles and video/control geometry
  in the browser rather than relying on an empty poster to hold the space.
- Include synchronous row visibility and insertion changes in the director's
  existing layout ownership guard. Browser scroll clamping can precede anchor
  restoration; it must not become reader intent. The guard still rejects a
  genuine earlier scroll that has not yet been observed. Remove the receiver's
  empty settings-panel decoration while retaining its status and controls.
- Do not select programme audio or hold video while an audio asset is downloading
  or awaiting native readiness. An accepted ready selection can take ownership.
  A newer explicit pause or manual choice invalidates a pending selection. A
  manual Listen choice may resume once ready, while stale callbacks may not undo a
  later pause. Automatic refusals retain bounded retry/backoff behavior.
- Group up to four signed transcript excerpts across at most 90 seconds, using
  the existing room/source, monotonic offset and gap checks. Preserve every word,
  correction identity and uncertainty label. Show genuine review-flagged words
  with their warning; hide blank shells rather than inventing a narrative.

## Boundaries and evidence

Media stays peer-to-peer. Storage, verification, expiry, forwarding consent,
resource priority and source-cursor ownership retain their existing contracts.
Native readiness is availability evidence, not proof of audible output or moving
frames. Tests must separately exercise actual playback and saved-position return.

Focused regressions cover deferred audio acquisition, manual and automatic choice,
later pause, native preparation/reveal, reading/focus, image success/failure,
changed-source readiness and transcript grouping. Qualification must also run the
ordinary peer capture/join/sound/two-clip/return/rejoin journey and inspect the
actual receiver feed. Source tests, deployment identity, controlled browser
results, physical hearing, separate networks, full-event viewing and owner
acceptance remain distinct. Hiding unavailable cards alone does not establish
that the reported missing-media incident has been repaired.

The controlled receiver run also exposed a retained-audio failure after its first
clip. Test mode can report fixed failure-origin, recognized-code and exception
categories to distinguish that path without exporting raw exception text. This
diagnostic changes neither recovery policy nor audio priority; an unclassified
cause remains unknown. Failed qualification is retained until a concrete repair
passes the integrated journey.
