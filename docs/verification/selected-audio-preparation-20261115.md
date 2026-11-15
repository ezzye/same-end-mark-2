# First Play on a received audio post

Issue [#264](https://github.com/ezzye/same-end-mark-2/issues/264) followed a native Safari simulator trial in which a received post stayed on the preparation message for more than 14 seconds. Stop followed by Play worked. Two ordinary baseline trials subsequently played successfully. The initial stall's cause is still unknown.

## What the viewer can do

An explicit Play on a verified audio post asks the media element to load that source. If the readiness event goes missing, the player checks the actual element after ten seconds. It proceeds only with the original selection still authorised and the source ready. If the source still needs preparation, the same post offers **Play this audio** to retry. Stop, a different selection or expiration retire the old attempt. A manual pause remains in force when the source becomes ready.

## Local comparison

The publisher captured a tab with a generated moving picture and spoken commentary. Media reached the viewers through WebRTC. The Safari test used a local coordinator and the unchanged application script with a separate observer. Ordinary first-tap target: the clock advances at least one second within ten seconds, without another tap. The ten-second fallback has a separate fault test.

- In fresh Safari on the iPhone 18 Pro simulator (iOS 27), the first trusted tap preceded the native playing event by 207 ms. The player subsequently showed an advancing clock and was unmuted.
- With only the selected audio element's readiness notifications withheld, the baseline remained paused at zero for more than 15 seconds despite native readiness. On the candidate, the original trusted tap preceded the playing event by 10.033 seconds. At the last observation the clock read 6.77 seconds. Withholding a notification is an injected failure, not a diagnosis of the original session.
- On the Android 16 emulator with Chrome 157, the viewer retrieved a video and explicitly played its video and separate audio. The video advanced from 0.28 to 2.78 seconds, with decoded frames increasing from 9 to 47. Audio advanced from 0.46 to 2.96 seconds. No playback call preceded a Play action. Stop kept the player silent during the four-second observation. The emulator used a local control route.
- On one reopened iOS 27 test page a video stayed queued after Get despite a chat connection. This attempt did not qualify video. Multiple Safari test tabs also interleaved local diagnostic samples during exploratory runs. Only measurements attributable to the stated case are used.

An independent code reviewer examined cancellation, late readiness and user intent. Focused checks include the production click-only reconnect branch, stale timers, synchronous load failure and switching away from the selected card. Browser counters and advancing clocks do not establish sound at a phone speaker.
