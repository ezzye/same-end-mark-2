# ADR-095 · Send to people first; video leaves privately

22 November 2026. Owner decision. This changes ADR-087 where the two differ.

## Decision

Sharing is a main use of Same End, and most of it is to people the sharer already knows. The share dialog now offers **Send to people** (WhatsApp, Messages, Google Messages, Telegram, Email) before **Post publicly** (X, Bluesky, Threads, Facebook, and Instagram for a picture). The round of sites from ADR-087 covers the public sites only.

**Video is never posted from Same End to a public site, and never leaves with a room link.** A video post has its own **Send video** button. The dialog prepares the file, then offers Download media and, on a phone, Share file. Share file hands the device's share sheet the file alone: no words, no link. Buttons open WhatsApp, Messages or Google Messages so the person can attach the saved file and choose who gets it. TikTok is removed.

**Share** on a video post starts from the post's picture, because Share carries words and the room link.

Send video is offered when anyone in the room holds a copy. The dialog fetches the video if this device has not played it.

## Room cards

A room card on Home carries one button. An open room says **Join room**. A room that is not open says **Ask to join**; the button opens a short note to the host. The host's request card keeps **Let them in here** and **Decline**, and adds **Send them the link**: the room invitation as a WhatsApp message, a text, a Google Messages paste, a Telegram message or an email. The host picks the person in their own app. Same End stores no phone number or address.

## Code

- `src/send-to-people.ts` is the one list of private apps. `social-share.ts` and `invite-send.ts` read it.
- `src/private-video-share.ts` holds the video rule and its words.
- `src/share-download.ts` holds the two browser handoffs: download a file, open a link.
- `src/invite-send.ts` builds the host's send row. `room-directory.ts` takes the invitation as an option.

## Verification

`checks/social-share.test.mjs`, `checks/selected-media-share.test.mjs` and `checks/public-room-link.test.mjs` cover destination order, the file-only video payload, the folded request note and the invitation messages. In the Mac check `checks/social-round-browser.mjs`, two fresh Chrome processes joined a loopback room. The host left outside sharing on at its default. The guest downloaded the exact signed video from that host without playing it or creating a room link. The ordinary Share button opened on the picture. The test intercepted destination navigations and supplied a test share sheet.

On the deployed site, an owner and guest downloaded the same signed video from a generated tab. The Android share sheet on a Pixel 10 Pro XL over Wi-Fi received only that MP4. The test stopped at the chooser. Installed messaging-app delivery and Windows protocol handling remain unverified.
