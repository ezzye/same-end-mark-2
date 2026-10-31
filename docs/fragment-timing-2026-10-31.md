# Follow-up reliability: fragment boundary phase tolerance

A stricter receiver test discovered real playback starvation while the portable-verifier change was under review. That change was preserved and paused. The active fix is isolated from it on the deployed `1cb8386` baseline; native signature verification remains unchanged in this slice.

## Reproduction and cause

The first failed receiver window had 27/30 healthy one-second samples. A subsequent traced window had 28/30: the source produced a roughly four-second fragment, the viewer exhausted media at about 28.019 seconds, and picture/sound returned when the next object arrived. Per-second encoded audio/video packets continued during the delay. Once produced, the head was accepted within a few milliseconds and the peer object was transferred and appended in about 90 milliseconds. This trace does not attribute the earlier, untraced interruption to the same cause.

The installed muxer checks minimum duration from the last actual chunk boundary. Video keyframes follow a target-time grid. If one keyframe is slightly late and the next returns to that grid, their distance is slightly less than the target interval. With both the keyframe interval and minimum duration set to exactly two seconds, the muxer can skip that cut and wait for a later keyframe.

A deterministic replay using generated native H.264 proves the threshold edge: keyframes at 0/2/4/6 seconds cut normally, while moving only the second keyframe to 2.000001 seconds produces a 3.999999-second video-only fragment. In all twelve two-track baseline cases, the predicate at the next keyframe was 1.999999 < 2 seconds while both the queued-keyframe and timestamp-order conditions were true. After that keyframe was consumed, the video queue front was a delta frame, preventing a later audio packet from completing the missed cut.

The passive observer is inserted only into a test bundle. It records numeric cut predicates and leaves the dependency's condition unchanged; it does not modify the installed or production muxer. The diagnostic fixture is intentionally sparse one-frame-per-second encoded video with manipulated key phase and declared nominal frame rates. It is not an actual 20/30/60-fps encoding matrix.

## Small application policy

`fragmentMinimumSeconds` leaves two output frames of phase/rounding allowance below the desired interval, capped at one quarter of that interval. At the pilot's two-second, thirty-fps setting, the minimum is approximately 1.9333 seconds. The encoder's requested two-second keyframe interval and the viewer's one-second start reserve are unchanged. The lower bound remains at least 75% of the target so extra encoder keyframes cannot create arbitrarily short fragments.

This separates the desired keyframe cadence from the muxer's minimum cut threshold. It does not change the media protocol, add an upload origin, modify the signed descriptor limits, or promise a maximum delay when capture/encoding/keyframes are absent or late.

## Qualification

The replay includes four actual AAC configurations (44.1/48 kHz, mono/stereo), three declared nominal frame rates, and four phase offsets up to one nominal frame plus one microsecond. All 48 policy combinations stayed within the predefined 2.1-second replay-duration bound. Twelve unchanged-minimum controls reproduced the missed cut. Twelve missing-key controls produced long fragments; twelve delayed-key controls exposed a gap between a fragment start and its first video packet even when fragment duration looked short. Those negative controls establish limits, not a recovery guarantee.

Fresh-decoder selection checks initially decoded original encoded packets selected by fragment timestamp, rather than demuxing the emitted MP4 bytes. That evidence alone cannot establish actual muxed A/V continuity. The critic identified this distinction, and the strengthened check uses the actual emitted MP4 bytes instead: each initialization-plus-fragment is independently demuxed and decoded with fresh audio/video sinks. All 48 policy cases passed across 336 actual fragments, with both tracks populated, a verified key first video packet, positive decoded durations and finite bounded internal/boundary gaps. The video tolerance is one declared nominal frame plus 2 ms, covering the deliberately injected phase; audio allows one AAC frame plus 2 ms. These fixture tolerances do not replace the live playback gate.

The first strengthened run failed because its assertion also required video in six final audio-only fragments from the deliberately longer baseline AAC fixture. Their preceding video ended at 13.000 seconds; final audio covered approximately 13.034667–13.077333 seconds. The failed report is retained. The critic verified that all 48 policy cases already met the strict requirements, then reviewed a narrowly defined baseline-only terminal-tail rule: no missing midstream video is excused, the tail must follow video completion, and audio continuity remains required. The revised run passed, retaining the six exceptions explicitly. It did not loosen any policy-case threshold.

The previously failing generated peer-playback scenario passed thirty one-second A/V intervals with no waiting event, successful Rejoin and normal cleanup after the policy change, using native signatures in both parties. All sixteen checks in the complete local stability suite passed, including the existing four audio formats, capture/startup fault cases, three 30-second healthy playback windows, delivery-delay recovery, pause during starvation and final drain. The critic independently recomputed all 90 healthy intervals: at least 29 frames and 0.999 seconds of playhead progress each, decoded tone above -53.743 dB and no window waiting events. Stop drained for 14.25 seconds to actual completion with both capture tracks ended.

That complete suite preceded the final inspector strengthening; the final focused actual-MP4 check then passed separately. Its thirty-second live source produced fifteen steady media objects, a maximum recorded fragment duration of 2,000 ms and a maximum delivery gap of 2,009.9 ms, and delivered its final fragment normally. Source TypeScript, control/peer regressions and document checks also passed. The exact release evidence is recorded below. Failed runs are retained under the private `.local/improvements` directories; raw keys, invitations, addresses and media bytes are not committed.


Private acceptance records: `suite-2026-10-31T21-46-40-256Z/result.json`, `fragment-boundary/peer-playback-01.json`, `fragment-boundary/muxed-policy-01.json` (retained failed assertion) and `fragment-boundary/muxed-policy-02.json` under the app's `.local/improvements`. These establish generated local browser evidence only, not full-event or physical-family-device acceptance.


## Release

PR 7 merged as `5695966d0975893cd318888b29bb911f5394fe11` and was deployed to the existing isolated coordinator. The actual downloaded Lambda archive matched all three rebuilt entries; browser asset SHA-256 was `922d693e5075988bee94e7b04ff3dd81bb83e5167baf385888f39c96444fff44`. The independent critic repeated that comparison.

The public-control real-generated-tab smoke passed 11/12 A/V intervals and 12/12 source-health samples, with Stop, request deadline and cleanup verified. The first tone sample missed -60 dB despite 60 frames and 2.0044 seconds of playhead progress. Waiting count was one at both first and last observation; its initial duration was not measured. There were no reported viewer errors or unexpected observed HTTP routes. This was two Chrome contexts on one Mac, not a new cross-network or physical-device qualification. Private receipts are `archive-5695966-receipt.json`, `deployed-5695966.zip` and `release-5695966-result.json` under the app's `.local/improvements`.
