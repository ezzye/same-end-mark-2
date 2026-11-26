# ADR-109 · Steady pages

26 November 2026. Builds on ADR-096 and ADR-108. Holding the last verified feed addressed the disappearing posts. The newest-first layout still puts new rows ahead of the passage a reader already sees. The live-to-saved handoff can also change a row's height.

## Decision

Readers can turn on **Steady pages** beside **Room feed**. The setting is stored on that device and starts off. On phones using Steady pages, the conversation composer scrolls with the page.

- **Pages fill from top to bottom.** A verified list supplies the initial post order. A post received since then keeps the place where it first appeared. New places append. The display, document and keyboard order match. Earlier and Next turn the page when pressed. The first signed snapshot can open on the newest populated page. Later arrivals leave the reader's page in place.
- **A post supplies the kind of its place.** Words and chat use one unit, pictures and sound use two, and video uses three. Lean, Standard and Rich pages hold 12, 20 and 30 units. The browser's memory, core count, connection hint and Save-Data preference choose the template once per visit. A reader without hardware or connection hints gets Standard.
- **Room history is loaded a page at a time.** A lasting page keeps positions for the accepted signed entries while it mounts the current saved page, plus a selected player or shared-link target where needed. Inline playback remains attached during layout changes. **Go to playing post** returns to a playing card from another page. On a committed room switch the old book is cleared.
- **Unavailable posts keep their place while the room resolves them.** Later posts wait up to three seconds for a missing predecessor on that page. A replacement uses at least the reserved height. An unavailable listed post keeps its visible space for two minutes, and an unlisted row for five seconds. A verified removal drops its slot immediately. A longer caption or transcript can still increase the space it needs.
- **The signed page and peer transport stay authoritative.** A place provides no permissions for reading, playing, sharing or forwarding. The existing live and saved renderers provide the cards. Saved media still uses verified peer parts. In Lean mode, saving and displaying pictures is demand-driven for an ordinary reader. Owners and a forwarding keeper continue to replicate their pages.

A layout that always reserves a particular position for video would leave holes in an ordinary run of chat or transcript. Taking the kind from the post keeps the story in order and allows the same policy for dialogue, pictures and clips. Explicit page turns preserve the reading position while new content is arriving.

## Qualification

In matched Mac Chrome peer rooms, the six reader profiles recorded 445 to 761 passage shifts with the ordinary feed and 0 to 6 with Steady pages. Both modes had zero disappear-and-return flashes. Each profile passed media delivery, coordinator interruption and verified removal. Trials ran for 100 seconds, with a matched 50-second pair for 400 kbps. The component check covers Chrome, Playwright WebKit and Firefox. Browser network hints are estimates, and a tall post can still expand when its content changes.
