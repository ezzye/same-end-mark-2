# Mobile receivers after a sharer leaves

On 15 November 2026, the public application served `/app-b2557d9f2e0914da.js`. A Mac Chromium host shared a generated moving pitch with recorded speech in an unlisted room. Fresh iPhone simulators joined in Safari. Android 16 API 36 joined in emulator Chrome 157. The host and Android loaded the expected bundle. The Safari sessions used the public site during the same release window.

| Receiver | Video after an explicit tap | Separate audio after an explicit tap |
| --- | --- | --- |
| iPhone 13, iOS 26.5 | Clock 0:01 to 0:06. Player positions changed relative to the pitch markings. | Clock 0:01 to 0:06. |
| iPhone 18 Pro, iOS 27.0 | Clock 0:01 to 0:06 with visible movement. A native setup command failed on the first attempt. | Clock 0:02 to 0:06 on the successful run. |
| Android 16 | Get to Play-ready in 20.7 s. Clock 0.489 to 3.002 s and frames 13 to 76. Audio bytes decoded. | Clock 0.482 to 2.986 s, decoded bytes 8,651 to 35,666. Video paused and at most one unmuted element ran. |

An independent reviewer examined the cropped pitch on both iPhone runtimes and the Android measurements. Android recorded zero calls to play before the selection. The Safari observations cover visual movement and playback clocks. Device speakers, a real iPhone and cellular routes were unassessed. Xcode's downloader reported the attempted iOS 18 runtimes and 17.5 unavailable.

## Two authorised publishers on the public site

Both Mac publisher contexts captured separate tabs. Android observed the owner's clip announcement and another member's source-bound video announcement. The receiver prepared and played the second member's video. The test staged a draft and paused the media element at 1.37 s. After the owner left, that position and draft were preserved. A new descriptor with the same remaining member and source key, a new clip ID, and issue time after departure arrived approximately 11 s after departure.

The acceptance target was a playable video within 100 s of choosing Get on the new post. **That first target failed.** The card subsequently said it was waiting for a peer to offer the video and still offered audio. A later video from the remaining sharer became ready after a single Get in 48.2 s. After Play, frames advanced from 21 to 84 and decoded bytes from 13,344 to 40,516. The recorded successful transfer was for a different clip. The phone-side probe logged the trusted action type, without binding the touch event itself to a recorded DOM clip ID. The draft and initial pause were established programmatically.

A separate fresh Chromium context on the Mac used the original viewer invitation after the owner left. It was admitted with the viewer role in 0.85 s, saw the second sharer's note in 4.87 s, and obtained a visible, enabled Play control in 40.77 s from navigation. After explicit Play, it advanced 38 frames in 1.50 s. Two earlier harness attempts assumed that an announced video already had video formatting or treated a hidden Play control as ready. The final attempt checked the actual visible control and fixed clip identity. Room shutdown overlapped the end of this trial, after the newcomer had prepared its copy.

All measurements concern generated content on one Mac's network. The test runner managing the two publishers was briefly suspended and then resumed to allow the independent newcomer check. The browser processes continued running. This is a limitation of the public transfer evidence. The single-publisher host's process sampler missed a census during cleanup. Subsequent checks confirmed browser exit and removed its test profile. Private invitations, peer identities and raw diagnostic captures stay outside the repository.

## Local reproduction and recovery change

Two native Chromium runs using three ordinary participant contexts reproduced the missing first video. The remaining publisher had a valid disk copy. The receiver had admitted the post, saw a fresh holder advertisement, and timed out on Get. The second run identified the underlying exception as a peer fetch timeout. The public Android snapshot was less detailed and cannot establish that its initial timeout had the identical cause.

The previous handover code compared the identity of a peer's whole inventory map. A fresh direct offer for the same clip updated an entry in that existing map. It could therefore be ignored when the remaining sharer was the only possible supplier. A manifest timeout before any payload also ended the download without waiting for a new offer.

The change records fresh direct offers per peer and per clip. A typed peer timeout permits one bounded retry on a renewed direct offer, including at the manifest stage. The existing room, object, expiry, cancellation and verification checks still apply. A tracker refresh for the same holder does not by itself make that peer eligible again. The wait is bounded by the lesser of the clip lifetime and the existing 15-second handover window. Offers arriving since the fetch attempt began can qualify. Transport ranking still influences the supplier ultimately chosen.

The focused regression simulates a manifest timeout, refreshes the same peer's tracker claim, then supplies its direct offer. The direct offer permits a successful fetch. A continually failing supplier is retried only once. The native survivor case uses two independent signatures and a fresh clip issued by the same remaining member after owner exit. A successful candidate run observed explicit Get on a nonlocal video, the paused position preserved, decoded frames advancing and the expected generated tone in its verified audio track. Audible speaker output remains unassessed.

The final refactored survivor case also passed with automatic video preparation switched off. Its chosen post was not already local. It required Get, showed the old position still paused at 0.58 s, and advanced from 16 to 26 video frames after Play. The marked publisher departure occurred before the surviving member issued the selected new clip. This confirms the tested behavior on the changed client. The successful browser receipts do not independently count retry invocations.
