# ADR-109 · Steady pages: every post has a fixed place

26 November 2026. Builds on ADR-096 and ADR-108. Those stopped words leaving the feed and coming back. Posts still moved. In a 100-second test room on `b812d748`, each passage a reader was watching changed position between 563 and 1,496 times, because the feed puts the newest post first and so every new post pushes all the others down, and because a post changes element, and often height, when its saved copy takes over from its live row. The owner asked for a page laid out in advance, filled from the top, with a new page when it is full.

## Decision

A reader may turn on **Steady pages** beside the feed heading. The choice is kept on the device (`same-end-steady-pages`). It is off unless chosen, so every existing check sees the feed as before.

With it on:

- **A post is given a place once and keeps it.** Places are handed out in the order a device learns of posts: the signed list's order for a lasting page, arrival order for everything else. New posts go underneath. Nothing that arrives later can move a post a reader has already seen.
- **The two renderers are unchanged.** `timeline-view.ts` and `kept-page-view.ts` still build and reorder their rows inside `#room-timeline`. `grid-view.ts` decides only where each row is seen, with CSS `order`, so their reordering has no effect on the screen. A live row and its saved copy share one place; the copy takes over at the live row's height.
- **A row that goes without news keeps its space.** A listed post keeps it for two minutes, as ADR-108 keeps the list; a row with no listing keeps it for five seconds, long enough for its replacement to take the same place. A signed removal closes the space at once.
- **A page fills from the top.** A listed post has its place before its words arrive. Rows after a place that is still empty wait up to three seconds for it; after that they are shown and the empty place is drawn as a quiet block at the height kept for its kind.
- **A page holds a set amount.** Words and chat count 1, a picture or sound 2, a video 3. When the next post would overfill the page it opens a new one. The page a reader is on does not turn by itself: **Next page · 3 new posts** appears under it, and **Earlier page** above it. A reader who arrives late opens on the newest page, or the one before it if the newest has almost nothing on it yet.
- **The template comes from the device.** `chooseTemplate` in `grid-page.ts` reads what the browser reports (memory, processor cores, link speed, Save-Data) once per visit. *Lean* (slow link, or 2 GB or 2 cores or fewer): 12 units a page, pictures load when pressed. *Standard*: 20 units. *Rich* (8 GB, 8 cores and a fast link): 30 units. A browser that reports nothing, as Safari and Firefox mostly do, gets Standard.
- **Lines above the feed keep their space.** The people and connection counts reserve a line each and the notice floats at the foot of the screen. On a phone these were moving the whole feed by a line at a time.
- The session name moves from the newest post to the page heading, where its arrival moves nothing.

How a post's words and files reach the device is unchanged: the signed list, `readPost`, and file parts from every holder at once (ADR-107). A place is only where the result is put.

## What was considered and not done

- **A place for each type at a fixed position** (third place is always a video). Posts arrive in story order, not in the template's order, so a page would sit with holes while words waited for a video. The kind of each place comes from the post itself, which the signed list states before the post's content has arrived; the template sets how much of each a page can hold and how it loads.
- **Turning the page for the reader when it fills.** That clears the screen under someone reading the last post. It is the largest movement there could be.
- **Rewriting the two renderers into one.** Still worth doing (it is the first item in the maintainability list) and now easier: a single renderer would write into places instead of managing order. It is not needed to stop the movement.
- **Reserving a fixed height for every post.** Short posts would sit in large empty boxes. Only pictures keep a 16:9 box before they load.

## Costs and limits

- A post never gets shorter while it is on screen, unless the reader presses something inside it. A copy shorter than the row it replaced leaves blank space under its words.
- Words added to a post (a transcript passage growing) still push down the posts under it on that page.
- The list is in newest-first order for the keyboard and for screen readers while the eye reads it oldest first. This must be put right before Steady pages becomes the default; it needs the renderers to append rather than prepend.
- **Back to latest** shows the end of the newest page; the older scrolling code still runs first and assumes newest-first.
- Every page a reader has passed stays in memory until they leave.
- Places are per device and per visit. Two readers can have a different post at the top of page 2.
- The template is chosen from what the browser says, not from measurement, and does not change during a visit.

## Evidence

Linux container, Chrome 145, simulated devices (`checks/feed-steady-browser.mjs`, 100 seconds, one sharer and three readers, coordinator cut half-way, a signed removal at the end). Times a watched passage changed position:

Group 1:

| | Sharer | Phone | Slow phone, 400 kbps | MacBook |
|---|---|---|---|---|
| `b812d748`, as released | 1,496 | 729 | 563 | 713 |
| Steady pages on | 1 | 2 | 7 | 0 |

Group 2:

| | Sharer | Mid Android, 1.5 Mbps | Android at 150 kbps | Windows laptop |
|---|---|---|---|---|
| `b812d748`, as released | 1,543 | 788 | 400 | 744 |
| Steady pages on | 1 | 4 | 9 | 11 |

The remaining moves are words being added to a transcript passage higher up the same page. With Steady pages on, layout shift caused by posts (Chrome's own measure) fell to between 0 and 0.05 on every reader; on the released feed it reached 1.4 on a mid-range Android. After a page turn on a phone, the page heading sits directly under the composer that sticks to the top of the screen.

No words left the feed and returned in any of these runs. `checks/grid-view-browser.mjs` holds eleven cases of the view alone (reordering, a copy taking over, a row vanishing, removal, a full page, a late arrival, filling from the top, turning it off). `checks/grid-page.test.mjs` covers the templates and the book.

Not tested: the Mac qualification, Safari, Firefox, any real phone, a room with real clips, a long match.
