# ADR-077: A room lasts a day, and its owner can return to it

Date: 2026-11-19
Status: Implementation and verification in progress

## Decision

New watch rooms in the current app ask the coordinator for 24 hours from creation. The coordinator advertises
`roomLifetimeHours: 24` in `GET /api/config` and accepts the same field on room creation for `semk2-room/1`.
Clients that omit the field receive four hours, and rooms created before rollout keep their original deadline.
Clients already open during rollout may need a reload to read media and programme metadata issued for a day-long room.

Stopping screen sharing leaves the room available. Closing or reloading the page lets the owner return from
the homepage in the same browser profile. Same End uses the saved room credential and Ed25519 signing key to
join the original room as its owner with the original invitation and room settings. Screen sharing needs a new
selection after the page closes. If another tab is still the active owner, close it and retry. If all eight
places are occupied, the owner can retry after a participant leaves.

**Leave room** removes that room’s saved owner credentials from the browser. **Forget on this browser** removes
them from the homepage, with the same effect on returning. A direct link for friends can still admit guests until
the room expires unless the owner has revoked it. A public directory link admits new guests while the owner is present.

## Storage and content

The browser stores the room credential, signing key and viewer invitation in IndexedDB on the app origin.
New signing keys are non-extractable. The server receives the host credential through the existing authenticated
room protocol. The signing key stays in the browser. Another person using the same browser profile can return as
the owner. Separate browser profiles keep separate copies. If the browser blocks storage or clears it at the end
of a private session, it can still create a room and host it while the page is open. Each recently created room
keeps its own record, and the homepage offers the latest eligible room.

Posts and media still depend on browser holders. The coordinator stores metadata, not the content. People who
stay connected can continue the conversation and supply media they kept. After a browser restart, previous posts
can also return through connected peers or this browser’s local copies. After everyone has gone, a newcomer has to
wait for a holder to return. The room’s lifetime governs access and is not a guarantee of playback or storage for
every piece of media. The day also does not extend any one WebSocket connection.

## Verification

- `checks/owner-room-store.test.mjs` covers IndexedDB storage and cleanup, key binding, damaged records,
  unavailable storage and concurrent tabs.
- `checks/control.test.mjs` and `checks/tracker-recovery-r115.test.mjs` exercise day opt-in, original deadlines,
  reconnecting after four simulated hours, and retrying capacity without evicting live members.
- `checks/story-connection.test.mjs` checks that capture reconnects after four simulated hours and cannot retain
  a capture after the room’s deadline.
- Build the app and run `checks/owner-return-browser.mjs` against the local coordinator with `EDITOR_REPORT` set
  to a private absolute path. It exercises normal browser room creation, authenticated owner return after reload,
  restored conversation, and explicit leave.
- An actual capture restart, Safari and physical phones, a real elapsed day, and the live coordinator require
  separate evidence.
