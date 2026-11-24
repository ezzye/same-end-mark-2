# ADR-103 · Share a picture, sound or video from a page in one press

24 November 2026. Owner report: on a shared page on an Android phone, the link and caption could be copied but there was no visible way to post the picture, sound or video itself.

## What was wrong

On a lasting page the share dialog offered the file only to the owner, only with "outside sharing" switched on in Room controls, and only after a second button ("Include photo"). A reader had no way to take the picture out at all.

## Decision (owner)

Posting media is a main use. Anyone on a page may share what the page has shown them: the file is already on their device.

- **One dialog, prepared before it offers anything.** It fetches the words, the link and the post's picture or sound, then shows its buttons, so each works on the press.
- **Phone.** The first, largest button is **Share picture** or **Share sound**. It opens the device's share sheet with the file, the words and the link together. Then Download and Copy words and link.
- **Sound** goes to the share sheet as a short video with a plain cover where the device can make one, because far more apps accept video. **Share sound file** sends the original.
- **Laptop.** Where the browser has no share sheet for files, the first button is **Download picture**, followed by the sites from ADR-087 and ADR-090.
- **Video** keeps ADR-090: it is only sent on its own. **Send video**, now for readers as well as the owner, hands the share sheet the file with no words and no link. **Share** on a video post carries words and link and does not fetch the video.
- If room links are turned off, the file still goes with its words and the dialog says there is no link. If the file has not reached the device, the dialog says so and the words can still be shared.

The outside-sharing switch no longer applies to lasting pages. It still governs live posts, where a viewer asks the host for permission.

## Code

`src/saved-post-dialog.ts` is the dialog. `src/kept-page-share.ts` is now only the pure parts: references, caption, link check, file assembly. The `archiveExportAllowed` and `archiveSendAllowed` hooks are removed.

## Verification

`checks/saved-post-dialog.test.mjs`: a reader's one-press picture share with file, words and link; the laptop path; sound as video and as file; the video rule; links off; file not yet here; words only. The dialog was rendered at phone and laptop widths in headless Chromium.

Not checked: a real Android share sheet, and which apps keep the words when a file is attached (the apps decide; Copy words and link is the fallback). The live-post dialog (`selected-media-share.ts`) is unchanged.
