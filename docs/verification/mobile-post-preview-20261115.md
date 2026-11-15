# Mobile playback when a post preview arrives

## Public room on 15 November 2026

A Mac browser captured a generated moving pitch and spoken commentary in an unlisted room on www.sameend.com. The host loaded `app-8f144be7f886bb39.js`. A source note identified the clip. Each simulated viewer joined the same room and used the exposed media controls. AI and transcription were disabled for this fixture.

| Viewer | Video | Separate audio |
| --- | --- | --- |
| iPhone SE (2nd generation), Safari on simulated iOS 26.5 | The playhead advanced from 0:02 to 0:09 with visible pitch movement. Pause was observed at 0:18. | Audio was tried first. The first Play advanced from 0:02 to 0:09. |
| iPhone 18 Pro, Safari on simulated iOS 27.0 | Get followed by Play produced different pitch frames at 0:02 and 0:09. | Audio was tried first. The first Play advanced from 0:02 to 0:09. |
| Android 16/API 36, Pixel 9a emulator, Chrome 157 | Get and Play advanced the clock from 0.56 to 3.07 seconds and rendered 63 additional frames. The video also decoded audio. | Switching to Play audio advanced the clock from 0.47 to 2.97 seconds. The receiver observed at most one unmuted playing element. |

On the second Android run, decoding the exact local Blob selected by the audio player yielded a 30.05-second stereo signal. Its RMS was 0.116 and its peak was 0.814. Of 600 channel windows, 578 exceeded the 0.001 RMS threshold. Tapping **Pause this audio** held the position at 3.146 seconds for 1.4 seconds. An earlier attempt to read the Blob via fetch returned a TypeError. The successful measurement read the existing Blob directly. The microphone was unused.

A separate pair of Safari runs used the same handset profile across the two runtimes. Video played after an explicit tap on both. In the reopened 26.5 session, the first tap attempt yielded no visible playback. Before and after captures of the same post showed a pitch preview inserted above the action row. The centre of Play audio moved from 53.5% to 75.2% of the screen height, about 190 logical points. A retry at the settled position advanced audio from 0:01 to 0:06. The tap target at dispatch was unobserved. The first audio tap on 27.0 advanced from 0:02 to 0:06.

## Layout correction

Social clip cards put their existing playback actions before the media area. A verified preview can appear below them without adding an empty tile or recreating the focused control or player. The design critic reviewed the comparison of the rendered card before and after image arrival. The change affects position while the preview loads. Playback can still change which controls are shown once a member presses Play.

The browser regression mounts the production timeline renderer and page styles in a 320 × 568 CSS-pixel viewport. It decodes a 640-pixel-wide generated image into an already actionable card. We set a two-CSS-pixel limit on displacement for both primary buttons before measuring. On base `df01c668`, the buttons both moved down 129.25 CSS pixels. With the correction both moved 0 pixels. The figure occupied zero height before the image arrived, then 137.25 pixels. The focused button and attached player node kept their identities. This controlled trial checks geometry. The public receiver trials above check playback.

These results cover generated peer-delivered content and simulator playback on the identified builds. They do not establish speaker output on a physical phone, performance on a separate mobile network, pre-26 iOS support or capture of protected programming. SF-02 remains open for its broader acceptance criteria.

## Native Safari geometry and release

On the iPhone SE (2nd generation) simulator running iOS 26.5, a local renderer fixture used a 375 × 549 CSS-pixel Safari viewport. After the production fonts loaded, showing the verified pitch preview on the baseline moved both controls down 176.05 CSS pixels. On the corrected renderer both controls held their position while the image appeared below them. This geometry check was separate from the peer-delivered playback trials.

