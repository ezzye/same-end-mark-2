# Selected video recovery from a peer holding part of the post

A viewer downloading a selected video can continue a media object from a peer that holds that object but does not have the whole post. Previously, once the original supplier failed, only a fresh complete-post inventory could wake the transfer. The viewer now also checks current, unexpired fragment inventories against the index in its verified manifest. A peer reconnecting under its previous member ID can offer a fresh inventory. Duplicate announcements on the same connection do not reset its retry or cooldown.

The transfer keeps its verified pieces. The existing one-handover limit, object verification, signal cancellation and post expiry still apply. The discovery window is bounded by one inventory refresh plus five seconds and by the post's remaining lifetime. Starting a cold download still needs a complete holder to find the manifest. A peer that holds one object can advance that object; remaining objects require an available supplier for each.

## Checks

- In two previously failing room tests, the original supplier drops after verified progress. A matching fragment offer rescues the object, including after a peer returns with its previous member ID. An unrelated index, mismatched manifest and duplicate advertisement cannot trigger a retry. Both cases assert retained lease bytes and monotonic progress. These tests use an in-process engine double.
- A separate Chromium component trial connected three real peer engines on one Mac. After the first 16,384-byte media piece the test closed the original link. The replacement held a complete copy and began advertising after the disconnect. The underlying failure propagated before the replacement became available. The receiver requested the remaining 42 pieces, verified the 693,792-byte generated video and decoded 17 frames after a deliberate Play action. The player in this trial belonged to the test harness. This trial covers the complete-supplier path.

The change operates on the browser peer data path. Room membership, playback intent, source signing and the cloud coordinator protocol are unchanged. The broader SF-03 and SF-04 qualification groups remain open.
