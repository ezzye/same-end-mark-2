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
