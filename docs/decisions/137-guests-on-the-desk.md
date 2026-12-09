# ADR-137: Guests on the host's desk: a guest's camera, tab or file reaches the host alone, and the host puts it on air

8 December 2026. Status: built as a second patch on top of [ADR-136](136-the-hosts-desk.md), on `origin/main` at `4de4461`. Unit checks run. Host and guests have run in a real Chromium on one machine, with pretend cameras, and a real picture crossed a real peer link from guest to host; that browser cannot encode H.264 or AAC, so no viewer received anything. Not applied, not deployed.

## The decisions, in the owner's words (8 December 2026)

- "A viewer in the room on the mobile can request to share their camera and the host can talk for a while to camera and then select that mobile to stream to the room and then switch back to host's camera."
- "The guest makes a request once and it stays open as a request until guest undoes request."
- "By making a request to host to stream your camera you are giving permission to transcribe and include in object stream."
- "Anything that appears on the stream, so that is camera or file from anyone in the room, is eligible for clipping."
- A guest's camera may supply a listed room's card photo under the room's existing setting.
- "Theoretically there should not be a limit to pending requests to stream cameras, tabs or files. I would suggest 8 as a workable number."
- "A phone on mobile data can be the source."
- "Automatic Talk mute for whoever is on air is very acceptable." "Someone whose tab or file is on air should not be muted in Talk as it does not feed back."

## The choice that shapes everything: the guest sends to the host, and the host shares it

Two ways were open.

| | The guest's device publishes to the room | The guest sends to the host, who shares it (chosen) |
|---|---|---|
| What viewers must change | Follow a new signed statement of whose stream is the room's; verify a second signing key | Nothing |
| Clips, key moments, writing, card photo, transcription | Each would move to, or be duplicated on, the guest's device | Unchanged: the host's device makes them from what it is sharing |
| Whose allowance and grant pay for transcription | The host's, used from a device the host does not control | The host's, on the host's device |
| The guest's upload | The first copy of the room's stream, plus requests from viewers | One picture and its sound, to one device |
| The host looking before going on air | A second, separate link | The same link |
| A guest on mobile data | Carries the room | Carries one stream |
| Cost | A new protocol across every viewer | The picture is encoded twice, and the host must stay |

The earlier design note assumed the first and listed "an owner-signed statement of which source is on air". That is not needed. It also said a viewer could already ask to share through `publisher-control.ts`; that path belongs to the older room and is not connected to the present one, so nothing was reused from it.

The host must be present for a guest to be on air. That is already true of the room's stream.

## What a guest does

1. In the room, **Offer to share** opens a short form: what to offer (a camera, a tab, a video file; only what this browser can share), what asking means, and **Ask the host**.
2. The browser asks for the camera, tab or file then, on that press. It stays open while the request is. Nothing is sent to anyone yet.
3. The card says **Waiting for the host**, then **Your camera is on the desk**, then **The host is looking at your camera** while the host has it open, then, in red, **You are on air**.
4. **Undo my request** ends it at any point, including on air, and lets the camera, tab or file go. **Flip camera** on a phone swaps back and front without asking again.

The words shown before asking: "The host decides when it goes on air, and can put it on air until you undo your request. By asking, you agree that what goes on air can be transcribed and can appear in the room's posts."

## What the host does

- A guest who asks is a tile on the desk, first in the row, saying **Asking**. The bar shows even when the host is sharing nothing; then it says "Nothing on air" and is not red.
- Opening the tile shows who is asking and for what, with **Accept** and **Not now**. There is no picture until the host accepts.
- After accepting, the panel is **Next**: the guest's picture, live, to the host alone, with **Put on air** and **Take off the desk**. A guest's camera is heard there as it happens, so host and guest can talk before going on air.
- **Put on air** shares the guest's picture and sound to the room through the one switch of ADR-135. **Take off air** stops sharing and leaves the request open. Pressing any of the host's own tiles while a guest is on air switches to it and takes the guest off air.
- One guest is looked at at a time; one source is on air at a time. A guest neither looked at nor on air sends nothing.

