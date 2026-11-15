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

## Native receiver follow-up

In a clean Safari session on an iPhone 13 simulator (iOS 26.5), the video advanced from 3.53 to 8.10 seconds and subsequently decoded more frames. The first tap on the separate audio started playback 52 ms later. In a second clean session, an audio-first tap took 125 ms. In a clean iPhone 18 Pro session (iOS 27), the video advanced from 2.60 to 7.82 seconds and the first audio tap started playback 273 ms later. An initial scripted Get touch on iOS 26.5 hit Reply while the page moved. The native receipts establish playback of available copies. They do not establish every Get succeeded on its first touch.

When the iOS 27 test temporarily reported a lower readiness state for the chosen element, playback stayed at zero with a retry visible. The first registered tap on **Play this audio** preserved source identity and reached a native playing event in 9 ms. An earlier attempted coordinate touch missed the control. The observer reported the same source before and after the retry.

## Retained video becoming visible during storage restoration

The full suite also exposed an existing intermittent failure on opening a video from an additional sharer. Restoration had already made a rendition visible while the clip room was still busy. A controlled fixture held restoration open and reproduced the rejected download on the unchanged source. A selected download now waits for that source's pending restore, with one waiter per source and a thirty-second deadline. It takes no extra media reservation during the wait. Cancellation and session changes wake the waiter immediately. The caller rechecks room, asset and source identity before reading bytes. A second reviewer checked the cancellation and immediate replacement cases.

The initial full runs exposed one disk-contention failure and, on a separate repeat, a test that checked asynchronous export approval after a fixed number of event-loop turns. The export check now waits for the selected grant to arrive with a deadline. The existing permission checks still apply. All 112 focused tests passed on the combined candidate.

## Public mobile release

[PR #265](https://github.com/ezzye/same-end-mark-2/pull/265) and [PR #266](https://github.com/ezzye/same-end-mark-2/pull/266) are merged. The final suite passed 3,961 of 3,961 tests with no skips. The [Pages release](https://github.com/ezzye/same-end/commit/a65f337589b55ec253a0411fa5e38f91c302a76c) served all 29 expected assets at 01:56 UTC on 15 November 2026. The decoded application script SHA-256 was `bd9610930895fb202a85150d94e1986f3b90ca9a98b6a0c53aef7264d98d58c6`. The public publisher captured both the video and audio tracks from the generated tab and prepared a signed post.

In uninstrumented Safari on each simulator, Get video prepared the public room's clip, Play video showed different positions on the pitch at 0:01 and 0:06 of 0:29, and a single Play audio on the same page advanced from 0:02 to 0:06. This was observed on the iPhone 13 running iOS 26.5 and the iPhone 18 Pro running iOS 27.0. Fresh-page audio-first trials and controlled fault injection were separate local tests. Neither a physical iPhone nor iOS 18 or earlier was tested. Both test-owned simulators were removed.

The Android 16 emulator with Chrome 157 loaded the exact released script on its default network. Get to ready took 10.1 seconds. The video clock advanced from 0.61 to 3.11 seconds and frames from 16 to 79. Separate audio advanced from 0.50 to 3.00 seconds and decoded audio bytes from 8,465 to 32,258. The receiver logged zero play calls before the deliberate selection and at most one unmuted player. A stop check first looked for Play on a clip which was already playing. Using the visible Stop audio cleared the player at 16.23 seconds. It remained paused at zero with no further play call during four seconds of observation.

On the physical Pixel 10 Pro XL running Android 17 and Chrome 157, the default network was cellular. The test reached the navigation step while the phone was at its lock screen but did not verify a received post, picture, sound or speaker output for this release. The [previous public device matrix](public-mobile-viewer-matrix-20261114.md) identifies the earlier build on which the Pixel completed both selections.
