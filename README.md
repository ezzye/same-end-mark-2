# Same End

Same End is an open-source, peer-to-peer app for watching together. Share a video browser tab live, chat with friends while you watch, and come back later to clips someone kept. Everyone joins in their browser, and the devices in the room share the picture, sound and posts.

**[Try Same End](https://www.sameend.com/)** · [Search listed rooms](https://www.sameend.com/rooms/) · [Read the illustrated guide](https://www.sameend.com/guide/) · [Build from source](BUILD.md)

## Watch the introduction

[![Watch the Same End introduction on YouTube](https://i.ytimg.com/vi/TZ5GrksnnpQ/hqdefault.jpg)](https://www.youtube.com/watch?v=TZ5GrksnnpQ)

Music in the video is [“Everybody Knows” by Ezzye](https://soundcloud.com/ezzye-1/everybody-knows).

## Try it on your own

One kick for promotion. On [Home](https://www.sameend.com/) press **Play sample room**. Watch from behind the goal, pick **Goal** or **Save**, then see the replay. **Challenge a friend** sends just your prediction. The [match is real](apps/family-pilot/assets/sample/CREDITS.md). Sample chat is fictional and your replies stay in the sample.

To share the challenge publicly, post [sameend.com](https://www.sameend.com/). [Campaign links](https://www.sameend.com/?utm_source=matchday) also work. A visitor can play without a host or an invitation. Send private room links separately, exactly as copied. [Social link examples and checks](docs/verification/social-challenge-links-20261219.md).

Use the magnifying glass to [search listed rooms](https://www.sameend.com/rooms/) by name, host or topic. Click the title for a public link or **Open room** to see your entry options. A public listing can appear in web search. Posts and private invitations stay out of the search page.

Open the [football TV guide](https://www.sameend.com/?guide=football) on Home. Choose a TV country and search for a club or channel across the next six days. Set the clock separately in **Filters**. Expand a match to compare countries or suggest a correction. Scores start hidden. This is [our unofficial guide](apps/family-pilot/docs/football-guide.md). A channel marked **Try** is a suggestion to check.

## Try it with a friend

1. Enter a room name and choose **Start a room**. Type a name or social handle in **Invite someone** if you want a label. Use **Copy room link** or **Share room** once per person. Send each link privately.
2. On your computer, share the browser tab with the video you want to watch.
3. Your friend can join and chat from a browser on a phone or computer.

Joining partway through a programme? The live picture gets first priority. Choose **Turn picture sound on** to listen. You can play a saved video while the player tries to reconnect. If a room opened before the [late arrival fix](docs/verification/live-start-20261219.md) stays at zero, the sharer may need to reload and start sharing again when convenient.

To arrange a room in advance, pick a nickname under **People**, then open **Home → Plan a room**. Choose a date and time. Untick **Show it on Home** for an invitation-only plan. Open **Invite people** on its card and send each person their own link using your usual messaging or email app. Guests can add the event to their calendar and reply **Going** or **Can’t make it**. Reopen the card in the browser where you planned it to see their replies.

### Who will see my next room?

New rooms start private. To list one, open **Hosting settings**, confirm the rights undertaking and select **List publicly on Home and in web search**. The public title, host display name and description become searchable. Under **Room settings → Room access**, **Unlist room** withdraws it from Same End search on the next refresh. Search engines may keep earlier results until they revisit the page. [How search works](docs/decisions/151-listed-room-search.md)

The first browser to use a personal room or calendar invitation can come back and becomes a follower when both browsers finish saving the follow. You can then see each other under **People**. Followers can find your later rooms even when you leave them off Home. Keep using the same browser profile.

**Check the recipient before sending.** Your label stays in your browser. It cannot verify who opens the link. If someone forwards an unused invitation, the first person to use it can become your follower. Avoid group chats and public posts. Removing a follower changes future access when the update reaches each room. An already open connection and a separately issued invitation can still work.

For someone you know through social media, set **Your question for new followers** in Room settings. For example, ask “Which Bluesky handle should I message?” Check their answer with them directly, then choose **Accept**, **Ignore** or **Block** under People. Anyone who sees the room card can read the question. The service can read answers, so avoid sensitive details. A card or member link still requires approval. A host’s shared post gives one browser entry to that room only. [How invitations and follow requests work](docs/decisions/142-personal-invitations.md).

When configured, the [Bunny helper](docs/decisions/141-public-bunny-test.md) can temporarily store a limited share of live video and sound. In a listed room, start sharing and wait for a guest to connect. Under **Connection and transfers**, **Test Bunny** requests one fragment. The host can check what was sent and guests can see what their players buffered. Anyone with a fragment address can fetch that fragment while it remains available.

Same End is in alpha and is for adults aged 18 and over. Tell me what you’re watching, what worked and what could be better. [Share feedback](https://github.com/ezzye/same-end-mark-2/issues/new).

## Keeping a room open

**Using a Mac with Apple silicon?** [Room Keeper 0.1.3](apps/room-keeper/README.md) includes a dependency update. You can close the app window and keep serving saved posts while your Mac stays awake. [Check the installer, update an existing copy or pair for the first time](apps/room-keeper/README.md#apple-silicon-mac--013). This build uses an ad hoc signature and has no Apple notarisation.

**Using two browsers**

1. Choose **Keep room** by the room name. Switch on **Keep on this device** to save a copy and get a **Resume** button on Home.
2. To close the host browser, choose **Pair another device**. Scan with your other device or open the one-use pairing link there. Press **Keep on this device**.
3. Wait for **Online** and the right saved count beside the new device. Leave that device awake with its tab open. Close the host browser, open a fresh visitor link in another profile and try a video. **Ready** on the keeper means a visitor has just confirmed the current page over a working peer connection. [How we check this](docs/verification/keeper-recovery-20261219.md).

Keep your original browser profile to manage the room. You can **Remove** a device at any time. Pairing keeps your listing choice unchanged. [How it works, including running on the same computer without a visible window](docs/edge-room-keeping.md).

Optional [desktop](apps/room-keeper/) and [Android](apps/android-keeper/) keepers are also available through **People → Keep a room for longer**.

## For developers

- [Build instructions](BUILD.md) and [browser app and coordinator](apps/family-pilot/)
- [Live streaming and playback behaviour](docs/decisions/126-streaming-mode.md), [architecture decisions](docs/decisions/) and [verification records](docs/verification/)
- [MIT licence](LICENSE)
