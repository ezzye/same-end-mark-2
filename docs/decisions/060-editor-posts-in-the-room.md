# ADR-060 — Sharing, source words and Save data around Editor posts

Released on sameend.com on 15 November 2026 in PRs #309, #310, #311 and #312. The public checks used generated material.

## 1. Share one Editor post

The sharer, and only the sharer, is offered **Share** on a standing Editor post from the current source (not withdrawn, not superseded).

- **Reference.** The room link carries `post=ai:<entry id>:<source key>` in the fragment, beside the existing clip and text references (`src/shared-post-reference.ts`). Both fields are public parts of the signed entry. Nothing about the post reaches a server.
- **Newcomer.** The link is an ordinary direct room link, so the newcomer is admitted as before. The existing shared-post target then marks and scrolls to the card whose verified entry has that id and source key. Scrolling stops if the newcomer has already interacted, as for clips and text.
- **Missing post.** A withdrawn, superseded or unknown post is never a destination. The room opens normally and the existing note says the shared post is not available.
- **Exported text.** The dialog's editable caption holds only the headline and copy. The line saying where the words came from ("From an AI post based on the room transcript. The transcript and AI can be wrong." or, for an explainer, "Background chosen by AI from the Same End glossary.") is added at export, outside the editable text, followed by the room link. The sharer cannot remove it by editing.

Checks: `checks/editor-share.test.mjs` (3), one view test in `checks/newest-first-view.test.mjs`, and `checks/editor-share-newcomer-browser.mjs` (Chromium sharer, Firefox newcomer, scripted gateway): six of six — disclosure survives editing, link carries the reference, newcomer admitted, newcomer taken to the selected post with exactly one card marked and on screen, rest of the room available, a link to a missing post leaves the room usable.

Limits: the member-history replay that pins a shared member post has no equivalent here; an Editor post reaches a newcomer through the sharer's existing replay of retained signed posts, so a post the sharer no longer retains cannot be a destination. A newcomer who has not yet received the cited transcript sees the card's source line as unknown, as elsewhere.

## 2. Source words

A transcript excerpt is marked as source words only when a standing Editor post (not withdrawn, not superseded) cites that exact signed excerpt: same source key, id and revision. A passage is marked when at least one of its excerpts is; inside it, only the cited excerpts carry the mark. Words the Editor read and skipped, words after its latest post, and a later revision of a cited excerpt are not marked.

The mark is a `data-cited` attribute, a tooltip on the excerpt and an edge line drawn with `box-shadow`. It does not change opacity, size or spacing, hide anything or replace any element, so the words are as readable as any others whether or not the Editor has spoken, and focus and scroll position are not touched. When a post is withdrawn its marks go.

This replaces the first candidate, which dimmed every passage up to the latest cited time and so dimmed passages the Editor had skipped.

Checks: one view test in `checks/newest-first-view.test.mjs` (exact id and revision, skipped and later words unmarked, nothing hidden or dimmed, same elements and focus kept across renders, withdrawal clears the mark, mixed passage); in `checks/editor-share-newcomer-browser.mjs`, cited passages in Chromium are marked, shown and at full opacity. Adding the mark in a real browser at 320 and 390 pixels wide preserved row height, scroll position and the focused draft. The mark also requires the room and exact source signature.

## 3. Save data: video only for key moments

A viewer may tick **Save data: prepare video only for key moments** (off by default, this device only). While it is on, video is prepared without being asked for only for clips whose signed programme position covers words cited by a standing Editor post of the top significance (`src/key-moment-clips.ts`). Get and Play on any post work as before; text, pictures and sound are unaffected. Nothing about publishing changes.

**Rechecking.** The first candidate applied the choice only when picking the next clip, so a routine video already queued was still fetched after the viewer ticked the box. `recheckAutomatic()` in `src/clip-viewer.ts` now runs when the box changes and when Editor posts change while it is ticked. It drops queued automatic work for a post that is no longer eligible, stops a running automatic transfer for such a post, and then looks again, so a clip that has become eligible (the box was cleared, or a key moment was posted about it) is picked up. Only requests whose action is automatic are examined; a Get or Play the viewer asked for is never cancelled.

**Bytes on the receiver.** Network framing, unverified traffic and other room lanes are outside the counter. The viewer counts verified video payload progress reported by its clip downloads on this page, split into automatic preparation and the viewer's own requests (`receivedPeerBytes()`); bytes read from the device's own verified copy are not counted. The totals are shown under the option once any video has arrived, and appear in the test-mode snapshot as `videoPeerBytes`.

Checks: three tests in `checks/clip-viewer.test.mjs` (running routine transfer stopped on recheck, only the eligible clip prepared, a Get preserved through a recheck, routine work resumes when the choice is cleared; queued work dropped before it starts; receiver byte split) and `checks/key-moment-clips.test.mjs`. In the headless browser run the option exists and is off by default.

In a live-site test with two fresh viewers of the same generated Mac Chrome tab capture, verified automatic object payload was 672,947 bytes for the unrestricted viewer and 308,219 bytes with Save data. The viewer requested the deferred video and received the same 364,728 bytes by object hash, then played it. The 54% reduction describes that passage. These object payload totals exclude protocol overhead and do not measure a mobile data bill or the effect on viewer enjoyment.
