# Verified post fragments

Joining a room enables media forwarding, including on mobile data. The viewer can turn off sharing in the room preferences. Playback still requires the normal playback action. Room members exchange media over WebRTC data channels. An ICE configuration can include an authenticated TURN relay for an encrypted peer connection.

## Video

A signed clip card commits to the video manifest. During download, the player validates each complete media object against its descriptor and advertises its index with `clip-fragments`, the clip ID and manifest digest. A peer may serve an object while its reservation, room membership, card, forwarding permission and cached object are current. A partial inventory never advertises a complete or playable clip. The receiver spreads its starting index by member rank, checks each fetched object, and assembles the original manifest order.

## Audio posts

Audio larger than 64 KiB can carry a signed `clip-audio-fragment-card`. It binds the fragment manifest to the signed audio card and its complete SHA-256 digest. A `clip-audio-fragment-have` message advertises verified indices. Chunk size is 64 KiB with a shorter final chunk. The receiver verifies each chunk and the reassembled audio before media inspection and playback. Smaller audio and older peers use the complete signed audio descriptor. Live programme audio uses its existing timed objects.

## Recovery

A receiver prefers a connected, incomplete holder that advertises the required object. It can fall back to a complete holder. While another supplier is available, the attempt checks for twelve seconds without new verified bytes or under 64 KiB of verified progress in a thirty-second window for an object that large. A temporarily unavailable partial supplier cools down for thirty seconds during that download. Transfer cleanup and revalidation govern reuse of staged pieces. Invalid content terminates that integrity check. Inventory expires, and room exit revokes serving. Completion requires a reachable source for every missing byte.

## Reproduce

Run from `apps/family-pilot` with dependencies, Chrome, ffmpeg and the standard local build assets.

```sh
npm run check
npm run build
npm test
node checks/auto-fragment-load-browser.mjs .local/fragment-load 1,4,7 original,swarm 2
```

The load test creates signed generated media, starts simultaneous viewers with empty caches, and caps each participant's aggregate binary upload. Both arms verify the final files and exercise browser playback. It records application-engine byte counts, excluding IP, DTLS and retransmission overhead. The `original` arm permits completed holders to serve and suppresses partial inventory and staggered starts. The `swarm` arm enables both.
