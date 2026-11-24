# ADR-103 · Share a picture, sound or video from a page in one press

24 November 2026. Owner report: on a shared page on an Android phone, the link and caption could be copied but there was no visible way to post the picture, sound or video itself.

## What was wrong

On a lasting page the share dialog offered the file only to the owner, only with "outside sharing" switched on in Room controls, and only after a second button ("Include photo"). A reader had no way to take the picture out at all.

## Decision (owner)

Posting media is a main use. Anyone on a page may share what the page has shown them: the file is already on their device.

- **One dialog, prepared before it offers anything.** It fetches the words, the link and the post's picture or sound, then shows its buttons, so each works on the press.
- **Phone.** The first, largest button is **Share picture** or **Share sound**. It opens the device's share sheet with the file, the words and the link together. Then Download and Copy words and link.
- **Sound** hands the original audio file to the share sheet where the browser supports it. The dialog offers a download where file sharing is unavailable.
- **Laptop.** Where the browser has no share sheet for files, the first button is **Download picture**, followed by the sites from ADR-087 and ADR-090.
- **Video** follows the private-file rule in ADR-095. **Send video**, now for readers as well as the owner, hands the share sheet the file alone and offers private messaging shortcuts for attaching a download. **Share** on a video post prepares its words and link.
- If room links are turned off, the file still goes with its words and the dialog says there is no link. If the file has not reached the device, the dialog says so and the words can still be shared.

The outside-sharing switch no longer applies to lasting pages. It still governs live posts, where a viewer asks the host for permission.

When a current signed page includes a saved picture, its visible live row also opens the saved-picture dialog. This keeps the existing picture in view and makes the exact saved post shareable from the same Share button.

## Code

`src/saved-post-dialog.ts` is the dialog. `src/kept-page-share.ts` is now only the pure parts: references, caption, link check, file assembly. The `archiveExportAllowed` and `archiveSendAllowed` hooks are removed.

## Verification

`checks/saved-post-dialog.test.mjs`: a reader's one-press picture share with file, words and link; the laptop path; original sound; video-only payload and private destinations; links off; file not yet here; words only.

Recipient apps can choose whether to keep the words when a file is attached. Copy words and link is available as a fallback. Live-post sharing uses `selected-media-share.ts` and its live permission flow.
