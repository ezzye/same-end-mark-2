# ADR-044 — A persistent composer beside the action

Status: implementation candidate, 8 November 2026, from source main `ddac0d8ce501865b1d23ceb28ee28d4875254cb3`. The owner requested a review of current work and implementation. The [release record](../room-composer-release-2026-11-08.md) records qualification and publication separately.

## Decision

Keep exactly one mounted name field, message input and Send button. Place `#room-composer` before `#room-stream` inside the existing feed. Desktop layouts of at least 1100 CSS pixels place the composer in a sticky left column; narrower layouts place it above **Your stream**, staying handy while the stream scrolls. Keep the existing host/viewer controls rail and the ordinary document scroll.

Use sticky positioning with its original space reserved. Do not use a bottom-fixed overlay, clone controls, rebuild them on a breakpoint or introduce a separately scrolling stream. Input IDs, handlers, limits, sending semantics and authentication remain unchanged.

## Ownership and readable space

- The editor stays mounted with its draft, name, cursor, selection and focus across arrivals and resizing.
- A focused persistent editor is viewport chrome. Its constant rectangle must not replace the reading passage or selected media as the content anchor. Deliberate reader input retains priority over incidental visible media.
- A stuck composer that spans the mobile stream reduces its readable top. A desktop composer beside the stream does not reduce stream height. Partial overlap is a local obstruction.
- Use actual visual-viewport dimensions where available for keyboard/panning visibility. Offset updates only change a CSS property; they do not scroll, focus, alter the caret or change media intent.
- Back to latest reveals the first row below stuck controls. Its own placement must avoid the composer, cards and media. It does not grant permission to resume paused media.
- Reader hit-testing uses the visible timeline column, rather than the whole window's centre.

The chronological model, newest-first presentation units, signed media, P2P transport, service configuration, live-sound priority and provider settings are outside this change. The earlier rail-height reservation remains for genuine end-of-document clamp protection.

## Verification and remaining acceptance

Test both sides of the desktop breakpoint, desktop and phone-sized layouts, long-stream reading, playing/paused video, hidden-audio controls, delivery notes, explicit Latest, resizing and large text/short viewports. Check actual visible controls and content, native identity/source/intent, draft/focus/selection and no horizontal overflow. Use an actual two-peer application chat separately from generated component media.

Retain the owned browser/resource guards and all failed attempts. Separate source, visual and adversarial Editor reviews remain required for their stated scopes. A simulated narrow viewport is not a physical phone or keyboard test; generated native decode is not physical listening or peer-programme capture. Existing broader programme, network, device and full-event acceptance stays open.
