# ADR-126: A stream at the top of the room, shared between viewers

29 November 2026. The initial simulator and design are recorded below. The integrated room implementation is described in the final section.

## What the owner asked for

A streaming mode for a room: live video pinned at the top of the page, delivered peer to peer so that it costs nothing to host and has no single point of failure, with viewers sharing their buffers so that a bigger room makes a better stream. Playback runs behind live by part of the buffer. A pop-up says "buffering" when the buffer runs out. Decisions made the same day:

- The delay behind live is a ladder. It rises to use more memory and to make up for a connection that delivers unevenly.
- No limit on the number of people in a streaming room. Three to six is usual.
- The limits are found by testing, so the settings live in a config file.
- Buffering is on for every viewer by default.
- The play button changes colour when there is enough buffer to play.

## What exists already

The live cast (ADR-007) already cuts the programme into two-second fragments, each a small torrent, and moves them with the BitTorrent wire protocol over lasting WebRTC channels, with a signed head listing what exists. What it does not do is share between viewers in any useful way: `processMedia` in `app.ts` fetches one fragment at a time, asks forwarding viewers in name order and then the sharer, and does not know who holds what. Heads arrive only through the coordinator. `part-swarm.ts` fetches from several holders at once, but only for finished clips.

## Decision

Add the stream as the top of the existing ladder of text, pictures, sound and video, and build it from parts that can each be tested without a network. This slice adds those parts and a simulated room that runs them. Later slices connect them to the peer engine and the page.

| File | What it decides |
|---|---|
| `streaming-config.json`, `src/streaming-config.ts` | Every setting, and a reader that refuses a file that cannot work |
| `src/live-swarm.ts` | Which fragment to ask whom for, and when to ask again |
| `src/have-map.ts` | Who holds what, from bounded messages between neighbours |
| `src/neighbour-choice.ts` | Who connects to whom when nobody connects to everyone |
| `src/serve-order.ts` | Whose request is answered first, and when the sharer says "ask a viewer" |
| `src/delay-ladder.ts` | How far behind live to play, and when the answer is a smaller picture instead |
| `src/stream-readiness.ts` | The play button's state, and the speed measure behind it |

### Rules that came out of the simulation

Each of these was added because a simulated room failed without it. The tests keep the failing room.

1. **Fetch the buffer rarest first, each viewer in a different order.** If everyone fetches the same fragment first, nobody has anything to give.
2. **Viewers take turns to ask the sharer, and the sharer sends each fragment to one sharing viewer before any other.** This is what makes the sharer's upload stay near one copy of the stream whatever the size of the room.
3. **Send to a few people at a time and queue the rest.** A copy finished quickly can be passed on; six copies sent slowly cannot.
4. **A request waiting in one person's queue moves to anyone free who holds the fragment.**
5. **Ask for only as many fragments at once as the measured speed can carry, plus one.** A slow viewer who asks six people at once holds six sending places and slows the room.
6. **Keep places free for newcomers, and always let in someone who has no way in.** Otherwise the first few people fill each other's places and the rest can only reach each other.
7. **People who pass the stream on connect to each other first, and may take the place of someone who only receives.** Otherwise the sharer's places fill with phones that send nothing.
8. **Delay fixes bursts, not slowness.** Fast enough on average but stalling: go a rung further behind. Too slow on average, or a minute with no picture: say so, so the viewer drops to a smaller picture.
9. **The play button needs a full buffer for the current rung, arriving at least as fast as it plays.** A higher margin was tried and left viewers waiting for ever with a full buffer.

### What stays central

The coordinator, for joining and introductions. TURN, for pairs with no direct route. The sharer.

## What is and is not shown

`npm run test:stream` runs 55 checks: the parts on their own, the scheduler on a made-up clock, and 17 rooms of 1 to 50 people, each with three seeds, against a model of today's one-at-a-time fetching. `npm run report:stream` writes the figures as a page.

In the model, with a sharer who can upload three copies of the stream: rooms of 3, 6, 20 and 50 laptops play without stalling, and the sharer's part of the bytes falls from about a third to about a fiftieth. The same rooms fetched one at a time stall for a large part of the time.

That is a model. Each person has an upload and a download speed, shared equally between whatever they are sending or receiving, and a fixed delay per message. It has no packet loss inside a transfer, no NAT, no TURN, no browser, no decoder and no battery. "Today's fetching" in it is the order of requests in `processMedia`, with senders who answer everyone at once; it is not a measurement of the released app. Sound and picture travel as one object in the model and will be separate objects in the app. The model says the logic holds together and which settings are worth trying. It does not say what a phone on a mobile network will do.

