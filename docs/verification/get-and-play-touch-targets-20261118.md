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
