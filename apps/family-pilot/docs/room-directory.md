# Room discovery and admission

The sharer can give each guest a separate one-use invitation. A public listing requires the rights undertaking and lets visitors ask to follow. A member’s shared link also leads to a follow request. An accepted follower can enter a lasting page while another device keeps it online and the owner’s published handle remains current. See [ADR-128](../../../docs/decisions/128-entry-by-approval.md) for the current admission and return rules.

## Public search · 18 December 2026

Only the anonymous `rooms` array from `GET /api/directory?includeAway=1` is eligible for [public search](https://www.sameend.com/rooms/). This includes currently listed lasting pages with nobody present. It excludes plans, member links, follow-only lookups, invitations, saved rooms, requests and posts. Never search the rendered Home cards. A follower can see more on Home than the same visitor can find in public search.

The title, host display name and description can match. A result links to `/rooms/?publicRoom=<id>`. A normal **Open room** link leads to `/?publicRoom=<id>` for the ordinary access checks. Neither URL carries a capability. Both require a current public listing to resolve the target. A public lookup must never fall back to a private card in this visitor’s browser.

The app root keeps its static search exclusion. The public directory rechecks its data after returning to a tab and removes missing or stale results on a failed read. The [decision](../../../docs/decisions/151-listed-room-search.md) and [acceptance checks](../../../docs/verification/listed-room-search-20261218.md) cover discovery and withdrawal.

## Paired devices · 18 December 2026

The [device protocol](../../../docs/decisions/152-keeping-and-pairing.md) adds four private actions to the directory endpoint. Only the host can issue, list or revoke device access. A paired browser can stop its own grant. The public directory projection stays the same. No pairing tokens, device IDs, session proofs, stored counts, room posts or file names appear in a listing. A paired browser occupies a place and can serve signed content. It receives no invitation or listing powers and does not automatically follow the owner.

## Earlier shared-link policy · 13 November 2026

The following records the previous policy. outward shared posts link directly to an unlisted private room. Anyone with the intentionally shared link joins immediately as an ordinary participant, without a listing, request, approval or extra sign-in. The shareable room-join capability conveys no host, administrator, source-signing or publishing authority; source consent remains necessary for media export. Playback waits for explicit Play. A host can disable shared-link admissions and explicitly enable new links; existing admitted participants can remain and resume with their own sessions. Full, ended, expired, revoked and temporarily unavailable states must be honest at the same room destination.

The selected-media preview budgets one room link when suggesting a caption and counts the actual link when preparing it. Safe, distinct original words are included in full when they fit. Members can restore the full original or edit their own wording. A signed source note, media author, partial capture and AI or sampled-speech attribution remain separate. A prepared file and caption can be handed to a share app or downloaded and copied separately.

The directory and request/approval workflow described below is retained as historical design and evidence. It is not the acceptance route for shared post links. This direction does not establish deployment, end-to-end qualification or owner acceptance.

## Hosting without a shared tab — 21 November 2026

Choose **Start a room**, then **Share room** or **Copy room link**. A guest can join and chat before the host shares a tab, after capture stops, or after the host returns. A host who wants to open the screen picker immediately can choose **Start with a tab**. Only the host can share a tab. Homepage listing, link revocation and expiry keep their own rules.

## Room access in the local candidate — 19 November 2026

Hosts can use **Copy invitation** or **Share invitation** from the room header. That invitation admits guests while the room is open and has space. In **Room settings**, open **Room access** to save or hide a homepage listing, check its current visibility, manage member and post links, or review invitation requests.

The room header reports the visibility the app can confirm. Saving a listing checks the homepage before showing it as listed. If the check cannot confirm the change, use **Check access settings**. Hiding a listing closes its homepage route while invitations and member links can still admit guests. Turning off member and post links revokes those links for new visitors. A listed room then offers invitation requests. The host’s invitation and approved requests still work, and eligible existing participants can reconnect. Enabling new links leaves previously revoked links closed to new visitors.

## Looking up a clip holder

The coordinator can advertise `holderLookup: 1` for private supporter-feed rooms. Enable it on a self-hosted coordinator with `PILOT_HOLDER_LOOKUP=1`. The AWS deployment uses the same setting and the existing DynamoDB control table. The CloudFormation default is off, and deployments preserve the previous setting unless the operator supplies a value.

A willing holder sends the SHA-256 manifest hashes of up to 64 complete local representations. It replaces this list when its inventory changes and renews it every 15 seconds. The coordinator ignores offers older than 30 seconds and checks the current room membership before returning a candidate. A receiver that already has a signed clip description can look up that exact manifest. The receiver asks each suggested connected peer for confirmation and then verifies the manifest and media through the usual transfer path. A missing, expired or unavailable directory leaves peer announcements active. No new AWS resource is required.

## Historical homepage room directory and host approval

The homepage lists only active rooms whose host explicitly saves a public listing. Existing rooms start unlisted. A host supplies a room title (80 characters), description (400) and display name (60). These details, occupancy, capacity and expiry are public; participant identities, source keys and invitation credentials are not.

Visitors send a display name and optional message to the host. Keep the requesting page open: pending requests and their secrets are held in memory only, and the page checks for a reply every ten seconds while visible. A refresh loses the visitor’s pending request. There are no email notifications. Hosts review requests in the room controls and approve or decline each request. Approval reveals a Join room button to that requester.

Each request generates an independent cryptographically random access token. Only its SHA-256 hash is persisted with the room. Before approval that token cannot authenticate. After approval both socket ticket issuance and socket authentication accept it as a viewer credential. It never grants host access. Existing direct invitation links continue working. As with existing invitations, anyone possessing an approved token can use it until room expiry; approval is not identity verification.

Host disconnection removes a room from the directory once the coordinator observes the departure. Room availability reflects coordinator membership, not proof of healthy media delivery. Listings, requests and grants expire with the four-hour room. Unlisting prevents new directory requests but preserves approved invitations. Room occupancy is checked at request time and again by existing admission controls at join time; approval does not reserve a seat.

Metadata and request state use the existing coordinator room record and optimistic transactions on AWS. Local development uses the same directory policy with the in-memory room registry. Public results use a fixed allowlist. Input lengths and the existing 2 KiB request-body limit bound payloads; each room accepts at most 24 requests over its lifetime, including declined requests. A malicious visitor can consume that allowance; stronger per-visitor throttling is a follow-up for a larger public rollout. HTML is rendered with textContent. No public media previews or central media distribution are introduced. Media remains peer-to-peer, including TURN-assisted encrypted peer links where configured; TURN routes are not direct routes.

## Validation

Run `npm run check`, `npm run build` and `npm run test:directory` in apps/family-pilot. The directory integration tests cover opt-in visibility, host permissions, safe public projection, pending/approved/declined access, both authentication stages, request secrecy, unlisting, expiry, request bounds, host departure and CORS.

The implementation was type-checked and built locally; coordinator and directory tests passed. Local port binding is denied in the execution environment, so local socket tests could not run. Chromium was unavailable and installed Chrome could not start in the sandbox, so visual and interactive browser verification remains outstanding. This change has not been deployed or tested against live family devices.

## Creating and sharing from the homepage

The primary homepage action is **Share a tab and create private room**. It opens the browser picker immediately during the button click, before key generation or network calls consume browser activation. After selection, the app creates the private room and passes the selected capture to the existing continuous-audio/automatic-clip pipeline without a second picker. Cancelled selection creates no room. Failed or cancelled room creation stops all selected tracks. The room starts unlisted; the host may publish its directory details afterwards. An additional button creates a room without capture for users who want to invite people before sharing.

Both creation actions obey the existing publicCreation configuration or private hosting-link access. Tab capture requires getDisplayMedia; unsupported devices can still browse and join rooms. Public creation must be enabled in the deployed coordinator configuration. No request bypasses backend quotas or host access validation.

Source validation for this addition: TypeScript check, production build, focused picker/create lifecycle tests and welcome/membership regression tests. A real browser capture-picker and live deployment check remain outstanding.

## Site-wide presentation — 8 November 2026

The photographic homepage presents sharing/creation first, followed by available rooms and the invitation form. Directory cards use decorative stock atmosphere photographs; no screenshot, video preview or programme media is added to the public metadata. Existing field limits, approval, token and occupancy semantics are unchanged. **Copy private room link** is the host invitation-copy action. The original validation paragraphs above describe earlier implementation checkpoints; the [current design release record](../../../docs/sitewide-design-release-2026-11-08.md) records later deployment and verification separately.