Known limits the model already shows:

- A room where nobody passes the stream on is limited to what the sharer can upload. Twelve receive-only phones on that sharer never start, and are told to use a smaller picture. Today's fetching lets some of them play badly instead.
- Two laptops cannot always carry ten receive-only phones: two or three are left out, and told.
- With uploads only a little above the stream's rate, some seeds stall for a few per cent of the time while the room settles.
- A viewer starts only when a full buffer for the rung has arrived: about ten seconds when everyone joins together, two seconds when joining a room already watching.

## Default playback in a shared-tab room

A host's normal **Share screen and sound** action supplies signed heads and verified, two-second 360p fragments from the continuous clip encoder. Each viewer starts buffering immediately. Muted playback begins at the receiver's readiness threshold. Pause, picture sound and Go to live are per-viewer controls. Picture sound yields on a stall so the room's separate sound can continue. The social feed stays usable throughout.

The room sends heads, availability and programme bytes through admitted WebRTC peers. The coordinator introduces members. TURN can relay encrypted links. Only clients that negotiate this extension exchange stream messages. The source signs each sliding head. A receiver binds availability to signed hashes and checks complete objects before playback or forwarding. Peers bound current stream neighbours, concurrent uploads and memory while retaining the social room's existing membership and messaging model.

A slow receiver pauses picture pulls and periodically probes for recovery. The viewer can continue with live sound and posts. Capability, forwarding preference and available device/network information govern serving. The regular web stream uses the shared 360p AVC capture, optionally carrying AAC. The legacy cast and the separate live-sound renditions keep their own controls. The 720p entry and modelled room sizes are design inputs. Qualification evidence should identify the actual browsers, routes, source revision and observed playback.

## Fragment announcements and upload admission

Upgraded neighbours exchange a source-signed head containing the initialization descriptor and the newest media descriptor. A joining viewer receives recent signed heads in playback order and requests their objects from peers advertising the matching hashes. If a descriptor is missed, the player can restart at a later independently decodable fragment. On an upgraded connection a holder can withdraw one precise epoch, sequence and hash after eviction or a change in forwarding preference.

A viewer running the previous streaming release needs the sliding window. The source signs that window too. An upgraded relay with an older neighbour can request a source-signed window across up to four upgraded hops. The older viewer receives the format it already accepts. The pinned 360p player, bandwidth cooldown and feed remain part of the normal room journey.

The upload gate holds a permit until its transfer finishes. It limits queue waits to three seconds and rechecks cache presence and serving permission when it grants a slot. A receiver about to run out of playable material can signal urgency for a signed fragment. The source may briefly defer a new request when a connected viewer can already supply that fragment. A receiver that can forward gets preference, and waiting receive-only viewers gain priority after a second. Run `npm run test:stream:peers` in the family pilot with Chrome available to exercise signed playback order, serving, departure, relay-only late joining and receive-only participation. `PILOT_STREAM_LEGACY_DIR` can point to the previous release's family pilot with its dependencies installed.

## The picture comes first, and what measurement changed

Measured with `npm run lab:stream` (the built app in Chrome pages with capped uploads), a room whose sharer could upload 800 kbit/s stalled every viewer for about 100 seconds. The kept page's background copies of a post's video were leaving the sharer at the same time as the live picture and took about two thirds of the upload.

The owner's decision: while the live picture is working, it has priority, and automatic video, sound and pictures for posts can wait. For a viewer, "working" means there is a picture, they have not paused it, it can play on their device, and it has not been set aside for arriving too slowly. While that holds, automatic highlight video and the kept page's automatic copies wait; a post the viewer chooses still plays. `posts.holdAutomaticWhilePictureWorks` turns this off.

The same measurements changed four rules:

- The fragment a stopped player is waiting for is asked for first. Before, a viewer could fetch later fragments for over a minute while the one it had stopped on waited its turn.
- With the default `slowPicture.pauseWhen` setting, a viewer enters the download cooldown after playback has stalled, delivery is slow, and its contiguous playable buffer has stopped growing for one probe interval.
- Slow is judged against what the picture really costs, taken from the fragments that arrive, not against the rendition's ceiling. With twice the delay in hand the picture plays even when arriving slowly (`ready.playWhenSlowAtFraction`).
- A stall can still raise the delay rung (including while delivery is slow if `climb.whenSlow` is on). The player can restart with up to three fragments of contiguous playable video. Initial startup uses the configured buffer target as before, with a small allowance for media sample timing.

The person sharing sees the same pinned player at the same delay (`sharerSeesPicture`).

