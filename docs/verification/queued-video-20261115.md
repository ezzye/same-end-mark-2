# Prepare another video while watching

On the preceding public application bundle, a native two-browser controlled trial reproduced a playback interruption. A viewer started a locally verified post. After **Get video** on a second post, the first player's source cleared and its clock reset from 0.25 seconds to zero. The second post eventually became playable. This is distinct from an earlier report of a queued Get on iOS whose cause is unknown.

The candidate keeps the selected player's ownership during a separate Get, including when the viewer cancels that download. A manual request wakes when the transfer lane becomes available, including when automatic video preparation is switched off. A subsequent explicit **Play video** can still select the new post. The single-transfer limit remains in effect.

## Local checks

- The candidate two-browser run used ordinary captured moving pictures and sound, a local coordinator and actual card controls. The first post progressed from 10 to 46 frames while the second was requested. After cancellation it progressed from 48 to 60 frames. The second request could be retried and prepared. Only a second explicit Play switched the player.
- Three fresh viewer contexts joined within seven milliseconds in the separate candidate burst run. All three retrieved the same generated 30-second clip and played it within 14.2 to 15.7 seconds of Get. One viewer reopened the same room in the same browser context and deliberately played the verified saved copy with its original caption and clip ID.
- Type checking and the production build succeeded. The full registered Node suite passed 3,973 tests. An independent critic reviewed the before-and-after results and the cancellation path. Component tests exercise abort and late completion. The native cancellation trial measured playback continuity and successful retry.
- The burst and interruption trials used Chromium on one Mac. The results qualify the measured cases within SF-02, SF-03 and SF-07. The wider device, network, scale and editorial acceptance gates remain open.

## Public release and mobile receivers

The 15 November production readback matched all 29 manifest assets. The public application was `/app-a8def9f883b35507.js`. A Mac shared a generated moving football scene and speech into an unlisted private room. Viewers followed its invitation and used the ordinary card controls.

| Receiver | Video | Separate audio |
| --- | --- | --- |
| Safari, iPhone 13 simulator, iOS 26.5 | Get and Play. The picture changed between 0:01 and 0:06 of 0:30. | One Play on the same page. The clock advanced from 0:02 to 0:06 of 0:29. |
| Safari, iPhone 18 Pro simulator, iOS 27.0 | Get and Play. The picture changed between 0:01 and 0:06 of 0:30. | One Play on the same page. The clock advanced from 0:02 to 0:06 of 0:29. |
| Chrome 157, Android 16 emulator | Get to Play available in 11.4 seconds. After Play, the clock advanced from 0.30 to 2.02 seconds and from 13 to 34 frames. The clip's audio also decoded. | The separate player advanced from 0.78 to 2.65 seconds. Decoded audio increased from 11,187 to 28,254 bytes. |

On Android, 96.8 seconds elapsed between the recorded invitation navigation and observing both Get video and Play audio on the same post. The emulator's automation connection initially responded slowly. This run did not isolate time to first visible post or the cause of the delay.

A separate public desktop viewer got a second post while playing the first. The first advanced from frame 10 to frame 47, then to frame 315 while the second became ready. A deliberate second Play selected the second video. Two preceding attempts waited on an obsolete manual join control and on a locally verified video label before acquisition. Both timed out. The completed trial waited for the ordinary clip card. Cancellation was tested separately in the controlled local room.

iOS 26.5 was the oldest installed simulator runtime. All three simulated receivers used the Mac's network. Speaker listening and cellular playback on this release remain unverified. The physical Android 17 Pixel was locked. This exercise did not test protected streaming services, physical Apple devices or prolonged match playback.
