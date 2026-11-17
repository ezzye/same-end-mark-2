# ADR-065 — Post to social sites from any device

Status: patch on `2fdbfb4` (PR #325), 16 November 2026. Not merged, deployed or released. Component checks and one headless-browser run. **No social site was opened or posted to in testing**; the link formats come from each site's published sharing URLs and have not been exercised end to end.

## Owner decision

It should be easy to repost posts from Same End to public social media such as X and Instagram, with a link back to the room. The Share button on a MacBook offers none of X, Instagram, Facebook or TikTok.

## Why the existing button fell short

"Share text" hands the text to the device's own share sheet. On a phone that lists the installed social apps. On a Mac it lists what macOS offers, which does not include those sites.

## Decision

Every share dialog (an Editor post, a member's own post, a clip, picture or sound) gains **Post to social**. Once the share text is prepared it shows ordinary links, one per site. Each opens that site's own compose page in a new tab with the text and the room link filled in where the site allows. Nothing is posted for the person, no social script or tracker is loaded, and no account is connected.

| Site | What opens | Text filled in |
|---|---|---|
| X | `x.com/intent/tweet` | Words and room link |
| WhatsApp | `wa.me` | Words and room link |
| Threads | `threads.net/intent/post` | Words and room link |
| Bluesky | `bsky.app/intent/compose` | Words and room link |
| Telegram | `t.me/share/url` | Words and room link |
| Facebook | `facebook.com/sharer` | Room link only; the words are copied for pasting |
| Instagram | instagram.com | Nothing; words and link are copied for pasting |
| TikTok | tiktok.com/upload | Nothing; words and link are copied for pasting |

For a clip, **Save the clip file** sits beside the links, for the sites that need the video uploaded by hand.

The links are built from the prepared text on screen at that moment. If the text is edited afterwards the links refuse to open until it is prepared again, so what is posted is what the person approved.

## Limits that are the sites' own

- **Instagram and TikTok accept nothing from another web page.** They need a picture or video chosen inside them, and a link in an Instagram caption cannot be tapped. The most this can do is copy the text and link, offer the clip file, and open the site.
- **Facebook** takes only a link from another page. The room link carries the room and post in the part after `#`; whether Facebook keeps that part when it builds its preview has not been tested. If it drops it, the link opens the homepage rather than the room.
- **X** counts the link as 23 characters; the existing length line in the dialog still applies.
- A text-only Editor post has no picture to give Instagram or TikTok. A generated picture card for such posts is not built.

## Consequence the owner accepts

The room link in a public post lets anyone who sees it join that room, up to the room limit, until the host turns shared links off.

## Checks

`checks/social-share.test.mjs` (link formats; the full room link, fragment and post reference included, survives encoding; no link, no targets). `checks/editor-share-newcomer-browser.mjs`: in Chromium the dialog offers the eight sites as new-tab links without referrer, the X link carries the room link for the selected post, and a link built from text that has since changed does not open.

## Selected files in the X composer, 17 November 2026

For a prepared image or video, the social destinations explain that the person can use the existing permission-checked Download media action before attaching the file in X. Selecting X only prepares the words and room link. A separate audio file can be reached through the room link. The duplicate file-download control has been removed. Old destination buttons and delayed clipboard results cannot replace a newer prepared selection. [Composer and selected-file evidence](../verification/x-selected-video-20261117.md).
