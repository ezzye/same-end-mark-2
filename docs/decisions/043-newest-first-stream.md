# ADR-043 — Newest moments first, with stable viewer ownership

Status: implementation candidate based on `ed4520a` (8 November 2026). The owner has explicitly authorised documentation review, merge and deployment after qualification. The [release record](../newest-first-release-2026-11-08.md) retains source checks, native/perceptual evidence and publication state. This decision does not yet claim deployment or close GP-TOP.

## Decision

Present new accepted moments at the top of the room timeline. Keep the bounded source stores and `createRoomTimeline()` in local discovery order: transcript grouping, signature/reference identity, corrections, expiry, eviction and director selection still use their existing contracts. A source-provided timestamp is not a sorting authority or a match clock.

`newestFirstMoments()` reverses presentation units. A clip with its immediately following own picture/audio entries stays in clip → attachments order; a transcript passage stays one readable chronological passage. Other entries are separate units. Initial hydration displays newest units first but is not announced as new activity.

Rendering inserts only new keyed rows and updates existing rows in place. Surviving rows and their descendants are never detached, replaced or moved merely to reverse the stream. In particular, removing a separator does not retroactively regroup previously displayed media. Moment styling and consecutive-chat timestamp presentation use the actual displayed order. Corrections, receipts and extra excerpt text update their existing card, rather than becoming newly counted events.

## Ownership and stable presentation

- **Following the top:** a document already showing the start retains its scroll position as new rows arrive. An independently scrolling timeline remains at its own start. Do not scroll the entire page past the room controls on each arrival.
- **Reading:** preserve the visible keyed content anchor and its offset on the actual document or element scroll surface. Deliberate wheel, touch, keyboard or other intervening scroll wins over pending compensation.
- **Typing:** preserve the focused editor, its position, draft, selection and focus. No render replaces the composer. The new-event indicator does not float over an active editor.
- **Selected picture or sound:** preserve the visible video rectangle, or the visible audio playback wrapper when the audio element is hidden. Existing media-follow ownership can supersede stale earlier reading intent. Do not write media source, time, mute, pause or fullscreen state to reorder content. Fullscreen excludes compensation; no active media subtree moves.
- **Pending events:** while occupied, fully offscreen new top-level moments above the current position contribute to `N new · Back to latest`. Grouped attachments do not add a separate count. Removal, actual visibility or a jump beyond a pending row prunes it. Media following does not silently clear unseen activity.
- **Explicit return:** both Latest handlers target the first displayed row, with readable-viewport correction for the scoreboard. The compact control points upwards. This restores following using existing viewer/controller semantics, without granting new permission to unpause or replace a manual selection.

The existing collision-aware full/compact button placement, resource limits, P2P media, live-audio priority rules and separate decoder/playback states remain intact. This change preserves the sitewide redesign merged in PR #117. The separate unpublished audio-priority candidate is not incorporated.

Document anchor compensation and readable-edge correction explicitly complete with instant scrolling. They must not inherit the redesign's smooth page-navigation policy: an animated correction temporarily moves the protected content and invalidates immediate ownership/geometry measurements. Explicit Back to latest also settles before scoreboard correction. This does not change playback permission.

## Source verification

The focused component set covers presentation-unit ordering; canonical model retention; keyed rows, controls and media mount identity; reader/editor anchors; explicit document/nested-player anchors; hidden audio controls; stale reader-to-media transitions; fullscreen exclusion; the pending counter; top-target navigation; and pointer/keyboard placement ownership. Deterministic fixture geometry and media-property values are not actual decoded frames or physical listening.

Record the final source check results in the PR. Do not turn a missing native, provider, playback or listening check into a pass. No programme content or private invitation belongs in repository evidence.

## Required browser qualification before release

Use the current owned browser/resource guard, with no concurrent native gate. Inspect actual delivered cards independently as well as counters.

1. At desktop and phone-sized viewports, hydrate a mixed stream and receive repeated new chat, transcript, commentary, score, picture and clip units. Verify first displayed unit, chronological transcript members, moment grouping and independent source/arrival labels.
2. Play a peer-delivered muted clip beside advancing live audio. Prepend multiple units during play and deliberate picture pause. Retain player/source identity, time progression, picture position, sound intent and actual decoded output. Repeat with explicit earlier audio, whose hidden media element must not defeat visible-control anchoring.
3. Scroll to read an older card, then type a partial message and select a text range. Repeated arrivals, correction, receipt, expiry and picture sizing must preserve the applicable anchor, draft, selection and focus. Pending count must be honest; the control must not cover text or input.
4. Exercise wheel/touch/keyboard, nested/document scroll surfaces, scoreboard, fullscreen, Back to latest and Latest press/cancellation. Return must target the top without silently unpausing, selecting a different manual clip or disconnecting current media.
5. Run the applicable existing capture, timeline, media-anchoring, card-stage, automatic-viewing and source/privacy gates against frozen final inputs; then verify the exact published assets and actual production behaviour if a release is authorised.

A separate design/usability critic and adversarial stream Editor must review actual delivered content. Record reading, watching and listening separately; source review and simulated layout do not substitute for these. Physical devices, separate networks and full-match acceptance remain separate gates.
