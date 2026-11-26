# ADR-110 · The feed is pages, set in one config file

26 November 2026. Builds on ADR-109 (Steady pages). Owner's decisions: pages are the only way the feed is shown; the opt-in, the newest-first feed and **Back to latest** go; the page list replaces Latest, with the latest page last; what a page holds is stated in a config file; a page holds twice the video clips it did.

## Decision

- **One display.** `grid-view.ts` is created with the room and is always on. The **Steady pages** checkbox, its stored preference (`same-end-steady-pages`), `enable()` and `disable()` are gone. So are the newest-first ordering passes in `timeline-view.ts`, the floating **Back to latest** button and everything that placed or counted for it (`latest-control-layout.ts`, `scrollTimelineLatest`, the "new above" count), `followLatestStream` in `app.ts`, and **Earlier posts** on a lasting page.
- **A numbered page list**, above and below the page: ‹ 1 2 3 … 9 ›. Numbers run in order with the latest last; the current page is filled in; the latest has a dot, and a badge with the number of posts that have arrived beyond the furthest page the reader has seen. Up to five numbers show in full; a longer book shows the first, the last and those beside the current page. The list above keeps its space while there is only one page, so the first page never moves down when a second appears.
- **`feed-pages.json`** states what a page holds, for each of the three templates:

  | | Posts | Videos | Pictures | Sounds | Pictures load |
  |---|---|---|---|---|---|
  | Lean (slow link, Save-Data, ≤2 GB or ≤2 cores) | 16 | 8 | 6 | 6 | when pressed |
  | Standard (most devices; any browser that says nothing) | 24 | 12 | 10 | 10 | by themselves |
  | Rich (8 GB, 8 cores, fast link) | 36 | 20 | 15 | 15 | by themselves |

  A page closes when the next post would go over the page's total or over the limit for its kind. Text and chat count towards the total only. The same file holds the thresholds for choosing a template and the height kept for a post that has not arrived. `readTemplates()` refuses a file that cannot work and names the field; `checks/grid-page.test.mjs` runs it on the shipped file.
- **Twice the videos.** ADR-109 measured pages in units (12, 20 and 30) with a video costing 3, so a page held at most 4, 6 and 10 videos. The limits are now 8, 12 and 20. The test checks the doubling against those numbers. Totals rose so that a page with its full share of video still has room for words: under ADR-109 a page could hold 12, 20 or 30 posts of text.
- **Look.** Posts are cards in the theme's surface colour with a coloured left edge by kind: video in the accent colour, pictures teal, sound violet, words muted. Chat has no card and sits close together. A clip reads caption, picture, then **▶ Play video** and **Play audio**, with details folded underneath; Get and Play share one slot, so switching between them moves nothing. Pictures and video posters sit in a fixed 16:9 frame, at most 360 px high, so a picture arriving never changes the page. Post actions (Share, Reply, Send video) are small outlined pills. A post that has not arrived is a dashed block with a slow shimmer (still, with reduced motion). **Back to what is playing** is a chip in the corner rather than a line in the page. The people and connection counts keep their lines and the notice floats at the foot of the screen, so neither moves the feed. On a phone the composer scrolls away with the page.

## Not changed

How posts reach a device: the signed page, verified peer parts, and the live renderers. A place gives no permission to read, play or share. The two renderers still build the cards; one renderer for every post remains the next structural step.

## Costs

- A room with no lasting page opens on page 1 and does not jump to the newest page as posts arrive; the reader presses the latest number. A room with a lasting page opens on its newest populated page, as in ADR-109.
- Browser checks written for the newest-first feed (see `docs/verification/device-matrix.md`) must be updated or retired.
- More posts per page means longer pages on Rich devices.