### Keeping the room connected when the picture stops

A signed end stops new live requests and discards queued live payloads. An already open live transfer can finish the ordered FIN and acknowledgement exchange on its existing slot. If the peer never finishes, the transport times out that link and applies the room’s bounded repair policy. This lets the same connection carry the deferred kept-page objects immediately after capture stops.

The short browser regression starts three viewers, caps the sharer at 800 kbit/s and stops during an accepted live object. It verifies the page signature and each asset digest in every viewer’s storage, then checks them again from fresh pages after the sharer leaves. Use `--check-retention --stop-during-transfer` with `lab:stream`. Add `--receive-only` to exercise rooms where only the sharer can supply the deferred parts.

## When the picture runs short: a warning, a choice, and a way back

What a viewer feels matters more than the bits that arrive. A picture that stops without warning, for an unknown time, with nothing else happening, feels broken. The same stop feels like a pause if it was announced, has a rough length, and leaves the room's sound and words running. `stream-break.ts` holds the rules and `stream-viewer.ts` shows them.

- While the picture still plays and its buffer is running down below `break.warnBelowSeconds`, a line under the picture says how many seconds are left and that sound and posts carry on.
- A stop expected to last no longer than `break.quietWaitSeconds` shows only the buffering line, as before.
- A longer stop, a second stop within `break.repeatWithinSeconds`, or a short stop that overruns, puts a card over the picture: Keep listening, Just the words, or Wait for the picture. With no answer after `break.chooseSeconds` the viewer is on sound. This default is the owner's decision: something should always be happening.
- Sound selected by the five-second timeout is temporary. Picture resumes automatically after the buffer is ready. When a viewer chooses Sound or Words, the buffer still fills and the page offers Back to picture and Stay. Going back rejoins the room where it is now and says how many posts arrived meanwhile.
- Someone who makes the same choice `break.rememberAfter` times is not asked again; the page says what it did.
- A page out of sight for `break.hiddenAfterSeconds` (another tab in front, or the screen off) stops showing and fetching the picture, and automatic posts stop waiting for it. When the page is seen again the picture rejoins by itself. The owner decided this applies to the sharer's own player too: the sharer is usually looking at the tab being shared, and decoding a picture nobody sees costs the laptop that has least to spare.

"Just the words" silences programme output during the break. Back to picture restores the room sound preference. The break leaves that saved preference intact. An explicit Keep listening enables sound for the break. The automatic Sound choice follows the viewer's room sound preference and browser playback permission.

The bench records what the viewer was offered: seconds with the card up, seconds on sound or words, seconds out of sight, and stops that came without a warning (`surpriseStops`). `--hide viewer-1@60-100` puts a page out of sight and `--press viewer-2=words` presses a choice.


## Measuring the ideal upload bound

For a stream at rate r, the sharer must be able to upload r and the combined upload of the sharer and viewers must cover r times the viewer count. The sweep uses this ideal bound. Download limits, a sparse topology and churn can prevent playback even inside it.

The experimental grant strategy in `grant-order.ts` lets the sender choose a recipient and the recipient choose a fragment. The sharer gives first copies priority and favours peers that can forward quickly. The receiver prioritises fragments about to play. The browser keeps the asking scheduler; the next section takes the sharer's part of the grant rule into it.

From `apps/family-pilot`, these commands compare rooms of three, six and twelve viewers for 300 simulated seconds over two seeds with the checked-in configuration.

```sh
npm run sweep:stream -- --sizes 3,6,12 --seeds 2 --seconds 300 --trial '{"strategy":"swarm"}'
npm run sweep:stream -- --sizes 3,6,12 --seeds 2 --seconds 300 --trial '{"strategy":"grant"}'
```

Of 28 cases within the ideal bound, 8 played cleanly with the asking model and 25 with grants. The grant sweep also played cleanly in 25 of 28 cases with `"loss":0.02` added to the trial settings. Clean means every viewer starts playback and each stalls for less than one second. The simulator includes modelled loss and upload limits. These figures describe the specified simulation.

## The sharer sends each fragment once

Everything in a room starts on the sharer's laptop. With every viewer told about a new fragment at once, several ask the sharer for it before any of them can pass it on, and the sharer's upload goes on sending the same bytes again. A sharer who can send little more than one copy then falls behind for the whole room.

The 3 December 2026 candidate reserves the first source offer for one viewer when `firstCopy.enabled` is on. The sharer still sends the signed head to each neighbour. Only the selected neighbour initially receives the source HAVE for the new fragment, together with an `edge-stream/first-copy` control naming its epoch, sequence and hash. On an offer from the authenticated sharer for the exact fragment in its verified current head, an eligible viewer can skip its ordinary turn delay. The existing request limits, signed descriptors and byte verification still apply.

