# ADR-078: Two presses to share a highlight

Date: 2026-11-19
Status: Proposed patch (owner request, 19 November). Not released. Builds on ADR-065 and ADR-070.

## Context

Sharing a post with its video, sound or picture took many presses and some thought: open the share dialog, choose
the media, write a caption (the box was often empty), press Prepare, download the file, open the site, attach the
file. The owner asked for engaging copy, the media and a link to the room in two presses.

## Decision

The first press is **Share** on the post. The second is where to send it.

1. **The words are ready.** For a highlight that an Editor post tells, the words offered are that post's headline
   and opening. When they are too long to post, the opening is cut back to whole sentences that fit beside the room
   link. Any other source keeps the older rule: it is offered whole or not at all, because later words in a caption
   or transcript may correct the earlier ones.
2. **The media and the room link are prepared on opening**, and again when an edit to the words settles, when the
   person sharing is the source of the media or already has its author's permission. A member without permission
   still asks by pressing Prepare, as before.
3. **Choosing a site hands the media over in the same press.**
   - On a phone, **Share file** passes the video, picture or sound, the words and the link to the phone's share
     sheet together. The app chosen there (X, WhatsApp, Instagram) opens with all of them.
   - On a computer, choosing a site opens it with the words and the room link filled in. In that same press a
     picture is copied to the clipboard, ready to paste into the post, and a video is saved to downloads, ready to
     add. Sound stays link-only on sites that take no sound file.

## What this cannot do

A web page cannot attach a file to a post on X or any other site from a link; only the phone's share sheet can.
So on a computer the media arrives beside the composer (clipboard or downloads) and the person adds it: one paste
for a picture, one drag for a video. Showing the video in the post from the link alone would need a public page and
picture per post served from a server, which the project's rule against a media origin excludes. That is the
owner's decision to change, not this patch's.

Nothing is posted for anyone. The person sends the post on the site.

## Checked

Unit tests with a scripted page (`checks/selected-media-share.test.mjs`, `checks/social-share.test.mjs`): the video,
words and link are prepared on opening; one press on Share file passes all three to the share sheet; an over-long
Editor post is offered as whole sentences that fit X with the real link; transcripts are still never cut; nothing is
prepared unasked without permission; an edit withdraws what was prepared and prepares again; a picture goes to the
clipboard, a video to downloads, and a refused clipboard falls back to saving.

## Not checked

A real browser with a real clip (the test machine cannot capture), a phone's share sheet, the real X composer, and
whether X on a given phone accepts the video and words together from the share sheet.
