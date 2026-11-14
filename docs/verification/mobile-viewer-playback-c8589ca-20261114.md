# Mobile playback on the 14 November client

Four viewers joined a room hosted by a Mac. The Mac captured a generated football animation and synthetic commentary through the browser tab picker. After two posts, the Mac stopped capture and kept the posts available to peers. The trial used the released app JavaScript `c8589ca47850de69674e1123b72f84476b5175e755db5be294e3d30cb9a1fbf3` and video worker `b0f7b95c4f48986987188613eac31a679f6a83bdf147dad4fe086e015909cfb7`. Both digests matched the files served by www.sameend.com. The test HTML and coordinator were local. The iOS observation runs added a test script to that HTML.

| Receiver | Result |
| --- | --- |
| iPhone 13 simulator, Safari on iOS 26.5 | Get video progressed to Play video. The clock advanced from 0:00 to 0:06 and the pitch image changed. On a fresh instrumented visit, a tap on Play audio advanced the audio clock from 0:00 to 0:06. |
| iPhone 18 Pro simulator, Safari on iOS 27.0 | On one post a tap played audio from 0:00 to 0:04. The viewer switched to the same post’s video and it advanced to 0:06. On a second post Get video progressed to Play video and the picture advanced for five seconds. |
| Pixel 9a emulator, Android 16, Chrome 133 | On the completed run, Get to Play took 18.1 seconds. After Play, the clip advanced from 10 to 48 video frames and decoded audio bytes increased. The separate audio player then advanced from 0.72 to 3.26 seconds. |
| Physical Pixel 10 Pro XL, Android 17, Chrome 157 | Get to Play took 17.0 seconds. A tap played audio from 0.24 to 2.75 seconds. On the same post the viewer switched to video, which advanced from 13 to 51 frames. Decoded audio bytes increased in both players. |

The Android viewers connected to local signalling using device-specific debugging port mappings. Media used WebRTC peer connections. The physical phone had a cellular default route. The record identifies candidate types but does not attribute the exact route of every asset. Both Android checks recorded zero play calls before the tap and sampled at most one unmuted playing element.

An earlier Android 16 attempt obtained an audio option after 83.2 seconds and the requested video after another 14.1 seconds. Its debugger disconnected following the audio tap. A fresh single-debugger run supplied the complete Android 16 playback result above.

A previous qualification covered the public coordinator on an earlier build. A separate public physical Pixel check on this client recorded decoded audio and advancing video, but its aggregate verdict failed because the harness expected the Share control to disappear. The next public attempt returned HTTP 429 for room capacity before admission. The local mobile run does not exercise this public admission path. See the [earlier public test](public-mobile-viewer-matrix-20261114.md) and [control transition regression](ready-audio-after-video-20261114.md).

A process-inventory sample failed while the host was running. The host browser exited with code zero. A follow-up check confirmed all recorded processes had exited, verified the temporary profile against its ownership receipt and removed it. The test invitation and all newly created simulator instances were removed. Only the test’s Android port mappings and browser tabs were closed.

These observations cover selected playback for seconds on generated media. Physical iPhone hardware, sound from speakers, uninterrupted match-length viewing, 100 viewers, protected NOW content and iOS 18 and earlier need separate evidence. Xcode reported older 17.5 and 18.x runtimes unavailable on this Mac.
