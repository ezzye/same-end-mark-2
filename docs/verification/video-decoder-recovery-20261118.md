# Recovering playback from a saved video copy

On 18 November, two Chromium profiles on a Mac exchanged signed generated clips over a local peer connection. A viewer used Get to save a medium or small representation. With Best picture selected, they pressed Play once. The test introduced the browser's decode-error event on the two mounts of the original, each identified by its actual file digest. The video files were valid. This exercises how the app responds to a decoder error. It does not establish how often native decoders fail.

| Viewer had saved | Previous build played | Candidate played | Peer payload during Play, previous → candidate |
| --- | --- | --- | --- |
| Medium | Remote tiny, 320 × 180 | Saved medium, 960 × 540 | 1,549,645 → 1,387,656 bytes |
| Small | Remote tiny, 320 × 180 | Saved small, 640 × 360 | 1,549,645 → 1,387,656 bytes |

The original download is included in both totals. Each saved-copy recovery avoided all 14 extra peer range requests for the tiny file and its manifest. The candidate presented 12 advancing frames of each saved representation. The exact played bytes matched the saved file. These were complete-file starts, generated media and a desktop browser with a narrow viewport.

The tests also exercise unsupported formats, a signer-bound additional publisher, late verified reads after Pause, offline selection, and a final error when recovery is exhausted. The independent reviewer found no blocking regression and asked for more coverage of offline unsupported media and pause during alternate retrieval. Those cases now run in the focused suite. Storage indexes can still become stale; verification occurs when a saved copy is read.

## Production

[Source PR 466](https://github.com/ezzye/same-end-mark-2/pull/466) merged at `3bb1150d`. [Pages commit 59344ec9](https://github.com/ezzye/same-end/commit/59344ec973feaf6ad4fd6b3b896850e7ec876954) served the frontend bundle beginning `fa9a857042d289a9`. All 39 static assets matched their expected digests and sizes, and the previous fingerprinted bundle remained available. This release changed the browser app only. The complete Mac application suite passed 2,450 tests, directory coverage passed 75, and the composer browser trial passed all 11 cases.

The first public trial used the supported complete-file startup option to identify each file by its exact bytes before it reached the native decoder. Two Mac Chromium profiles used a real unlisted room and its peer channel. The viewer saved the medium file in IndexedDB. One deliberate Play fetched the original. The test supplied two decode-error events on verified original mounts and then let the saved file play normally. The actual medium Blob matched the expected file. It showed 12 advancing frames at 960 × 540. The peer supplied the original in 88 ranges totalling 1,387,656 bytes including its manifest. The tiny file was never opened. Both participants left and the test browser and media fixtures were removed.

A second production room used the ordinary homepage URL with no startup override. The coordinator did not enable progressive startup for that room. The browser used its normal complete-file Blob path. One Play again recovered to the exact saved medium file, with 12 advancing frames and no request for the remote tiny copy. Neither production room exercised an in-progress MediaSource decode failure.

### Physical Android viewer

A Pixel 10 Pro XL running Chrome 157 opened the regular production URL with Wi-Fi off. Android reported LTE with the 5G non-standalone indicator. The selected UDP peer path matched the cellular interface. The Mac sent the clip over WebRTC; USB carried the test controls. The phone's temporary disk-copy setting was off. The first trial stopped before Play because the test expected an IndexedDB record. It closed its room and restored the device. The repeated trial left that preference intact and verified the exact complete copy held by the open tab.

One touch selected the original. After the two controlled decoder errors, the Pixel played the exact previously received medium file (701,408 bytes) at 960 × 540. Playback advanced 12 frames in 0.412 seconds and sampled pixels changed. Only the original's 88 ranges were requested during Play. The medium and tiny files accounted for zero further requests. The room used complete-file startup by default. Both devices left the unlisted room, the dedicated phone tab closed, and its existing tabs, preferences and USB routes were preserved.

This trial measures picture recovery after a controlled failure and leaves post-restart retention and progressive startup for separate checks. The [earlier Spain–England trial](retained-highlight-cellular-20261118.md) includes the owner's independent confirmation of audible football sound from the phone after the original sharer left.
