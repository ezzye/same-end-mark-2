# Same End

Same End is an open-source, peer-to-peer app for watching together. Share a video browser tab live, chat with friends while you watch, and come back later to clips someone kept. Everyone joins in their browser, and the devices in the room share the picture, sound and posts.

**[Try Same End](https://www.sameend.com/)** · [Read the illustrated guide](https://www.sameend.com/guide/) · [Build from source](BUILD.md)

## Watch the introduction

[![Watch the Same End introduction on YouTube](https://i.ytimg.com/vi/TZ5GrksnnpQ/hqdefault.jpg)](https://www.youtube.com/watch?v=TZ5GrksnnpQ)

Music in the video is [“Everybody Knows” by Ezzye](https://soundcloud.com/ezzye-1/everybody-knows).

## Try it with a friend

1. Start a room and send your friend an invite link. Create a separate link for each friend: the first browser to use a link claims it and can come back with it.
2. On your computer, share the browser tab with the video you want to watch.
3. Your friend can join and chat from a browser on a phone or computer.

To arrange a room in advance, pick a nickname under **People**, then open **Home → Plan a room**. Choose a date and time. Untick **Show it on Home** for an invitation-only plan. Open **Invite people** on its card and send each person their own link using your usual messaging or email app. Guests can add the event to their calendar and reply **Going** or **Can’t make it**. Reopen the card in the browser where you planned it to see their replies.

A public listing helps people find your room. To join, they need an invite from you or your approval of their follow request.

When configured, the [Bunny helper](docs/decisions/141-public-bunny-test.md) can temporarily store a limited share of live video and sound. In a listed room, start sharing and wait for a guest to connect. **Test Bunny** requests one fragment. The host can check what was sent and guests can see what their players buffered. Anyone with a fragment address can fetch that fragment while it remains available.

Same End is in alpha and is for adults aged 18 and over. Tell me what you’re watching, what worked and what could be better. [Share feedback](https://github.com/ezzye/same-end-mark-2/issues/new).

## Keeping a room open

An optional Room Keeper can keep your room and saved posts available after you close your sharing tab, while the keeper stays online. Open **People → Keep a room for longer** in Same End for downloads. [Desktop Room Keeper](apps/room-keeper/) · [Android Room Keeper](apps/android-keeper/)

## For developers

- [Build instructions](BUILD.md) and [browser app and coordinator](apps/family-pilot/)
- [Live streaming and playback behaviour](docs/decisions/126-streaming-mode.md), [architecture decisions](docs/decisions/) and [verification records](docs/verification/)
- [MIT licence](LICENSE)
