# Catch up on received room posts (14 November 2026)

In the room feed, **Catch up** opens up to five received updates in local discovery order. **Go to post** returns to the existing post. The reader chooses when to show new arrivals. Corrections and withdrawals of selected posts take effect while reading. Text, source attribution and signed recording times are reused where available. This action requests no media or AI output and starts no player.

The selection uses authenticated, reconciled room data. It can include the latest sequenced score from a sharer, an editorial note, complete transcript words, or current source-linked AI text. The interface distinguishes automatic words, sharer reports and human-edited AI commentary. A complete correction cue can link to its transcript disclosure without assuming what event it corrects. The selection excludes private chat. This is a bounded excerpt selection and does not reconstruct missing play.

## Browser verification

A private room on the Mac sent a signed fictional match note to two viewer contexts over a peer connection. One viewer opened the note, received another update while reading, explicitly refreshed, saw a corrected outcome replace the original, jumped to and focused the correct post, and saw the withdrawn text disappear. Opening Catch up kept the draft intact and caused no capture, playback, send or model request. The independent Editor read the narrow rendered view and judged the action and outcome understandable. The Editor reviewed a written example. Speaker sound, video editing, generated commentary and an entire football narrative were outside that review.

Initial browser attempts found a synchronous startup script before the dialog markup. Another trial identified the app's ordinary metadata directory request in the test's expected traffic list. After fixing the markup and classifying that endpoint, the complete journey passed. A subsequent integration run exposed minimal and older DOMs without the dialog controls. The client now leaves those rooms usable. The final browser run on the shipped code passed the seven checks with unchanged inputs and owned-browser cleanup.

## Mobile trials

One Chrome tab on the Mac supplied a generated moving pitch and spoken commentary. Four viewers joined its locally admitted room. Each opened the signed editorial, read the full action and outcome, returned to the original post, then deliberately played the media. These follow-up trials used the candidate immediately before the mixed-version startup guard. The complete-template desktop retest exercised the release build.

| Viewer | Observed after deliberate playback |
| --- | --- |
| iPhone 13 simulator, iOS 26.5 Safari | Audio 0:03 to 0:16. Video 0:03 to 0:12. A comparison of the picture interior showed player movement. |
| iPhone 18 Pro simulator, iOS 27.0 Safari | Audio 0:03 to 0:16. Video 0:01 to 0:10. The pitch interior changed between samples. |
| Pixel 9a emulator, Android 16, Chrome 133 | A fresh Get video took 20.7 seconds. Audio advanced, 30 additional video frames rendered, and recorded audio decoding advanced. |
| Physical Pixel 10 Pro XL, Android 17, Chrome 157 | Audio advanced, 38 additional video frames rendered and recorded audio decoding advanced. On this retry the video was already prepared. |

Android recorded zero playback calls before Play and at most one unmuted playing element. Both Android first attempts sampled focus before touch navigation had finished. One physical phone attempt ended before measurement and was repeated. Final checks awaited the visible destination. The phone reached the local coordinator via USB port mapping. This does not qualify separate-network public admission or a particular media route. Both test-owned iPhone simulators were deleted, Android test resources closed and the Mac host's cleanup audit passed. No listener assessed the speakers in these trials.

The oldest available simulator runtime was iOS 26.5. iOS 17 and 18, physical iPhones and iPads, protected NOW programmes, a whole match and a room of 100 viewers remain unqualified. See [earlier public and local mobile trials](public-mobile-viewer-matrix-20261114.md). SF-06 remains open for real editorial ranking and correction coverage across simultaneous publishers.
