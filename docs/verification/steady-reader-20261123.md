# Reader position during live page updates

The November 23 release of [sameend.com](https://www.sameend.com/) serves source `7c594f9e00856381d0f7d99e3c54dd3d5a18b14e` from GitHub Pages commit `c62b31878beed55e0eae9f0a37dbf874fdc2356b`. The live entry page and all 42 manifest assets matched their expected hashes. The JavaScript SHA-256 was `350a29d09584562a998ee8fa8ee4d7002dcb0aef55230d0dc8e9e060f374a4e1`.

The application change is in [PR 516](https://github.com/ezzye/same-end-mark-2/pull/516). [PR 517](https://github.com/ezzye/same-end-mark-2/pull/517) runs the ordinary reader journey and delayed acknowledgement in separate rooms. The final merged commit passed 5,252 Node tests, native memory checks, reproducible static builds and 20 Mac Chrome browser checks.

Two independent Chrome sessions on one Mac used the deployed client and coordinator in an unlisted room. The reader had a 390 × 844 viewport. The host added two generated posts and removed another post above the reader. The reader remained at the same passage through both arrivals, the 20-second head check, and the removal. All remaining cards retained their DOM nodes in newest-first order.

| Action | Sampled frames | Empty viewport frames | Largest reader movement |
| --- | ---: | ---: | ---: |
| Two host posts | 190 | 0 | 0.91 CSS px |
| Healthy coordinator check | 500 | 0 | 0.91 CSS px |
| Owner removal | 104 | 0 | 0.91 CSS px |

On the previous release the same room test replaced all 16 original cards on arrival and recorded ten empty frames at removal. The separate Mac acknowledgement regression measured less than 0.33 CSS px of displacement on the patched client with the reader's draft, focus and text selection preserved. A preliminary combined fixture also observed a connection notice covering the first row during Back to latest when a peer channel closed. That separate interruption was intermittent and its cause remains unconfirmed.

The production test used generated chat and an emulated phone-sized viewport. Network-failure and four-second expiry branches were exercised locally. This release did not require a coordinator deployment.
