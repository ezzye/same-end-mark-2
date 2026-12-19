# Does a visitor get in after the host leaves?

19 December 2026 · [Guide](../edge-room-keeping.md) · [Connection decision](../decisions/154-keeper-recovery.md) · [Previous checks](room-devices-20261218.md)

## Why this changed

The first live trial on the 18 December build was interrupted after 15 successful visits across two rooms. A subsequent run spanning laptop sleep recorded three successful arrivals in seven scheduled visits and four unsuccessful diagnostic retries. Later fresh-room checks passed. Neither run established overnight availability. A resumed keeper could report Ready while a visitor could not connect.

On the previous application bundle a controlled loopback test left the socket open and withheld incoming signalling traffic. The device stayed Ready and the new visitor timed out at 50 seconds. This reproduces the symptom. It cannot establish the exact cause of every failed visit on the laptop.

## What to repeat

From `apps/family-pilot` with the pinned Node version, installed dependencies, FFmpeg and Chrome, run the following with the same built files throughout.

```sh
npm run build
node --test checks/room-devices.test.mjs
npm run test:devices
node checks/room-devices-browser.mjs --silent-wake
PILOT_KEEP_OUTAGE=47 node checks/room-devices-browser.mjs
PILOT_KEEP_EPOCH=90 node checks/room-devices-browser.mjs
```

The last three tests run exclusively on loopback. Each creates a separate unlisted room. The host signs two notes and two video posts, including an addition after pairing. It closes its browser. A new invitee reads both notes and plays both videos to completion. Another new invitee repeats this after keeper restart. The owner then returns and revokes the device.

* **Silent socket.** Hold incoming traffic on the old connection. Pause the keeper’s script thread for 18 seconds and measure the actual gap. Its first status after the pause must be Checking. Check for a new authenticated membership before admitting a fresh visitor. Then pause the visitor with chat still connected. Ready must clear, return after the visitor responds, and clear again after departure.
* **Network loss.** Disconnect just the keeper. Verify Offline during the outage and automatic return after connectivity is restored.
* **Expired connection.** Shorten one transport epoch and verify a new viewer membership without the host.
* **Integrity.** Fail on a different app bundle, a changed video hash, missing peer bytes, an HTTP media request, missing decoded audio, a muted player or insufficient visible movement. Distinguish missing playback evidence from a file mismatch.

## Local observations

A measured 18.4-second gap cleared the old reading. A new connection and copy check completed about 10.6 seconds after resumption. Pausing the visitor removed Ready while the room still had both participants. After the 47-second network interruption, the keeper returned to Online in 4.9 seconds. The short room epoch renewed within a second. In each case fresh visitors before and after restart read both notes and played both videos with the owner absent. Earlier runs spanning a rebuild were rejected because the app hashes differed.

## Published check

The [GitHub release record](https://github.com/ezzye/same-end-mark-2/releases) carries the final overnight results. The test binds each ordinary browser load to the deployed source and application hash. Use separate rooms for a paired tab and the optional hidden browser. Count each first arrival, preserve retries separately, check Online between visits and Ready with the visitor, restart the keeper, admit one more guest and revoke the pairing. Publish aggregates only. Keep room details, invitations and diagnostic records private.

These are repeatable browser tests on one Mac. They do not measure availability between samples, physical sound output, a locked phone or access from every network. A sleeping machine cannot serve the files.
