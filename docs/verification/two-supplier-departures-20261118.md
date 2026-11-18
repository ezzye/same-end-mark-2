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

## Public release and returning holders

[PR #432](https://github.com/ezzye/same-end-mark-2/pull/432) merged at `27aeb257270b`. [Pages commit 11405ce](https://github.com/ezzye/same-end/commit/11405ce0c5fcc415918368239ba295cd35110108) served the application at `/app-ccc82df31c6c4c22.js`. All 39 advertised assets matched the staged bytes. The earlier fingerprint, public coordinator configuration and cross-origin checks passed. The 2,352 standard tests, 75 directory tests, type check and document checks passed on the Mac. GitHub's hosted composer job did not start because of account billing. The intact and one-damaged-piece close/reopen controls also passed against the release bundle.

Four independent Chrome contexts on one Mac used public signalling and genuine WebRTC in a temporary unlisted room. Only the author page had a generated media fixture. The other three loaded the actual published HTML and JavaScript. Two members obtained complete copies in separate browser profiles, closed their tabs, and rejoined successively from those same profiles. A test hook capped each of the first two suppliers’ outgoing bulk data so they would leave during the selected transfer. All participants closed cleanly.

The target viewer saw one caption and picture, then pressed Get once. When the original sharer left, the first returning holder supplied additional verified pieces within 1.12 seconds. When that holder left too, the last member supplied exactly the 13 missing ranges (168,765 bytes). By then the viewer had 96,621 verified bytes. The remaining transfer took 2.66 seconds after the second departure, and Get to ready took 9.62 seconds. The player made zero play calls during recovery. One deliberate Play showed moving 320 × 180 video, with 16 decoded frames by the second sample. Speaker output was unreviewed. The Pixel was unavailable for this release check.

An earlier public check also completed a Get made *after* two suppliers left. Three candidate runs of the in-flight test used a larger source with an observer bound to the original object's hashes. The viewer reported progress on a smaller representation and the observer could not establish the original-piece checkpoint. Those runs are inconclusive for the smaller representation. The subsequent matched candidate and public runs used a 320 × 180 fixture whose original pieces could be followed end to end. None of these browser contexts was on an independent network.

## Signed smaller rendition on the published site

On 18 November a four-context Mac Chrome trial against Pages `040cd55e` exercised the smaller file that the viewer actually chose. The source signed a generated 8.02-second, 252,953-byte rendition of an 817,398-byte original. Two ordinary viewers saved the same signed rendition and returned as holders. The receiver requested the file once. At each of two supplier departures it retained at least two new verified 16 KiB pieces. The remaining holder served the 14 required ranges. No holder was asked to resend a previously verified range. Unverified requests outstanding at disconnect were retried. The receiver requested no original movie objects.

The two handovers took 1.705 and 4.578 seconds. The clip was ready 12.743 seconds after Get. Playback began after the viewer pressed Play. The displayed 320×180 file matched the signed rendition and its decoded frame count advanced from 8 to 16. Private cloud preparation was off and the trial observed zero cloud-preparation requests. The resource check and cleanup passed. The receiver remained open through both interruptions. This run did not measure receiver restart, separate networks, audible speaker output or full-duration playback.
