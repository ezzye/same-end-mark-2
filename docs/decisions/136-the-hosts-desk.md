# ADR-136: The host's desk, first step: the host's own sources are tiles in the sharing bar

8 December 2026. Status: built as a patch on `origin/main` at `4de4461`. Unit checks run. The host's side has run in a real Chromium with a phone's screen and a laptop's, with pretend cameras and a short video file; that browser cannot encode H.264 or AAC, so no viewer received anything. Not applied, not deployed.

## The decision, in the owner's words

"One key thing to implement look and feel and functionality for is to make the host (the room owner) have a desk (panel) to see what they can stream. So an extension of current set up where can stream tab, file or camera. This needs to extend to what other people in the room want to share be they mobile phone or other laptops. The host decides what's presented in the room."

The whole design, the owner's decisions on it and the order of work are in the project note `host-desk-design-2026-12-08` and summarised under "What comes next". This ADR is the first step only.

## Why

[ADR-135](135-changing-the-source.md) let a host change source without leaving the room, behind **Change**: open it, pick from a menu, pick a camera from a second menu, press a button. The sources a host could put on air were never all visible at once, and nothing on the page said which one the room was being sent beyond the bar's sentence. Sources offered by other people will need somewhere to appear beside the host's own. The row built here is that place.

## Decision

While something is shared, the sharing bar holds **the desk**: one tile for each source this browser can share.

| Tile | Shown when | Pressed when it is not on air | Pressed when it is on air |
|---|---|---|---|
| Tab or screen | The browser can capture a screen | The browser's picker, then that tab goes on air | The picker again, for another tab |
| One for each camera | The browser can open a camera | That camera goes on air | Nothing |
| Video file | The browser can play a file to the room | The file picker, then the file plays to the room | The picker again, for another file |

- The tile for what the room is being sent says **On air** and has a heavier outline. The others say **Ready**. State is in words and outline, not colour alone, and each tile's spoken label says what a press will do.
- A press goes through the one switch of ADR-135, so its order and its promise hold: a cancelled picker changes nothing, and one camera is let go before the next opens.
- While a change is under way every tile is disabled and the bar says "Changing source…".
- **Change** and the menu behind it are not shown while something is shared. **Flip camera** and **Stop sharing** stay where they are.
- When nothing is shared the room is as before: the source menu, the camera menu and one Share button. Nothing about starting a share has changed, and Home is untouched.
- On a phone the tiles are one row that scrolls sideways inside the bar. The bar can no longer grow wider than the page.

### Which cameras have a tile

The tiles are the camera menu's entries (`cameraOptions`): back and front on a phone, the default camera on a computer, then each camera the browser names once one has been allowed. Once any camera is named, the unnamed default has no tile, because it is one of the named ones. At most six camera tiles are drawn.

### Which camera tile is on air

In order: the camera that was asked for by name; else the back or front entry matching the way the opened camera says it faces; else the back or front entry that was asked for; else the named entry for the device the browser says it opened; else the first camera tile. Exactly one tile is on air whenever a camera is shared.

## What this step does not do

- No picture on a tile. A tab, a second camera or a file cannot be looked at before it is chosen without opening it, and a phone cannot open two cameras.
- No **Next**: a press puts the source on air. Next, with a picture only the host sees, arrives with guests' sources, which are already open on their own devices.
- Nothing that travels between devices has changed. Viewers see what they saw for a change of source under ADR-135, including the gap.

## Code

- `src/host-desk.ts`: `deskTiles` (which tiles), `onAirCamera` (which camera is on air), `createHostDeskView` (one button per tile, kept across redraws).
- `src/room-shell-view.ts`: `hostCapture` takes `desk`; with it, Change, its slot and the menu are hidden while sharing and `host-desk` is shown. Without it the view behaves as ADR-135 describes.
- `src/app.ts`: `pressDeskTile` sets the two menus and calls `switchSource`; the camera list drawn into the menu is kept for the tiles.
- `index.html`: `#host-desk` inside `#story-capture-bar`, and its styles.

## Checks

- `checks/host-desk.test.mjs`: the tiles for a laptop and a phone, the camera on air, limits, and the row's buttons across redraws, presses and removals.
- `checks/room-shell-view.test.mjs`: one new test for the bar with the desk. The ADR-135 tests are unchanged and still pass, because the view without `desk` is unchanged.
- `checks/camera-share-browser.mjs`: Change is replaced by tile presses throughout, and a new stage presses the front camera's tile, the tile on air and a named camera's tile. It also checks that five tiles scroll inside the bar on a 393-pixel screen.

## What comes next (owner decisions of 8 December)

1. This step.
2. Guests offer a camera, tab or file; the host accepts; one source on air at a time. A guest asks once and the request stays open until the guest undoes it. Up to eight open requests, as a setting. Anything on the stream can be clipped and may supply a listed room's card photo under the room's existing setting.
3. Stills on tiles and a live Next picture for the host only.
4. Sound: whoever is on air is muted in Talk for the room automatically; host and guest keep a private line; the host's voice is mixed into the guest's sound.
5. A cut with no gap, using the viewers' delay.
