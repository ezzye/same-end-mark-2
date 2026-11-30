# Same End

Same End is a browser-based social app for adults. Start a room to chat with friends, share a programme tab, or return later to a clip someone kept. Friends join in their browser. The devices in the room exchange the picture, sound and posts.

**[Read the illustrated guide to Same End](https://www.sameend.com/guide/)** · [Open Same End](https://www.sameend.com/) · [Build from source](BUILD.md)

[![Same End’s listening-room artwork, with friends around a record player](apps/family-pilot/assets/photos/listening-room-960.webp)](https://www.sameend.com/guide/)

## Inside the guide

| Topic | What you’ll learn |
| --- | --- |
| [Inside a room](https://www.sameend.com/guide/#room) | How to start with chat or a shared tab, invite people and choose who can find the room on Home. |
| [Live video](https://www.sameend.com/guide/#video) | How two-second fragments become a buffered live picture, why it starts muted, and what happens on a slow connection. |
| [Streaming objects](https://www.sameend.com/guide/#objects) | How words, pictures, audio and finished clips reach the feed, and how several peers can supply one file. |
| [Local persistence](https://www.sameend.com/guide/#storage) | What the owner signs, what a reader can keep, and when an online Room Keeper can serve a page after the sharing tab closes. |
| [Peer protocols](https://www.sameend.com/guide/#protocol) | How signalling, ICE, STUN, TURN, WebRTC data channels, BitTorrent v1 and signed hashes work together. |

## For developers

- [Browser app and coordinator](apps/family-pilot/) · [architecture decisions](docs/decisions/) · [verification records](docs/verification/)
- [Live stream design and implementation](docs/decisions/126-streaming-mode.md) · [peer engine](apps/family-pilot/src/peer-engine.ts) · [saved-file part scheduler](apps/family-pilot/src/part-swarm.ts)
- [Mac Room Keeper](apps/room-keeper/) · [Android Room Keeper](apps/android-keeper/) · [public source snapshot](https://github.com/ezzye/same-end-source)
- [Standalone guide file](docs/guide/index.html) · [licence](LICENSE)

The guide is a self-contained HTML file. Use **Save HTML** to read it offline or **Share file** to send it. To publish a guide update, copy the reviewed file to `guide/index.html` on the public Pages repository’s `mark2-live` branch and verify the live page. Application assets have their own release manifest.

[Previous README and release chronology](https://github.com/ezzye/same-end-mark-2/blob/24e9f4b559acded60a6dc6a639c187590253ddd2/README.md)
