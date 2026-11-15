# Prepare another video while watching

On the preceding public application bundle, a native two-browser controlled trial reproduced a playback interruption. A viewer started a locally verified post. After **Get video** on a second post, the first player's source cleared and its clock reset from 0.25 seconds to zero. The second post eventually became playable. This is distinct from an earlier report of a queued Get on iOS whose cause is unknown.

The candidate keeps the selected player's ownership during a separate Get, including when the viewer cancels that download. A manual request wakes when the transfer lane becomes available, including when automatic video preparation is switched off. A subsequent explicit **Play video** can still select the new post. The single-transfer limit remains in effect.

## Local checks

- The candidate two-browser run used ordinary captured moving pictures and sound, a local coordinator and actual card controls. The first post progressed from 10 to 46 frames while the second was requested. After cancellation it progressed from 48 to 60 frames. The second request could be retried and prepared. Only a second explicit Play switched the player.
- Three fresh viewer contexts joined within seven milliseconds in the separate candidate burst run. All three retrieved the same generated 30-second clip and played it within 14.2 to 15.7 seconds of Get. One viewer reopened the same room in the same browser context and deliberately played the verified saved copy with its original caption and clip ID.
- Type checking and the production build succeeded. The full registered Node suite passed 3,973 tests. An independent critic reviewed the before-and-after results and the cancellation path. Component tests exercise abort and late completion. The native cancellation trial measured playback continuity and successful retry.
- The burst and interruption trials used Chromium on one Mac. The results qualify the measured cases within SF-02, SF-03 and SF-07. The wider device, network, scale and editorial acceptance gates remain open.
