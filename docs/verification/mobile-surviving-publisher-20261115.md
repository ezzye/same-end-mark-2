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

## Verified public frontend release

Source PR #274 merged as `cb913f3`. The public hosting revision `78a16b9` served `/app-4cb14bb8b1921af9.js`. All 29 public files matched the staged manifest by HTTP status, byte count and SHA-256. This was a frontend-only release.

| Fresh receiver on the release | What the viewer observed |
| --- | --- |
| Safari, iPhone 13 simulator, iOS 26.5 | Get video and Play video showed moving players from 0:01 to 0:07. Play audio separately advanced from 0:02 to 0:07. The first simulator command failed before playback and a repeat passed. |
| Safari, iPhone 18 Pro simulator, iOS 27.0 | Get video and Play video showed moving players from 0:01 to 0:06. Play audio separately advanced from 0:02 to 0:06. |
| Chrome 157, Android 16 API 36 emulator | Initially the second sharer’s nonlocal video took 73.3 s from Get to Play. After the room creator left, the first new post from the same second sharer appeared about 4.9 s later. Its nonlocal video took 30.3 s from one Get to one Play, within the 100 s target. |

The Android run retained a programmatically entered draft and the old video's paused position. The receiver made no additional play call before the viewer's explicit selection. After Play, its time advanced from 0.68 to 3.19 s, frames from 20 to 83, and decoded audio bytes from 13,492 to 40,948. An independent pair of samples tied the playing element directly to the selected new post and the trusted Play target. They observed 4 to 66 frames and 3,870 to 33,094 decoded audio bytes on that row. An earlier automation attempt stopped before it could confirm a trusted tap. The event observer was repaired and the incomplete attempt was preserved. The successful public run does not establish whether a transfer retry occurred.

A separate reviewer checked the changed player positions in both iPhone simulator runs and independently matched the Android sample identities. The host and Android checked the public bundle. The fresh Safari simulators joined the public site during the same deployment window. The Mac supplied the network for all simulated receivers. Speaker audibility, older iOS 17/18 runtimes, mobile-data handovers and whole-match endurance remain unverified in this round. Both temporary iPhone simulators and the Android test process were removed or stopped. A process census missed samples in the host-browser cleanup. Follow-up checks confirmed both browser exits and verified removal of their exact owned profiles.

## Abrupt owner-tab closure on mobile data

On the public `app-ff5e00d7803e1a00.js` release, two authorised Mac browser contexts captured separate generated tabs. A physical Pixel 10 Pro XL on Android 17 joined over cellular and saw the additional publisher’s signed post. After deliberate selection the video advanced from frame 8 to 29. The owner tab was then closed without using the room’s Leave action. The Pixel resumed the same complete post from the surviving publisher. Its clock advanced from 1.784 to 2.452 seconds and decoded frames rose from 44 to 61. The cellular default route and Wi-Fi setting were checked at the start and end. USB carried the test controls. Speaker audibility was unassessed.

The same run allowed 150 seconds for a distinct post whose signed capture minute, minus the predeclared one-minute margin, was later than owner closure initiation. No post meeting that predicate was selected in time. Get and Play were never attempted on a fresh post. The recorder retained no list of rejected descriptors, so this result cannot distinguish a publication failure, a transfer failure or rejection by the time predicate. A subsequent physical trial was excluded because its diagnostic recorder exceeded the fresh room’s data scope. No fresh post on cellular is qualified by these observations.

## First playback of the departed owner’s post and fresh survivor footage

The repeatable test uses three isolated participant contexts on one Mac, a local coordinator and two native generated tab captures. On the PR 290 application source, the viewer obtained a verified local copy of the owner’s post without playing it. The test closed the owner’s entire browser context, including its captured tab, waited until the viewer saw the departure and changed the surviving sharer’s captured picture to green. The viewer’s text draft survived. A first trusted tap on the departed owner’s exact card produced advancing video, from frame 6 to 18. The decoded clip showed both of the owner’s earlier source colours.

A different clip, signed by the surviving source in the same grant generation and issued after closure, then reached the same viewer. A tap on that specific card advanced the video from frame 8 to 20. All nine samples of its decoded picture showed the green marker. The played file contained 87 decoded AAC frames in the two-second audio inspection and the generated source’s 660 Hz tone. The marker proves that the selected clip includes footage captured after the owner disappeared. This was a 125-second loopback run. It does not establish mobile-data transfer of the new clip, physical listening, tracker outage recovery or a full match.

The first local attempt stopped when a browser process exited before its memory reading. The next attempt stopped before signed post verification when the native process census could not establish an identity. Neither supplied a departure verdict. The passing repeat used the test browser’s fresh default tab for the viewer, two independent publisher contexts and Chrome for Testing 156.0.8078.4. Input integrity and resource/cleanup checks passed. The earlier failures remain recorded.

To repeat, build `apps/family-pilot`, set `PILOT_BROWSER` to the absolute Chrome executable, `PILOT_VERSION` to its exact version and `PILOT_REPORT` to a new private absolute output file. From that directory run `node checks/two-publisher-abrupt-browser.mjs`. The private report contains local diagnostic identities and should remain outside the repository.
