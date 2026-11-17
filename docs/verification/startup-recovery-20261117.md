# Restoring the homepage after an interrupted settings read

On 17 November 2026 [PR #363](https://github.com/ezzye/same-end-mark-2/pull/363) was merged as `b103c092` and published as Pages `0c1ab6cb`. The normal public manifest and its 38 assets matched the staged bytes, including `/app-cba87341a5616674.js`. The prior viewer bundle, coordinator configuration, and cross-origin preflights were verified. This was a frontend release.

## Before and after

The previous public attempt to share a tab timed out; [that run](clip-holder-recovery-20261117.md) did not trace the configuration request. On that exact application build we reproduced one cause of a disabled Share and Join. An owned browser received a simulated HTTP 503 on its first settings read. After 5.5 seconds it had made only one request, the capture and chat creation buttons were still disabled, and no room had been created. An earlier trial attempted to edit settings hidden during preparation and timed out before it could make the intended assertion.

The candidate retried only its read-only settings lookup, at most twice, after transient failures. It waited for a deliberate retry on persistent failure, invalid settings and HTTP 403. It continued to require a validated configuration. The 15-second deadline includes receipt of the response body. The independent reviewer caught an early body-timeout gap and a back-navigation path that reused an aborted controller. Both were fixed before release.

## Released site in Chromium on the Mac

Only the test browser saw the simulated failures. The healthy replies, room creation, private invitation, post link and P2P messages used the normal production services. No external social post was published.

| Journey | Observed result |
| --- | --- |
| Open the homepage after one 503 | The second GET succeeded. The start controls were available 1.64 seconds after opening the page in this run. No room or capture started until the tester acted. |
| Follow the private invitation after one 503 | The viewer joined and chat became ready in 3.42 seconds. The host received the viewer's message. |
| Follow a member's Share link after one 503 | A third viewer reached the selected message in one document load. The link stayed in the temporary test room. |
| Persistent 503 | Three attempts, then a visible Try again. Pressing Enter made one fresh request and restored the controls. |
| HTTP 403 or invalid settings | Each stopped after one request. Each recovered after a deliberate retry once the genuine settings response was available. |
| Keyboard after recovery | Following Try again on the homepage, the next Tab reached Share a tab in all three manual-retry cases. |
| Back during preparation | The published app recovered when Chromium restored the document from the back-forward cache. The page observed a persisted pageshow event and its room controls became usable. |
| Share a generated tab after one 503 | The Mac's source tab supplied moving video and a tone. Both independent viewer contexts received the same video, exchanged chat and played it after pressing Play. They decoded 9 and 9 frames. Their peer object channels received 832,228 and 833,224 bytes. Speaker output was not measured. |

The final application passed type checking, the build, 2,019 standard tests, 76 directory tests and all local and production browser checks listed above. The first full-suite run included two failures in the dashboard test harness: its extracted page lifecycle handler lacked the new dependencies and its end marker referenced a removed startup expression. The tests were updated to exercise the updated handler, including resuming startup after a persisted page show. Both then passed along with the full suite. All owned browser sessions closed cleanly.

In the first public browser run, direct entry and selected-post delivery passed, then the driver timed out waiting for a full load event after Back. The repeat used the browser’s own history action and checked the destination URL and enabled controls. Both runs are retained.

These were same-Mac browser checks. The connected physical Pixel was on cellular with Wi-Fi off and remained locked for this release. The [previous device renewal trial](mac-pixel-natural-renewal-20261116.md) is separate. Evaluation with family viewers across consecutive real events remains open.
