# Homepage room directory and host approval

The homepage lists only active rooms whose host explicitly saves a public listing. Existing rooms start unlisted. A host supplies a room title (80 characters), description (400) and display name (60). These details, occupancy, capacity and expiry are public; participant identities, source keys and invitation credentials are not.

Visitors send a display name and optional message to the host. Keep the requesting page open: pending requests and their secrets are held in memory only, and the page checks for a reply every ten seconds while visible. A refresh loses the visitor’s pending request. There are no email notifications. Hosts review requests in the room controls and approve or decline each request. Approval reveals a Join room button to that requester.

Each request generates an independent cryptographically random access token. Only its SHA-256 hash is persisted with the room. Before approval that token cannot authenticate. After approval both socket ticket issuance and socket authentication accept it as a viewer credential. It never grants host access. Existing direct invitation links continue working. As with existing invitations, anyone possessing an approved token can use it until room expiry; approval is not identity verification.

Host disconnection removes a room from the directory once the coordinator observes the departure. Room availability reflects coordinator membership, not proof of healthy media delivery. Listings, requests and grants expire with the four-hour room. Unlisting prevents new directory requests but preserves approved invitations. Room occupancy is checked at request time and again by existing admission controls at join time; approval does not reserve a seat.

Metadata and request state use the existing coordinator room record and optimistic transactions on AWS. Local development uses the same directory policy with the in-memory room registry. Public results use a fixed allowlist. Input lengths and the existing 2 KiB request-body limit bound payloads; each room accepts at most 24 requests over its lifetime, including declined requests. A malicious visitor can consume that allowance; stronger per-visitor throttling is a follow-up for a larger public rollout. HTML is rendered with textContent. No public media previews or central media distribution are introduced. Media remains peer-to-peer, including TURN-assisted encrypted peer links where configured; TURN routes are not direct routes.

## Validation

Run `npm run check`, `npm run build` and `npm run test:directory` in apps/family-pilot. The directory integration tests cover opt-in visibility, host permissions, safe public projection, pending/approved/declined access, both authentication stages, request secrecy, unlisting, expiry, request bounds, host departure and CORS.

The implementation was type-checked and built locally; coordinator and directory tests passed. Local port binding is denied in the execution environment, so local socket tests could not run. Chromium was unavailable and installed Chrome could not start in the sandbox, so visual and interactive browser verification remains outstanding. This change has not been deployed or tested against live family devices.
