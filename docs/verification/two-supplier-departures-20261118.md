# Finishing one Get after two suppliers leave

A member chooses Get on a six-second video in an unlisted room. The original sharer closes their page partway through an object. A second peer supplies four more verified pieces and closes their page as well. A third peer has a complete copy. The viewer stays in the same tab and room throughout.

The previous client could refresh its choice of suppliers only once per download. It kept the caption and verified pieces, then failed the original Get without requesting any of the remaining pieces from the third peer. Foreground Get and Play requests now allow up to two supplier handovers per download. A repeated inventory on the same link cannot consume either handover. Background preparation retains one recovery round. Each inventory wait observes the existing deadlines, cancellation and clip expiry. The signed object and piece verification rules still govern every byte admitted.

## Four browsers on one Mac

Chrome for Testing 156.0.8078.4 ran four isolated browser contexts with a local coordinator and WebRTC data channels. Two ordinary viewers obtained the full generated clip before the target viewer pressed Get. The test delayed their genuine availability messages and capped the first two suppliers’ outgoing data to make the cutoffs repeatable. It closed each supplier page and checked its departure against actual room membership. The target viewer had automatic video preparation switched off.

| Predeclared check | Previous release | Updated client |
| --- | --- | --- |
| Keep one readable post after each departure | Passed through both departures | Passed |
| Accept at least two new 16 KiB pieces in the same incomplete object per supplier | Four each from A and B | Four each from A and B |
| Continue the same Get with the third peer, within 40 seconds per handover and 100 seconds overall | Failed. No request reached the surviving peer. | B supplied new pieces within 1.19 s. The clip was ready within 6.38 s of B leaving and 8.75 s of Get. |
| Request only missing ranges and verify the final signed file | Incomplete | C supplied all 34 missing ranges across the clip. No verified range was requested again. The played blob matched all 657,558 fixture bytes. |
| Keep Get silent until Play, then show moving video | Playback unavailable | One trusted Play, 21 decoded frames at the playback sample and changing pixels. Speaker output was unreviewed. |

The managed browser resource and cleanup checks passed for both runs. This exercise used a generated moving picture and tone, default temporary storage, one stable viewer tab, retained valid room access and a complete surviving copy. Physical cellular conditions, simultaneous disappearance of all copies, and editorial quality require their own evidence.

From a built `apps/family-pilot`, set `PILOT_BROWSER` to a Chrome executable, `PILOT_VERSION` to its exact version, and `PILOT_REPORT` to a new absolute file path in a private mode-0700 directory. Run `node checks/two-supplier-departures-browser.mjs`. FFmpeg must have H.264 and AAC encoding available. The same harness can exercise another built version through the optional absolute `PILOT_APP` path.
