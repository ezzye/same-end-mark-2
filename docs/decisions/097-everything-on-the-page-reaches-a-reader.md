# ADR-097 · Everything on the page reaches a reader

23 November 2026. Owner report: the sharer can play every video and sound on their own page; on a second MacBook some never play, even hours later, and some pictures may be missing. Nothing on the card says which are playable.

## What was wrong

1. **The page held on to a closed peer engine.** A room makes a new peer engine each time it reconnects. The lasting page took the engine once, when it opened, and kept it. When the owner's room reconnected without the page being replaced (`restoreHostConnection`: a dropped socket, an idle host returning, a laptop waking), the page kept offering its list over chat but every file it tried to hand over failed with "engine closed". Readers got no file from that owner again until the owner reloaded. The owner noticed nothing, because their own cards play from the live clip store.
2. **A reader fetched only eight pictures by itself.** Sound, video and later pictures came only when pressed. Combined with (1), pressing did nothing.
3. **The card said nothing.** A sound or video the device held and one it did not looked the same.

## Decision

Resolve the active peer engine on each transfer. On a reconnect, forget the old peer sessions and request fresh offers. Continue to verify the coordinator revision, the signed list and file hashes. A removed post loses transfer authority as soon as the new head is known.

Readers copy post text first, then pictures, audio and video, newest first within each class. A reader considers every entry in the signed list. One missing object cannot block another. A second willing peer can supply the parts the first lacks. Requests are paced and a background write cannot evict an existing file. A size estimate from one peer applies only to that peer. If an object will not fit, continue with smaller objects. The reader's automatic media preferences apply. A deliberate Get can use verified bytes for playback when a durable store is full.

A filled **Play video** or **Listen** control means this device holds all the file parts or has already assembled the file. An outlined **Get** can ask a connected peer offering the current page. A dashed **Get** waits for a peer. Partial replicas can offer a page, so a page offer alone cannot establish that the peer holds every part. Pictures also show a waiting state. Receiving media never starts playback without a reader action.

A reader with temporary storage off uses a bounded memory store. Longer pages can exceed its capacity. Opening a file across the network requires a reachable copy. Existing signed pages and previously installed keeper bridges remain compatible.

## Verification

Regression tests in `checks/kept-page-replica.test.mjs` cover engine replacement, a page longer than 160 posts, missing files, complementary sparse suppliers, media preferences, limited storage and demand playback. The view and storage checks exercise readiness transitions and native-bridge compatibility. The two-MacBook incident had no client logs, so its specific network history remains unknown.
