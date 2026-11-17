# ADR-044 — A persistent composer beside the action

Status: accepted, qualified for the targeted frontend slice and published on 8 November 2026. Qualified source `502aa9a035871e717fdd56f8e3da8229703e4bda` and PR #119 merge `545676a4e8de0dec06d28e755f3c9907303645c7` have the same tree. The [release record](../room-composer-release-2026-11-08.md) records exact qualification, publication and public receipts, retaining the earlier failed attempts.

## Decision

Keep exactly one mounted name field, message input and Send button. Place `#room-composer` before `#room-stream` inside the existing feed. Desktop layouts of at least 1100 CSS pixels place the composer in a sticky left column; narrower layouts place it above **Your stream**, staying handy while the stream scrolls. Keep the existing host/viewer controls rail and the ordinary document scroll.

Use sticky positioning with its original space reserved. Do not use a bottom-fixed overlay, clone controls, rebuild them on a breakpoint or introduce a separately scrolling stream. Input IDs, handlers, limits, sending semantics and authentication remain unchanged.

## Ownership and readable space

- The editor stays mounted with its draft, name, cursor, selection and focus across arrivals and resizing.
- A focused persistent editor is viewport chrome. Its constant rectangle must not replace the reading passage or selected media as the content anchor. Deliberate reader input retains priority over incidental visible media.
- A stuck composer that spans the mobile stream reduces its readable top. A desktop composer beside the stream does not reduce stream height. Partial overlap is a local obstruction.
- Use actual visual-viewport dimensions where available for keyboard/panning visibility. Passive offset updates only change a CSS property. A viewport resize may reveal a clipped active composer control through one bounded owned scroll; intervening navigation, focus or scrolling cancels that reveal. Arrivals and ordinary reading do not trigger it, and focus, caret and media intent are not changed.
- Back to latest reveals the first row below stuck controls. Its own placement must avoid the composer, cards and media. It does not grant permission to resume paused media.
- Reader hit-testing uses the visible timeline column, rather than the whole window's centre.

The chronological model, newest-first presentation units, signed media, P2P transport, service configuration, live-sound priority and provider settings are outside this change. The earlier rail-height reservation remains for genuine end-of-document clamp protection. Collapsing the delivery note temporarily reserves the current stream height through its synchronous guarded restoration, then restores the exact prior inline minimum height and priority. No permanent spacer or relaxed user-scroll guard is introduced.

## Verification and remaining acceptance

Test both sides of the desktop breakpoint, desktop and phone-sized layouts, long-stream reading, playing/paused video, hidden-audio controls, delivery notes, explicit Latest, resizing and large text/short viewports. Check actual visible controls and content, native identity/source/intent, draft/focus/selection and no horizontal overflow. Use an actual two-peer application chat separately from generated component media.

Retain the owned browser/resource guards and all failed attempts. Separate source, visual and adversarial Editor reviews remain required for their stated scopes. A simulated narrow viewport is not a physical phone or keyboard test; generated native decode is not physical listening or peer-programme capture. Existing broader programme, network, device and full-event acceptance stays open.


## Release receipt

[Run 42522140051](https://github.com/ezzye/same-end-mark-2/actions/runs/42522140051) passed 314 standard and 42 additional checks, types/build, eight component cases and two actual-peer cases. The browser scopes used identical frozen inputs and separate strict resource/native audits; both exited normally with zero remaining observed processes. Source, design and adversarial Editor review cleared their stated source, simulated-screen reading and sampled-watching evidence; listening was not reviewed.

The frontend publication is `3308dbfb2368c363f61461ad992e74de42cc32d8` on `ezzye/same-end` branch `mark2-live`; Pages run `42522447905` succeeded. Public root/manifest/26-asset readback and the ordinary two-tab synthetic-chat trial passed their scoped checks. Settled pinned reading retained a zero-pixel delta at desktop and mobile viewport sizes, with draft and selection retained. Preliminary navigation-confounded and in-flow observations remain excluded from that claim in the release record. Programme, separate-network, physical-device, physical-listening and full-event acceptance remain open.

## Pending Latest during persistent typing

The current candidate permits the pending Latest control to use its existing obstacle-checked full or compact placement while a persistent composer is being edited. Ordinary inline editing remains protected, and an unplaceable or unmeasurable control retains its in-flow fallback. This change follows a local failed trial in which the pending control was offscreen during persistent typing; fresh source and native qualification are required.


## Room settings remain beside the conversation (17 November 2026)

The current desktop design places conversation to the right of the stream. Room settings had become a following sibling of the entire feed, so scrolling through a long settings panel moved the sticky composer out of its containing block. This was reproduced on current main in Chrome 157, including an empty room.

Keep the settings disclosure inside the stream column, after the timeline. The existing feed grid therefore contains both the posts and settings, while the original composer remains mounted in its own sticky column. There is no fixed overlay, duplicate input, runtime reparenting, permanent spacer or nested scroller. On narrow screens, the same composer remains above the settings. Room controls have a small native focus-scroll margin so keyboard navigation can reveal the full field at a short viewport edge.

The [layout and peer-room verification](../verification/composer-room-settings-20261117.md) records the original failure, ordinary keyboard navigation, incoming-post preservation and the independent usability review. Physical keyboard/device and screen capture qualification remain separate.
