# ADR-096 · A reader keeps the page while it updates

23 November 2026. Fixes the live fault recorded that morning on `4c014e9d`: a reader's feed emptied, refilled from the top and lost its scroll position every few seconds while the owner was sharing.

## Cause

A reader shows only a page that matches the coordinator's head. Each new post makes the owner publish a new head. The reader then held a page one revision behind, and `kept-page-replica.ts` answered that by showing no page at all until the new signed list had been fetched. The empty page emptied the room timeline (every row is filtered by page membership) and disposed every saved card, so the whole feed was rebuilt on each post. The same happened on the 20-second check whenever the head had moved, and on any failed check.

PR #515 fixed a different fault (a selected clip's card disappearing during playback). It did not touch this path.

## Decision

Keep the last verified page visible when the coordinator confirms a later revision for the same room and owner. Replace it in one step when the signed list arrives. Keep unchanged cards, their playback state and the reader’s scroll anchor.

- The first superseding head starts a four-second display grace period. Additional heads do not restart it. A removal takes effect when the reader verifies the replacement, or the reader hides the old page when the grace period ends. A sleeping browser checks the deadline on return.
- A network error or temporary coordinator failure leaves an already verified page readable. If a later head was already observed, its deadline still applies. A missing, denied, malformed, conflicting or older head clears the display.
- The previous list no longer grants permission to read further saved bytes, forward media or share an archived post once its replacement is observed. Already displayed content can remain on screen for the grace period. A late response cannot reinstate a superseded page. The independent room-connection and invitation checks still apply.
- Preserve the reading position when a delivery acknowledgement shows or hides the Retry button above the feed. On a phone-sized screen the button and its margins occupy 58 CSS pixels. Reuse the feed’s layout protection for both the retry control and the delivery notice.
- Move a session heading to its newest visible card using the label already known for that session. A live row can arrive before its saved text. Temporarily removing the heading in that gap moved the reader by 34 CSS pixels.

## Verification

The two-browser regression in `checks/steady-reader-room-browser.mjs` opens a private page in Chrome, scrolls the reader, and has the owner post and remove messages. It samples visible frames, the reader’s on-screen position and the identity of unchanged cards. It also checks newest-first order, a coordinator poll and the room’s absence from the directory.

On `4c014e9d` all 16 unchanged cards were replaced when the owner posted. The reader’s scroll position went from 1,700 to 354 CSS pixels. Removing a post produced ten sampled frames with an empty feed.

In the two-browser run with retry-control handling, 837 sampled frames covered two arrivals, the 20-second coordinator poll and a removal. All unchanged cards retained their nodes. There were zero empty frames and the reading anchor moved at most 0.91 CSS pixels on the 390 × 844 reader viewport.

A second real-peer regression holds and then releases a genuine message acknowledgement. On the original build the older passage moved down 91.66 pixels when the retry control appeared and up 58.28 pixels when the acknowledgement arrived. With the fix the movements were 0.33 and 0.28 pixels. The passage, unsent draft, focus and selection survived.

The replica and coordinator tests cover successful revision changes, a missing replacement, repeated updates during the four-second wait, temporary failures, denied and conflicting heads, and old local reads completing after authority changes.

## Mixed live and saved cards

A later report described a different fault. A guest opened an ordinary room link and scrolled to the room header. A subsequent update moved the guest deep into the saved posts, even after the guest scrolled back up.

Both renderers use the same ordered list. The live renderer temporarily moved its cards below the saved cards, measured the displacement of the reading anchor, and scrolled the window to compensate. The saved-page renderer then put the cards back into signed order. The window stayed at the position calculated from the temporary order.

Reconcile live cards within the existing live slots. Keep the saved cards mounted and apply the signed ordering before measuring the reader's final position. Include saved cards when choosing what the reader is looking at. At document scroll position zero with the room header visible, new cards can arrive below it. Within the feed, keep the chosen passage, editor or active player in place.

In a deterministic regression, refreshing two unchanged live cards above twelve saved cards moved the old implementation 2,160 CSS pixels. In two Chrome sessions on the Mac, a late visitor opened a regular link to a private room with a mixture of chats, photos, a clip, sound and transcript. The guest's window moved 1,358 pixels when a post arrived, and 1,264 pixels across the scheduled checks after scrolling back to the header. The first scroll in each case came from the timeline's own position-restoration code. The browser check uses generated media and a disposable room.

With the fix, the guest remained at document position zero throughout the arrival, two normal coordinator checks and a later reconnect. The older saved transcript moved 0.05 pixels on screen when another post arrived. The browser sampled 3,039 frames in those four phases. The checks ran on a 1,280 × 1,000 Mac Chrome viewport.

### Following the paragraph when its session label moves

During merged-commit qualification the phone-sized reader moved 33 pixels while a genuine delivery receipt was pending. Holding the next saved-page check on the reader made the same movement repeatable. Releasing the saved-page update before the acknowledgement moved the session label from the older chat being read to a newer post. The original row stayed within 0.05 pixels of its starting position, but the paragraph inside the row rose 33.28 pixels. The Retry button remained visible throughout that transition.

For a reader looking at a paragraph, use that paragraph to measure displacement and keep its containing card as the bookmark identity. Apply the same reading-position protection when saved post data is delivered asynchronously and changes a heading. If the paragraph disappears, fall back to its visible card. A hidden or removed card no longer supplies a usable position.

The phone test now releases the page update and the acknowledgement separately. With the paragraph held in view, moving the 33.33-pixel heading shifted the paragraph by just 0.28 pixels. The later acknowledgement hid Retry with zero paragraph movement. The unsent draft, focus and selection survived both.

## Amended by ADR-107

25 November 2026. The four-second grace period still ends permission to read, forward and share. It no longer empties the screen: the last verified list stays visible until its replacement arrives, the page is gone, or two minutes pass. See [ADR-109](109-steady-pages.md) for the reserved post slots.
