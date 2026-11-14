# Four mobile viewers in one public-site room

A Mac shared a Chrome tab playing a generated football animation and spoken test commentary. The public web client and coordinator created one unlisted room (HTTP 201). The Mac stopped capture after preparing a post and kept serving the post. Two fresh Safari simulators and two Android Chrome viewers followed the same private invitation. No public post was made. The test used the public app SHA-256 `84b86af391557aa30b0fa367976ccb9b01e598050fefbfa358edc5809eba271b` and the published video worker `b0f7b95c4f48986987188613eac31a679f6a83bdf147dad4fe086e015909cfb7`. The host and both Android browsers recorded the app identifier. The iOS observations identify the release by the host and test window.

| Viewer | After the explicit playback action |
| --- | --- |
| iPhone 13 simulator, iOS 26.5 · Safari | After a tap, the audio clock advanced from 0:03 to 0:09. Playing the video advanced its clock from 0:03 to 0:09 and the positions on the pitch changed between screenshots. |
| iPhone 18 Pro simulator, iOS 27.0 · Safari | After a tap, the audio clock advanced from 0:02 to 0:08. The selected video also advanced from 0:02 to 0:08, with visible movement across the pitch. |
| Pixel 9a emulator, Android 16 · Chrome 133 | Get video took 18.5 seconds to become Play video. After the scripted Play action the player rendered 56 additional frames and decoded more audio. Switching to Play audio advanced the clock from 0.66 to 2.85 seconds. |
| Physical Pixel 10 Pro XL, Android 17 · Chrome 157 | Over mobile data, the video was ready 25.8 seconds after Get video. A tap on Play audio advanced the clock from 0.23 to 2.74 seconds. Switching to Play video rendered 63 additional frames and decoded more audio. |

The physical Pixel reported a cellular default route. USB carried debugger commands only. The selected ICE pairs included host/server-reflexive and relay/relay connections. These observations do not assign a particular clip to a particular route. Both Android observers recorded zero play calls before the playback action and sampled at most one unmuted playing element. Safari evidence comprises native UI, advancing player clocks and visible motion in the selected card. No listener verified speaker output in this trial.

The iOS 26.5 and 27.0 runtimes were the two versions installed on this Mac. iOS 17.5 and 18.x were unavailable to the installed Xcode in the earlier runtime checks. Older Android, physical iPhones and iPads, protected NOW media and match-length sessions remain unqualified.

A separate earlier local-coordinator trial exercised all four viewers with the then-published app `cc15e826ad836962`. On Android 16 and 17, requested video became playable after 16.4 and 12.8 seconds respectively. The public trial above is separate. Both host browser audits missed periodic process-inventory samples. A follow-up verified normal browser exit, no remaining observed processes, and private profile ownership before deletion. The test-created simulators, Android test tabs and port mappings were cleaned up, the public host left its room and the temporary invitation was removed. The independent critic checked the hashes, observed timing, limitations and redacted imagery.

## Repeat on the deployed reply-draft release

The operator checked all 29 files against the public manifest for app `65bdffb3fa728f15` (source merge `96e4e49`, static hosting commit `41902a6`). The public coordinator returned HTTP 429 with room-capacity for the one new unlisted room request. No invitation was issued and there was no public retry. A local coordinator then admitted the viewers using the byte-verified app and video worker. Media travelled over WebRTC. Android used debugging port mappings for local admission.

- **iPhone 13 simulator** (iOS 26.5 · Safari). In the public room, audio and video each advanced from 0:03 to 0:09. On the current build with local admission, audio advanced from 0:03 to 0:08 and video from 0:02 to 0:08. Paired screenshots showed movement on the pitch.
- **iPhone 18 Pro simulator** (iOS 27.0 · Safari). In the public room, audio and video each advanced from 0:02 to 0:08. On the current build with local admission, audio advanced from 0:02 to 0:10 and video from 0:02 to 0:08. Paired screenshots showed movement on the pitch.
- **Pixel 9a emulator** (Android 16 · Chrome 133). In the public room, the requested video became playable in 18.5 seconds. On the current release with local admission it took 15.7 seconds. The emulator rendered 36 additional frames and the selected audio advanced from 0.38 to 2.89 seconds.
- **Physical Pixel 10 Pro XL** (Android 17 · Chrome 157). In the public room, the requested video became playable in 25.8 seconds. On the current release with local admission it took 11.8 seconds. The physical phone rendered 38 additional frames and the selected audio advanced from 0.26 to 2.77 seconds.

These are mobile playback observations. The release also recovers an unsent reply after reopening the room. That feature has an independent three-context desktop browser regression. Public reply-draft sending and mobile draft recovery were not exercised by these phone playback tests.