**Who can take a first copy.** An upgraded viewer reports `edge-stream/first-copy-ready` to the sharer after receiving a whole media fragment from a peer. It must have forwarding enabled, a visible page, an active player free of an explicit user pause or decoder failure, and normal network service. The sharer requires an admitted compact link, the viewer's forwarding preference, and a matching signed media sequence within three fragments of its live edge. Only an advancing sequence renews readiness. Evidence expires after three fragment durations plus the smaller of three seconds and `firstCopy.waitMs`. An old client, an opted-out client, and a viewer still using a cached initialization object can receive ordinary offers. An unresponsive or newly suspended page can still be chosen during the short interval before withdrawal or expiry.

**Starting the stream.** Before viewers have media to pass on, an eligible viewer can earn one provisional offer by verifying the complete initialization object directly from the authenticated sharer and reporting its epoch, sequence and hash. The sharer checks that it advertised that exact signed object to the reporting viewer and accepts the report through media sequence 1. A new selection must use the offer within one fragment duration plus the smaller of one second and `firstCopy.waitMs`. The first assignment or reassignment spends it. The transfer still has its ordinary completion deadline. A replay, a cached initialization object or a reconnect cannot renew that viewer's offer in the same epoch. The source keeps up to 256 startup records per epoch. Further reservations require an advancing near-live media report.

**How the sharer chooses.** `chooseGrant` estimates which eligible neighbour has the most spare upload. The estimate comes from the number and timing of subsequent holder announcements. It cannot identify the actual sender of each later transfer. Recent grants count towards sharing the work, and `firstCopy.tryOthersEvery` periodically gives a less-used neighbour another chance.

**When more people hear from the source.** The first matching HAVE from any neighbour releases the reservation. The source then advertises the fragment to the rest of its neighbours. If no one responds within `firstCopy.waitMs`, the source tries another eligible viewer, up to `firstCopy.tries` recipients in all. A withdrawal or disconnection triggers immediate reassignment. The room also reevaluates eligibility at each publication and on its one-second tick. When nobody qualifies, a grant cannot be sent, or the 64-entry reservation and scoring table is full, the source advertises the new fragment normally. Existing reservations retain their fallback deadlines.

**Stalled playback.** A viewer that has appended the initialization object and is stalled at a known cursor can ask the authenticated source for an offer after a stagger, once for that cursor, when no neighbour offers it. This uses the existing LIVE_URGENT control. For a reserved fragment, the source permits one extra offer across all urgent callers and retries. Older viewers' valid urgency controls also work. The receiver still uses its ordinary verified fetch. The earlier bounded recovery after verified later bytes remains available.

A reservation reduces duplicate source transfers. Startup, receive-only rooms, reassignments, stalled viewers and concurrent transfers can all require multiple source copies. Setting `firstCopy.enabled` to false turns off reservations, readiness reports and the new stalled-cursor discovery on that client. A configuration without the block defaults to off.

`npm run bench:first-copy` (`checks/stream-first-copy-bench.mjs`) runs the room's scheduler and the peer engine in real Chrome pages over real WebRTC, in rooms of laptops and phones with different upload caps, viewers who only receive, a slowed processor, someone leaving and someone joining late. It runs each room with first copies off and on, and against another checkout with `--previous DIR`. Fragments are test bytes of a picture's size and a model stands in for the player; the upload cap is applied where a page hands bytes to the browser. It measures scheduling, and exits non-zero if the new rule is worse than the arm it is compared with in any room.

**3 December 2026, Mac scheduling evidence.** In three 120-second runs of the four-viewer weak-sharer-mixed room, a 600 kbit/s source published sixty 100 KB fragments. Viewer upload caps were 4,000, 800 and 500 kbit/s with the fourth viewer receiving only. Entries below give the sum of simulated player stalls across viewers.

| Build | Stall seconds in runs 1, 2 and 3 | Completed fetches from the source per published fragment | Source traffic per run |
|---|---|---|---|
| Released chat build `fd4e93fa` | 88.06, 131.52, 43.72 | 1.43, 1.43, 1.43 | 9.16–9.18 MB |
| Media readiness only `3ddc15ea` | 0.05, 0.00, 1.42 | 1.07, 1.05, 1.10 | 6.74–7.00 MB |
| Provisional initialization offer `31a5644c` | 0.44, 0.00, 1.32 | 1.12, 1.08, 1.08 | 6.86–7.06 MB |

