# ADR-091 · Short posts, and links that open

22 November 2026.

## Decision

A chat post or reply is at most 280 characters, counted as a person counts them. The box shows the room left once fewer than 41 remain. Peers still accept the earlier 1000-character posts, so mixed versions keep talking.

An `https` address in a post or reply shows as a link: site name and the start of the path, the whole address on hover, opened in a new tab with no referrer. Plain `http`, addresses carrying a login, and every other scheme stay as words. Same End does not fetch the page, so pasting a link tells no third party who is in the room. A fetched preview card is left for the web-search slice, where the budget and the service are decided.

Replies stay one level deep under the post they answer, as before.

## Code

`src/post-text.ts` holds the limit, the counter and the link rule. The timeline and the composer call it.

## Verification

`checks/post-text.test.mjs` covers splitting, refused schemes, markup staying inert, counting and the counter. `checks/room-timeline.test.mjs` still passes. The thread was rendered in headless Chromium.
