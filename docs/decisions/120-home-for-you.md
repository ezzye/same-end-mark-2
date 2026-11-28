# ADR-120 · Home for you: the people row, follow-first order and plain card states

28 November 2026. Slice 4 of [a small, friendly network](../goals/2026-11-27-small-friendly-network/README.md). [ADR-121](121-planned-rooms.md) and [ADR-122](122-rooms-for-followers.md) cover the other two parts.

## Decision

- Home opens for an owner in their own room, in front of the room, as it already does for a guest. The room keeps running. On Home the owner's own card has one button, Back to your room. An owner cannot join another room while hosting: the card says to leave first. The earlier message that Home is unavailable while hosting is removed.
- A row of the people this browser's person follows sits at the top of Home. A ring marks a person who has a room on Home. The ring is not the only signal: each button's name says "Ada: Live now" or "Ada: no room on Home". Pressing a person moves to their room's card. The row is hidden when nobody is followed.
- Rooms from people you follow come first. Within each group live rooms come before earlier ones, then away ones. A card for a followed owner says "You follow Ada" where others say "Hosted by Ada".
- A card has one of three plain states. **Live now**: the owner is in the room, including when screen sharing has not started; the separate waiting message still explains entry. **Earlier**: the owner has gone and the coordinator reports a connected participant in the lasting page. **Away**: the coordinator reports no available owner or participant. Membership does not prove that the participant has the verified page or its assets, so Earlier alone is not evidence that content can be served or read. These replace Live room, Host away, Waiting for sharing, Page open and Page offline. Planned is the fourth state and belongs to planned rooms (ADR-121).
- The coordinator adds `held: true` to a listed room that is open without its owner. Nothing else in the public list changes, and a browser on the earlier release ignores the field. A browser on this release shows Live now for such a room until the coordinator sends the field.
- Who a person follows stays in their browser. The order and the row are worked out there from the public list. The coordinator is not told.

## Rollout and verification

The web client works against the released coordinator: without `held` an open room without its owner reads Live now, as it does today. Deploy either first. `checks/home-people.test.mjs` covers the states, the order and the row. `checks/public-room-link.test.mjs` covers an owner's Home and the card labels. `checks/home-for-you-browser.mjs` runs an owner, a follower and a stranger through Home at phone width.
