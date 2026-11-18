# Recovering playback from a saved video copy

On 18 November, two Chromium profiles on a Mac exchanged signed generated clips over a local peer connection. A viewer used Get to save a medium or small representation. With Best picture selected, they pressed Play once. The test introduced the browser's decode-error event on the two mounts of the original, each identified by its actual file digest. The video files were valid. This exercises how the app responds to a decoder error. It does not establish how often native decoders fail.

| Viewer had saved | Previous build played | Candidate played | Peer payload during Play, previous → candidate |
| --- | --- | --- | --- |
| Medium | Remote tiny, 320 × 180 | Saved medium, 960 × 540 | 1,549,645 → 1,387,656 bytes |
| Small | Remote tiny, 320 × 180 | Saved small, 640 × 360 | 1,549,645 → 1,387,656 bytes |

The original download is included in both totals. Each saved-copy recovery avoided all 14 extra peer range requests for the tiny file and its manifest. The candidate presented 12 advancing frames of each saved representation. The exact played bytes matched the saved file. These were complete-file starts, generated media and a desktop browser with a narrow viewport.

The tests also exercise unsupported formats, a signer-bound additional publisher, late verified reads after Pause, offline selection, and a final error when recovery is exhausted. The independent reviewer found no blocking regression and asked for more coverage of offline unsupported media and pause during alternate retrieval. Those cases now run in the focused suite. Storage indexes can still become stale; verification occurs when a saved copy is read.