All three provisional-offer runs started every player and completed a source fetch for all sixty fragments. They reserved sixty fragments per run, retried one assignment across the three runs and exhausted zero assignments. The slowest viewer started after 12.23, 12.76 and 12.73 seconds, compared with 12.22, 10.85 and 11.54 seconds on the release. The provisional offer improved initial reservation coverage from 58 to 60 in these runs. The two enabled builds had similar stall totals. An earlier run of the media-readiness-only build recorded 85.86 stall seconds against 59.20 on its comparison release, so results vary materially between runs. These measurements cover one shaped local WebRTC profile with a model player. The completed-fetch count omits partial transfers, and the byte total includes protocol traffic. Real media, sound and physical-device observations require their own evidence.

### Choosing the first relay from completed transfers

In a 120-second Mac WebRTC simulation on 3 December the source uploaded at 700 kbit/s, with one viewer able to upload at 6,000 kbit/s and three others at 300 kbit/s. The fast viewer received the first two-second fragment at 3.041 seconds and all three other viewers had verified its copies by 3.257 seconds. The old policy gave the next three fragments to three unmeasured viewers. Its estimate arrived four seconds after the first receipt, clipped proven and unmeasured rates to the same ceiling, and favoured viewers with fewer recent grants. Two of those viewers took about five seconds to forward two seconds of media. Later the host scored the fast viewer down on the three-second timeout while that viewer was still downloading from the host. With the production sender in this local model, the held policy accumulated 60.22 stalled viewer-seconds, against 41.45 on the deployed code with the same peer-order seed. These measurements describe the simulated room.

The revised policy uses a sender’s completed upload and another participant’s verified download of the same signed fragment. Both reports must refer to the same supplier and recipient on their authenticated links. The source takes the longer measured transfer time. A recent estimate sufficient to serve the room gives that relay priority for ordinary first copies. The source can still compare demonstrated relays, try another viewer periodically, and fall back when a first copy times out. A viewer that opts out of uploading can corroborate a download. Each relay still needs recent independent evidence that it is ready and willing to forward. Out-of-order receipts cannot extend that readiness. Measurements expire and repeated reports of the same transfer do not refresh them.

The sender’s observation alone is insufficient. A recipient can cancel after the sender transmits all pieces and before local verification completes. Partial, resumed and legacy transfers can still serve media. They contribute to the measured rate only when the two clients report a fully completed transfer. Access, signed media verification and ordinary fallback continue to use their existing checks.

When the first source offer goes to an unmeasured slow viewer, other viewers can still be waiting for their first media. During the initial reservation window the source can return to ordinary offers while that viewer remains the sole candidate. The window ends when another candidate becomes ready, verification demonstrates sufficient forwarding, or the bounded startup interval expires.

### Keeping room links when an object offer expires

In a 200-second encoded-video comparison, moving the strong viewer to another position exposed a later failure. The deployed build had zero stalled viewer-seconds, the original first-copy candidate had 80 and the measured-relay version had 12. The host lost three of four otherwise healthy connections and kept a 300 kbit/s link. Another run kept the fast link and playback continued. Both runs show why the outcome depends on which connection survives.

A browser trace on unchanged application bytes recorded three host-initiated closures while ICE, WebRTC and SCTP were still connected. Each serving slot reported `send no longer current` while finishing the object. Delaying the second automatic clip by 18 seconds moved its appearance from second 161 to second 179 and the source-link loss from second 162 to second 180. A paired-engine regression reproduced the same error when an updated signed page withdrew the grant for a queued object write. Rechecking the grant correctly stopped that payload. Treating the obsolete transfer as a failure of the shared peer connection then cut off later live media and chat.

The sender now discards the withdrawn payload and finishes that slot with its ordered FIN and acknowledgment. It can deliver the next authorized object on the same connection and cannot credit an incomplete upload as verified forwarding. The existing deadline handles a peer that fails to finish the transfer. A genuine connection or protocol error still follows the transport error path.

### 4 December 2026 · Repeated encoded-video decision

Ninety 200-second trials compared main at `88186ba3` with first copies on, the same code with first copies off, and the preceding release at `fd4e93fa`. All three rooms needed the prescribed extra five trials per arm. The weak-phone room and mixed-upload room passed. The tight room failed rules 2 and 6. Its worst total stalls were 200 viewer-seconds with first copies on, 206 with them off and 109 on the preceding release. The excess over the preceding release was 91 seconds against a five-second allowance. The enabled build lost digital sound on all three viewers in runs 5 and 10, for up to 91.2 and 24.0 seconds respectively. All three builds had sound gaps in these two tight-room trials. Applying the agreed rule switches first copies off and retains the transport correction for withdrawn clip offers.

