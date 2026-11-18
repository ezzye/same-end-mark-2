# Sharing a selected post’s caption and room link

18 November 2026 · SF-02 and SF-07

## Local caption and link checks

The selected media dialog offers **Prepare caption and room link** alongside **Prepare selected media**. The caption action checks the current source, the selected representation and its outward-sharing grant. It prepares the words and a scoped room link to the exact signed parent post. The caption action can complete without a local copy of the selected media. **Copy caption** and the eligible text-sharing destinations become available. Preparing the verified file remains a separate choice.

The focused local Node run passed 69 checks across `selected-media-share.test.mjs`, `social-share.test.mjs` and `selected-post-share.test.mjs`. The new coverage verifies exact-post link binding, zero media reads or Native Share calls from caption preparation, permission denial and expiry, and cancellation on changed selection or dialog closure. It also covers preserving the member's draft through a source correction, withdrawing stale handoffs, restoring keyboard focus and limiting the available destinations to those appropriate for text. The suite exercises the separate verified-file path as well.

In two independent Chrome contexts using the candidate, the receiver chose the unfetched original video on each of two posts. One also offered a local JPEG and the other a local AAC. Both caption-only operations received the exact original-video grant, copied the expected caption and one post-specific link, and added zero peer media requests. Each offered six text destinations. The independent read-through of the narrow dialog found the copy action visible and the destination buttons reachable by scrolling. Preparing each smaller file afterward returned the original signed bytes. An initial run correctly reached the final evidence assertion, which still expected only two lighter-file grants from the earlier test. The rerun checked the exact four post/representation permissions exercised and retained the zero-original-video-request condition. Public receiver verification is recorded separately after release.

## Native Files evidence on the existing release

Stock Mobile Safari on an iPhone 16 Simulator running iOS 27.0 (24A434) loaded the production receiver bundle `/app-1d9a1bb0894a9193.js`. The room was unlisted and contained one source and one receiver. The controlled publisher signed a generated moment with its AAC and JPEG after the receiver joined. Safari joined with automatic video preparation turned off. The receiver used the existing **Prepare selected media** flow and saved each file through **Share file → Save to Files → On My iPhone**. The JPEG's system share sheet exposed **Save to Files** under **View More**.

| Saved file | Verified contents | Bytes | SHA-256 |
| --- | --- | ---: | --- |
| `same-end-audio.m4a` | AAC, 8 seconds | 66,750 | `f653a7709a6c362633511be3923172f54e38c8010efdd99608b59e274fc45530` |
| `same-end-image.jpg` | JPEG, 320 × 180 | 8,770 | `0854c7d03719b03dcd8cc0cc3fbefcdaa6dac53867a2771e6c296d31edaf408c` |

The local Files copies matched the source fixtures and signed digests. During those exports, the source recorded the JPEG object and the AAC manifest and two fragments over the peer connection. It recorded zero requests for the original video manifest or its pieces. The receiver played neither audio nor video. Each copied caption had the appropriate media attribution and one scoped link to the same intended post. The browser offered **Download media** as a fallback. The two saved files came through the native picker.

The first JPEG save wrote the correct image, then Files displayed **The Operation Can’t Be Completed.** with OSStatus error `-8072`. The destination already contained the audio share’s `text.txt` caption. Moving that trial caption and the already-saved JPEG into a separate folder cleared the destination. Re-preparing the JPEG and saving it to the cleared destination wrote the exact JPEG and its caption, and the error did not recur. The repeat is consistent with a same-folder caption filename collision.

## Following the copied link

Pasting the copied JPEG-caption link into the existing Safari tab changed the address. A full reload marked the exact signed parent post as current. The reload restored automatic video preparation to its default on state. The original video became local during this later link check and remained paused. The earlier manual-data exports had already completed before the reload.

Both peers left the room, the source revoked the scoped links, and the owned simulator was removed. This check used generated media and the stock simulator Files picker. Physical iPhone and separate-network acceptance remain open. The run ended without posting to a social service.

## Public caption handoff

Source `49a0875e542c` (PR #428) was published to www.sameend.com in Pages commit `f01dada053b0`. The manifest, all 39 advertised files, the preceding app URL and the coordinator configuration were checked after deployment. The standard suite passed all 2,345 checks, the directory suite all 75, and the local build, type check and document checks passed. The GitHub composer job could not start because of the account's billing restriction.

Two independent Chromium contexts exchanged two signed posts in an unlisted production room. For each post the viewer selected the 263,598-byte original video, which the viewer had yet to retrieve. **Prepare caption and room link** received the correct signed grant. **Copy caption** put the source words and exactly one link to that post on the clipboard. During both operations the receiver issued zero peer media requests. Six text destinations were available, including an enabled X button for the canonical link. Selecting the JPEG or AAC separately and preparing the file yielded the original signed bytes. The peer trace recorded zero original-video requests and zero playback attempts throughout. Both browser contexts closed. The fixture used generated media and manual video preparation, and did not contact social destinations.

## Remembering a viewer’s video choices

The earlier Safari trial found the selected post after a reload, then fetched its original video because both the entry and room checkboxes had been initialised from the HTML defaults. The new handler restores automatic video preparation and the separate key-moments-only setting from two on/off values for this browser profile before room admission. Only an explicit settings change saves a value. Download, Play, Pause, Leave and reconnect retain their existing actions. A browser that rejects a write shows a notice beside the setting. The last successfully saved choice can return when the page is reopened. These preference records contain no room, member, post or media information.

A candidate Chromium receiver set automatic video off before joining an unlisted room with one publisher. It received a signed post and its JPEG, then opened the exact scoped post link in a new tab of the same browser profile and fully reloaded it. In all three phases the receiver had a ready peer and 3.5 seconds to prepare the advertised original. The manual choice remained off. There were zero original-video metadata requests, zero object opens and zero playback starts. Explicit Get requested the video manifest and all five media objects while the player remained paused. After explicit Play the 320 × 180 video advanced from frame 8 to frame 16. The test revoked its direct link, left the room and closed the browser. An earlier baseline probe received the picture but its fixture omitted the expected admission request from the outbound request allowlist. It stopped before it could measure the reload.
