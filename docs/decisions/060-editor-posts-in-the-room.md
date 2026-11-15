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
