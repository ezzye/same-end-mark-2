# Keeping a room available on your own device

## Keep the room here

1. Start a normal room in [Same End](https://www.sameend.com/). Select **Keep room** next to the room name or in **Room settings**.
2. Switch on **Keep on this device**. Watch the number saved. **Online** means the device has checked its copy and heard back from the room service. An empty room says **No posts yet**.
3. If you leave, open **Resume** on Home in the same browser profile. To remove that shortcut and stop keeping the whole room, switch it off. Room management and deletion are under **Manage your rooms** while a room you own is pinned. After you stop keeping it, the original stays in **Your rooms**. Previously saved files can remain.

A normal room already belongs to the browser profile that created it. Keep that profile and its site data. Losing it can mean losing your ability to edit or delete the room. You never need to create a second room.

## Close the host browser

1. Start on the original device. Choose **Keep room → Pair another device**.
2. Scan the QR code with a device you control, or choose **Copy pairing link** and open that link privately on the other device. The code is for one browser and expires after ten minutes. A new code replaces an unused one.
3. On the second device press **Keep on this device**. Leave its tab open, visible and connected. If available, **Keep screen on** helps while the page is visible. Check power settings and plug in the device.
4. Wait for **Online** and the saved count **beside the paired device on the owner’s screen**. If you add something, wait for the new count. To test the handover, create a fresh visitor link, close the host browser and open the link in a separate browser profile. Read a post and play a video.
5. Send a fresh **Share room** link privately to each visitor. The owner can now close their browser. Granting a new follow request still needs an owner. Live capture stops with its source.

A QR or pairing link gives its first recipient ongoing access to the room's saved content. Use the device code on both screens to check you paired the right one. Use **Remove** on the owner’s device, or **Unpair** on the paired device's Home page, to end that access. Saved files can remain. Turning off **Keep on this device** on a paired browser also offers to unpair it. If a device cannot reach Same End and you forget it locally, remove it on the owner’s screen too.

| If you see | What to check |
| --- | --- |
| Saving | Leave the source connected while posts and all their files copy. Check **Storage on this device** and allow space. A post previously removed here stays excluded. |
| Checking connection | The device is checking in, often after sleep. Leave it awake while it reconnects. |
| Online | The copy and room connection have checked out. You can try a fresh visitor link. |
| Ready | A visitor recently answered on the same page over an open peer connection. When the last visitor leaves, the keeper goes back to Online. |
| Offline | Reconnect to the internet. A sleeping browser cannot answer a visitor. |
| Sharing paused | Check sharing and storage choices before you resume. |
| Check saved files | Reconnect the original device and check storage. A damaged or incomplete copy cannot count as Ready. |
| Another person cannot join | Check the visitor's own invitation, available places and network connection. Each connected device takes a place. |

A listing or saved link can still point at an empty room when all devices are offline. Keep at least one authorised device with the files awake and connected. The owner’s storage limit, per-post Keep and Remove controls, and individual privacy choices still apply. A room-level copy follows the current signed page. It cannot bring a removed post back.

## An optional computer without a visible window

On an always-on computer with Chrome, a local checkout and the [pinned Node version](../apps/family-pilot/.node-version), run these commands once from the repository root.

```sh
cd apps/family-pilot
npm ci
npm run keep:device
```

At the hidden prompt, paste a **pairing link** that you just created. Do not put the link in a command, an environment variable, a log or a public document. Check for Online and the saved count on the owner’s device. This runs the live web app in a dedicated headless Chrome profile under `~/.sameend-paired-device`. Keep that private folder on the machine. One room per profile. You can close your everyday browser on the same machine. The computer and this command still need to run.

Use **Ctrl+C** to stop serving. From `apps/family-pilot`, run `npm run keep:device` again to resume. Use **Remove** in the owner's room to revoke it. If you already have a compatible Playwright Chromium installed, `npm run keep:device -- --chromium` selects that browser. The release checks use Chrome. There is no auto-start or hosted copy.

## Use the Mac app with the window closed

On Apple silicon, follow the [Room Keeper setup and update guide](../apps/room-keeper/README.md). In the app, use **Room → Your lasting pages** to paste the one-use pairing link. Choose **Keep this room in this app**, then **Keep on this device**. Wait for the saved count on the original device before closing its browser. The app can run from the menu bar with its window closed. The Mac must stay awake and online.

When updating from 0.1.2 to 0.1.3, replace only the app and keep the same profile. On reopening, check the saved count and try a fresh visitor invitation. [See the release checks](../apps/room-keeper/RELEASE-0.1.3.md).

## What lives on each device

| What lasts | Where it lives |
| --- | --- |
| Ownership | The creating profile stores a private signing key and the signed page. Losing that profile can mean losing ownership. |
| Posts and media | Participating devices hold verified copies. Readers can have partial copies. Storage choices, space and deletion affect what is available. |
| Room coordinates | The coordinator stores the room ID, public key, latest revision and hash, along with separate admission, listing and connection records. This record cannot reconstruct the posts. |
| Availability | At least one awake, connected, authorised participant must hold and be able to send what the visitor asks for. The visitor still needs admission. |

The optional [desktop keeper](../apps/room-keeper/) keeps its own window and profile running in the background and can reopen after login. It uses a private local database. The [Android keeper](../apps/android-keeper/) uses a WebView and foreground service. A separate profile does not inherit the original owner's signing key. Attaching by invitation makes an authorised copy. Visitors use the ordinary website.

## Two different trust checks

The Mac download offered here is an ad hoc signed Apple silicon build. It lacks an Apple Developer ID signature and notarisation. That can produce an operating system warning about the application. See [Apple's guidance](https://support.apple.com/en-gb/102445) and [the exact installer declarations](../apps/family-pilot/src/keeper-release.ts). The Android download is signed with the project's own key and installed outside Play. The current web build offers no Windows installer.

An **Untrusted page** failure inside the app is a different check. [The receiver](../apps/family-pilot/src/kept-page-replica.ts) rejects a page if its room, signed manifest or current revision cannot be verified. Preserve the original profile and investigate a failure. Never turn off verification to make a copy available.

## Could a small JSON file work?

Yes, as a reference. A device can read a file containing a version, a public key and a signed page proof with the room ID, revision, previous hash, manifest hash and signature. The device would verify the signature, compare the ID derived from the key and check the latest revision. A valid old proof alone cannot establish the current room state. Keep even a private room's reference private.

The reference grants no access. Pair a new device separately, give it its own revocable permission to hold a copy and keep credentials on that device. Exclude private keys, invitations, admission tokens, file paths, scripts and arbitrary URLs from the file. A reader should parse a fixed data format, never execute a file. If the last complete device has already disappeared, a reference cannot recover missing bytes.

### A local experiment

After building the family pilot, run `node checks/edge-profile-browser.mjs` in `apps/family-pilot`. The [test](../apps/family-pilot/checks/edge-profile-browser.mjs) uses [headless Chrome](https://developer.chrome.com/docs/chromium/headless), separate [persistent profiles](https://playwright.dev/docs/api/class-browsertype#browser-type-launch-persistent-context), a loopback coordinator and generated text. It deletes its temporary profiles and reference on exit.

1. Start a normal private room. Save one post and write its signed proof and public key as JSON. Verify it and reject a changed revision. Check that the owner's key is non-exportable.
2. Admit a second browser with its own invitation. Close the owner process. A fresh invited reader obtains the post from the second browser.
3. Close both remaining browsers. Restart only the second browser with its own profile and original invitation. Another new reader receives the post while the owner is still offline.
4. Stop the peers. Read the reference, verify the current head, select the room in the original owner's profile and serve another reader after restart.

This earlier experiment passed locally on 18 December 2026. The test harness reads the file and operates the ordinary UI. It did not test video completeness, overnight uptime, power loss, unrelated networks or a physical phone. The released pairing flow uses the signed reference already exchanged between browsers. It has no arbitrary JSON import.

See [the connection checks](decisions/154-keeper-recovery.md), [the device design](decisions/152-keeping-and-pairing.md) and [the verification record](verification/room-devices-20261218.md).
