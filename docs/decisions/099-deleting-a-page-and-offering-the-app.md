# ADR-099 · Deleting a page, and offering the desktop app

23 November 2026. Owner requests: a way to delete and tidy rooms I own; and a public release of the desktop app with a link, install steps and what it does.

## Deleting a page

Home, beside Return to room: **Delete this room…**. It asks once, naming the room.

1. The browser asks the coordinator for a challenge and signs `same-end-page-delete/1`, the challenge and the room id with the page's key. These bytes differ from the ones signed to open a page, so one signature cannot stand in for the other.
2. The coordinator checks the signature against the key it holds for that room and, in one step, removes the page's record, its Home listing and its waiting requests, and spends the challenge. From then the head is gone, the invitation stops opening and the card leaves Home. The short-lived connection room expires by itself.
3. The browser removes the page's posts and files from this device, forgets a keeper start-up setting that pointed at the page, and deletes the owner key.

If the coordinator has already lost the page, the device is still cleared. If the coordinator refuses for a page it holds, nothing is removed locally. Copies that friends chose to keep on their own devices are theirs to clear; they can no longer be opened through this page.

The room must be left before it is deleted. There is no undo.

Gateway: one new `delete` action in `infra/page-coordinator.mjs`. Keeper 0.1.1 adds `purgeRoom` so its disk is cleared too.

## Offering the desktop app

Home shows "Same End for your computer" inside Your lasting pages: what it does, a download for Mac and for Windows with the SHA-256 of each, and install steps. The steps include the unsigned-app prompts when the release is marked unsigned. It is hidden inside the app itself.

The block appears only when `src/keeper-release.ts` holds a complete release: a version, and an https installer with a checksum for each system. It is `null` now, so nothing shows. Publishing is a commit, made after the installers are built on their own systems, checked and uploaded. The steps are in `apps/room-keeper/README.md`.

Not done here, because it cannot be done from the build VM: building, signing, uploading or installing anything on a Mac or on Windows. The source repository is private, so its Releases page cannot serve the public; a public place for the two files is the owner's choice.

## Verification

`persistent-page-coordinator.test.mjs` (only the page key deletes; a signature for opening or for another room is refused; listing and requests go; the invitation stops; another page is untouched), `delete-owner-page.test.mjs` (coordinator first, then posts, key and keeper setting; already-lost page; refusal deletes nothing), `room-keeper/checks/repository.test.mjs` (purge survives restart), `keeper-release.test.mjs` (hidden until published; incomplete releases refused; text for signed and unsigned).

Not checked: the delete against the deployed gateway; the button and the download block in a real browser.