| Room | Median slowest start, on / off / before (s) | Worst total stalls, on / off / before (viewer-s) | Enabled result |
| --- | --- | --- | --- |
| One strong viewer, three weak phones | 21 / 27 / 26 | 1 / 2 / 5 | Pass |
| Tight, 450 kbit/s host | 22 / 26 / 26 | 200 / 206 / 109 | Fail |
| Mixed uploads, 600 kbit/s host | 22 / 23.5 / 23 | 0 / 0 / 67 | Pass |

Every pooled median stall count was zero. No room cleared the predeclared improvement criterion against both controls and repeat variation. Off and before had comparable median results within their repeat spreads. One disabled tight-room run failed the final sound assertion after all viewers had received picture. The failure is counted under the original no-picture rule. The digital meter followed the generated tone through the normal unmuted player. These are single-Mac room measurements. [Detailed results, per-viewer metrics and traces](../evidence/first-copy-video/2026-12-04/results.md), [sound measurements](../evidence/first-copy-video/2026-12-04/audio-evidence.json) and [matched measurement protocol](../evidence/first-copy-video/2026-12-04/protocol.json).

## Changed by ADR-127

1 December 2026. [ADR-127](127-private-by-default.md) replaces "no limit on the number of people in a streaming room" with four device slots in a private room and eight in an unlocked one. It also keeps automatic copies of posts' video waiting while a live picture is running, including for a viewer whose picture is too slow or out of sight (`posts.holdAutomaticVideoWhileLive`). The measurements above were made before that setting existed.


### Recovery after an interrupted upload

A missing fragment can stop the playable buffer from growing even as peers deliver and verify later fragments. The receiver prioritises the missing fragment and explains the wait. An urgent request can take a slot from work that was waiting to start. When the missing fragment remains unavailable, the receiver focuses requests on one contiguous stretch farther ahead. It rejoins after that stretch verifies and buffers. It reuses the verified initialization object, then plays from the recovered buffer without waiting for the earlier transfer-speed estimate. A manual pause or an explicit Sound or Words choice still takes precedence.

When the authenticated sharer is reachable, each viewer includes that connection within the neighbour limit so the remaining route can seed the room after other source connections close. The scheduler prefers other verified holders. A data-channel sender deadline or cancellation cleanup deadline can close a stalled connection while retaining the authenticated state that lets the room repair it. A valid refusal before an object opens releases only that transfer slot. Protocol faults and permission revocation can invalidate the repair state.

For retained assets already named in the verified current page, the receiver may try the authenticated owner after peers with current offers cannot supply the bytes. This recovery still requires the owner to authorize the exact current page and the receiver to verify the signed asset hash. Existing background post-video priority still applies.

While the sharer is publishing live picture, the separate Sound fallback sends the newest signed audio window to peers with no active audio fetches at most once every two seconds. An authenticated peer requesting an authorized live audio object receives prompt updates for the first six seconds to fill its buffer, followed by at most one signed update per second while its requests continue. If its initial usable audio has moved beyond the signed window, the listening fallback rejoins the current window. A new recording or terminal update sends immediately. The sharer can serve fragments from the last two queued windows to their intended peer for up to four seconds, within each window’s signed expiry and the current recording. The recording pipeline continues to archive each fragment as it arrives.

The fallback fetches audio payloads when a viewer enters Sound or listens with the picture out of sight. A buffering warning or an open choice panel alone consumes only the regular signed metadata updates.

### Late fragments after the upload returns, 2 December 2026

A viewer can receive a newer signed head before an older one over different peer links. If the older head is still valid and identifies a missing fragment within the current playback window, the viewer can use its descriptor. The latest head continues to determine the live edge, expiry and end of the stream. A viewer checks the room signature, epoch, initialization object and media identity before using the descriptor or any matching peer offer.

When a viewer has verified a playable stretch beyond a gap, it gives the missing fragment time to arrive while the current picture plays. If the picture stops, the player can use that local stretch as soon as the grace period ends. A network cooldown applies to downloads. A verified local refill can resume playback and reopen downloads. Explicit pause, Sound and Words choices continue to take precedence.

### Sharing bandwidth with room objects, 2 December 2026

During a broadcast the player reserves bandwidth to start or refill its buffer. Once the buffer is healthy, automatic copies may use gaps between signed live requests. A viewer fetching a post yields its transfer slot at a verified piece boundary when live data needs that slot. The request resumes automatically when live demand clears. A bounded checkpoint retains verified pieces across the interruption. The receiver still verifies the completed object against its signed descriptor.

