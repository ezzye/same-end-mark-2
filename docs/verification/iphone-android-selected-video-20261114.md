# Sharing the video a supporter watched

PR [234](https://github.com/ezzye/same-end-mark-2/pull/234) lets a viewer export the smaller signed video under the parent post’s invitation. Each file needs its own source-author permission. The app remembers which video played after its player releases the file. Preparing the export and handing it to another app are separate actions. Opening Share focuses the heading, so the keyboard stays closed until the viewer chooses to edit the caption.

## Mobile tests on 14 November 2026

All three viewers received generated football footage shared by a Mac. The iPhone 13 and iPhone 18 Pro ran Apple's Mobile Safari simulators on the same Mac as the sharer. The Pixel 10 Pro XL was a physical phone running Android 17 and Chrome 157 on mobile data. The Mac was on Wi-Fi. The coordinator supplied room metadata and STUN assisted peer discovery. It hosted no programme media.

| Viewer | Received post and deliberate playback | Share |
| --- | --- | --- |
| iPhone 13, iOS 26.5 | Joined the private invitation, received the source note and played a 320 × 180 video. The player advanced for 2.69 seconds, presented 39 frames and exposed one audio track. | The smaller excerpt opened in the native share sheet. Save to Files produced a 995,996-byte H.264 MP4 with stereo AAC lasting 30.07 seconds. |
| iPhone 18 Pro, iOS 27.0 | Joined the private invitation, received the note and played a 320 × 180 video. The player advanced for 2.30 seconds, presented 36 frames and exposed one audio track. | Save to Files produced a 995,282-byte smaller H.264 MP4 with stereo AAC lasting 30.07 seconds. |
| Pixel 10 Pro XL | A cellular viewer received and deliberately played an additional publisher’s smaller clip. A separate single-sharer room completed the selected-file check. | The 994,390-byte prepared file matched the deliberately played file by SHA-256. The smaller option was preselected. Android displayed the native share sheet and returned to Chrome after cancellation. A saved file in Downloads was unconfirmed. |

The initial Share dialog focused the caption box and raised the keyboard over the iPhone controls. Both simulator versions and the physical Pixel opened the corrected dialog by touch and retained the full viewport. On reopening the dialog, caption editing remains available. The simulator focus checks used the actual dialog component on a test page. Both simulators separately loaded the complete corrected application and stayed silent at entry. The media-room trials used the application built immediately before the focus and remembered-selection fixes.

A separate decoder check served a known Pixel-received file locally to both simulators. Each stayed paused until a trusted tap, presented 42 frames and reported one audio track. This check isolates file compatibility. The room checks above used peer delivery. Speaker audibility on this run, a physical iPhone and NOW programme playback remain unverified.

## Release evidence

The merged source is `2a2ef9e8c86aed87af61d87c94200ec0bb2feb72`. The tested tree and merged tree match. The final local build, type checks, standard tests, document checks and 3,848 component tests across 421 files passed. The inventory of 4,855 inputs was unchanged. Five initial standard failures and sixteen component failures exposed incomplete test stubs. Fixing the stubs preserved the product bundle. Independent review covered representation grants, exact selection, expiry, consent, focus, cancellation and replay after playback ends. The GitHub-hosted macOS composer check never started because GitHub reported an account billing or spending-limit issue.

The [Pages revision](https://github.com/ezzye/same-end/commit/8e7f1b01bd96dfc47be93473b920b2cff5703c16) serves application SHA-256 `a3a676ced0f066d3052cd4868dc577feefed3590bd7da3dc7b477d5d68b55942`. Provider success and byte-for-byte public readback covered the 29 listed assets, the release manifest, the previous immutable application and the selected worker. The AWS coordinator configuration and worker were reused.

A fresh Chrome context with empty storage followed the link from the Pixel’s prepared caption, joined directly and received the signed parent post. No media played on arrival. Deliberate Play rendered eight frames. The link stayed in memory, and the isolated recipient shared the Mac with its publisher. No social post was sent.

## Private room on the deployed site

Both Apple simulators opened an unlisted invitation in Mobile Safari on the deployed `www.sameend.com` build above. A Mac shared a generated moving football pitch with synthetic commentary. Each viewer received the sharer’s note, tapped Get video, then tapped Play video. Each showed a playback control and moving players. Two screenshots per device showed changes in the red players’ positions within the same green pitch area. The simulators used the Mac’s network. No listener assessed speaker output. Both temporary simulator devices were removed afterwards. The older iOS 26.5 runtime remains installed for repeat testing. Xcode did not offer iOS 18.5 for download.

On the physical Pixel, one automated public attempt timed out during room readiness and another timed out during navigation. A separate run in regular Chrome used Android’s native screen controls and the phone’s cellular connection. The phone displayed a connected peer and the generated source note. After a tap on the card, the players moved and the displayed position advanced from 0:00 to 0:12. The evidence does not distinguish whether that tap landed on Get or Play during automatic preparation. Later, the player was paused at 0:25. A tap on the visible “Play this clip” button changed the player to “Playing clip” with a Pause control. Speaker output and file identity were not measured in this native run.

The Android 16 ARM64 emulator ran System WebView 133.0.6943.137 in a disposable app. It joined the deployed room, reported a connected peer and received the generated post and sharer’s note. Tapping Get returned “Clip could not be retrieved.” No video played in that room. In a separate decoder check, the same WebView played a 991,371-byte H.264/AAC file previously received on the Pixel. The player was unmuted and playback and rendered-frame counters advanced. The cause of the room retrieval failure remains open. Chrome 133 separately showed its first-run agreement in both the fresh emulator and a read-only lab profile. Its room playback remains untested.
