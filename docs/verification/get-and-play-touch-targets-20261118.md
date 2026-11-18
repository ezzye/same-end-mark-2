# Getting a clip without starting playback

The public two-sharer Safari trial found that Get and Play occupied the same rectangle on both video cards. During an earlier trial, a native tap aimed at Get selected Play after the clip arrived. The app has separate commands for fetching a clip and playing it. Both need to remain distinct while the user is touching the screen or using the keyboard. [Previous Safari trial](two-sharer-safari-confirmation-20261118.md)

## What the viewer sees

Get occupies the first column of the card's video controls. Once the video arrives, Play appears in the second column. The former Get area stays clear. A wrapped retry message keeps its space when the transfer starts so a picture or audio button below cannot slide into the area the viewer was reaching for. If readiness changes while the button has keyboard focus, focus stays at the video's control group. The viewer can Tab to Play.

## What the trials uncovered

On the published frontend with bundle fingerprint `b0f258fbe7c5885d`, stock Safari on an iOS 26.5 simulator showed overlapping Get and Play targets for a signed clip delivered by another browser. The page stayed at the same scroll position, but a status change above the post moved the card up by 21 CSS pixels.

In the first candidate that separated the two buttons, Get and Play had zero overlap. A native touch at the former Get centre nevertheless selected Play audio on the row below, and the audio advanced for 2.8 seconds. A browser coordinate lookup alone had reported an inert surface at the same spot. The next candidate reserved room for the narrow viewer's two-line status. The original failure remains part of the evidence.

The independent usability reviewer checked the two-column layout, long retry labels, holder departure, keyboard focus, replay and the alternate details view. Receiver trials use a generated signed video. The earlier [physical Pixel test with football audio](retained-highlight-cellular-20261118.md) separately records the owner's confirmation that audio came from the phone speaker after the sharing Mac left.

In the revised Safari candidate, the status remained 43.16 CSS pixels tall as its text shortened from 68 characters to 39. Get and Play were 152 by 44 CSS pixels with an eight-pixel gap between their columns. The card and scroll position stayed fixed. A trusted native tap at the old Get centre left both media players stopped over three seconds. The next tap on Play selected the signed 320 by 180 clip. Playback advanced from 0.114 to 2.036 seconds and from two to 27 video frames. The receiver used the candidate HTML and JavaScript in stock mobile Safari with a real peer and the live coordinator.

The guarded Mac Chromium regression uses the production timeline and CSS with a generated video. At 320, 390 and 1280 CSS pixels wide it tests the video on its own, with an audio option and wrapped retry, and with a decoded picture. Before the change all nine trusted Get presses spanning the readiness update started video. The revised implementation passed all nine. It also checks a new tap in the old position, an explicit Play followed by advancing frames, and keyboard focus across availability changes. The component harness drives the availability transition. The native Safari trial obtains the clip from a peer.

## Public release

[Source PR #472](https://github.com/ezzye/same-end-mark-2/pull/472) merged at `190f187d`. [Pages commit 7ff7f34f](https://github.com/ezzye/same-end/commit/7ff7f34f8848d05032625a39e0f904df255504c8) published the HTML and app. At 15:25 UTC on 18 November, the canonical site served all 39 release files at the expected sizes and hashes, and still served the previous application file. The final source passed 2,452 app tests, 75 directory tests, type checking and 20 guarded Mac composer cases.

A fresh iOS 26.5 simulator opened the canonical site without asset substitution. Stock Safari joined an unlisted room over the real coordinator and received the generated signed clip from the peer. Get and Play occupied separate 152-by-44 targets, the card moved zero CSS pixels and the status kept the same height. A native tap at the former Get centre generated no click or media events over three seconds. One deliberate tap on Play advanced the 320-by-180 red picture from 4 to 26 decoded frames and from 0.031 to 1.961 seconds. The room was closed and the owned simulator removed.

The Mac saw the physical Pixel awake with Wi-Fi off during preparation. At the public Android checkpoint, both the Android device list and the Mac USB inventory were empty. A second check confirmed the disconnect before any phone tab or test room was opened. This run therefore supplies no physical Android result for the revised controls. The separate football-audio receipt above remains specific to its own room and release.

## Physical Pixel after USB reconnection

The owner reconnected the Pixel 10 Pro XL on 18 November. The phone opened the canonical frontend from [Pages 23452e69](https://github.com/ezzye/same-end/commit/23452e697a47b65126360f65708282a87e87d771) in Chrome 157 with Wi-Fi off. Android reported a validated cellular connection and LTE/NR non-standalone. Both the public HTML and application bytes on the phone matched the published files. Earlier attempts found the existing profile opened in the Live rooms directory. The passing run used the ordinary Home button before joining the unlisted room.

A peer supplied a generated signed clip. Automatic preparation moved the card by 0.011 CSS pixels, with zero overlap between Get and Play. A trusted tap at the old Get centre caused zero interactive clicks and zero playback events, and the clock remained at zero for three seconds. A separate trusted tap on Play advanced the video from four to eight frames and the clock from 0.040 to 0.367 seconds. The two decoded frames had different hashes. The cellular-matched direct UDP candidate pair carried 468,553 received bytes. A separate relay candidate pair recorded 2,490 bytes, so the trial does not attribute every byte to the direct path. No HTTP media delivery was observed.

The phone's existing tabs, saved video settings and USB forwarding state were preserved. The test left its room and closed its tab. This run checked deliberate picture playback. Speaker output was confirmed separately for the [earlier football highlight](retained-highlight-cellular-20261118.md).

## Requesting the download on a physical Pixel

Two short trials used the public [Pages build 500e0539](https://github.com/ezzye/same-end/commit/500e053966859bbbee4c94963b76aa3dfe51ff13). Chrome 157 on a Pixel 10 Pro XL received a signed, generated 320 × 180 video from a Mac peer in an unlisted room. The phone’s homepage and application bytes matched the release manifest. Wi-Fi was off. Android reported validated cellular service and 5G non-standalone before and after playback. Both trials used automated touch input on the physical phone.

| Viewer choice | Result before Play | Result after a separate tap on Play |
| --- | --- | --- |
| Prepare automatically | Get and Play had zero overlap. An instrumented tap at the old Get centre caused zero clicks or playback events. The clock stayed at zero for the three-second observation. | The picture changed, four decoded frames advanced to eight, and the second frame sample was taken 748 ms after Play. |
| Tap Get video | Play was hidden before the tap. It became visible 13.017 seconds after Get, including observation delay. Touching the old position then left the clip stopped for three seconds. | The picture changed and the clock advanced from 0.029 to 0.376 seconds. The second frame sample was taken 753 ms after Play. |

The initial preflight expected the Home panel. The phone had remembered the Live rooms directory. The rerun accepted either public landing view and followed a private direct link from the directory. Admission through a listed room was outside these trials. A viewer joined each room and played the clip through the production controls. The Mac generated the test clip and used the app’s signing and publication path. Screen capture, speaker output and whole-match reliability need separate evidence.

In each trial the selected cellular UDP pair showed received bytes and direct candidate types. The guards observed no HTTP audio or video and no media in the monitored signalling messages. Cleanup revoked the two direct links, left the rooms and closed the test tabs. The previous phone tabs, USB forwarding and three saved settings (automatic video preparation, key moments only and temporary clip storage) were preserved. An independent critic checked timing, playback events, decoded-frame changes and cleanup against both run records. A single observed download time does not measure cellular capacity.
