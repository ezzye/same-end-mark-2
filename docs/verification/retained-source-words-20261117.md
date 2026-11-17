# When an additional sharer leaves

A viewer could receive a clip from a second sharer and lose the words explaining it when that person left the room. Another defect affected the next action. On a narrow display, clicking Play while a chat draft had focus could land on the poster instead.

## What the viewer experienced

Three Chrome sessions on one Mac joined an ordinary room. The host approved the second sharer. That sharer captured a tab playing a moving generated picture and a 72-second fictional football commentary. A separate viewer received the clip and its signed, locally sampled words, wrote a draft, and stayed in the room while the sharer closed the tab. The viewer had a verified local copy before departure.

With the previous release, the visible words “Green United are attacking, a pass into the box” became “From the shared screen”. The first candidate kept the exact words and draft. In both runs the first Play click failed. The input trace on the candidate shows pointer-down on Play, followed by a 60-pixel layout change when the message box lost focus. Pointer-up landed on the poster and the player received no request.

The final candidate kept the mobile name field in the layout when editing ended. The button stayed at the same position throughout the trusted click. The viewer's saved clip played with advancing time, ten decoded video frames and 6,215 decoded audio bytes at the sample. No player started before that click. When the host explicitly withdrew the departed sharer's permission, the sampled words disappeared. The candidate completed this sequence with no browser-page errors and cleaned up its test processes. These checks use a 390 by 844 browser viewport and a mouse on a Mac.

## Where the words can be shown

The receiver can display previously accepted, signed words against the matching clip while its room authority confirms the original grant. A later sharing grant does not revive words from an earlier grant. The registry checks expiry, source identity and grant generation. During membership reconciliation or loss of fresh confirmation the words can temporarily disappear. Receiving new speech or forwarding speech still requires its own authorization.

The independent reviewer read the before and after cards. The source attribution and partial-context label were legible. The sentence describes an attack and a pass. It gives no outcome. The reviewer also noted that keeping the name row visible costs roughly one row of mobile feed height. Visual order puts the optional name below the message box. Keyboard order reaches the name first. Physical phone keyboards, text zoom and very short screens still need testing.

## Recognition comparison

The same local recognizer was run on three spoken examples at four silence offsets. The original generated “Play restarts” came back as “Play” four times. Genuinely spoken “Clay restarts” also came back as “Play” four times. With a second voice, two variants turned “offside” into “off-site”. The software kept the negative in the eight examples containing one. These twelve synthetic runs do not justify a blanket name substitution or a change of recognition model. The previously observed public transcription error remains open.

## Regression checks

The independent reviewer checked the display permission and the mobile layout change. The original layout fixture still expected the former desktop sidebar and tried to click a control in closed details. The fixture now checks the current right column and opens the details before typing the draft. All nine desktop and phone-width component checks passed, including keeping Play in reach between pointer-down and pointer-up. The room trial above separately exercised the actual public-facing controls and real media. The production bundle stayed byte-identical through these fixture-only edits.

## Release

[Source PR #369](https://github.com/ezzye/same-end-mark-2/pull/369) merged at `6ba2878fed80406bac8171f16548f9882f52a073`. [Public Pages release](https://github.com/ezzye/same-end/commit/f15177c890ce798cda8c1f9df287e63f62762ed4) serves the change. All 38 assets matched the release manifest over public HTTPS. The earlier app fingerprint was still accessible. The coordinator confirmed public room creation, commentary availability and the two cross-origin requests. This frontend release required no AWS code change.

Type checking, the production build, 2,084 regular tests and 76 directory tests passed. The proposed eight-patch feature stack had already been released and is covered by the [earlier production and physical Pixel report](room-passages-20261116.md). A separate [100-minute physical Pixel test](mac-pixel-natural-renewal-20261116.md) on an earlier release verified natural renewal, new video and a correctly scored Editor post.

## Public-room result

Three independent browser sessions on one Mac opened the public site in a new unlisted room. Each session checked the served page and application bytes. The host approved a second sharer. That sharer captured the generated tab with sound. The receiver at 390 by 844 CSS pixels obtained both the clip and the signed excerpt. After the sharing participant closed their tabs, the receiver still saw “Green United are attacking, a pass into the box” with the same unsent draft.

In the public run a trusted emulated touch went down and up on Play with its top fixed at 552.39 CSS pixels. The selected video advanced to 0.564 seconds and the receiver reported 13 decoded video frames and 6,256 decoded audio bytes at the observation. The host then withdrew the grant and the receiver hid the sampled words. The room closed and the browser resource audit passed. No player started before selection. The observer measured browser playback only. This trial did not establish physical speaker output, capture of a real broadcast, or mobile carrier performance.

The Pixel was connected by USB with Wi-Fi off, but Android reported the screen locked at preflight and on the follow-up. A fresh physical phone trial for this release is outstanding. Physical iPhone use and three evenings with people, including a boxing event, also remain open.
