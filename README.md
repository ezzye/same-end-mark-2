# Same End

Same End is an open-source, peer-to-peer app for watching together. Share a video browser tab live, chat with friends while you watch, and come back later to clips someone kept. Everyone joins in their browser, and the devices in the room share the picture, sound and posts.

**[Try Same End](https://www.sameend.com/)** · [Read the illustrated guide](https://www.sameend.com/guide/) · [Build from source](BUILD.md)

## Watch the introduction

[![Watch the Same End introduction on YouTube](https://i.ytimg.com/vi/TZ5GrksnnpQ/hqdefault.jpg)](https://www.youtube.com/watch?v=TZ5GrksnnpQ)

Music in the video is [“Everybody Knows” by Ezzye](https://soundcloud.com/ezzye-1/everybody-knows).

## Try it with a friend

1. Start a private room. Type a name or social handle in **Who is this invitation for?** if you want a label. Use **Copy room link** or **Share room** once per person. Send each link privately.
2. On your computer, share the browser tab with the video you want to watch.
3. Your friend can join and chat from a browser on a phone or computer.

To arrange a room in advance, pick a nickname under **People**, then open **Home → Plan a room**. Choose a date and time. Untick **Show it on Home** for an invitation-only plan. Open **Invite people** on its card and send each person their own link using your usual messaging or email app. Guests can add the event to their calendar and reply **Going** or **Can’t make it**. Reopen the card in the browser where you planned it to see their replies.

### Who will see my next room?

The first browser to use a personal room or calendar invitation can come back and becomes a follower when both browsers finish saving the follow. You can then see each other under **People**. Followers can find your later rooms even when you leave them off Home. Keep using the same browser profile.

**Check the recipient before sending.** Your label stays in your browser. It cannot verify who opens the link. If someone forwards an unused invitation, the first person to use it can become your follower. Avoid group chats and public posts. Removing a follower changes future access when the update reaches each room. An already open connection and a separately issued invitation can still work.

For someone you know through social media, set **Your question for new followers** in Room settings. For example, ask “Which Bluesky handle should I message?” Check their answer with them directly, then choose **Accept**, **Ignore** or **Block** under People. Anyone who sees the room card can read the question. The service can read answers, so avoid sensitive details. A card or member link still requires approval. A host’s shared post gives one browser entry to that room only. [How invitations and follow requests work](docs/decisions/142-personal-invitations.md).

When configured, the [Bunny helper](docs/decisions/141-public-bunny-test.md) can temporarily store a limited share of live video and sound. In a listed room, start sharing and wait for a guest to connect. **Test Bunny** requests one fragment. The host can check what was sent and guests can see what their players buffered. Anyone with a fragment address can fetch that fragment while it remains available.

Same End is in alpha and is for adults aged 18 and over. Tell me what you’re watching, what worked and what could be better. [Share feedback](https://github.com/ezzye/same-end-mark-2/issues/new).

## Keeping a room open

An optional Room Keeper can keep your room and saved posts available after you close your sharing tab, while the keeper stays online. Open **People → Keep a room for longer** in Same End for downloads. [Desktop Room Keeper](apps/room-keeper/) · [Android Room Keeper](apps/android-keeper/)

## For developers

- [Build instructions](BUILD.md) and [browser app and coordinator](apps/family-pilot/)
- [Live streaming and playback behaviour](docs/decisions/126-streaming-mode.md), [architecture decisions](docs/decisions/) and [verification records](docs/verification/)
- [MIT licence](LICENSE)
