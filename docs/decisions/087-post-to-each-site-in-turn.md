# ADR-087 · Share one post to several sites

21 November 2026. ADR-095 changes this: video is no longer offered to any site, TikTok is removed, and private apps come first. This decision applies to the social buttons on chat messages, Editor posts and selected programme media.

## Sharing journey

Prepare the words and room link once. Choose X, Bluesky or Threads in turn. WhatsApp, Telegram and Facebook follow. Instagram is available for pictures and video, and TikTok for video. The dialog remembers which destinations the person selected and highlights the next available one. The person decides whether to post in each destination.

A browser can suppress a popup. Progress records a site selection, and each button can be pressed again. For destinations with a text intent, Same End supplies the complete prepared words and link. Other destinations need a paste or a manual attachment. The full signed post reference stays in the link. Same End neither logs in to social accounts nor observes publication.

## Files

- **Video.** Same End requests one download for the round. Each destination uses that file. A manual download remains available if the browser or person cancelled the first request.
- **Picture.** Destinations that accept a prefilled caption get a fresh clipboard picture for pasting. If the browser cannot copy it, the person can download it. A destination needing a pasted caption uses a file download instead, so the two clipboard writes do not overwrite one another.
- **Sound.** For X, Bluesky and Threads, Same End makes a local H.264 video with a neutral cover and the selected audio. The AAC packets retain their original timing. The original audio file remains available to WhatsApp, Telegram and the device share sheet. If conversion is unavailable, the dialog explains which form can be shared.
- **Downloads.** Suggested filenames include a short identifier from the signed representation. The original and smaller video, different highlights, and the original sound and its video copy are distinguishable. The browser chooses the final path.
- **Phones.** Share file uses the device share sheet when it supports the prepared file and text together. The selected app controls which fields it retains.

## Returning to Same End

The round belongs to the prepared words, signed link and selected file identity. Renewing a grant for the same item can preserve the round. Changing the words or file starts a fresh round. Closing the dialog ends it. Returning from another site can require a fresh room link and a fresh export grant. Handoffs still require a current selection and valid authority. Renewing preparation never opens the next site automatically.

## Verification

The social sharing and selected-post tests cover destination order, selection progress, retries, replacement media, short-lived permissions and protected drafts. The audio export tests check packet equality, codec, timing, cancellation and input limits. The Mac browser check `checks/social-round-browser.mjs` exercises signed posts, popups, file downloads and decoding with generated content. Its destinations are intercepted so no room invitation is published.
