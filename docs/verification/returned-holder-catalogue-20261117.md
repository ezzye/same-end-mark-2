# A saved clip reaches a newcomer when its holder returns

A viewer with a saved video can close the room, reopen it in the same browser profile and supply the file to a newcomer after the original sharer leaves. The tracker coordinates room membership and post metadata. The video bytes in these trials came from the returning browser.

## Why a newcomer could wait

On joining a peer, a holder sends its list of posts in paced steps. Reading its saved clips from disk may finish after that first list was assembled. The app previously ignored the second announcement while the first was still running. An inventory can name a clip, but the viewer also needs the signed post to discover and use it. The next periodic post announcement could be 45 seconds away.

The holder now follows the active announcement with the specific newly discovered posts. If sharing a previously known post was refused because the media was missing, obtaining a local copy also makes that post eligible to be offered again. Pending records are bounded, obsolete entries are pruned, and the callback checks that the peer and room are still current. Uploads still depend on forwarding permission.

## Matched browser comparison

On one Mac, Chrome for Testing 156 used native IndexedDB, the application’s clip rooms and real WebRTC data channels. A holder had saved two signed clips. After a cold start it knew the first post before opening its disk catalogue. The harness delivered a newcomer’s hello and opened storage while the first post was being announced. It used the same generated two-second MP4 with moving picture and an audio tone on both builds.

We declared a baseline wait of at least 40 seconds, a candidate wait under 3.5 seconds and one send of each post on the candidate. The measurement ends when the newcomer knows the restored post and has a usable holder. Both runs also had to download the original movie, match its bytes, remain paused until the trusted Play action, and decode video and audio. This is a deliberately timed component trial. It does not impose the same timing on the public tracker.

The first attempt discarded the already-known card at setup because the harness identified its sender as a disconnected peer. The corrected harness sent the genuine signed card across an established peer channel. The released baseline took 45,516 ms, sent the first post twice and the restored post once. The initial candidate took 542 ms and sent each post once. Both received the same 118,551-byte movie. Both showed nine decoded frames and 3,947 decoded audio bytes in the playback sample.

## Ordinary public room before the change

Three live peer roles were active at a time on the Mac. The host stayed in the room with automatic video preparation switched off. It approved a second sharer who captured a generated football tab with sound. A viewer obtained a complete clip and the associated sampled words. The test verified all 17 stored descriptors against the actual IndexedDB parts and computed the digest of the movie.

The sharer and the holding viewer then closed their tabs. A newcomer using an isolated browser profile joined with a valid private link. During the four-second observation there was no playable video card for this item. The newcomer typed a draft. The holder reopened the same profile. The newcomer received a single clip, kept the draft, stayed paused and played the clip with one deliberate touch. The played movie matched the holder’s original bytes. The returning holder sent 283,151 bytes of matching movie pieces, the host sent zero, and the newcomer decoded video and audio. All browsers closed cleanly. An initial run had read an unfinished storage query and stopped before holder departure. The repeat inspected completed reads.

The independent reviewer read the resulting card. The earlier viewer saw “Green United are attacking, a pass into the box.” The newcomer’s card said only “From the shared screen”. Its video was usable and its description gave little football context. The retained signed parent and video do not by themselves authorize a new relay of a sampled transcript. This run did not establish retained editorial context, human listening, or a complete independently understandable account of the event.

## Release checks

The repeat on the final source measured 45,520 ms on the previous build and 534 ms on the candidate. Both viewers received all 118,551 bytes and decoded the picture and audio after Play. A code review identified a second case where an additional sharer’s parent post could be refused before its media had finished restoring. The fix retries that previously refused post when the full copy becomes available. Focused tests also cover a departed peer ID being reused, suppression of stale callbacks, and forwarding permission being withdrawn while disk access is being confirmed. A secondary holder with only a smaller rendition and no full parent copy is outside this qualification.

