# ADR-097 · Everything on the page reaches a reader

23 November 2026. Owner report: the sharer can play every video and sound on their own page; on a second MacBook some never play, even hours later, and some pictures may be missing. Nothing on the card says which are playable.

## What was wrong

1. **The page held on to a closed peer engine.** A room makes a new peer engine each time it reconnects. The lasting page took the engine once, when it opened, and kept it. When the owner's room reconnected without the page being replaced (`restoreHostConnection`: a dropped socket, an idle host returning, a laptop waking), the page kept offering its list over chat but every file it tried to hand over failed with "engine closed". Readers got no file from that owner again until the owner reloaded. The owner noticed nothing, because their own cards play from the live clip store.
2. **A reader fetched only eight pictures by itself.** Sound, video and later pictures came only when pressed. Combined with (1), pressing did nothing.
3. **The card said nothing.** A sound or video the device held and one it did not looked the same.

## Decision

- The page asks the room for its current engine on every transfer (`src/current-engine.ts`). Nothing that outlives a connection may keep an engine.
- A reader fetches the whole page in the background: posts, then pictures, then sound, then video, newest first. A reader who is not keeping a full copy stops fetching sound and video when its store has less than two file parts free, so held pictures are not pushed out. Pressing a card still fetches that file at once.
- A sound or video card shows its state. Filled button, "Play video" or "Listen": the file is on this device. Outlined, "Get video" or "Get audio": it is not here yet and a connected peer can supply it. Dashed outline: nobody with a copy is here. A picture that has not arrived shows "Picture on its way".

A reader in a tab without storage has a 64 MB store, so a long page will not all fit; the newest fit first and the rest stay "Get".

## Verification

`checks/kept-page-replica.test.mjs`, three new tests: every file reaches a reader without being asked for; a reader short of room keeps its pictures and leaves video; and after the owner's engine is replaced the released wiring supplies nothing while the new wiring supplies the file. The three button states were rendered in headless Chromium.

Not checked: two real browsers over WebRTC; a real reconnection; the Mac browser scripts. `kept-page-native-journey.mjs` looks for a "Play video" button and may need "Get video" where the reader does not hold the file yet. Whether this was the only cause on the owner's two MacBooks is not proven: there are no logs from them.
