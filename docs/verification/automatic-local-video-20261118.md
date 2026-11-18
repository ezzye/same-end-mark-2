# Playing a saved highlight on a phone

A viewer may already have the complete original when another peer offers a tiny version of the same highlight. The feed offers Play because a copy is on the device. The Automatic setting used to look at every advertised tiny version on compact screens and slow connections, even after finding compatible complete local copies. The selector regression reproduced this on the released code.

Automatic now chooses among the compatible local files first. If one is tiny, a phone can use it. If all suitable copies are remote, a phone still prefers tiny, subject to the existing comparison of partly saved files. Best available picture can still request a higher quality file. A viewer who already pressed Get keeps that transfer when they press Play on the same post.

This change applies to the first choice of a representation. A saved picture of a clip or partial file does not establish a complete playable local copy. The app still reads and verifies the selected asset through its normal playback path.

## Regression checks

The new tests exercise compact screens, slow-connection and data-saver hints, and low measured throughput. They include a complete local original, a complete local intermediate copy, and an incompatible local file. Existing checks cover the explicit picture preference and a cheaper partly saved file. The candidate passed all 2,444 standard tests and all 75 directory checks.

## Matched browser runs

The receiver used the unmodified app bundle in Chromium at a compact 390-pixel viewport. The publishing test helper signed generated video in two sizes. An initial Get with Best available picture stored the 640×360 original. The receiver switched back to Automatic with the 320×180 copy advertised by a peer, then pressed Play.

| App and viewer state | Video played | Peer media and manifest payload after Play |
| --- | --- | ---: |
| Previous release, original saved | 320×180 tiny | 221,210 bytes across 17 ranges |
| Candidate, original saved | 640×360 original | 0 bytes and zero requests |
| Candidate, fresh viewer with both files remote | 320×180 tiny | 221,210 bytes across 17 ranges |

The receiver played the exact expected file hashes and presented advancing frames. The initial Get transferred 615,974 bytes including the original manifest. The saved movie itself was 614,528 bytes. The regression appeared in two baseline runs. Their browser roots closed, but updater processes exceeded the cleanup watch and the guard kept their private test profiles. The updaters later exited naturally. An earlier fixture attempt stopped at publication. The candidate’s complete browser and cleanup check passed. All 11 local browser composer cases and 50 focused selector, room and recovery tests also passed.

[Source PR #464](https://github.com/ezzye/same-end-mark-2/pull/464) merged at `fd4339b5604b88575b024dd1d4f45b657c3e84f8`. [Pages commit 724c4f7f](https://github.com/ezzye/same-end/commit/724c4f7f03e0073412876a977fc468d5d4c41969) publishes the new frontend.

## Physical Android on the public release

All 39 published assets matched the staged bytes and content types. The coordinator capability checks and previous bundle readback passed. GitHub’s hosted composer job reported an account billing or spending issue before any step ran. The 11 browser composer cases above ran on the Mac.

A Pixel 10 Pro XL running Chrome 157 loaded the released HTML and app from sameend.com in a new test tab. A test helper in an authorised Mac presenter published signed generated footage. The Pixel used the normal room controls. An ordinary second Mac peer retained only the tiny file. The unlisted room used peer connections. Android reported validated cellular as its default route with Wi-Fi off and an LTE connection with a 5G non-standalone display indication. USB controlled the test tab.

With Best available picture, the phone requested 40 ranges totalling 615,974 bytes including the manifest. The presenter then left. The only remaining supplier advertised tiny and had a complete 219,783-byte smaller movie on disk. On the Pixel the viewer switched to Automatic and touched Play once. It played the exact 614,528-byte original at 640×360. The observed frame count advanced from 10 to 16 and sampled pixels changed. From the switch through playback the Pixel made zero media metadata requests, zero object opens and zero piece requests. No cloud media preparation was requested. This proves reuse of the local original in that session. The run did not establish physical-phone disk persistence across restart, full-duration playback or audible output.

All three participants left, the temporary phone tab closed, the original phone preferences, tabs and debugging routes were preserved, and the desktop guard passed. Two earlier setup attempts stopped before admission. A third closed its presenter after a setup checkbox could not be tapped, before media was sent.
