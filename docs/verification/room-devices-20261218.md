# Room keeping and the Wattens sample

The [user guide](../edge-room-keeping.md) covers the two controls and the [design decision](../decisions/152-keeping-and-pairing.md) covers the security model. The [film record](../../apps/family-pilot/assets/sample/CREDITS.md) identifies the footage, cuts and permission.

## What a successful visit proves

A visitor starts in a new Chrome process with an empty profile, after the owner's process has closed. The visitor has a different invitation each time. Only the paired viewer remains. A screenshot, visible title, previously cached file or connected socket alone cannot pass this test.

* Create an unlisted room on the ordinary Home screen. Check the public directory with away rooms included. Publish one text post and a five-second test movie with moving colour bars and generated sound.
* Pair a second browser. Wait for both devices to report two saved items. Add the six-second real penalty and another text post. Wait for both counts to reach four before closing the host.
* Use a fresh visitor for every visit. Check both exact posts in the timeline. Click each video. Check the bytes of its playback Blob against its source SHA-256, a visible player, end of playback, duration, at least 100 frames, at least 20 distinct image samples and unmuted audio decoding. Count inbound WebRTC data-channel bytes. Reject HTTP media or sample movie requests.
* Reload the paired tab without its original link. Close and restart the paired browser with only its dedicated profile. Bring in another clean visitor. Reopen the owner only after the visits finish. Revoke, reload the paired browser and check that it has no remaining shortcut. The public test removes its own unlisted room by exact name and ID.
* Retain every failed attempt. A new invitation after a failure is diagnostic. A successful retry cannot convert the first attempt to a pass.

## Local results on 18 December

| Scenario | Observation |
| --- | --- |
| Private room | Both visitors, before and after the keeper restart, read both posts and completed both clips. In the run with channel counters the two empty profiles received 2,084,167 and 2,034,474 bytes over data channels for 1,997,088 bytes of video. Chrome reported 120 and 186 frames per visitor. |
| Offline and back | A 47-second interruption with the host gone exposed a long retry interval. The first complete check took 52.8 seconds to resume after the network returned. A pending retry now responds to the browser's online event. The repeat reached Ready in 3.3 seconds and delivered four complete plays. These timings describe the individual tests. |
| Expiring connection | A shortened 90-second room connection expired while only the paired browser remained. It renewed under viewer authority. Both guests read the posts and completed playback, followed by revocation and cleanup. |
| Pixel as keeper | A Pixel 10 Pro XL running Chrome with its screen on held the copy. After the desktop owner closed, two separate Mac browser profiles read both notes and played both videos, including after closing and resuming the Pixel tab. Revocation, the test tab and the temporary test origin were checked at cleanup. |
| Pixel as visitor | With the desktop host closed, the phone read both posts and received 2,084,247 data-channel bytes. The player decoded 120 and 186 frames, respectively, and finished both videos with audio decoding and matching file digests. |
| Optional headless client | The dedicated profile paired, served a new reader with the owner gone, restarted without a link, served another reader and stopped on revocation. |
| Choice and access | A second tab observed Stop. A refusal to restore storage was honoured. A normal guest resumed and stopped keeping. A used, cancelled or replaced pairing could not admit another browser. Self-removal and owner removal were checked separately. |
| Search | Unlisted rooms remained absent, including while a device was paired. Listing then unlisting exposed no device grants. A listed room with the owner away showed Earlier and required admission. An invited visitor saw saved text and exchanged chat with the remaining participant. |
| Public sample | Chrome, Playwright WebKit and Firefox covered five layouts each. The sample starts by choice. A shared call carries only a prediction. The older illustrated challenges, exit, private start and feedback after use are covered. |

An early outage run fetched the files and read both posts but failed a short playback assertion on the first visit. That check sampled near 1.5 seconds and discarded its timing on failure. The cause is undetermined. The replacement records evidence before asserting and follows both clips to the end. A rerun also passed before changing the network wake-up behaviour.

The phone checks used a USB debugging connection for test control and access to a disposable loopback website and coordinator. The media went through WebRTC. An initial Chrome debugging connection timed out before pairing. Opening the test browser in the foreground allowed the check to run. These short runs did not test overnight phone sleep, a cellular link or a native app.

## Repeat on a Mac

Use the [pinned Node version](../../apps/family-pilot/.node-version), Chrome and FFmpeg. Follow the [app build instructions](../../apps/family-pilot/README.md) including the transcription model. From `apps/family-pilot` run the following.

```sh
npm run build
npm test
npm run test:devices
PILOT_KEEP_OUTAGE=47 PILOT_CLEANUP=1 node checks/room-devices-browser.mjs
PILOT_KEEP_EPOCH=90 PILOT_CLEANUP=1 node checks/room-devices-browser.mjs
node checks/room-search-browser.mjs
node checks/held-page-home-browser.mjs --listed
node checks/sample-room-browser.mjs
```

For a local overnight test, use a private output directory and a Mac connected to power. Allow enough space for fresh profiles. A short connection-expiry check and a wall-clock overnight are separate evidence.

```sh
umask 077
proof=$(mktemp -d)
PILOT_KEEP_MINUTES=720 PILOT_KEEP_INTERVAL=60 PILOT_REPORT="$proof/visits.json" \
  caffeinate -i node checks/room-devices-browser.mjs
```

The default target is loopback. A release operator can explicitly set `PILOT_EXPECTED_RELEASE` to the exact deployed 40-character commit with matching local application bytes to run the unlisted check on the live site. This creates a real temporary room. Do not supply an existing room. Keep profile data and logs private. On failed cleanup use the retained disposable owner profile to remove only its own test room. Never publish invitations, QR codes, peer addresses, keys or room identifiers.

## What this leaves open

The long-run script uses separate profiles on the same Mac and exercises real browser playback and WebRTC with a shared physical network. A phone-width viewport cannot establish behaviour on a locked phone or cellular network. Decoded sound does not prove a person heard it. Independent visits establish availability at those times. They cannot prove uninterrupted service between visits. The machine must stay awake. Publication, exact build verification and the timed production observations are recorded separately in the [GitHub release history](https://github.com/ezzye/same-end-mark-2/releases).