The shared sender schedules each ordered channel at frame boundaries. Room control and live sound remain available. Live picture frames and slot-closing acknowledgements take precedence over saved-position sound repair and ordinary object data. Already submitted WebRTC bytes can finish. Peers with pending live frames take turns. When live demand subsides, a saved listening position has priority over background copies. Joining a room or starting its stream does not require a post to finish copying.

A confirmed room page can have a signed index small enough to fit in one piece. An index of up to 4 KiB may use a spare receive path while live video uses another peer. After its transfer opens, the receiver may finish that single piece. On the same path, live video gets the next slot. The receiver can keep the validated index metadata until that slot is free. It rechecks the grant and verifies the index before using it to find a photo or clip. Photos and clips may use another peer while the picture is playing with a healthy buffer. On a shared path, an admitted transfer can finish one ordinary piece before the receiver gives the next slot to waiting video. When recent presented frames and the configured startup buffer show sustained playback, a receiver may take one ordinary piece between completed live lookahead requests on a busy peer path. An urgent signed fragment takes the next slot. Falling buffer levels pause further requests. The reservation covers gaps between signed requests and the scheduled network retry. A change in buffer pressure keeps the active copy and its verified progress. Reader preference changes and explicit cancellation still apply. When the source stops or the receiver has enough buffered picture, the receiver wakes waiting copies automatically.

After an upload interruption, a viewer may have a verified fragment beyond a gap. If a limited probe fills the gap and one more signed fragment can finish the playable buffer within the probe’s original deadline, the viewer can fetch that fragment immediately. Where nobody has advertised the missing fragment, a stalled viewer that has just verified later bytes from a peer can make one staggered request to the authenticated sharer. An offer from a neighbour takes precedence. These requests use the same permissions, sender limits and hash checks as other live transfers. The cooldown still applies when no usable payload returns.

## Candidate for initial playback on a slow upload

Keep the ordinary start available, including for viewers already keeping up. If the rate check still holds the initial picture, measure contiguous playable growth at the stationary playhead. In both of the last two eight-second windows there must be at least two fragment durations of growth, allowing 50 milliseconds of media timing variation. Require the normal startup buffer plus the shortfall of the slower window against eight seconds of playback. At half real time, a 20-second starting buffer therefore needs four additional seconds. A gap in growth longer than two fragment durations prevents this start.

For an opening from fragment one, a browser can park at the first media timestamp a few milliseconds after zero. Apply the ordinary opening comparison to the calculated reserve. When the playhead is still at that original timestamp, at most 50 milliseconds from zero, and exactly one continuous range begins there, compare its end with the required reserve using the existing 50 millisecond sample allowance. Keep the actual playable duration for both growth windows, delivery measurements and startup reports. This does not change the fallback at twice the normal buffer, later joins or refills.

A seek, interrupted observation, buffer shrink or leaving picture viewing clears the evidence. Recovery, explicit pause, the delay ladder and the current playback rate retain the ordinary rules. Startup diagnostics record the reason and playable reserve at the decision, so a later player replacement does not have to stand in for the initial event in test results.

For this candidate, adaptive encoding is confined to display sharing. Camera and video-file sharing continue using their original nominal encoder for both live picture and clips. The viewer start rule uses the same contiguous picture check for every host source.

### Deliver the ordinary reserve and restore the first missing piece

During the initial 24 seconds of observed media for an audience, the display sender may lower its live target sooner when four completed uploads show heavy use and insufficient capacity, and distinct original media has taken progressively longer to leave. The sender takes one step on borderline evidence. A severe measured shortage can use the existing floor. Silence and the first completion after a long delivery gap do not establish a speed. The independent nominal-quality recording continues to supply saved clips.

During opening, keep the release’s staggered requests to the sharer so that distinct copies can travel through different viewers. After actual playback begins, a stopped viewer gives the current signed, offered, first missing fragment priority over queued lookahead. A transfer already making progress and a first copy granted for relaying keep their slots. When that same cursor becomes urgent on an active offered request, renew the existing supplier's signed urgency hint at most once every 2.5 seconds. No fetch is needed to renew a hint. The usual reserve, recovery retry, hard-urgent hedging and sender fairness rules apply.

If picture stops after the viewer has presented a frame, give the next contiguous run of signed picture fragments priority over lookahead. The receiver covers at most the normal six-second refill target and keeps the existing transfer limits and relay preference. New refill requests yield when a frame returns or the viewer pauses, goes away or chooses Sound or Words. The room snapshot records activation, requests, verified fragments, ordered appends and resumption for playback testing.

