# ADR-135: The host changes what is shared without leaving the room, and a phone's sharing controls fit its screen

7 December 2026. Status: built as a patch on `origin/main` at `2bf35288`. Unit checks run. The host's side has run in a real Chromium with a phone's screen and a pretend camera; that browser cannot encode H.264 or AAC, so no viewer received anything. Not applied, not deployed.

## The decision, in the owner's words

"Mobile needs to be able to switch between front and rear camera and SE mk2 needs to be able to switch source while staying in the same room. I am still testing and this is causing me some difficulty." And: "You may need to take a close look at look and feel as mobile screen is getting congested."

## Why

[ADR-134](134-sharing-a-camera.md) gave a host three sources: a tab, a camera and a video file. Changing between them meant Stop sharing, then a second button; changing camera meant Stop, the Camera menu, then Share a camera. The room stayed open throughout, but it took three or four presses, and on a phone Home had grown to three stacked start buttons and the room to two rows of sharing controls.

## Decision

### Changing source

While something is shared, the sharing bar has **Change**. It opens the same source menu and button the room shows when nothing is shared. Pick a source and press the button, and the room switches to it. The room, its people, chat, Talk and posts are untouched.

The capture path fixes its tracks when sharing starts ([ADR-134](134-sharing-a-camera.md)), so a change is an orderly stop and start in one press. The order differs by source so that a change of mind costs nothing:

| Changing to | Order | If the picker is cancelled |
|---|---|---|
| A tab or screen | The browser's picker first, then the current share stops, then the new one starts | The current share carries on |
| A video file | The file picker first; the file is opened and held on its first frame; the current share stops; the file plays | The current share carries on, including a file already playing |
| A camera, from a tab or a file | The camera opens first, then the current share stops | The current share carries on |
| A camera, from a camera | The current camera is let go first, then the next opens, because a phone cannot open two cameras at once | Not applicable; if the next camera fails, the room stays open with nothing shared and says so |

Viewers see the picture stop and start again, as they do today when a host stops and shares again. Nothing is done to hide that gap.

### Flip camera

While a camera is shared, the bar has **Flip camera** wherever there is another camera to go to. On a phone it swaps back and front. On a computer it goes round the cameras the browser has named. It is the camera-to-camera change above in one press. The Camera menu behind Change still picks any camera by name.

### One menu and one button

| | Before | After |
|---|---|---|
| Home | Start with a tab, Start with a camera, Start with a video file, Start a room | A source menu, one start button that names the source, Start a room |
| Room, nothing shared | Share screen and sound, Share a camera, Share a video file, a Camera row | A source menu, a camera menu while Camera is picked, one **Share** button |
| Room, sharing | Stop sharing | Flip camera (camera only), Change, Stop sharing |

The menu lists only what the browser can share, and is hidden when there is one source, in which case the button names it ("Share a camera"). The default is a tab where a tab can be shared, otherwise the camera. A phone's Home hint is one line.

### A phone's screen

At 600 pixels wide or less:

- The sharing bar puts its label on one line and its buttons on the next, so three buttons fit one row.
- The count of peer connections is not shown beside the room's people; **Check connections** sits on that line instead and still opens the full dashboard.
- Margins around the room's visibility line, the sharing controls and the file player are tightened, and the file player is at most 38% of the screen's height.

Measured on a 412-pixel-wide phone screen in a room with nothing shared: Home's start controls went from three stacked buttons to one row and a button; the room's sharing controls from two rows to one row 52 pixels tall; the room's heading from 247 pixels to 205; and chat starts 457 pixels down the page where it started about 545. The sharing bar is one row of three buttons.

This does not redesign the room's heading. The title, people, visibility line and three room buttons still take about a quarter of a phone's first screen before any content. That is the larger part of the congestion and is a change of its own.

### Other corrections

- A video file with no sound said "stop and share a tab with audio". It now says "This video has no sound"; a camera with no microphone says so too.

`src/app.ts` holds `switchSource`, `flipCamera` and the two menus; `src/camera-capture.ts` the button's words and the next camera; `src/file-capture.ts` keeps a playing file until another is picked; `src/room-shell-view.ts` moves the controls between the room and the bar.

## Checked

- `checks/source-switch.test.mjs`: the button's words for every pairing; the next camera on a phone and a computer; a playing file surviving a cancelled picker and a non-video, and being let go only once another video is picked, with the old share stopped while the new file is held on its first frame; stopping while a picker is open; and, read from source, the three switching orders, that a switch never leaves or creates a room, and that the separate buttons are gone.
- `checks/room-shell-view.test.mjs`: the menu and button for a phone, a single source and no source; the controls moving into the bar and back; Change closed by default and staying open across redraws; everything disabled while a switch is under way; Flip only for a camera with another camera to go to.
- The whole unit suite (592 files) on a 4 GB Linux machine: 586 pass. The other six fail identically on unchanged `2bf35288` there, as recorded in ADR-134. `checks/clip-app-lifecycle.test.mjs` is one of the two that run out of memory there, so its room fixture has not exercised this change.
- `checks/camera-share-browser.mjs`, updated for the new controls and extended with a flip and three changes of source, **passed in a real Chromium 145** with a 393-pixel phone screen, screen capture removed and Chrome's pretend camera: back camera from Home, stop, a camera by name, flip, camera to file, a cancelled picker leaving the file playing, file to camera, the same room address throughout, a desktop choosing a camera from the menu, a file from Home, and no transcription request.
- The same flow by hand in that Chromium with a Pixel 7's screen, and with an iPhone 14's screen with both screen capture and video-element streams removed (what Safari lacks): only a camera offered, no source menu, flip from back to front, no page errors. Screenshots are beside the patch.

## Not checked

- **That Chromium cannot encode H.264 or AAC**, so nothing was encoded and no viewer received a picture. Everything above is the host's page: controls, requests to the camera, the file player and the order of stopping and starting. What a viewer sees across a change, and how long the gap is, is unmeasured.
- A phone-sized Chromium is not a phone. It has one pretend camera that answers to both back and front, so opening the second camera after closing the first was exercised but two real camera modules were not. A real phone's refusal to open two cameras at once is the reason for the order above and has not been seen.
- No iPhone and no Safari. Removing two abilities from Chromium shows what the page offers, not how Safari behaves.
- A change to a tab from a real picker.
- `checks/guest-media-browser.mjs` was updated for the new controls and not run; it needs Chrome's encoders.

## Before release

On the Mac: `npm run verify`, `npm run test:camera` with a short MP4, `checks/guest-media-browser.mjs`, and the stream peer checks, each against `origin/main`. Then a guest watching while the host makes each change in the table, recording the seconds without a picture and whether sound and picture return together. Then the Android emulator (its virtual scene gives a real back and a real front camera) and the Pixel over USB: flip ten times in a row, change camera to file to camera, and take a call or switch app during a share. For an iPhone, the existing Device Farm scripts: Home offers a camera only, sharing starts, flip works. Release only if a tab-sharing room is unchanged against the current release.