The isolated release checkout initially lacked the local pinned speech model. Three static asset checks and the first local release preparation failed. Restoring the existing pinned model to the build input and rebuilding fixed release preparation. Type checking, the build, all 2,089 regular tests and 76 directory checks passed on the final candidate. The [source change](https://github.com/ezzye/same-end-mark-2/pull/371) merged at `9f05d5ed614562bce2e5c9da59113b317c363b9f`.

## Public release

[Pages c3bde65](https://github.com/ezzye/same-end/commit/c3bde656e1a293ab86d662030328b73581720ce6) served the updated interface. All 38 files matched their expected bytes on the public domain. The previous application fingerprint was accessible and the production coordinator and commentary configuration passed readback. This change used the existing AWS deployment.

The first new-build room showed local video readiness, but a full saved original was not confirmed within 30 seconds. That run stopped before the publisher departed. A repeat verified the full original, then closed the publisher and the holder. A newcomer arrived while the copy was offline. The returning holder sent all 283,367 movie bytes and the host sent zero. A deliberate touch played the identical movie, with 14 decoded video frames and 5,404 decoded audio bytes at the sample. The unsent draft remained intact. The run verified media recovery but failed its additional caption check. The first viewer had seen “A pass into the box is followed by a goalkeeper save from a Green United attack.” The source and holder closed about 1.8 seconds after observation; the returned holder and newcomer saw the generic clip description. Display, confirmation by the room, and saving the caption to disk are separate events.

## When the words reach disk

A further production run had two visible cards and two connected peers but timed out waiting for the selected combination of signed words and local video. It did not reach departure. The observer was updated to accept either the sampled transcript or its signed replacement caption in the selected ready card.

In a fresh #371 room the holder first read “Green United are attacking, a pass into the box.” It then displayed “The goalkeeper makes a save.” Both the publisher and the holder received the caption commitment from the coordinator. The test waited for the holder's saved video header to contain that exact caption before closing the sharer and holder. The newcomer later received the identical signed caption in the retained-caption message and saw it on the playable card. The returning holder supplied all 283,104 movie bytes, the host supplied zero, and the newcomer decoded 13 video frames and 5,404 audio bytes. The test observed the saved caption about 1.2 seconds after an initial 1.8-second observation interval. This run shows that a completed save on #371 could survive a return. It does not identify which operation was unfinished in the earlier failed room.

A separate Editor read the received card and compared the caption with the generated fixture script. The save follows an attack by Green United and a pass into the box. The sentence describes the outcome accurately. In isolation it gives a latecomer little sense of the teams or score. The Editor inspected the writing and screenshot. Speaker output and a full-event viewing experience were outside that review.

## Caption confirmation while the room changes

Two controlled failures were reproduced. A room change arriving during an older index request could be absorbed by that request and wait for the normal 20-second poll. A second case involved two signed clips and a real browser-storage interface exercised with a test IndexedDB implementation. If the first caption's proof arrived while the second caption was being reconciled, the holder could finish the older pass without writing the first caption.

[PR #372](https://github.com/ezzye/same-end-mark-2/pull/372) requests a fresh snapshot after a concurrent change, retries a failed change read at most twice promptly, and coalesces a follow-up disk pass. Existing permission, digest and expiry checks apply at the write. Focused checks confirmed the exact caption in the stored header and after reopening. A different run of an existing test transiently reported a cancelled caption. Its isolated rerun passed, as did all 57 focused checks in a subsequent run. Independent review accepted the scoped timing repairs and noted that an early tab close can still precede confirmation or the disk write. The Mac build, type check, 2,093 standard tests and 76 directory checks passed. Source merge `4c6888cabbb8b6f3e295a60e00437dfb5d223d3a`.

## Public caption and playback

[Pages 394b323](https://github.com/ezzye/same-end/commit/394b323efc2e8e1611242d0695f7c19221a0ea13) served the second fix. The public manifest and all 38 files matched their staged bytes, the previous application was still available, and the production coordinator and commentary configuration passed readback. Neither change required a new Lambda deployment.

An initial public browser run stopped before capture when a click timed out. By cleanup all three participants had joined. The observer now accepts a disappearing Join control only if the browser has already entered the room. In the repeat, an additional sharer captured the generated football tab with sound and its viewer received “Green United attacked with a pass into the box, and a save was made.” The room confirmed the caption. When checked 1.807 seconds after the test first observed it on screen, the complete signed caption was already in the holder’s saved clip. This is an upper bound for that run, measured at the first disk check.

Both the original sharer and the holder closed. The newcomer waited with a chat draft while no complete video copy was online. After the holder reopened its profile, the newcomer received the same signed caption from a peer and saw it on the same ready card. Its movie matched every saved descriptor and the original movie digest. All 282,422 movie bytes came from the returning holder and zero from the host. One deliberate touch produced advancing playback, 14 decoded frames and 5,539 decoded audio bytes at observation. The draft and single card remained intact, there were no page errors, and the test browser closed cleanly.

The separate editorial reviewer found the caption faithful to the fictional attack, pass and save. It gives the newcomer the attacking side and the action. It omits the goalkeeper as actor, the opposing team and the score. This was not a scored whole-event test. No listener confirmed speaker output. The physical Pixel was observed locked, then disappeared from the Mac’s device list; this deployment's room test used independent profiles on the same Mac. See the [earlier physical homepage and 5G renewal test](mac-pixel-natural-renewal-20261116.md) for what was verified on the handset.
