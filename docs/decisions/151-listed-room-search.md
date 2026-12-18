# ADR-151 · Search for listed rooms

18 December 2026. Public discovery extends [entry by approval](128-entry-by-approval.md). The [private default](127-private-by-default.md) and [personal invitations](142-personal-invitations.md) remain in force.

## Visitor experience

[Search listed rooms](https://www.sameend.com/rooms/) opens from the magnifying glass on Home. Any words can match across the public title, description and host name. Typing filters in memory, ignoring case and accents. The address stays the same. The title links to a public listing. **Open room** takes the visitor to the regular admission controls. A visitor can be asked to follow the host. A listing is never proof of access, an available host, playable media or a complete copy.

A room starts private. Giving the rights undertaking enables the listing option. The owner chooses **List publicly on Home and in web search** separately, either at creation or under **Room settings → Room access**. **Unlist room** withdraws public discovery. Accepted followers can still find the room on their own Home and personal invitations can still work. Unlisting, disabling member links, removing a follower and deleting a room have different effects.

## Data boundary

| Surface | Source | Indexing |
| --- | --- | --- |
| `/rooms/` | Current anonymous public listings | Eligible for rendering and indexing |
| `/rooms/?publicRoom=<id>` | Exact match in that same collection | Eligible only for a current match. Unavailable or malformed targets render a generic page with `noindex` |
| `/`, including `/?publicRoom=<id>` and invitation fragments | Application, personal state and admission | Keeps the existing static `noindex` |
| Invitations, plans, follower-only rooms, saved rooms, requests and posts | Separate app flows | Never inputs to the public search page |

The coordinator remains authoritative. Its anonymous directory read checks explicit listing, rights, expiry or durable page state and moderation. It can show a public page while the owner is away. A previously listed page whose owner turned listing off must disappear even if a stale index still has its ID. See [the coordinator](../../apps/family-pilot/infra/room-directory.mjs) and [the hosted adapter](../../apps/family-pilot/infra/aws-control.mjs).

The public entry point fetches only `GET /api/directory?includeAway=1` with omitted credentials, no referrer, no redirects and no cache. The request never contains the search terms or a candidate ID. The coordinator response also supplies public metadata for Home. Only its `rooms` array goes through the [public projection](../../apps/family-pilot/src/listed-rooms.ts). The page discards proofs, keys, questions, covers, exact counts and plans. Unknown fields, link capabilities, follower handles, conflicting IDs, expired rows and malformed values are excluded. Names are rendered as text. No post or media is requested.

The [search client](../../apps/family-pilot/src/room-search.ts) has a separate build, no saved profile lookup, no room login and no analytics. Visible tabs refresh every 15 seconds. A failed read clears the cards. Hiding the page removes its results and a return rechecks them, including history restoration. The actual app also resolves a public target from the public list before using any personal follow or link data for admission.

## Web discovery and withdrawal

Pages ships a generic HTML shell, a small fingerprinted script, a robots file and a sitemap that contains only the public directory URL. Room names and IDs are absent from release files and Git history. The directory supplies ordinary HTML links when rendered. A successful detail view sets an absolute canonical URL and a title. Addresses carrying other parameters or fragments cannot select a room.

Search engines which run JavaScript can discover listings. Coverage and timing are outside the app's control. See [Google's rendering guidance](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics). Unlisting affects subsequent Same End directory reads. An already open page can show the last successful result until the next check. An external search result can outlast that change until the engine [recrawls the page](https://developers.google.com/search/docs/crawling-indexing/block-indexing). Someone who has already seen public information may keep a copy. Keep sensitive details out of a listing.

## Release acceptance

Run the build and type check with the pinned model. Run the full Node suite, including `listed-rooms.test.mjs`, `public-room-link.test.mjs`, the coordinator tests and the static asset checks. In `apps/family-pilot`, run `node checks/room-search-browser.mjs` and `node checks/invited-follow-browser.mjs`. Supply `SEARCH_WEBKIT` or `SEARCH_FIREFOX` as a browser executable for the search test on a second engine. The acceptance matrix is in [the verification record](../verification/listed-room-search-20261218.md).

Recheck the reviewed PR and the merged tree separately under [Mac release checks](../mac-release-checks.md). Release the browser assets from the qualified merge, preserve existing bundles and the guide, verify all public hashes and test anonymous access and invitations again. The production coordinator protocol, live transport and keeper binaries are unchanged.
