# ADR-087 · Post to each site in turn

21 November 2026. Applies to the three share dialogs (a clip or photo, an Editor post, a chat message). Proposed patch.

## Why

The owner prepares one post and wants it on X, then Bluesky, then Threads, in a few presses. Sharing worked but was hit and miss: the dialog did not show which sites were done, every site started another download of the same video, and the next step was left to the person.

## Decision

A prepared post is one round of sites. The dialog stays open through the round and keeps the person's place.

- **Order.** X, Bluesky, Threads, then WhatsApp, Telegram, Facebook, Instagram and TikTok.
- **One press a site.** Pressing a site opens its composer with the words and room link filled in, as before. The site is then ticked, the next site is marked and takes the focus, and a line reads "Opened: X. Next: Bluesky." The message for the site just opened ends "When it is posted, come back for Bluesky."
- **The file is saved once.** A video, or a picture where it cannot be copied, is downloaded on the first site only. Later sites say "Attach same-end-clip.mp4, already saved on this device". A picture that can be copied is copied afresh for each site, ready to paste.
- **Sound.** WhatsApp and Telegram take a sound file, so it is saved once for them. X, Bluesky and Threads do not accept sound files in a post; they carry the words and the room link.
- **The round belongs to the post as prepared.** Redrawing the same post keeps the ticks. Changing the words or the media starts a new round.

Nothing is posted for anyone. A tick means the site was opened from here, not that the post was sent: the app cannot see the other site.

## Limits

- A web page cannot put a file into another site's composer. The person still pastes the picture or attaches the saved file in each site. On a phone, "Share file" hands words and file together to one app at a time.
- Sound cannot be posted to X, Bluesky or Threads as sound. Turning sound into a short video with a still picture would allow it and is not built.
- Instagram and TikTok open their own upload page; the caption is copied for pasting.

## Verification

`checks/social-share.test.mjs` covers the order, the ticks and next-site marking, the round surviving a redraw and restarting on changed words, one download for three sites, a fresh picture copy per site, and sound files for the two sites that take them. The media dialog was driven in Chromium through X and Bluesky. No real post was made and no real site's composer was checked in this change.
