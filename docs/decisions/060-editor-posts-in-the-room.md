# ADR-060 — Sharing, source words and Save data around Editor posts

Status: patches on `63eaa5a` (PR #306), 15 November 2026, one section per patch. Not merged, deployed or released. Component and headless-browser checks only; no capture, device, listening or editorial acceptance.

## 1. Share one Editor post

The sharer, and only the sharer, is offered **Share** on a standing Editor post from the current source (not withdrawn, not superseded).

- **Reference.** The room link carries `post=ai:<entry id>:<source key>` in the fragment, beside the existing clip and text references (`src/shared-post-reference.ts`). Both fields are public parts of the signed entry. Nothing about the post reaches a server.
- **Newcomer.** The link is an ordinary direct room link, so the newcomer is admitted as before. The existing shared-post target then marks and scrolls to the card whose verified entry has that id and source key. Scrolling stops if the newcomer has already interacted, as for clips and text.
- **Missing post.** A withdrawn, superseded or unknown post is never a destination. The room opens normally and the existing note says the shared post is not available.
- **Exported text.** The dialog's editable caption holds only the headline and copy. The line saying where the words came from ("AI-written from the commentary; it can be wrong." or, for an explainer, "Background chosen by AI from the Same End glossary.") is added at export, outside the editable text, followed by the room link. The sharer cannot remove it by editing.

Checks: `checks/editor-share.test.mjs` (3), one view test in `checks/newest-first-view.test.mjs`, and `checks/editor-share-newcomer-browser.mjs` (Chromium sharer, Firefox newcomer, scripted gateway): six of six — disclosure survives editing, link carries the reference, newcomer admitted, newcomer taken to the selected post with exactly one card marked and on screen, rest of the room available, a link to a missing post leaves the room usable.

Limits: the member-history replay that pins a shared member post has no equivalent here; an Editor post reaches a newcomer through the sharer's existing replay of retained signed posts, so a post the sharer no longer retains cannot be a destination. A newcomer who has not yet received the cited transcript sees the card's source line as unknown, as elsewhere.

## 2. Source words

A transcript excerpt is marked as source words only when a standing Editor post (not withdrawn, not superseded) cites that exact signed excerpt: same source key, id and revision. A passage is marked when at least one of its excerpts is; inside it, only the cited excerpts carry the mark. Words the Editor read and skipped, words after its latest post, and a later revision of a cited excerpt are not marked.

The mark is a `data-cited` attribute, a tooltip on the excerpt and an edge line drawn with `box-shadow`. It does not change opacity, size or spacing, hide anything or replace any element, so the words are as readable as any others whether or not the Editor has spoken, and focus and scroll position are not touched. When a post is withdrawn its marks go.

This replaces the first candidate, which dimmed every passage up to the latest cited time and so dimmed passages the Editor had skipped.

Checks: one view test in `checks/newest-first-view.test.mjs` (exact id and revision, skipped and later words unmarked, nothing hidden or dimmed, same elements and focus kept across renders, withdrawal clears the mark, mixed passage); in `checks/editor-share-newcomer-browser.mjs`, cited passages in Chromium are marked, shown and at full opacity. Not measured: scroll position in a real browser while a post arrives (a new card legitimately moves the feed under the existing anchoring rules).

