# Smaller video from a second room member

When the host approves another member to share a tab, that member's browser can prepare a smaller version of its own captured video. The room offers both sizes under one post. The viewer chooses Play, and either version carries the captured audio. Encoding is optional and uses the existing bounded worker. The original remains available if the worker is unavailable or the smaller copy takes too long.

The viewer checks the publisher's signature, the original post and its manifest before choosing a smaller copy. A new description must come directly from the authorised publisher. A viewer that already accepted that description can finish retrieving the bytes from a connected holder after the publisher leaves. A later arrival can still acquire a retained original if a peer holds it and the room has its publication record.

The receiver also checks saved media. On a page reopen, a stored smaller copy of an additional publisher's video needs a matching, independently admitted description before the app can use it again. A fresh offer can unlock those local bytes. Without one, the original has its own recovery path. Room media stays on the participants' devices.

The regression tests exercise three peers, a grant ending during encoding, queued descriptions after revocation, conflicting transfer identifiers, and saved copies. The three-peer component test deliberately removes the original publisher before the receiver requests the smaller copy from a holder.

## Qualification and release

A Mac ran two independent Chrome publisher profiles and a physical Pixel joined over cellular. In the release-candidate trial, the host approved the second sharer, both profiles kept posting, and the phone admitted the additional publisher's signed video description before that publisher left. The first profile had automatically saved a smaller copy. It continued publishing and served the phone's Get request after the other sharer left. The phone's trusted Play rendered eight frames by the first sample and used the exact file supplied over the peer connection.

For this generated tab the original was 1,796,617 bytes at 640 × 360. The received file was 992,550 bytes at 320 × 180, a 44.8% saving. The records matched 73 peer media pieces and the played file's digest. Independent inspection found the same 1,293 AAC packets in order, with matching packet times and durations. The phone's speaker output was unobserved. This run used one physical laptop and one cellular phone.

The test history includes an inconclusive capture-handle check, a run stopped by the three-GiB test-browser limit, a setup timeout at a narrower layout, and an 800 × 500 tab whose first recording produced insufficient savings. The latter kept its original. On the successful richer scene the aggregate browser peak was within 426 kB of that lab limit. Larger rooms and match-length sessions still need separate measurements.

The independent Editor compared the source and received frames and the recorded note. The corrected fixture showed red and white markers, and speech recognition matched the note about the red team. A still cannot verify the motion described. The Editor did not listen to the physical phone or review a real football broadcast.

[Source PR 232](https://github.com/ezzye/same-end-mark-2/pull/232) merged at `c628c70`, with the tested source tree intact. Build, type checking, document validation, 1,340 selected standard tests and 3,844 component tests passed on the Mac. GitHub’s hosted composer did not start because of an account billing or spending limit. [The Pages deployment](https://github.com/ezzye/same-end/actions/runs/43625088736) served the expected index, application and other 27 manifest assets over HTTPS. The existing coordinator selected the same immutable encoder. Cold desktop and mobile-width browser checks reached an enabled sharing action with no media playback. The offline guide's file download and share fallback passed in WebKit.

### Late viewer on the production site

Two separate sharers used an unlisted room on www.sameend.com. The host approved the other sharer and both posted generated moving pictures and speech. The Pixel joined over cellular after the smaller version was offered. The signed caption contained the timestamp and source note. The card displayed the sharer's words about the red team advancing. An initial public run stopped before media playback because the test compared the timestamped protocol string to the bare note. The corrected run checked the signature and the displayed note separately.

The phone deliberately selected Get, then Play. It played the same 992,598-byte smaller file identified by its signed description and verified peer pieces (68 matching pieces accounting for 991,461 media bytes). The visible 320 × 180 video advanced from seven to twenty rendered frames. Pause and resume preserved the player. Decoded audio advanced with the player unmuted. Nobody reported listening to this run. Both sharers remained online for this public trial. The separate release-candidate trial above exercised departure.
