# Same End

Same End is a browser-based social app for adults. Start a room to chat with friends, share a programme tab, or return later to a clip someone kept. Friends join in their browser. The devices in the room exchange the picture, sound and posts.

**[Read the illustrated guide to Same End](https://www.sameend.com/guide/)** · [Open Same End](https://www.sameend.com/) · [Build from source](BUILD.md)

[![Same End’s listening-room artwork, with friends around a record player](apps/family-pilot/assets/photos/listening-room-960.webp)](https://www.sameend.com/guide/)

> **Alpha:** live picture starts automatically **muted** when buffered; saved clips and sound posts still require a deliberate Play. Longer or repeated picture stalls now offer **Keep listening**, **Just the words** or **Wait for the picture**. No answer after five seconds selects sound, subject to your sound preference and browser permission; it is not a guarantee of audible output. A listening/reading break offers **Back to picture** when ready. Picture work pauses after ten seconds out of sight without stopping capture; a manual pause remains yours.

The product priorities remain continuous audio unless continuous video is sustainable, then delayed clips alongside audio, with pictures, transcripts and commentary as capacity allows. Trying smaller assets before withholding audio or clips remains a goal. The current feed uses numbered pages, latest last. Successful automated checks and short device trials do not establish continuous whole-event playback, every-network support or editorial acceptance. See [current streaming behaviour and scoped evidence](docs/decisions/126-streaming-mode.md).

[![Actual room setup: name, public listing, admission and photo-preview choices](assets/readme/room-setup-20261130.webp)](https://www.sameend.com/guide/#room)

*Setup screenshot from the 30 November illustrated guide. It contains no room cards, invitations or conversations. Accepted followers can find rooms even when public listing is off.*

**Keeping from Android is now available.** Open **People → Keep a room for longer** for the signed Android 0.1.1 download and checksum. Friends still join in a browser. The [release evidence and setup](https://github.com/ezzye/same-end-source/releases/tag/keeper-android-v0.1.1) cover one Pixel with unrestricted battery use, including screen-off and overnight recovery; an initial morning clip timeout and later successful retries are recorded. They do not qualify every Android device or network.

## See Same End in action

[![Watch the Same End introduction on YouTube](https://i.ytimg.com/vi/TZ5GrksnnpQ/hqdefault.jpg)](https://www.youtube.com/watch?v=TZ5GrksnnpQ)

**[Watch the Same End introduction on YouTube](https://www.youtube.com/watch?v=TZ5GrksnnpQ)**

Try [Same End](https://www.sameend.com/): start a room, share a browser tab and tell your friends what you’re watching. We’d love your feedback: what worked, what could be better, and what are you watching? [Share feedback in the public source repository](https://github.com/ezzye/same-end-source/issues/new).

Music: [“Everybody Knows” by Ezzye](https://soundcloud.com/ezzye-1/everybody-knows). Explore the [public source](https://github.com/ezzye/same-end-source).

## Inside the guide

| Topic | What you’ll learn |
| --- | --- |
| [Inside a room](https://www.sameend.com/guide/#room) | How to start with chat or a shared tab, invite people and choose who can find the room on Home. |
| [Live video](https://www.sameend.com/guide/#video) | How two-second fragments become a buffered live picture, why it starts muted, and what happens on a slow connection. The latest listening/reading break controls are described in the streaming decision linked above. |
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
