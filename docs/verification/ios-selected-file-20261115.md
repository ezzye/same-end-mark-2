# Sharing a selected video from Safari

A private-room member saved a generated video to local Files on an iPhone simulator. A newcomer used the link from the caption copied by that member to open the same post. This trial contributes to SF-07.

## Trial on the published application

The Mac shared a browser tab with a moving training-pitch animation and synthesised commentary. The source author enabled outward sharing. The source, iOS 27.0 Safari and a clean Chrome newcomer used the public site with bundle `875398a4ef436687` and the same Mac network. The test used one 30-second peer-supplied video. The plan required admission within 30 seconds, the selected post ready within 90 seconds, three seconds of silence before a deliberate Play, and a local recipient file identical to the selected source.

The first host attempt received HTTP 429 with an address-window retry time. The test waited until that time, then the coordinator admitted the host. In Safari, the receiver chose Get and Play. During the first preparation the 30-second window expired before the operator copied the caption. On fresh preparation the phone copied the caption and opened its native share sheet. The operator cancelled once, reopened the chooser, selected Save to Files and saved on the simulated iPhone. The file contained H.264 video and AAC audio, ran for 30.136 seconds and contained 1,518,446 bytes. SHA-256 matched the Mac’s selected playable file. A separate desktop member downloaded the same bytes through the application fallback. The first desktop harness run lacked a required helper path. A second attempt could not read the preview through a new fetch. The passing test observed the selected Blob and compared its digest with the actual download. Its clipboard was instrumented. The Safari test used the native clipboard.

The newcomer used the actual Safari-copied outbound link. The clean browser joined as an ordinary member in 1.025 seconds, highlighted the original selected post in 3.044 seconds and offered Play in 3.147 seconds. Playback stayed idle during the three-second observation. A trusted Play advanced 37 frames over 1.50 seconds. This trial covered one sharer and one post. It did not exercise a cellular connection, public social publication or a physical iPhone.

## Changes prompted by the trial

On a 390 × 700 Chromium viewport, expanding the media preview and full caption moved Prepare from y=544 to y=1198. Copy caption and Share file were at y=1302 and required scrolling. The revised dialog replaces Prepare with available actions before displaying the media preview and full caption. If a keyboard user still has focus on Prepare, focus moves to Share file, or Copy caption where native file sharing is unavailable. Expiry removes the actions and restores the preparation control. If focus has moved to the caption editor, it stays there.

A browser test loaded the exported MP4 with the actual component and application styles. At 390 × 700, 375 × 480 and 1100 × 760 the applicable Share, Copy and Download actions and Close were visible without another scroll. The harness varied native share capability; these measurements are layout evidence, not an OS handoff or a VoiceOver test.

The independent Editor read the exported caption and inspected eight frames from the selected file. The original wording “Partial video from the sharer” suggested an incomplete file. “Sharer’s video, limited context” describes the missing event context alongside the complete selected file. AI or speech recognition attribution continues to follow the media label when applicable. The fixture’s source note described the moving players but omitted that they were animated. Only the source author can supply that context for this example. Speaker intelligibility and real-match editorial quality remain open.

The local multi-format export journey initially rejected the public source verification key embedded in the selected post reference. The check now verifies the exact bound post reference and permits that public key only at its single expected occurrence. The original private join value remains excluded from the caption.
