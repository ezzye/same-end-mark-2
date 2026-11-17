# Connection updates during a third member’s arrival

The previous public Pixel trial recorded a 30.2-second clip playing on cellular while the room displayed “Connection updates are busy. Use Rejoin live to retry.” The recording did not distinguish an expired local candidate, capacity rejection, a stopped sender or a negotiation failure. The following trial establishes a reproducible cause and a repair within its scope.

## Setup and acceptance

Three separate browser contexts on one Mac connected to the application's loopback coordinator. The first two exchanged a post before the third joined. Two real ICE events from each of the first two contexts were each repeated 24 times at the browser callback boundary. Actual outgoing WebSocket sends were counted without storing candidate payloads. Success required all three participants to see two chat connections, two-way posts delivered to both intended recipients, at least ten seconds after the last injected callback, and another delivered post after manual rejoin. Scarce work remained bounded at two signalling sends per second, ten seconds per queued item, 64 jobs and 512 KiB. Browser process supervision and cleanup were required on both runs. The second trial used a generated, signed 30-second H.264/AAC clip carried as peer objects. It required verified receipt, an explicit Play, advancing decoded frames during the third join, and no second Play.

## Outcomes

| Same private coordinator, browser harness and stimulus | Host / existing viewer / newcomer signalling sends | Visible room-wide busy warning | Three-way messages and rejoin |
| --- | --- | --- | --- |
| Previously deployed frontend, script `e93ddf96bb15c2d1` | 26 / 26 / 9 | Yes, on both established pages | Passed |
| Release frontend, script `fa6c7b5f11b8aca9` | 9 / 9 / 9 | None on the established pages | Passed |

Both stressed pages emitted three descriptions in both runs. The measured spacing remained at least approximately 500 ms. There were 34 fewer signalling messages in this controlled burst. This count does not measure video bandwidth or the usual frequency of duplicated callbacks on mobile networks.

In a separate run on the same release bytes, the existing viewer’s media time advanced from 0.222 to 0.941 seconds and decoded frames from 7 to 18 across the join. The test observed one trusted Play and one playback invocation in total at those samples. The clip was signed, received and verified on the peer. Both chat directions, the timed burst, manual rejoin and resource cleanup passed. These are sampled observations, not a 30-second continuity or human listening result.

An early baseline attempt with fresh tab capture stopped when an owned updater child exited and its process identity could not be measured. An intermediate media attempt reached playback through the join but stopped before manual rejoin under the same guard. Both attempts were retained as failed. Earlier chat trials used a separately rebuilt baseline and are excluded from the table. All entries in the table and the final media trial passed the unchanged resource guard.

## Behaviour under different failures

A repeated, byte-identical, still-pending candidate can use one send. The destination, lane and complete candidate data are significant; the pending item's original deadline is retained. A candidate can be sent again after the prior copy leaves the queue. Fresh, current connection descriptions can take the place of lower-priority ICE options in a full queue. Admission frees only the space it can use. Destinations take turns within the same priority class. A separate deterministic test with three descriptions and 24 distinct ICE updates still expired seven candidates in ten seconds. Finite capacity can still delay or prevent a particular path.

The room shows a pending hint for a skipped connection option to a participant who has not connected. It keeps the normal participant line once that peer connects or leaves. The connection panel counts skipped options in the session. Description loss, a failed WebSocket send and negotiation ownership failure still surface as errors. Candidate loss cannot clear another error. An independent reviewer exercised the fairness, duplicate and original-deadline cases and checked the limits of the media evidence.

This trial used one Mac, a synthetic burst, generated material and existing peer delivery. It did not identify the cause of the earlier Pixel warning, measure mobile path recovery or establish attendance and comprehension at a real event.

## Public release

[PR #345](https://github.com/ezzye/same-end-mark-2/pull/345) merged as `db1ac57e`. The corrected dashboard fixture, including its new session counter, passed with 1,973 standard tests and 76 directory tests. Four focused suites passed 48 checks. The public Pages commit `51ea4c8a` served the previously tested script (SHA-256 `fa6c7b5f11b8aca90cafac40c3627028143aa5822baa0cad64902e0c330b00c2`). All 38 assets, the preceding viewer script and the expected coordinator capabilities were read back. There was no gateway change.

At 01:26 UTC, three fresh Chrome sessions on one Mac used the production site. The host created an unlisted room from the homepage and exchanged a generated post with a viewer. A third viewer joined with the private room link, posted to both and received the existing viewer’s reply. A real click on Rejoin produced a new coordinator welcome; a fresh post then reached both other members. None of the three tabs showed the room-wide busy warning at the final check. The resource and cleanup audit passed. This ordinary public trial did not inject extra ICE updates or play media. The controlled media and pressure measurements above used the identical viewer bytes with the local coordinator.
