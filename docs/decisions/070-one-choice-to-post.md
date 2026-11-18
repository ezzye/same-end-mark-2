# ADR-070: One choice to post

Date: 2026-11-16
Status: Accepted (owner decision, goal "Open, easy, useful, entertaining"). Builds on ADR-065.

## Decision

1. Opening "Share" on a post prepares the words and the room link without a "Prepare" press, and shows the social
   sites at once. An edit withdraws the links immediately and rebuilds them when typing settles (0.7 s).
2. A passage is too long for a post on X. The words offered are the headline and the opening of the passage, in whole
   sentences, within about 230 characters. The sharer can still edit them.
3. The page declares `og:type`, `og:url` and `twitter:card` beside the existing title, description and picture, so a
   pasted room link shows a card.

## Not done, and why

- A link preview cannot be specific to a room or post. The room id travels in the URL fragment, which is never sent
  to a server, and the site is static. Every link shows the same Same End card.
- A web link to X, Threads, Bluesky, WhatsApp or Telegram cannot attach a file. The clip travels only through the
  phone's share sheet or as a saved file the person adds (ADR-065). The room link is what carries the clip: it opens
  the room at the post, where the clip plays.

## Sending a media post’s caption and room link

A viewer on a slow connection can choose **Prepare caption and room link** in the media share dialog. This requests the source author’s permission for the exact selected representation and generates a link to the post. It uses the same checks for the caption, room, source, selection and expiry as file preparation. It does not read peer media, allocate a media file, or start playback. The viewer can copy the prepared words and link, or choose a text-capable destination. A destination that requires an attachment belongs to the file-sharing route. **Prepare selected media** remains available when the viewer wants the file as well. Social destinations only appear after preparation.
