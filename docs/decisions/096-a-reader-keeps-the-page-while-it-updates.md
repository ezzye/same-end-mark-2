# ADR-096 · A reader keeps the page while it updates

23 November 2026. Fixes the live fault recorded that morning on `4c014e9d`: a reader's feed emptied, refilled from the top and lost its scroll position every few seconds while the owner was sharing.

## Cause

A reader shows only a page that matches the coordinator's head. Each new post makes the owner publish a new head. The reader then held a page one revision behind, and `kept-page-replica.ts` answered that by showing no page at all until the new signed list had been fetched. The empty page emptied the room timeline (every row is filtered by page membership) and disposed every saved card, so the whole feed was rebuilt on each post. The same happened on the 20-second check whenever the head had moved, and on any failed check.

PR #515 fixed a different fault (a selected clip's card disappearing during playback). It did not touch this path.

## Decision

When the coordinator's head is a **later revision** than the page on screen, the reader keeps that page while it fetches the new signed list. The new list replaces it in one step, and cards whose content is unchanged stay in place.

- A removal takes effect when the new list arrives, not before. In the tests that is within the same exchange with the peer.
- If the new list has not arrived after four seconds, the page is hidden, as before. A removed post cannot stay on a reader's screen for longer than that because of this change.
- A head that is missing, older or a different page at the same revision still hides the page at once.
- A check that fails (the coordinator could not be reached) leaves the last confirmed page on screen. Nothing has said it was replaced.

Nothing about what a reader may serve or fetch changes: serving and on-demand reads still require the exact current head.

## Verification

`checks/kept-page-replica.test.mjs` has three new behaviour tests. On the released code the first two fail with the reader seeing `1, none, 2, none, 3…`; with the fix it sees `1, 2, 3, 4`. The third checks the four-second rule with a short wait.

In headless Chromium, the saved-page view with 30 cards and four new revisions: with an empty page between revisions the cards on screen fall to 0 and every card is rebuilt; without it they never fall below 30 and the same nodes stay.

Not checked: a real room with two browsers, and the Mac browser scripts.
