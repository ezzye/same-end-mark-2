# Playing a highlight after its original peer leaves

On 17 November 2026 the production application received [PR #361](https://github.com/ezzye/same-end-mark-2/pull/361). The merged source was `f69bd3e4`, Pages was `95fbc796`, and the browser bundle was `/app-f9a331e215ca8b16.js`. The ordinary public manifest and all 38 assets matched their staged bytes. The previous browser bundle was still served. Public coordination and commentary configuration and both cross-origin preflights passed. This frontend release used the existing coordinator and AI gateway.

## Supplier departure

The predeclared trial used Chrome for Testing 156.0.8078.4 on a Mac, three peer engines in one page, real WebRTC data channels and app clip rooms. The test published a signed 640×360 original and a separately encoded, signed 320×180 version. The original supplier left after the receiver had one verified 16 KiB media piece from the 693,000-byte media fragment. A second participant held the smaller version. The test checked the selected representation, hashes of both returned fragments, playback state before a click, decoded frames and pixel changes.

| Trial | Result |
| --- | --- |
| Previous release, signed alternate available | Failed at the representation check. The app selected the unfinished original after the smaller copy was advertised. |
| Candidate, same conditions | Passed. The receiver fetched the smaller copy from the second peer. The 790-byte initialisation and 116,075-byte media fragments matched the signed descriptors. A trusted Play click produced 17 decoded frames and 243 changed sample pixels across 0.255 seconds. |
| Candidate, no alternate | The original became unavailable. The receiver retained the verified media piece, and playback stayed paused. |

Each guarded run cleaned up its owned browser. Signaling was local to the browser fixture. The generated clips were silent. The controlled failure used the app’s transfer and progressive media components. The public app check below used the normal homepage, feed and player.

## Regression and review

The type check, build, 2,006 standard tests and 76 directory tests passed. Component regressions exercised both representation directions, fresh advertisements after reconnect, completion from the alternate, continued ownership of an in-flight transfer, admission under memory pressure, and opening the exact local copy paused. The saved-position check issued no network download and did not substitute a different file. Run the focused assertions from the app directory with `node --test checks/clip-rendition-room.test.mjs checks/clip-fallback-room.test.mjs checks/clip-viewer-offline.test.mjs`.

The independent reviewer caught an early implementation that selected a remote alternate even when its reservation would exceed the room’s memory budget. The final selector checks staging capacity and preserves the partial. A separate shared capacity limit for additional publishers can still defer an otherwise valid download at admission time. No claim here treats an advertised or partially received asset as playable.

## Public homepage and playback

The first production run timed out after 30 seconds while clicking Share a tab on the homepage. It cleaned up without creating a test room. That run did not collect the browser configuration response, so the cause is undetermined. The repeat used the same public build and user actions with additional failure diagnostics. The configuration request returned HTTP 200. The sharing Mac captured a generated moving tab with sound from the public homepage. Two viewer contexts on the same Mac opened its private invitation. Both loaded the new fingerprint, received the same automatic video post, and stayed paused until Play was pressed. Chat arrived between the viewers. Each decoded nine 640×360 frames in the playback sample. Their incoming peer object channels carried 834,913 and 834,931 bytes respectively. The browser reported no page errors and closed cleanly.

This public journey checked ordinary room creation, P2P transfer and deliberate playback. The supplier departure was introduced separately in the matched local trial. Audio output was not measured in either test. For this release the physical Pixel had Wi-Fi off, an active cellular route with the 5G non-standalone radio indicator and a locked screen. It did not participate in the public browser trial. The [earlier 100-minute Mac and Pixel run](mac-pixel-natural-renewal-20261116.md) records post-renewal clips, writing and scores on its own release. Family-event acceptance remains open.