## How it travels

`src/desk-room.ts`, both sides. Messages of type `semk2-desk/1` go over the room's chat channel, as Talk's do: `ask`, `undo` from the guest; `accept`, `drop` (not now, taken off, or full), `cue` (send or pause), `air` (on or off) from the host; and the two halves of one connection description. Every message names its sender's session, and the receiver's once known. A guest acts only on words from the host it asked, about the request it has open.

The picture and sound go over one `RTCPeerConnection` from guest to host, opened by the guest once accepted. Its tracks are disabled until the host cues them, so an accepted guest who is not being looked at sends nothing of substance. The guest asks the browser to keep the picture's size and lower its frame rate when the link is short, because the host's encoder is given one size.

On the host, a guest's stream is a fourth kind of source, `guest`, beside `display`, `camera` and `file`. The capture path is handed clones of the received tracks, so stopping a share does not close the guest's link and the same guest can go on air again.

A link that fails is tried again by the guest, three times. Meanwhile the host is told a source on air has gone, sharing stops, and the request stays on the desk.

## Sound and Talk

- A guest whose **camera** is on air is muted in Talk for as long as they are, and unmuted after if this muted them. Their device's own room sound stays off, as it does for a host sharing a camera.
- A guest whose **tab or file** is on air is not muted.
- The host hears a guest's camera live in the Next panel, except while that guest is already heard in Talk, and the guest hears the host in Talk. The host's voice is **not** yet mixed into what the room hears; that is the later sound step.

## Transcription, clips and the card photo

Whatever is on air is the host's capture, so clips, key moments, the feed's writing and the card photo come from it with no further change. Transcription follows the same path as for a tab or a file, including a guest's camera: the device's recogniser, and OpenAI where the host has it on, under the host's grant and the room's allowance. The hosted recogniser now accepts a guest's source while the host has it on air (`hostedSoundSource`), and `AGENTS.md` says so. The host's own camera is still not transcribed (7 December decision, unchanged). A guest's source that is not on air is never read.

The guest browser identifies a display capture as a browser tab before it offers it. Hosted transcription requires that identification for guest display captures. Screen, window and unidentified display audio stay out of OpenAI. The privacy disclosure and both transcription notes describe the eligible sources.

## Limits and what is not done

- **Eight requests.** `DESK_MAX_REQUESTS` in `desk-room.ts`, with a `maxRequests` hook. It is not yet a value in `streaming-config.json`.
- **Names.** A guest's tile uses their nickname once they have posted in chat, as Talk does; before that it says "A guest".
- **The host closing the Next panel** while a guest's camera is on air stops the host hearing them live. The room is unaffected.
- **No pictures on tiles.** A picture is seen by opening a tile.
- **No gapless cut.** A change of source shows the same gap as ADR-135.
- **The host's voice is not mixed in.**
- **A guest's file** plays in the guest's own player; pausing it pauses what the host receives.

## Checks

- `checks/desk-room.test.mjs` (11 tests): ask, accept, look, on air and off, again without asking; undo; not now and taken off; a full desk; one looked at and one on air; a camera that cannot start, a cancelled picker, a source that stops; either side leaving; a failed link retried; a flip; words from the wrong person or an earlier visit; a reconnection.
- `checks/host-desk.test.mjs`: guests' tiles and their order. `checks/room-shell-view.test.mjs`: the bar with guests waiting.
- `checks/camera-capture.test.mjs`, `checks/file-capture.test.mjs`: the lines guarding the transcription rule, updated to the rule as it now stands.
- `checks/desk-guest-browser.mjs` (`npm run test:desk`): three real pages. A phone-sized guest asks; the host accepts and a moving picture arrives; on air and off; on air again; the host's own camera and back; Talk muted and restored; a second guest declined; undo while on air; a guest leaving.
