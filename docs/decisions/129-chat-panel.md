# ADR-129 · A chat panel in the room

2 December 2026. Owner request: the small message box beside the feed, with chat appearing only between posts in the feed, was not encouraging people to talk. It should be a proper chat area like live chat on YouTube or WhatsApp: good to look at, easy to read, with nicknames and easy emoji.

## Decision

The room composer (`#room-composer`) becomes the chat panel. It holds the conversation and the message box together.

| Part | Behaviour |
|---|---|
| Message list | Every accepted chat message and reply, oldest first. Your own on the right. Other people get a coloured nickname and an initial badge. The host is marked **Host**. Each message shows its time. |
| Grouping | A run from one person within five minutes shows the nickname once. |
| Emoji | A quick row of eight, led by the ones last used on this device, and a picker of about 130. An emoji goes in at the caret. One to three emoji sent alone show large. |
| Sending | Enter or **Send**. The 280-character limit, the nickname rule and attachments are unchanged. |
| Reply | **Reply** on someone else's message marks the box as replying. The sent message quotes the original. It is the same signed reply the feed already carries. |
| Following | The list stays on the newest message. If you have scrolled back it stays where you are and a **new messages** button appears. Sending your own message returns you to the end. |
| Desktop, 920px and wider | The panel stands beside the feed, 31% of the room and at least 300px wide, as tall as the window allows, and stays in place while the feed scrolls. |
| Phones and narrow windows | The panel sits above the feed with a list of limited height. Once it is scrolled out of view a **Chat** button shows the number of unread messages and opens the chat over the whole screen, sized to what the keyboard leaves. |

The panel sends through `feed.send`. It reads accepted messages from `feed.entries` and, on a lasting page, also reads available text posts and replies from the verified page. The panel orders them by the original message time, with the observed arrival time as a fallback. Recently used emoji are kept in `localStorage` under `same-end-chat-emoji`.

## What did not change

Chat messages still also appear in the room feed, with their Delivery, Reply, Report, Keep and Remove controls. Report and the owner's Remove remain there. A post the owner removes from a lasting page leaves the panel too, because the panel shows only messages the page shows.

Taking plain chat out of the feed is a separate decision. It changes paging ([ADR-110](110-the-feed-is-pages.md)), replies to posts, room questions, Report and Remove, and the browser checks that find chat in the feed.

## Limits

- A reply needs at least one connected person, as replies in the feed do. A host alone in a room can post but not reply.
- Colours are given per conversation on each device. Two devices can show the same person in different colours.
- The panel shows up to 200 available messages. When live and saved copies exist, the live copy supplies the delivery state. Returning readers can see a message from an earlier live session if its words still exist on the lasting page. Older saved copies can lack a role, so they show a nickname without a host badge.
- Links in a message are shown as text in the panel. The feed still brings a pasted link in.
- On a phone, the browser's Back button leaves the room from full-screen chat, as it does anywhere else in a room. Close is the ✕ at the top of the panel.
- The desktop side column is now at least 300px (it was 250px). `checks/room-composer-browser.mjs` asserts the new width.

## Checks

- `checks/chat-panel.test.mjs`: grouping, quoting, emoji detection and insertion, colours, the quick row, the emoji set, behaviour without a real page, and the page markup.
- `checks/chat-history-reopen-browser.mjs` tests closing both tabs, returning after live session expiry, reading the conversation and its reply, and posting again.
- `checks/chat-panel-browser.mjs`: a host on a desktop, a guest on a phone and a second guest on a desktop, through the ordinary controls on local loopback.

### Sending with the keyboard open, 3 December 2026

On Android Chrome the page asks the browser to resize the layout when the keyboard opens. The inline composer also uses the readable space above the fixed navigation when it brings a focused input and its Send button into view. Full-screen chat has its own viewport sizing.

In a private local test room on a physical Pixel 10 Pro XL, a native tap sent a reply on the previous release. Its automated click timed out with the keyboard open. With this change, three successive keyboard-open taps each delivered exactly one message to the other browser and cleared the draft. The ordinary automated click also succeeded. A separate WebKit 26 phone-layout check verified that the bottom People tab no longer covered Send at a viewport height of 435 pixels. That check used macOS WebKit emulation.
