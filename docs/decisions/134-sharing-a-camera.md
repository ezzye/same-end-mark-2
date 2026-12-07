# ADR-134: A host shares a camera or a video file, on a phone or a computer

7 December 2026. Status: built as three patches on `origin/main` at `8edb9ef6` (the camera, the video file, then the file's sound to OpenAI). Unit checks run. No browser, phone or camera has run either yet.

## The decision, in the owner's words

"As a first step, I want phones and laptop hosts, all hosts with sufficient processing power and bandwidth, to be able to share footage from any camera."

Later the same morning, having read the first patch: "I think transcription should be off for camera. Bandwidth and processing are not measured before sharing. I am ok with the camera can only be changed between shares. I am ok with keeper apps are unchanged." And: "Both mobile and laptop should be able to load an mp4 and play it to people in the room, which then as normal picks clips and key moments as if it is a live stream. So this allows a mobile to share in two new ways, from camera or from file. The laptop should also be able to do this. This could also help me with testing. Instead of waiting for live events I can share saved mp4 files from mobile or laptop."

Asked whether a file's sound should go to OpenAI: "The file's sound, as it is a stand-in for live streaming, definitely should go to OpenAI and the rules should be changed to accommodate that."

## Why

Until now a room's picture could only come from a shared tab or screen. Phone browsers cannot capture a screen at all (Chrome on Android, Firefox for Android and Safari on iPhone all lack `getDisplayMedia`), so a phone could host a room, chat and Talk ([ADR-130](130-the-moments-and-a-call.md)) but never supply the picture. Every phone and laptop browser can open a camera. A camera is therefore the one live source a host can share from any device.

## Decision

A host may share one of the device's cameras, with the microphone's sound, in place of a tab. The stream is handed to the same capture path as a shared tab: the same encoder, live stream, clips, signing and peer delivery. Nothing about how viewers receive, verify or play media changes.

| | |
|---|---|
| Who may share | Any browser that can open a camera (`getUserMedia`) and encode its picture (`VideoEncoder`). The page tests for those two things and nothing else: no list of devices, browsers or operating systems. A browser that passes but whose encoder then refuses the room's picture settings fails at start with the existing encoder message. |
| Bandwidth and processing | Not measured before sharing. The existing picture presets, the 360p rung, the delay ladder and the origin shield govern a camera exactly as they govern a tab. A device or uplink that cannot keep up shows it the same way a weak tab sharer does. |
| Starting | Home has **Start with a camera** beside **Start with a tab**. In a room the host has **Share a camera** beside **Share screen and sound**. A browser that cannot capture a screen is offered the camera only; one that cannot share a camera is offered the tab only. |
| Which camera | A **Camera** menu in the room. A phone offers **Back camera** and **Front camera**; a computer offers **Default camera**. Once the person has allowed a camera the browser names every camera it has (built-in, USB, capture card, virtual) and each is listed. Home starts with the back camera on a phone and the default camera on a computer. The menu applies the next time sharing starts: to change camera, stop and share again. |
| What is asked for | One request for picture and sound. Picture: ideally 1280 by 720, 15 frames a second (as a shared tab in this path), 30 at most. Sound: echo cancellation and automatic gain on, noise suppression off, because at a ground the crowd is the sound. A device with no microphone shares the picture alone. |
| Shape of the picture | The encoder fits the camera's frame inside the room's frame. A phone held upright sends an upright picture with bars at the sides. |
| Transcription | **Off for a camera.** Neither OpenAI nor the device's own recogniser is given a camera's sound, so nothing people say near the microphone becomes text, reaches the writing service or is posted. The hosted recogniser already accepted a confirmed browser tab only; the page now also stops both routes itself while a camera is shared. |
| Screen reading | Off for a camera. There is no scoreboard to read. |
| The host's own speakers | The device sharing a camera keeps the room's picture sound off, so the microphone cannot pick up its own delayed sound. Talk is unaffected. |
| Wording | The sharing bar, the ended notice and the status lines say "camera" for a camera and are unchanged for a tab. |
| Permissions | `Permissions-Policy` on the local server and the AWS control now reads `camera=(self), microphone=(self), display-capture=(self)`. The camera was refused outright. Nothing asks for the camera until the person presses a camera button. |

`src/camera-capture.ts` holds the capability test, the request, the camera menu and the wording. `src/app.ts` chooses among the three sources at the two existing entry points; `src/room-shell-view.ts` shows what the browser can share.

## A video file

A host may also pick a video file from the device and play it to the room. It is a third source into the same capture path, beside a tab and a camera.

| | |
|---|---|
| How | The file plays in a small player on the host's page, under the sharing controls. The browser captures the player’s original video track. If the file contains sound, Web Audio converts it to 48 kHz before encoding. The player waits for a new room to open before starting the file. What the host sees and hears there is what the room gets, a few seconds later. |
| Who may share | Any browser that can take a stream from a playing video element and has `VideoEncoder`. Chrome and Edge on a computer and Chrome on Android pass. Safari does not offer a stream from a video element, so an iPhone and Safari on a Mac are not offered a file. |
| The file | Stays on the device. It is read from disk as it plays, through a local address the page makes for it, and is never uploaded or copied. Any size. Any video the browser itself can play; an MP4 with H.264 and AAC is the safe choice. A file the browser cannot open is refused with a plain message before a room is made. |
| Starting | Home has **Start with a video file**. A room has **Share a video file**. The browser's file picker opens; on a phone that is the gallery and files. Cancelling the picker starts nothing. |
| Controls | The player has the browser's own controls. Pausing holds the room on the last picture; seeking jumps the room too. **Stop sharing** stops the file. |
| The end | When the file reaches its end, sharing ends as it does when a shared tab is closed: the room stays open, the notice reads "The video finished", and **Choose a video file** plays another. The picture is ended before the sound, because the room treats lost sound alone as a soundless share. |
| Treated as a programme | Clips, key moments, crowd-sound cues, the score watch and screen reading all run as for a tab. This is the point: a recorded match behaves like a live one, at the pace it plays. |
| Transcription | As for a shared tab, by the owner's decision of 7 December: short pieces of the file's sound go to OpenAI through Same End, with the device's recogniser as the fallback, under the same host choice, grant and room allowance ([ADR-133](133-openai-transcription.md)). The hosted recogniser now accepts a confirmed browser tab or the stream of the file the host is playing, and nothing else: not a camera, a screen or a window. `AGENTS.md` records the changed rule. The second patch alone transcribed a file on the device only; the third makes this change. |
| Sound on the host | The file is heard from its own player. No microphone is involved, so there is no feedback to guard against. |
| Permissions | None. A file asks for no camera, microphone or screen. |

`src/file-capture.ts` holds the capability test, the picker, the player's lifetime and the end of the file.

For testing, this means a saved match can stand in for a live one on the Mac or the Pixel, with the same recogniser a live tab uses. One difference from a live tab remains and matters when reading results: the picture is whatever frame rate and size the file has, fitted into the room's frame. Playing saved matches also spends the OpenAI allowance as live ones do.

## What this does not do

- **Automatic highlights and writing from speech.** With no transcript, a camera room has no commentary to write from and no spoken cues. Camera sharing keeps the room live and leaves sound-level cues available. Whether a camera's sound may ever be transcribed is a separate owner decision; it is other people's conversation, not a broadcast.
- **Changing camera while sharing.** Stop, pick, share again. ([ADR-135](135-changing-the-source.md) adds Flip camera and changing source from the sharing bar.) Confirmed by the owner.
- **Measuring bandwidth or processing before sharing.** Confirmed by the owner.
- **Looping a file, or a playlist.** One file plays once.
- **The keeper apps.** The Android keeper refuses every permission request and the desktop keeper has its own permission list. Neither is changed, so camera sharing is for the browser. In a shell that refuses, the person is told the camera is blocked. Confirmed by the owner.
- **A listed room's public card.** A host who has opted in to "Show a recent feed photo on my listed room's public card" publishes a small picture from whatever is shared, which may now be a camera's view of people. The option and its default are unchanged.
- **An iPhone.** Safari passes the capability test on recent versions, but hosting from Safari has never been qualified for any source. Treat an iPhone host as untried until a device run says otherwise.

## Checks on the original patch

- `checks/camera-capture.test.mjs`: the capability test with and without an encoder or camera access; the menu value read back as a camera, a facing or the default; the exact request; the retry without a microphone; a refused, missing, busy and dead camera, with nothing left running; the menu for a phone and a computer, with unnamed, duplicate and overlong entries; the wording; and, read from source, the `Permissions-Policy` on both servers, both transcription routes stopping for a camera, screen reading off, and the host's picture sound held off.
- `checks/file-capture.test.mjs`: the capability test; what counts as a video; the order of opening, taking the stream and playing; the player kept while a room is being made and let go when sharing is over or a handed-over stream is stopped unshared; the end of the file ending picture then sound, once; a cancelled picker, a non-video, an unplayable file, a file that never opens, one with no picture, a refused play and a stream with no picture, each leaving nothing behind; a second choice superseding the first; that only the stream of the file now playing counts as the file's; and, read from source, that only a camera is kept from the device's recogniser, that the hosted recogniser takes a confirmed tab or the playing file and nothing else, and that a file's picture is still read.
- `checks/room-shell-view.test.mjs`: a phone is offered the camera and not a tab; a computer is offered both; a file is offered only where the page says it can be; all wait for earlier capture cleanup; the bar, the ended notice and the retry button are worded for each source.
- `checks/source-note-input.test.mjs` and `checks/screen-reading.test.mjs` were updated where they read the changed lines of `src/app.ts`: a tab and a camera start a room through one checked function, and screen reading is skipped for a camera.
- The whole unit suite (590 files) on a 4 GB Linux machine: 584 pass. The other six fail identically on unchanged `8edb9ef6` there: two run out of memory, two time out, and two need the pinned speech model that machine does not have. `tsc --noEmit` and `npm run build` pass.

## Coverage gaps when the patch was handed over

- **No browser has run this.** `checks/camera-share-browser.mjs` (`npm run test:camera`) drives a phone-sized Chrome with screen capture removed, and a desktop Chrome, with Chrome's pretend camera: what is offered, the request made, the room reporting a shared camera, stop releasing the camera, a camera picked by name, and no transcription request. It was written against the source and has not been executed; the machine it was written on had no Chrome. Its first run may need the fixture corrected. Given `CAMERA_SHARE_VIDEO`, it also plays a file from a phone-sized Chrome and checks the player, the bar and the release on stop.
- No file has been played. Three things in particular are assumed from how Chrome is documented to behave and need the first real run: that the stream keeps producing frames while the player is not yet on screen (between picking a file on Home and the room opening); that picking a file from a phone's gallery counts as enough of a gesture to start it playing with sound; and how a 50 or 60 frames-a-second file loads the encoder.
- No viewer has received a camera's picture or a file's. Delivery is the unchanged stream path, but that is an argument, not a measurement.
- No phone, no real camera, no real microphone, no relay route, no upright picture, no encoder on a phone under heat.

## Original proposed qualification

Run on the Mac: `npm run verify`, `npm run test:camera`, and the stream peer checks. Then on the Pixel over USB, hosting, with the Mac and one other device viewing: a saved match played from a file, then back camera, front camera, upright and sideways, on Wi-Fi and on mobile data, direct and through a forced relay, for ten minutes each. Record frames encoded and dropped, the rung viewers settle on, rebuffers, the phone's temperature warning if any, and whether the host's page going to the background and returning recovers the picture. Release only if a tab-sharing room is unchanged against the current release.

## Laptop review on 7 December

A Mac Chrome host and a separate browser guest exercised the room controls and live playback with generated media. The first camera run delivered 640 × 360 moving video and decoded sound. The first file run played locally but failed to encode its 16 kHz mono sound for the guest. A controlled encoder check reproduced the AAC error and produced live fragments after conversion to 48 kHz. Silent files keep their video-only path. Camera audio is excluded from the live and clip-caption recognisers, including queued work when the source changes. The host can choose a different available source after a file ends.

The repaired build delivered both sources to a guest’s live player. In 1.5-second samples the guest rendered 37 frames from the camera and 39 from the MP4, with non-zero decoded audio. The file test exercised host pause, seek, resume, end of file and sharing another file in the same room. The local transcription fixture received two file requests and zero camera requests with the host option enabled. Run `npm run test:camera:peers` with the generated moving MP4 described in the check. In the matched 20-second laptop tab test the production build and the candidate each rendered 501 guest frames with zero measured stalls or dropped frames.

Physical cameras, mobile hosts and carrier routes require separate device evidence.
