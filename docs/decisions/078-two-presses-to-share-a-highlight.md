# ADR-078 — Two presses to share a highlight

Date: 2026-11-19

Status: Implementation candidate. Builds on ADR-065 and ADR-070.

## Context

Sharing a post took several actions to choose a file, write a caption, prepare it and open a social site. The owner asked for usable words, the media and a link back to the room from **Share** on the post and one choice of destination.

## Decision

1. **Share** opens the selected image, sound or video with editable words. The default uses the current Editor headline and a contiguous opening that fits in full sentences when available. Other descriptions and transcripts are offered whole. When no suitable source words fit, the draft invites people to watch, listen or see the moment without making a claim about what happened. A cleared or edited draft is kept.
2. The dialog prepares the selected verified file and the link to the post while the source author’s permission and room access are current. A member without permission can request it through **Prepare selected media**. A source author must have enabled outside sharing. Edits hide the previous caption and its handoff actions immediately. Within their freshness window, the verified file and room-link request can serve the updated caption.
3. **Share file** invokes the device share sheet in the same gesture with the file, caption and room link together when the browser supports that combination. The person reviews the result in the chosen app. Some apps may omit the caption, so the dialog also provides **Copy caption** and **Download media**.
4. Desktop links such as X take the caption and room link to the composer. The same click starts the video download or requests a PNG clipboard write for a still. If the browser declines that clipboard write, **Download media** is available. The person adds the file in the composer.
5. Facebook, Instagram and TikTok visual handoffs start a file download and copy the caption once, leaving the user to create the post, attach the file and paste. Instagram caption URLs are plain text. Web handoffs for audio carry the caption and room link. **Share file** and **Download media** provide the audio file.

Every destination requires the person to review and send the post. Same End hands off locally verified bytes and keeps room media distribution peer-to-peer.

## Verification

The focused scripted suites cover link and file identity, permission and expiry, draft changes and reuse, whole-sentence captions, copy and download failure, and browser activation order. Actual native chooser support and recipient-app handling depend on the phone and app version. A composer intent passes the room link and text where supported. Posting and playback on the destination are separate checks.
