# Same End on four mobile viewers

On 14 November 2026 a Chrome tab on a Mac shared a generated football animation and synthetic speech through the public Same End client and coordinator. The public JavaScript SHA-256 was `a1f90075d483e5b0ad7ea2fca47f4434ea638058b00930a4a6ca855aee7ce86f`. The lab created private rooms and did not publish to a social service. These are short receiver trials with an approximately 30-second post. Room creation, a connection indicator, and the availability of a Play control were treated as intermediate observations.

| Viewer and connection | Deliberate playback evidence |
| --- | --- |
| iPhone 13 simulator, Safari, iOS 26.5 | Get video prepared the clip. After tapping Play video, two screenshots show different positions on the pitch and player time advancing from 0:03 to 0:08. |
| iPhone 18 Pro simulator, Safari, iOS 27.0 | After tapping Play video, the picture changed and the clock advanced from 0:02 to 0:08. On a separate fresh join, Play audio opened the audio player. Its clock advanced from 0:04 to 0:13 of 0:29 and Pause this audio was available. |
| Pixel 9a emulator, Android 16, Chrome 133 | In a fresh Chrome tab with the Mac sharer present, Get to enabled Play took about 45 seconds. Before the tap there were zero observed play calls and the media elements were paused. The 640 × 360 video advanced from 0.68 to 3.48 seconds. Chrome counted 86 total frames, including 16 dropped, and 37,414 decoded audio bytes by the later sample. |
| Physical Pixel 10 Pro XL, Android 17, Chrome 157, mobile data | Get to enabled Play took about 41 seconds. Zero play calls were observed before the tap. The player reached 19.78 seconds, 496 total frames and 200,074 decoded audio bytes at 640 × 360. After the end, a second deliberate Play reached 3.03 seconds and 78 frames. |

The Safari runs used native simulator touches and screenshot pairs on the same Mac as the sharer. Playback was visibly idle before deliberate interaction. Safari's exact ICE route, audio decoding and physical output were unmeasured. On iOS 27 the post's audio action could disappear as the video became ready. The first ambiguous tap was followed up with a fresh run that explicitly captured the audio playing screen.

The physical Pixel's default network was validated cellular with Wi-Fi off. Of the selected ICE pairs, host/server-reflexive received about 2 MB and host/host about 2.6 kB. Individual pairs were not independently mapped to a named peer. The Android 16 emulator used the Mac's internet connection. On both Android versions the observer measured the browser player and peer statistics. Nobody listened to a speaker during these trials. The results cover generated speech and moving images. Physical iPhones, NOW footage, full-match reliability, large rooms and iOS 18 or earlier remain unqualified by these runs.

## Attempts and review

The coordinator initially returned an address-window HTTP 429. Following its retry time allowed the public host to create a room. An additional Android 16 viewer started obtaining a post as the first test host left and its peers closed. It did not finish. Opening the next invitation in the same active tab by changing only its fragment also timed out. A fresh tab with the new invitation and a present sharer passed. This matrix does not qualify seamless switching between active rooms, holder failover, or the ability to restore bytes after all holders leave. One test-host launch ran from the wrong directory and stopped before it created a room.

An independent reviewer checked playback screenshots, the receiver polling and the browser counters. A negative periodic sample before Get appears is consistent with the observer completing immediately once Get becomes available. Decoder byte counts and an advancing audio clock are separate from a listening check.

Both test hosts left. The lab closed the owned simulator instances and Android test tab or emulator. The host browser cleanup audits reported failure and retained their lab profiles. This limits the resource-cleanup assurance for the test harness.

## Repeat on the released scoring-caption update

The public HTTPS client and all 29 published assets were checked against the release manifest. The app hash was `120d041387514dae62c0bb744202ec4125683b6ac94247e2cfc1918a576c27d9` (source merge `16e9eba2`). One Mac shared a generated football animation and synthetic speech into one new private room. These trials cover the viewer experience with a signed post. They did not exercise the DeepSeek service or a subscription broadcast.

| Viewer | Evidence after a deliberate Play |
| --- | --- |
| iPhone 13 simulator, iOS 26.5 Safari | The player clock advanced from 0:01 to 0:07 of 0:29. The screenshots show different ball and player positions inside the playing card. |
| iPhone 18 Pro simulator, iOS 27.0 Safari | Get video followed by Play video opened the clip. The clock moved from 0:00 to 0:06 of 0:29, with different positions on the pitch. |
| Pixel 9a emulator, Android 16 Chrome 133 | Get to enabled Play took 57.8 seconds. Video advanced from 0.39 to 3.40 seconds at 640 × 360. The later sample counted 88 frames, two dropped, and 36,709 decoded audio bytes. |
| Physical Pixel 10 Pro XL, Android 17 Chrome 157, cellular data | Get to enabled Play took 42.1 seconds. Video advanced from 0.54 to 3.55 seconds at 640 × 360. The later sample counted 90 frames with zero dropped and 38,282 decoded audio bytes. |

Chrome recorded zero play calls before the tap on each Android viewer. Both iOS runs used native touches and screenshot pairs. The early attempts landed on the share sheet while the interface moved. Nothing was sent. After the sheet was closed and the controls settled, deliberate Play and advancing pitch images were observed. Safari speaker output, exact peer routes and the state of every sharer were unmeasured. Only the physical Pixel used a separate mobile network. No listener assessed speaker sound in these trials.

