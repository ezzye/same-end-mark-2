# Keeping a room available on your own device

## What to do now

Start a room in your usual browser. With persistent pages enabled, Same End already saves the room in that browser profile. Later, choose **Your rooms → Return to room** on the same device and profile. The separate **Create a lasting page** control uses the same owner storage. You do not have to create the room twice.

Keep an authorised browser open on an awake, connected computer to serve the posts it holds. A browser may suspend an idle tab. A sleeping computer cannot answer a new visitor. When all copies go offline, an invitation or a listing can still point to the room while nobody can send the post. A keeper cannot continue capturing a programme after the person sharing it stops.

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

Yes, as a reference. A future owner-controlled device could read a file containing a version, a public key and a signed page proof with the room ID, revision, previous hash, manifest hash and signature. The device would verify the signature, compare the ID derived from the key and check the latest revision. A valid old proof alone cannot establish the current room state. Keep even a private room's reference private.

The reference grants no access. Pair a new device separately, give it its own revocable permission to hold a copy and keep credentials on that device. Exclude private keys, invitations, admission tokens, file paths, scripts and arbitrary URLs from the file. A reader should parse a fixed data format, never execute a file. If the last complete device has already disappeared, a reference cannot recover missing bytes.

### A local experiment

After building the family pilot, run `node checks/edge-profile-browser.mjs` in `apps/family-pilot`. The [test](../apps/family-pilot/checks/edge-profile-browser.mjs) uses [headless Chrome](https://developer.chrome.com/docs/chromium/headless), separate [persistent profiles](https://playwright.dev/docs/api/class-browsertype#browser-type-launch-persistent-context), a loopback coordinator and generated text. It deletes its temporary profiles and reference on exit.

1. Start a normal private room. Save one post and write its signed proof and public key as JSON. Verify it and reject a changed revision. Check that the owner's key is non-exportable.
2. Admit a second browser with its own invitation. Close the owner process. A fresh invited reader obtains the post from the second browser.
3. Close both remaining browsers. Restart only the second browser with its own profile and original invitation. Another new reader receives the post while the owner is still offline.
4. Stop the peers. Read the reference, verify the current head, select the room in the original owner's profile and serve another reader after restart.

This experiment passed locally on 18 December 2026. The test harness reads the file and operates the normal UI. Same End has no production JSON import or background browser service. The experiment did not test video completeness, overnight uptime, power loss, unrelated networks or a physical phone.

### Proposed next step

Put **Keep on this device** in Room settings. Show **Saving**, **Available here**, **Missing items** or **Offline** based on verified local content and actual reachability. Confirm with a fresh reader before claiming availability from another device. Add **Pair another device** for an always-on home computer, mini PC or NAS. Keep a visible stop and revoke action. A supported, signed keeper or a supervised headless browser can provide the background process. Both can keep the data at the edge.
