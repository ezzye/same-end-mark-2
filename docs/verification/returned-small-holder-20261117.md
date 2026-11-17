# A newcomer gets the smaller video from a returning viewer

The original screen sharer leaves. One viewer saved a smaller video and its metadata. That viewer closes the room, a newcomer joins, then the viewer returns. This trial asks whether the newcomer can deliberately play the smaller file and read its original caption while the full-size file stays unavailable. All media and programme words in the drill were generated for this test.

## Before the fix

On the previously deployed app, the first viewer saved an 831,125-byte smaller movie. The original was absent. A signed caption appeared in the room but was absent from this viewer’s saved copy. The newcomer still had no playable clip 85 seconds after the viewer returned. The room could confirm the additional sharer’s parent post but had no durable commitment for the exact smaller rendition.

## Changes and regression checks

The coordinator confirms the digest of the signed rendition against the previously committed parent and authenticated publishing grant. The browser verifies the saved rendition and announces only files it actually has. A saved caption needs its own signed commitment. The parent remains the single post. Programme media travels between peers.

An independent critic found three issues during review. Competing writes needed pacing, a full post index with both kinds of metadata could exceed the message limit, and an ordinary refresh could interrupt a valid proof. Later review uncovered a 64-post announcement storm and an empty test sample for write timing. The fixes cover both old and new index configurations, verify actual commit times, prune retired records and keep original and smaller-file serving independent. Withdrawal and expiry checks remain in place. Thirteen final focused checks passed in the independent review.

* The controlled original-versus-fixed comparison used real peer channels, disk storage, a signed generated silent movie and a deliberate Play. The original failed to discover the post. The fixed build recovered it in 1,075 ms and decoded 21 frames at 320 × 180. The sharer was gone and the original remained unavailable. Earlier setup failures included launching the harness from the wrong directory and reversing the initial peer handshake. Those runs did not establish a product result.
* A separate ordinary local room captured an animated Mac tab with spoken English. The returned viewer supplied all 831,671 movie bytes and the room host supplied zero. The newcomer’s player opened those exact bytes, decoded video and audio and preserved its chat draft. This local run used no external caption provider.
* The final source passed type checking, build, 2,102 standard checks and 76 directory checks. The full-suite run before the negotiation fix failed the existing maximum-size cadence check. The passing runs include both 64-post configurations.

## Release

Source [PR #374](https://github.com/ezzye/same-end-mark-2/pull/374) merged at `3b9ff30a453334542d871edffc28d2fec151f6bc`. The [Pages release](https://github.com/ezzye/same-end/commit/682614bd6cb7f2e28b90b3140c52948bce5a813e) changed the homepage, the hashed application and the manifest. After distribution, all 38 public assets matched, and the previous hashed app remained available. The AWS stack completed its update. Both functions matched the reviewed package. Only the coordinator module changed inside the package. The public settings advertised the rendition index, enabled commentary and production mode.

## Production Mac to physical Pixel on 5G

The Pixel joined the test listing through the ordinary homepage in regular Chrome. At entry and playback its default network was validated cellular with 5G indicated, Wi-Fi disabled and no USB reverse route. USB was used to operate and observe the test tab. The Mac shared its generated tab. The original sharer and first viewer closed their tabs before the Pixel joined. The host had neither video file. While the only copy was offline the phone offered no playable clip.

When the holding viewer reopened the same profile, the phone showed one playable post within 20.45 seconds of opening the holder tab, including rejoin and peer discovery. The holder supplied all 834,213 movie bytes, the host supplied zero, and neither the holder nor the phone had the 1,225,007-byte original. The on-disk pieces and actual player blob matched end to end. The signed caption was present before departure and the phone received the identical caption from the returning viewer. The phone kept its unsent draft and made no playback call before the deliberate touch. After Play the player advanced, decoded ten video frames at 320 × 180 and 7,198 audio bytes, unmuted at full element volume. The 30-second file contained H.264 video and AAC audio. The remaining 29.5 seconds were not timed on the handset. These observations establish on-device decoding and the identity of the supplied file. There was no listener confirmation of the speaker during this trial.

The test listing was removed and its disappearance verified. The temporary phone tab closed and USB forwarding returned to its starting state. All 44 guarded resource samples and cleanup checks passed on this run. An earlier physical attempt stopped before the phone joined when a short-lived Mac process disappeared between enumeration and memory measurement. Its resource guard failed closed and cleaned up. No storage failure or memory leak was established by that attempt.

## Editorial scope and remaining checks

The visible caption reported a pass into the box followed by a goalkeeper save. Local recognition of the exact file received by the Pixel independently recovered those words from the movie soundtrack. The soundtrack introduced itself as a fictional match, identified the sides and also described a subsequent goal. The short caption covers the save and omits the later goal. An independent reader reviewed the rendered card and sampled images. Play was prominent, and Share and Reply were visible. “Partial context” did not explain what was missing, the card did not give a match time, and the picture was an animated exercise. No real match footage, physical iPhone, simultaneous household audience or human speaker test was part of this run. Testing a real event, including boxing, and verifying friend invitations and reading comprehension over an evening remain open.
