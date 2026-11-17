# Sharing a selected Same End clip to X

On 17 November 2026 we tested the handoff in signed-in Chrome on a Mac. Only a generated moving marker and a tone were used. The external composer received an inactive example link. No family conversation or active invitation was used there.

## Real X draft

The app's destination builder produced the intent URL for fictional text followed by a room link. X displayed the complete words and preserved the fragment, including the example post reference. The initial draft had no file attached. In a second draft the operator selected **Choose files** and attached the MP4 downloaded from a peer's share preview. Its bytes matched the prepared preview. The 516,587-byte file contained 640 × 360 H.264 video and AAC audio. Thirty decoded samples had distinct frame hashes.

X first showed “Preparing media”. The draft then displayed the video, its time scrubber and Edit media and Remove media controls. Its video element reported 640 × 360, ready state 4 and 30.176 seconds, matching the downloaded clip. The operator discarded that draft. These observations establish a working composer preview for this file. They do not establish provider transcoding, a published post, playback by an X follower or delivery of bare audio to X.

The counter uses twitter-text on the entire prepared caption and link. Tests cover the ordinary 280-weight limit, 23-weight recognized URLs, emoji, CJK and edits at the boundary. See [X's character-count rules](https://docs.x.com/fundamentals/counting-characters) and its [video instructions](https://help.x.com/en/using-x/x-videos).

## Reader-facing changes

The selected-media dialog describes the manual attachment before opening X. Download media still requires a current file grant. A prepared audio selection describes the room-link option. Text-only posts keep their existing X control. An initial 390-pixel screenshot exposed very low contrast on the social buttons. The updated control uses explicit foreground and background colours, including its disabled state, and a visible keyboard focus ring.

A 390-pixel viewer received a video from the sharer in an ordinary private room. The test required the actual selected preview and downloaded file to have identical SHA-256 digests, a source grant, several distinct decoded frames, the complete prepared caption and a link to the correct signed clip. The destination URL was intercepted for this part to keep the real room out of X. The real X draft above used an inactive example link instead. An independent usability critic reviewed the revised panel. The enabled destinations had a minimum measured text contrast of 15.3:1 in both themes with no horizontal overflow.

Earlier trials exposed a test observer that tried to fetch a blob URL under the room's content policy, a false alarm caused by treating the public verification key as a private joining secret, and the fact that a numeric loopback URL does not shorten in the local weighted-text counter like the public domain. The final local setup used an isolated HTTPS hostname mapped to the local app. The test required exactly the three public link fields and a matching source verification key in the signed post reference. Private joining and hosting credentials were excluded. No contact list or account data was recorded.

## Public readback

The selected-media changes are live at www.sameend.com. Application source 123f5b0f, Pages a3df5011. All 38 public site files and the previous cached application were verified. [Source PR #351](https://github.com/ezzye/same-end-mark-2/pull/351).

On the released app the Mac shared a generated moving tab to two browser viewers. A viewer opened Share on the received post, obtained the source’s grant and downloaded the selected video (514,715 bytes). The file matched the preview, and independent decoding found 30 distinct sampled frames. The captured X handoff matched the approved caption and the exact room/post link. When permission expired, the actions disappeared. The public check intercepted the outgoing X intent. The real X attachment trial above separately used an inactive link. No post was sent.

All 1,984 application tests and 76 directory tests passed. An independent usability critic reviewed the corrected 390-pixel panel. The enabled destination labels exceeded a 15:1 contrast ratio in both themes. Browser cleanup passed.
