# ADR-125 · Keeping for longer

28 November 2026. Slice 7 of [a small, friendly network](../goals/2026-11-27-small-friendly-network/README.md). It builds on [a page that stays](../goals/2026-11-22-a-page-that-stays/README.md), which gave an owner Keep, Remove, a disk budget and the app for a computer. Owner decisions of the same date: Android keeping is an app downloaded from the site, not from a shop; a reader gets Keep and Remove for their own device; the apps are offered plainly, as they are, with honest words about the unsigned Mac build.

## Decision

- **Keep and Remove are plain buttons at the foot of every post.** The folded "Manage post" has gone. Every post leaves a line of room for them from the start, so adding them never moves the page or covers another button.
- **In your own room** they act as before and change the page for everyone: Keep means the limit never takes the post, Remove signs a new list without it, and Remove session sits one press further away under "⋯".
- **In someone else's room** they change that reader's device only (`src/local-keep.ts`).
  - Keep notes the post in this browser, fetches its words and files while someone who holds them is here, and has it copied later if nobody is. A file kept here is never given up to make room.
  - Remove takes the post's files off this device, hides the post here, and stops it being copied again. The room is unchanged for everyone else. "Show the posts I removed from this device", under Storage on this device, brings them back.
  - The owner's signed list still decides what is in the room. A post the owner removes goes from every device, kept or not, and its note is dropped.
  - These choices are kept per post in the browser's own storage and sent nowhere. Tabs in that browser share those choices. If browser storage is full, Same End reports that it could not save a new choice and leaves existing choices in place. A reader who has turned off temporary copies can still Remove a post. Keep asks before turning temporary copies back on and explains that the browser may then save other room posts and media.
- **The limit.** "Page storage" is now "Storage on this device", shown to owners and readers: what is used against the limit, and the limit itself, 5 GB to begin with. For a reader, something they ask for (Keep, or playing a clip) now makes room for itself by giving up the oldest files nobody kept here: files of posts the owner did not keep first, the owner's kept posts next, words last. A copy made in the background still never pushes anything out; it stops at the limit. Lowering the limit thins a reader's copy in the same order.
- **Keep a room for longer** is one page, opened from People, About and the room start panel. It says what keeps a room (a device that holds it, switched on and connected), what Keep and Remove do, and offers each published app.
- **A phone's browser** can be asked to keep its screen on while in a room (`src/screen-awake.ts`, the Screen Wake Lock API). A phone stops a page soon after the screen goes off, so this is the only way a phone without the app keeps a room: on screen, on a charger.
- **The Android app** (`apps/android-keeper`) is the web app in a window of its own with one addition: while a room is kept it runs a foreground service with a permanent notification, which is what lets Android leave it running with the screen off. It holds a wake lock and a Wi-Fi lock for that time only.
  - The page tells the app two things and nothing else: `keep:` with the room's name, or `stop` (`src/keeper-shell.ts`). The app accepts them only from Same End's own origin, in the main frame.
  - "Stop keeping" on the notification asks the page to leave its room.
  - It keeps a whole copy of the room in the window's own storage, as the computer app does on its disk, so it shows no Keep or Remove post by post.
  - It cannot capture a screen, camera or microphone; every such request is refused. Sharing a tab stays in Chrome on a computer.
  - It is distributed as a file from the same software-only bucket as the computer installers, signed with the owner's own key, and listed in `src/keeper-release.ts` only after a run on a real phone. Inside the app, Home offers only a newer version of itself.
- **An unsigned Mac build** now comes with the steps to open it, for someone who trusts it: check the SHA-256, try to open it, then System Settings, Privacy & Security, Open Anyway. It says why the warning appears.
- **Open source.** `sourceUrl` in `src/keeper-release.ts` is empty. When the repository has been checked for secrets and made public, setting it adds one line to the page saying the code is open and where to read it. Until then the page does not claim it.

## What this does not do

- A reader's Keep is not a promise that a post lasts. It lasts on that device for as long as the owner leaves it on the page and the browser keeps its storage.
- A reader's Remove applies to that device. If another visible post uses the same file, that visible post keeps access to it.
- Background copying does not make room for new posts on a reader's device that is at its limit. The reader raises the limit, removes posts, or keeps the ones that matter.
- The Android app does not start by itself after the phone restarts, has no update of its own beyond the note on Home, and is not in Google Play.
- Nothing here stores anything on the site.

## Checked against misuse

- The app's window loads Same End's origin only. Other https links open in the person's browser, and only after a press; every other scheme is refused. A link handed to the app opens only when it is a Same End link. File and content addresses are off, mixed content is refused, and the app's data is excluded from backups and device transfer because it holds keys.
- The room's name reaches a notification, so it is cut to one line of 80 characters with control and direction-override characters removed, in the page and again in the app.
- A page cannot claim to be the app by its browser name alone: the version is read only when the app's own port is present.
- The Android download is refused by the page unless it is the exact versioned file in the software bucket with a 64-character SHA-256 and the owner's signing.
- A reader's notes hold post ids and room ids for that browser only. Clearing the browser's data clears them.

## Rollout and verification

The site change needs no coordinator deploy. `checks/keep-longer.test.mjs` covers a reader's notes, the order files are given up, the limit, Remove, the app's two messages, the screen kept on, and how the apps are offered. `checks/keep-longer-browser.mjs` runs an owner, a reader and a stand-in for the Android app in real Chrome at phone width. `apps/android-keeper` has its own unit tests for the link and message rules (`gradle testDebugUnitTest`).

Not verified here: the Android app on a real phone or an emulator. It compiles, its rules are unit tested and a debug file builds, but whether a room really stays reachable with the screen off, for how long, and on which makes of phone, is only known from a run on a device. The four steady-layout checks that need the Mac browser helper (`feed-steady`, `steady-reader-room`, `kept-page-renewal`, `kept-page-top-reader`) had their button names updated and were not run.

**Adversarial review requested:** the eviction order and its guard in `src/kept-page-replica-store.ts` (an owner's or a keeper's copy must never be thinned), `Rooms.java` (the message listener and the window's settings), `Policy.java`, and the wording of Keep a room for longer.
