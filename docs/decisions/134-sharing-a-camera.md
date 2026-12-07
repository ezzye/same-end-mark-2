# ADR-134: A host shares a camera, on a phone or a computer

7 December 2026. Status: built as a patch on `origin/main` at `8edb9ef6`. Unit checks run. No browser, phone or camera has run it yet.

## The decision, in the owner's words

"As a first step, I want phones and laptop hosts, all hosts with sufficient processing power and bandwidth, to be able to share footage from any camera."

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

`src/camera-capture.ts` holds the capability test, the request, the camera menu and the wording. `src/app.ts` chooses between the two sources at the two existing entry points; `src/room-shell-view.ts` shows what the browser can share.

## What this does not do

- **Automatic highlights and writing from speech.** With no transcript, a camera room has no commentary to write from and no spoken cues. Clips the host marks, sound-level cues, chat, Talk and the live stream work. Whether a camera's sound may ever be transcribed is a separate owner decision; it is other people's conversation, not a broadcast.
- **Changing camera while sharing.** Stop, pick, share again.
- **The keeper apps.** The Android keeper refuses every permission request and the desktop keeper has its own permission list. Neither is changed, so camera sharing is for the browser. In a shell that refuses, the person is told the camera is blocked.
- **A listed room's public card.** A host who has opted in to "Show a recent feed photo on my listed room's public card" publishes a small picture from whatever is shared, which may now be a camera's view of people. The option and its default are unchanged.
- **An iPhone.** Safari passes the capability test on recent versions, but hosting from Safari has never been qualified for any source. Treat an iPhone host as untried until a device run says otherwise.

## Checked

- `checks/camera-capture.test.mjs`: the capability test with and without an encoder or camera access; the menu value read back as a camera, a facing or the default; the exact request; the retry without a microphone; a refused, missing, busy and dead camera, with nothing left running; the menu for a phone and a computer, with unnamed, duplicate and overlong entries; the wording; and, read from source, the `Permissions-Policy` on both servers, both transcription routes stopping for a camera, screen reading off, and the host's picture sound held off.
- `checks/room-shell-view.test.mjs`: a phone is offered the camera and not a tab; a computer is offered both; both wait for earlier capture cleanup; the bar, the ended notice and the retry button are worded for the source.
- `checks/source-note-input.test.mjs` and `checks/screen-reading.test.mjs` were updated where they read the changed lines of `src/app.ts`: a tab and a camera start a room through one checked function, and screen reading is skipped for a camera.
- The whole unit suite (589 files) on a 4 GB Linux machine: 583 pass. The other six fail identically on unchanged `8edb9ef6` there: two run out of memory, two time out, and two need the pinned speech model that machine does not have. `tsc --noEmit` and `npm run build` pass.

## Not checked

- **No browser has run this.** `checks/camera-share-browser.mjs` (`npm run test:camera`) drives a phone-sized Chrome with screen capture removed, and a desktop Chrome, with Chrome's pretend camera: what is offered, the request made, the room reporting a shared camera, stop releasing the camera, a camera picked by name, and no transcription request. It was written against the source and has not been executed; the machine it was written on had no Chrome. Its first run may need the fixture corrected.
- No viewer has received a camera's picture. Delivery is the unchanged stream path, but that is an argument, not a measurement.
- No phone, no real camera, no real microphone, no relay route, no upright picture, no encoder on a phone under heat.

## Before release

Run on the Mac: `npm run verify`, `npm run test:camera`, and the stream peer checks. Then on the Pixel over USB, hosting, with the Mac and one other device viewing: back camera, front camera, upright and sideways, on Wi-Fi and on mobile data, direct and through a forced relay, for ten minutes each. Record frames encoded and dropped, the rung viewers settle on, rebuffers, the phone's temperature warning if any, and whether the host's page going to the background and returning recovers the picture. Release only if a tab-sharing room is unchanged against the current release.
