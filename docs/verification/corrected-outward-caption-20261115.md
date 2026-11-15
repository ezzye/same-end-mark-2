# Sharing a clip after its caption changes

A supporter can open Share while the room is still receiving descriptions of the selected clip. In the original release, a signed correction to the same clip could reach the feed while Copy caption still handed out the earlier goal call. The receiver reproduced that failure with the previous application in a local WebRTC room.

The share dialog now shows the updated words when the accepted source changes. It withdraws the previously prepared text, including the selectable fallback, and asks the supporter to review the caption. An edited draft stays in place. Choosing **Use updated source caption** adopts the current words and their provenance. The authorised media download remains available under its original deadline. Existing copies outside the app cannot be recalled.

## Checks on the selected post

| Check | Observed outcome |
| --- | --- |
| Same signed clip, later correction | The original caption said the ball went into the net for a goal. The later signed sample said the goal was ruled out for offside. The receiver could prepare and copy the corrected text with the speech-recognition uncertainty label. |
| Selectable stale text | On arrival, the previous prepared caption disappeared before another user gesture. The old Copy and Share file actions were withdrawn. The signed media stayed downloadable. |
| Member edit | After a further signed update, the edit “My own match note.” stayed in the text box. Preparing it again preserved that edit. |
| File identity | The viewer played a generated 1,588,971-byte video by explicit choice. Its downloaded file matched the played bytes by SHA-256. The share preview remained paused. |
| Person following the link | A separate, fresh viewer opened the selected clip directly, stayed paused through arrival and played the same file after choosing Play. This was a separate two-peer run. |

The local producer used a test-only adapter to sign controlled words. The receiver used the normal signed message and P2P media paths. The fixture was a four-second silent test pattern. Its words were supplied by the scenario. It does not measure transcription accuracy, DeepSeek output, physical audibility or whether pictures corroborate a goal. Earlier [source-grounded recognition and provider checks](transcript-corrections-20261115.md) use different inputs and have their own results.

The independent Editor read the receiver's outward preview and examined four frames. The correction clearly reversed the goal call. The image supplied no support for a football account, and there was no audio to review. The design critic identified the selectable obsolete text in an earlier implementation. The desktop preview displayed a character warning for the long local invitation. Its count does not establish the count for a public Same End invitation or acceptance by an external service.

The two isolated local runs completed their resource and cleanup audits. Two earlier capture runs stopped before the target event during process sampling. Two combined runs reached the corrected share but stopped during an additional viewer's preparation when the sampler lost a complete process census. Their partial results remain recorded. This evidence covers part of SF-06 and SF-07. Extended sessions, older iOS and physical iPhone qualification remain open.

## Release candidate

On the final application, 4,005 discovered tests passed, including 52 selected-media-share tests. Type checking, production build and documentation validation passed. The final application SHA-256 was `f43905cfb3f9c193a1b25e000da396561a0d3d060ea60f6e40435f7860748d63`.

Two final correction runs stopped at room join when process census sampling encountered an exiting child. A separately labelled functional run completed all the correction and download assertions on the same hash and cleaned up its owned browser. It did not perform the paired resource audit. The final fresh-viewer retry on that same hash did pass the paired resource and cleanup checks after an earlier interrupted attempt.

To repeat the local correction case, build the family pilot, set `PILOT_BROWSER` and `PILOT_VERSION` to a matching Chrome for Testing installation, and supply a fresh absolute `PILOT_REPORT` file for each run. From the family pilot directory run `PILOT_CORRECTION=1 PILOT_CORRECTION_ONLY=1 node checks/direct-room-native-browser.mjs` and then `node checks/correction-newcomer-native-browser.mjs` with another report path.

## Published application on mobile

[PR #280](https://github.com/ezzye/same-end-mark-2/pull/280) merged at `4952361`. The Pages [hosting commit](https://github.com/ezzye/same-end/commit/ea787189b5145fc0fe81d8183fbf056a47acc00d) published the frontend. The public manifest plus all 29 listed paths matched the intended content, sizes and MIME types on 15 November at 05:32 UTC. The coordinator required no changes.

The sharing Mac opened an unlisted production room with a moving schematic training pitch and generated speech. The post carried the sharer's note about red and white players. The host disabled ASR and AI for this media playback trial. Receivers joined the same public release on the Mac's network.

- **iPhone SE (2nd generation), Safari on iOS 26.5.** The first automated Play audio tap produced no visible playback. The independent critic measured the centre of the visible button at about 443 screen points and Safari's toolbar starting at about 622. The centre shifted about 64 points between screenshots. The tap target and timing of the movement were unobserved. After repositioning and choosing Play audio again, the native clock advanced from 0:02 to 0:09. Play video showed the playing state and distinct player positions in the two sampled frames. The video clock was partly clipped at the bottom of the viewport.
- **iPhone 18 Pro, Safari on iOS 27.0.** After Safari onboarding, Play audio advanced from 0:02 to 0:09 on the first observed tap. Get video followed by Play video showed the pitch and advanced from 0:02 to 0:09.


- **Pixel 9a emulator, Android 16, Chrome 157.** The first cold-start setup closed before room admission when the automation could not find Chrome's page. A subsequent run observed no Play request before selection. Video advanced from 0.59 to 3.10 seconds and from 18 to 81 frames. The separate audio advanced from 0.48 to 2.98 seconds. The exact playing audio had a non-silent signal in 570 of 598 sampled windows. This first playback run could not inspect its Share dialog because the test expression timed out.
- **Preparing that Android post.** A new Chrome session in the same unlisted room found the 30-second video playable 17.7 seconds after Get video, then opened Share, selected the video and chose Prepare. The prepared caption displayed the sharer's training-pitch note, the source attribution and the join link. The public X counter read 138/280. The prepared preview and the played video both measured 1,499,009 bytes and had identical SHA-256 hashes. Choosing the representation used a scripted DOM change. Share and Prepare used touch input. The trial stopped before downloading, opening the OS share sheet or posting externally.

iOS 26.5 was the oldest installed iOS runtime. Pre-26 Safari and physical iPhones were outside this run. Both temporary iPhone simulators were removed. The Android emulator stopped, its test forwarding ended and the Mac host left the room. The host's periodic browser audit reported a process census failure. A follow-up checked the owned browser had exited and that its profile was no longer in use before removing it. The attached physical Android phone was locked. Nobody assessed speaker output in this run. These results add scoped SF-02 and SF-07 evidence.

### Checking Pause outside the share dialog

In the combined Android trials the attempted Pause after Share did not establish that the tap reached the playback control. The audio clock continued advancing. In a separate unlisted room with the same public build, the test verified the control under the touch point and that no share dialog was open. The audio was playing before the trusted Pause tap. It then reported paused at 2.175385 seconds and remained paused at exactly that position 1.6 seconds later.
