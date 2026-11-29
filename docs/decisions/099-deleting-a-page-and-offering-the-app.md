# ADR-099 · Deleting a page, and offering the desktop app

23 November 2026. Owner requests: a way to delete and tidy rooms I own; and a public release of the desktop app with a link, install steps and what it does.

## Deleting a page

Home, beside Return to room: **Delete this room…**. It asks once, naming the room.

1. The browser asks the coordinator for a challenge and signs `same-end-page-delete/1`, the challenge and the room id with the page's key. These bytes differ from the ones signed to open a page, so one signature cannot stand in for the other.
2. The coordinator checks the signature against the key it holds for that room and, in one step, replaces the page head with a durable deletion marker, clears its listing, pending requests and active page epoch, and spends the challenge. The coordinator then notifies connected visitors and closes their connections. The marker contains no page content and prevents an old registration receipt from recreating the room.
3. The browser removes the page's posts and files from this device, forgets a keeper start-up setting that pointed at the page, and deletes the owner key.

If the coordinator has already lost the page, the device is still cleared. If the coordinator refuses for a page it holds, nothing is removed locally. Copies that friends chose to keep on their own devices are theirs to clear; they can no longer be opened through this page.

The room must be left before it is deleted. There is no undo.

Gateway: one new `delete` action in `infra/page-coordinator.mjs`. Keeper 0.1.1 adds `purgeRoom` so its disk is cleared too.

## Offering the desktop app

*Since [ADR-125](125-keeping-for-longer.md) the offer is on its own page, Keep a room for longer, opened from People, About and the room start panel.* Home shows "Same End for your computer" inside Your lasting pages: what it does, a download for Mac and for Windows with the SHA-256 of each, and install steps. The steps include the unsigned-app prompts when the release is marked unsigned. It is hidden inside the app itself.

Each platform appears when its tested installer has a version, a public HTTPS URL, a SHA-256 digest and a signing status in `src/keeper-release.ts`. Platforms can ship independently. See `apps/room-keeper/README.md` for the release procedure.

The owner authorised distribution of tested unsigned installers. The first public Mac build used the existing `ezzye/same-end` download repository. [ADR-105](105-desktop-installers-on-s3.md) moves installer distribution to S3 following qualification. The application source stays in the private Mark 2 repository.

## Verification

`persistent-page-coordinator.test.mjs` (only the page key deletes; a signature for opening or for another room is refused; listing and requests go; the invitation stops; another page is untouched), `delete-owner-page.test.mjs` (coordinator first, then posts, key and keeper setting; already-lost page; refusal deletes nothing), `room-keeper/checks/repository.test.mjs` (purge survives restart), `keeper-release.test.mjs` (hidden until published; incomplete releases refused; text for signed and unsigned).

The owner and guest deletion journey is exercised by `checks/owner-page-delete-browser.mjs`. It covers cancellation, a lost acknowledgement locally, open and new guests, and a second room that survives deletion.
