# ADR-077: A room lasts a day, and its owner can return to it

Date: 2026-11-19
Status: Proposed patch (owner request, 19 November). Not released.

## Context

A room ended four hours after it was made. The owner's place in it lived only in the page that made it: the host
credential and the signing key were held in memory, so closing or reloading that page, or a laptop restart, left the
room without an owner and without anyone who could add to it. The owner asked that a room's contents and ownership
last at least a day, or until the owner stops sharing the room, whether or not a tab is being shared.

## Decision

1. **A room lasts 24 hours** (`ROOM_LIFETIME_MS`). The limits that were written as "four hours" and are really the
   life of a room follow it: programme positions, match updates and the audio archive session.
2. **Stopping a screen share does not end the room.** It did not before; this is now the stated rule.
3. **The owner can come back.** When a room is made, the owner's browser keeps the room id, the host credential, the
   signing key and the invitation in IndexedDB (`src/owner-room-store.ts`). On the home page that browser shows
   "Your room is still open" with **Return to your room**, which reconnects as the owner with the same identity, using
   the path that already reconnects an idle host. The record is removed when the owner presses Leave room, when the
   room's life ends, or when the server refuses the credential.
4. **The owner ends the room by leaving it.** "Close my room" on the home page forgets the way back without entering.

## Consequences

- The host credential and signing key now rest in the browser profile for up to a day. Anyone using that profile can
  return as the owner. They were already in that page's memory; they are not sent anywhere.
- While the owner is away the room is not on the homepage list, which shows only rooms whose owner is present.
  People already in it stay, and shared links still open it.
- The server is unchanged apart from the lifetime. There is still no server-side "close room": after the owner
  leaves, the room record and any shared links last until the 24 hours are up, as they did for four.
- More rooms are alive at once, six times as long. Storage of room records and listings grows accordingly.
- **Release order.** A page from before this change rejects positions and match updates that live longer than four
  hours, and rooms that end more than four hours ahead in the audio archive. Release the site first, then the
  coordinator.

## Checked

- `checks/owner-room-store.test.mjs`: kept for the room's life and no longer; cleared on leaving; damaged or
  future-dated records refused; no storage means no way back and no error.
- `checks/owner-return-browser.mjs` (two Chromium contexts, text only): the owner reloads, is offered the room,
  returns in one press to the same room and invitation, exchanges messages with a friend who never left, sees the
  earlier posts again, and after Leave room is no longer offered it.
- Lifetime tests in `room-directory` and `audio-archive-session` moved from four hours to twenty-four.

## Not checked, and limits

- Returning while a tab was being shared: the owner comes back to the room and shares again; the capture itself does
  not resume. Not tried with real capture.
- What is still in the room after a day depends on who kept it. Posts and media live in the browsers of the people in
  the room; nothing is stored centrally. A room everyone has left has nothing to serve a newcomer until someone who
  holds it comes back.
- After returning, the owner's earlier messages arrive back from the others and show as a participant's, not "You".
- A phone, Safari, a full day, and the coordinator under 24-hour rooms.