PR [#278](https://github.com/ezzye/same-end-mark-2/pull/278) merged at `d7178857`. The complete test suite passed 3,998/3,998 checks. The frontend was published from hosting commit `ca417657`. The public manifest and all 29 assets matched the staged sizes and SHA-256 values. The received script is `app-d1eaa48ff292057d.js`. The coordinator required no change.

A new public room on the published update repeated the ordinary viewer journey with generated media. On both the iPhone SE/iOS 26.5 and iPhone 18 Pro/iOS 27.0, the first **Play audio** tap advanced the visible clock from 0:02 to 0:09. The post's video became ready during the observed audio playback. The first **Play video** tap then showed changing pitch frames from 0:02 to 0:09. The iPhone SE screenshot placed Get video and Play audio above the downloaded preview. Neither Safari run measured sound at a physical speaker.

The Android 16/API 36 emulator loaded the exact new script on Chrome 157. The receiver logged no play calls before the deliberate selection. After Play video, time advanced from 0.54 to 3.04 seconds and frames from 16 to 78. Audio bytes decoded inside the video also advanced. Switching to the separate audio advanced its clock from 0.50 to 3.00 seconds. Decoding the exact received Blob independently found signal above the threshold in 582 of 600 windows (RMS 0.1163, peak 0.8112). A deliberate **Pause this audio** held its position at 3.161 seconds for 1.4 seconds. The emulator and simulator tests used the Mac network. A connected physical Android 17 phone was locked. No new physical, cellular or human-listening result is claimed.

## Released receiver check after shared-reply recovery

The Mac shared a fresh generated football pitch and spoken commentary into an unlisted room on the public frontend. The receivers opened the room through their own browser and received media through the room's peer transport. Safari ran in Xcode's iPhone SE (second generation) simulator on iOS 26.5 and iPhone 18 Pro simulator on iOS 27.0. Chrome ran in a Pixel 9a emulator on Android 16. These participants used the Mac's network.

On `app-8ebf8d3e122fba92.js`, both Safari profiles played separate audio and video after explicit selection. The first SE audio tap was inconclusive. In a fresh attempt the audio clock advanced from 0:02 to 0:09. Android recorded zero play calls before selection and rendered 63 additional frames after Play video. Its separate audio advanced by 2.5 seconds and the playing media file decoded to a non-silent signal.

We repeated the receiver checks after publishing `app-808b9431d414c5be.js`. The SE displayed Playing shared audio after Play audio, with its clock advancing from 0:02 to 0:09. It then played the available video over the same interval. The small screen showed different player positions in the two video samples. On the 18 Pro, one simulator command ended before the test could operate the playback controls. A successful retry observed the audio clock advancing from 0:02 to 0:09 and then recorded Get video and Play video. The video clock also advanced from 0:02 to 0:09, with a moving generated pitch.

On the final release Chrome 157 on Android 16 recorded zero play calls and zero decoded video frames or audio bytes before the explicit Play action. After Get video and Play video, the clock advanced from 0.21 to 2.73 seconds, rendered frames rose from 9 to 72 and decoded audio increased from 5,809 to 28,306 bytes. After the separate Play audio action, the audio clock advanced from 0.47 to 2.98 seconds. The exact playing audio file decoded to a non-silent signal (RMS 0.094).

Safari evidence consists of visible player states, clocks and captured frames. Only the Android run instrumented every play call before user selection. Simulator and emulator results do not establish physical speaker output, older iOS 18 compatibility, cellular handover or protected-programme capture.

### Android pause after previewing a share

The first Android matrix run established playback but left the audio playing during an attempted pause after Share. A focused real-touch test then found the visible Pause button, recorded the click and saw the player stay paused at 2.571 seconds for 1.6 seconds. Another trial starting with only audio did not establish an open media-share dialog.

The matched retest followed Get video, Play video, Play audio and Prepare selected media. The browser showed that the harness's positional selector for the last button actually matched Play muted preview. A verified tap on the labelled Close button dismissed the dialog. The next touch hit Pause this audio. The player remained paused at 3.901 seconds immediately afterward and 1.4 seconds later. The earlier unpaused observation remains recorded. No social post was sent.

## Public receiver check for the secondary-caption release

The Mac used native Chrome tab capture to share a generated training pitch and spoken commentary. The host stopped capture after the first 30-second video post. The two temporary native Safari simulators and the Android Chrome emulator all opened the same unlisted production invitation. The public manifest, all 29 assets and the script response in the host matched the staged release for [PR 286](https://github.com/ezzye/same-end-mark-2/pull/286). Android observed the deployed script path. The Safari trials did not hash the script inside each simulator.

| Receiver | Separate audio after Play | Video after Play |
| --- | --- | --- |
| iPhone SE, second generation, iOS 26.5, Safari | Player clock advanced from 0:03 to 0:10 | Clock advanced from 0:03 to 0:09 and players changed position |
| iPhone 18 Pro, iOS 27.0, Safari | Clock advanced from 0:04 to 0:10 | Clock advanced from 0:03 to 0:10 and players changed position |
| Pixel 9a emulator, Android 16/API 36, Chrome 157 | Clock advanced from 0.50 to 3.01 seconds. The receiver decoded non-silent audio in 566 of 600 windows. Pause held at 3.16 seconds for 1.4 seconds. | Get video at 22.8 seconds, ready at 41 seconds. Clock advanced from 0.42 to 2.93 seconds and frames rose from 12 to 74. |

The first automated Safari tap in each initial run did not establish playback. Repeating the tap after settling the scroll activated the player. In a fresh SE simulator, the native Play audio target stayed at the same position in three samples taken two seconds apart. One tap started shared audio and the clock advanced from 0:03 to 0:10 without a retry. Screenshots in the initial trials show a change in viewport position between samples. Movement at the instant of the missed taps was not observed, so the original cause remains open. The Editor independently inspected pitch-only crops and the on-screen clocks for both devices. The changes in player position were visible without the clock or other controls in the crop. On a small phone the composer and the expanded player controls occupied substantial screen space. The Android observer recorded zero play calls before deliberate selection.

The simulators used the Mac's network. iOS 26.5 was the oldest installed runtime. These checks did not cover iOS 17/18, physical iPhones, phone-speaker audibility, a mobile-data handover, protected broadcasts or match-length playback. The connected Android 17 Pixel had a locked screen and LTE when checked.

The temporary simulators and Android emulator were shut down and the host left the unlisted room. The host cleanup census missed a periodic sample. On follow-up the browser was confirmed to have exited, without remaining owned processes or open profile files. Only its identified temporary profile was removed.

## Physical Pixel on the steady-download release

A Pixel 10 Pro XL running Android 17 and Chrome 157.0.8103.51 followed a private invitation to a new room on `app-ff5e00d7803e1a00.js`. The Mac shared a generated moving pitch and spoken commentary. The phone used its cellular default route before and after the trial. USB carried browser automation. There was no reverse tunnel to the Mac. The active media peer connection reported a host and server-reflexive candidate pair.

The same post offered Get video and Play audio after 14.7 seconds. Downloading the video took about 21.5 seconds after the Get tap. No player started before a deliberate Play. With the video playing unmuted, its clock advanced from 0.477 to 2.988 seconds, rendered frames from 13 to 76 and decoded audio from 7,351 to 30,498 bytes. A subsequent Play audio tap switched to the separate audio. Its clock advanced from 0.327 to 2.844 seconds and decoded bytes from 6,467 to 28,817. At most one unmuted player ran at a time. The separate 30-second audio file had a non-silent signal in 572 of 600 windows. Pause held its position at 28.146 seconds.

The listener was unsure whether they heard either track. Speaker output remains unassessed. This static cellular trial did not exercise a handover or a full match. The fixture used a source note with transcription and AI disabled. The test tab closed and all five original phone tabs remained. The host left the room and its temporary browser exited.