After verified supply stops and the playable reserve drops to ten seconds, a forwarding viewer that has already played picture can retain its existing request for the exact missing fragment from the sharer. The current signed descriptor and the sharer’s offer are required. This can keep an authenticated request ready across a 20-second upload interruption and avoids reacquiring the offer before the first relay copy can flow. The ordinary deadline applies once another peer offers the fragment, playback intent changes or the bounded grace has elapsed. Playback reserve and the initial request order stay on the existing rules.

An admitted connection that again delivers at least two kilobytes of live head messages within one second can carry traffic. Give the retained request a further 1.5 seconds to receive data on its own ordered slot. If that slot remains silent, let the original timeout and retry path run. Progress on a different transfer cannot renew that wait, and the absolute grace still applies.

### Recovery while a constrained sharer still has viewers waiting

The display sharer can lower the bitrate of future live fragments during an interruption. It requires waiting original media, outstanding demand and a sustained gap in delivery progress on a previously constrained path. Per-piece progress prevents a slow active transfer from looking silent. The separate nominal encoder continues to supply saved clips. A constrained sharer admits one live transfer at a time and serves earlier queued fragments while allowing urgent work and aged requests through. Duplicate deferral is bounded so a viewer without another supplier can still get the fragment from the sharer.

When advancing signed media announcements return after a gap, receivers can retry a quiet request for missing playback or protected refill data. A low-reserve receiver prioritises consecutive fragments while retaining staggered source requests. A stalled viewer that has already shown moving picture can resume with two fragments of playable reserve if two fresh consecutive remote deliveries demonstrate sufficient sustained progress. Pause, visibility and explicit sound or text choices retain precedence. Compare both the wait from joining and the interruptions after first picture in steady and cut rooms.

Before first playback, a partially filled ordinary reserve can be held by one missing fragment. When a signed successor shows that the missing fragment is delaying opening, prioritise the current advertised fragment over unstarted lookahead. With a host offer, rotate the prompt source turn among the connected forwarding viewers by signed sequence. Other viewers retain their normal source stagger and can fetch immediately from an available viewer. Membership views may differ or the selected viewer may be inactive, so direct-source fallback stays bounded by the ordinary schedule. Preserve moving transfers and normal playback thresholds. Compare first motion, total time without moving picture and post-start freezes separately.

### An opening request when all alternative relays are slow

A single relay can be serving two viewers at once. A second copy of the last opening fragment can then take several seconds. An earlier missing fragment can also keep a completed later fragment out of the player.

During the second half of the initial programme window, a host with room to help may admit a request it has already received without the ordinary spread delay. Use the configured opening duration and fragment period. With the current 30-second target and two-second fragments this covers sequences 8 through 15. This concerns the opening programme sequence and does not assume a late joiner starts from the first fragment.

Require fresh, matching supplier and receiver observations below programme pace at every other known holder. Require the original picture setting, a host whose measured upload is below the sustained pressure threshold and enough measured throughput to transmit two copies of this particular fragment within its duration. Keep the normal first-copy reservation, active forwarding lead, urgency, slot limit, integrity checks, helper budget and playback reserve. The rule sends no extra offer or download request. Compare the real upload cost of extra completed host replies as well as peer delivery, time through the entire opening and the last moving picture.

## Starting after a long share, 19 December 2026

A chat connection and a moving live player are separate facts. Live video and its sound need the initialization segment from the start of the current share. A room can have recent, verified video fragments and still have nothing the decoder can play.

- Keep the current live segment that initializes the decoder inside the existing device cache budget. Use its exact content hash. A saved clip may release its copy of those bytes without releasing the live player's copy. Ordinary eviction applies to unrelated initialization segments. A new share, stop or room closure ends the exception. Room expiry still applies.
- Send the live capability greeting before replaying room history. A header can arrive by itself. Start at the first signed media sequence actually received, including when a restarted encoder continues at a later number.
- After the configured six-second wait without a header, keep listening for offers. If a complete later fragment has arrived from a peer, allow one direct request to the authenticated host when no peer offers the header. Neither a signed description alone, an existing local copy nor a web copy proves that a peer can deliver. Keep ordinary membership, expiry, verification and upload limits. A later offer can resume playback in the same visit.
- Stop requesting more undecodable picture data once the player has evidence for that repair. Keep automatic media on hold while the player is waiting. Let a chosen clip use an otherwise idle link. An active live request still takes priority.

The change leaves listing, invitation, audio consent, picture settings and the optional web helper unchanged. See [late arrival checks](../verification/live-start-20261219.md).
