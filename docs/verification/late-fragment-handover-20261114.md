# Selected video recovery from a peer holding part of the post

A viewer downloading a selected video can continue a media object from a peer that holds that object but does not have the whole post. Previously, once the original supplier failed, only a fresh complete-post inventory could wake the transfer. The viewer now also checks current, unexpired fragment inventories against the index in its verified manifest. A peer reconnecting under its previous member ID can offer a fresh inventory. Duplicate announcements on the same connection do not reset its retry or cooldown.

The transfer keeps its verified pieces. The existing one-handover limit, object verification, signal cancellation and post expiry still apply. The discovery window is bounded by one inventory refresh plus five seconds and by the post's remaining lifetime. Starting a cold download still needs a complete holder to find the manifest. A peer that holds one object can advance that object; remaining objects require an available supplier for each.

## Checks

- In two previously failing room tests, the original supplier drops after verified progress. A matching fragment offer rescues the object, including after a peer returns with its previous member ID. An unrelated index, mismatched manifest and duplicate advertisement cannot trigger a retry. Both cases assert retained lease bytes and monotonic progress. These tests use an in-process engine double.
- A separate Chromium component trial connected three real peer engines on one Mac. After the first 16,384-byte media piece the test closed the original link. The replacement held a complete copy and began advertising after the disconnect. The underlying failure propagated before the replacement became available. The receiver requested the remaining 42 pieces, verified the 693,792-byte generated video and decoded 17 frames after a deliberate Play action. The player in this trial belonged to the test harness. This trial covers the complete-supplier path.

The change operates on the browser peer data path. Room membership, playback intent, source signing and the cloud coordinator protocol are unchanged. The broader SF-03 and SF-04 qualification groups remain open.

## Playable partial-holder trial on the merged implementation

Three native WebRTC engines ran in one Chromium page. A published a generated fragmented MP4. B used the room’s ordinary object scheduling to fetch the media object first. The fixture held its separate initializer request, keeping B’s signed post download genuinely partial. R started with the initializer and received the first 16,384-byte media piece from A. The fixture closed both ends of the A–R link, enabled B’s forwarding and prompted ordinary discovery. R obtained indices 1–42 from B without requesting index 0 again. B still had no complete post when R committed both objects. The receiver matched the original SHA-256 of each object across 693,792 bytes and a trusted Play click on the harness video produced 16 frames at 0.375 seconds.

The first three-object fixture failed to finish its next object. A second run lacked complete resource evidence. In an initial two-object fixture the test paused B at the signed manifest, which shares the initializer object kind. The final trial distinguished the media initializer by MIME and left the manifest fetch intact. This result covers a genuine partial supplier on one Mac. It does not measure mobile supplier departure, physical sound output or sustained multi-network recovery.

## Public mobile playback on 15 November 2026 (UTC)

The frontend from source merge `418d74d2` (PR #256) was published to `ezzye/same-end:mark2-live` at `8e5ee09e`. The public homepage, manifest and 29 staged asset bodies matched the release, including `/app-b4564f1492ed9bea.js`. Type checking, build, 36 focused checks and 3,936 regression tests passed. The coordinator protocol did not change. An initial host-harness preflight failed before opening the browser because its local resource-check path was missing. After correcting that path a Mac captured a generated football tab with audio and shared a 29-second post and a source note in an ordinary unlisted public-site room.

| Receiver | Deliberate video playback | Separate deliberate audio playback |
| --- | --- | --- |
| iPhone 13 simulator, Safari on iOS 26.5 | Pitch motion and the player clock from 0:20 to 0:24 | Clock from 0:12 to 0:16 |
| iPhone 18 Pro simulator, Safari on iOS 27.0 | Pitch motion and the player clock from 0:16 to 0:19 | Clock from 0:08 to 0:12 |
| Android 16 emulator, Chrome 133 | 15.7 s from Get to play-ready, then 16 to 79 decoded frames | 8,312 to 32,547 decoded audio bytes |
| Physical Pixel 10 Pro XL, Android 17, Chrome 157, cellular | 29.0 s from Get to play-ready, then 7 to 74 decoded frames | 6,548 to 30,743 decoded audio bytes |

The iOS observations used Safari controls and native screenshots. The first automated audio tap left the card idle on both runtimes and a subsequent tap started playback. On iOS 27 a single tap with Play audio scrolled clear of the bottom browser toolbar resumed the saved audio position. The earlier misses do not establish a general two-tap requirement. The Android recordings checked the exact application script and made separate deliberate video and audio selections. Both Android runs observed at most one active audible media element. No listener confirmed physical speaker output during these four tests.

The two iOS versions are the oldest and newest installed simulator runtimes on this Mac. The trials did not cover physical iPhones, iOS 18 or earlier, iPads, long sessions or protected broadcasts. Mobile playback in an available room and partial-supplier recovery in the single-Mac test are separate observations.

Both owned iOS simulators were deleted, the Android emulator was stopped, test tabs and debugger mappings were closed, and the host left the room. A periodic native process census failed during the host run. Its browser exited with code zero and the final census reported no remaining owned processes. Before removing the retained temporary profile, a follow-up check verified ownership, device and inode, no matching process command and no open files. The original automatic host audit remains incomplete.