Xcode on the test Mac offered iOS 26.5 and 27.0. Attempts to obtain iOS 17.5, 18.4 and 18.5 returned “not available for download”. An iPhone 13 profile on iOS 26.5 provides no evidence about Safari on iOS 17 or 18.

The test host left, the disposable invitation was removed, the two owned iOS simulator instances were deleted, and the two owned Android debugging forwards were removed. The host browser's cleanup audit returned false. Full browser cleanup remains unverified. Readiness time, smoothness beyond the sampled intervals, physical iPhone behaviour, performance through an entire match and capacity at 100 viewers remain open.

## Public release 3cc1128f, 15 November 2026

A Mac captured a Chrome tab showing generated football action and synthetic speech. The public host loaded the script whose SHA-256 was `3cc1128feae9b7e83b77e7177412315cb1bffbdd755b40c8903493359046e8df`. Android pages reported that script path. Both Safari simulators used the same private room as the first Android checks. The cold cellular measurement used a second ordinary unlisted room and a newly generated post.

| Receiver | Deliberate video playback | Separate recorded audio |
| --- | --- | --- |
| iPhone 13 simulator, iOS 26.5 Safari | Moving pitch and player clock from 0:01 to 0:06 | 0:02 to 0:06 |
| iPhone 18 Pro simulator, iOS 27.0 Safari | Moving pitch and player clock from 0:00 to 0:05 | 0:03 to 0:07 |
| Android 16 emulator, Chrome 157.0.8103.78 | Get to ready in 17.7 seconds, then 9 to 71 frames | 0.48 to 2.99 seconds, decoded audio bytes increased from 8,660 to 32,343 |
| Physical Pixel 10 Pro XL, Android 17, Chrome 157.0.8103.51, cellular | Cold Get to ready in 22.1 seconds, then 15 to 78 frames | 0.22 to 2.73 seconds, decoded audio bytes increased from 5,361 to 29,986 |

The first physical-phone debugger target changed during navigation. Reattaching showed playback. On another visit the video was already saved. The fresh-post repeat used a stable target with observation installed before joining. The main peer connection received 1,587,188 additional bytes between Get and ready. This is aggregate ICE candidate-pair traffic. Both Android runs observed zero playback calls before a deliberate selection. The two simulator runs used native Safari screenshots and playback clocks. Initial automated touches sometimes left the screen unchanged. Retrying on the visible control started playback. Physical first-tap reliability is open.

The two iOS versions were the oldest and newest installed on this Mac. Physical iPhones, iOS 18 and earlier, iPads, actual speaker output, network handover, protected content and long sessions fall outside this test. An independent reader checked the screenshots, clocks, Android decoder counters and the scope of the connection measurements.

Both hosts left. The owned iOS devices were deleted, the Android emulator stopped, and the Pixel test tabs and temporary debugger mappings were removed. The first host's automatic guard missed a periodic process census. After verifying the browser exit, absence of its observed processes and open files, and the ownership marker, path and inode of its retained profile, the profile was removed. The second host completed its automatic cleanup.

## After the coordinator recovery release, 15 November 2026

After PR #262, the Mac and all four receivers repeated the short viewer journey in one fresh private room. The public manifest and all 29 assets matched the staged release. The script SHA-256 was `a903b00d56d4ae00398a2ba9a6c63ec8bec487ae52ffbfbfeacf5bedb13e09ea`. The Android receipts include the loaded script path. The Safari evidence uses native simulator controls and screenshot pairs on this release.

| Receiver | Video | Separate audio |
| --- | --- | --- |
| iPhone 13 simulator, iOS 26.5 Safari | Moving picture from 0:01 to 0:06 | Clock from 0:02 to 0:06 |
| iPhone 18 Pro simulator, iOS 27.0 Safari | Moving picture from 0:01 to 0:06 | First attempt stayed on “Sound is ready to prepare” for over 14 seconds. After Stop audio and Play audio, the clock advanced from 0:04 to 0:08. |
| Android 16 emulator, Chrome 157.0.8103.78 | Get to ready in 23.3 seconds, then 11 to 74 frames | 0.410 to 2.919 seconds, decoded audio bytes from 7,512 to 31,571 |
| Physical Pixel 10 Pro XL, Android 17, Chrome 157.0.8103.51, LTE | Get to ready in 23.1 seconds, then 15 to 78 frames | 0.256 to 2.771 seconds, decoded audio bytes from 6,015 to 30,277 |

The Pixel's and emulator's first programmatic playback calls followed deliberate taps. The Pixel selected both direct and TURN-relayed ICE paths. Aggregate connection counters cannot attribute particular clip bytes to a path. On the iPhone 13 simulator, Get shifted while the test was tapping and another touch was needed. The iPhone 18 audio preparation stall is open. Its first tap visibly changed the app's state. Successful playback after retry does not resolve its cause.

This is short playback of synthetic media with a working public coordinator. The separate local outage tests in PR #262, physical iPhone playback, iOS 18 or earlier, speaker listening, long sessions and handovers have distinct evidence requirements. An independent critic checked the device evidence and the limits on network attribution. Both test simulators and the Android emulator were cleaned up. The public host left. Its automatic process census missed a sample; a follow-up verified the owned browser exit and removed its verified test profile.
