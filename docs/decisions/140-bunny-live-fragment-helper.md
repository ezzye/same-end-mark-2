# ADR-140 · A short-lived London helper for the live picture

9 December 2026. The owner requested a Bunny helper for the peer network, including in private rooms, with fragments kept only for the live window. Activating it in production depends on the measurements below.

**10 December 2026 decision.** The helper is on by default for eligible private and unlocked rooms once the service is configured and released. Hosts and viewers need no setting. The host and each viewer decide automatically whether a particular fragment needs a CDN copy. The operator can switch off new grants during a fault and keep the cleaner running.

## What goes to Bunny

A host can upload the init segment and media fragments of the on-air picture stream, including any sound muxed into those fragments. The host sends the signed stream head to peers first. The helper does not receive invitation links, room membership, guest previews, the separate audio stream, member calls, saved clips or chat. Peers can keep serving the stream during a helper outage.

The host can publish a small init segment so viewers can check that their path to Bunny works. A viewer that verifies that segment and still needs a particular fragment requests its signed hash from the host over the room connection. The host applies its upload policy before spending bandwidth on the requested copy. Peer transfers already supplying playback continue while the upload runs. When the host confirms that the upload succeeded, Bunny becomes available to supply that fragment. The viewer checks the length and SHA-256 against the host’s signed descriptor and verifies the torrent identity before relaying a new copy. Browsers that do not support this exchange continue to exchange fragments with peers.

When two or more receive-only viewers need more picture data and can reach Bunny, they can request a signed fragment ahead of playback. The host confirms one successful upload to those active viewers. Each viewer can use that copy in place of another transfer from the host. A forwarding peer stays available as a supplier. If a confirmed CDN read stalls on a fragment needed for playback, the viewer can ask the host while that read is pending. Leaving the group or switching sources withdraws the outstanding permission.

## Room access and retention

The coordinator checks the open room's host capability before signing an upload. Browser requests go straight to the storage or pull endpoint. The storage password belongs on the server. A fragment URL on the pull zone is a bearer link during its lifetime. Someone given that URL outside the room can retrieve that fragment. There is no new playback entitlement or rewind feature.

Storage objects become eligible for removal 180 seconds after their last write. An independent scheduled job checks every minute even after the host closes the tab. The init segment can be refreshed while a stream still needs it. Edge expiry runs from each cache fill, so an edge can retain a copy after storage deletion. Set an edge TTL of 30 seconds or less, keep negative caching and serving stale responses disabled, and check the observable end-to-end lifetime from a cold and a warm edge request before enabling traffic. Browser HTTP responses should require revalidation or expire promptly. Previously downloaded participant copies have their own lifecycle. A viewer significantly behind live can still ask peers for older fragments.

## Evidence needed for release

| Test | Acceptance |
| --- | --- |
| Real London storage and pull zone | Chrome and Safari upload with the actual app signer and read matching bytes. Wrong-size or wrong-content uploads are refused. Early misses recover. The sweep removes old test objects, preserves fresh objects, and the edge stops serving the removed bytes. |
| Helper switched off | The release and candidate run on the same Mac with programme sound and matched room profiles. Results must meet the existing release comparison in every room. |
| Helper switched on | Three interleaved repeats per condition. Compare startup, total frozen viewer-seconds, longest freeze and host picture level. The four receive-only viewers must benefit in every repeat. Any regression outside repeat variability in another room blocks activation. |
| Unavailable helper | Exercise connection refusal and cached errors. Peers continue to deliver without a playback regression, and the room can be stopped or restarted during a request. |
| Retention and operations | No object older than five minutes during healthy scheduled sweeps. After traffic ends and cleanup has had ten minutes, the isolated test prefix is empty. Record CDN traffic, charge, and any limits of the billing display. |
| Published build | Match the PR and merged Mac checks to their SHAs. Check the deployed coordinator, the Pages manifest and the page's allowed origins. In a synthetic room verify fragment delivery, peer fallback and scheduled deletion before tagging the release. |

The 8 December London baseline used a different signing path. It demonstrated 540 of 540 verified deliveries within two seconds on one home connection. The supplied cloud comparison used a simulated cache and omitted programme sound. Four receive-only viewers froze for 19 and 18 viewer-seconds with the helper off, and zero in both runs with it on. These observations justify a release trial. They do not establish performance for the enabled production integration, on a second network, or on a physical phone.

For subsequent qualification runs, each receive-only comparison must show verified Bunny media appended to a viewer's player. With freezes in the control, the helper must reduce total frozen viewer-seconds. If the control has zero freezes, the helper must also achieve zero. It must either reduce total host upload (including Bunny PUTs) beyond the full range of the three helper-off controls, or reduce the slowest viewer's time to moving picture beyond the control range without spending additional host upload beyond its control range. Compare equal observation windows, at least as much source material, and the same or higher minimum, mean and final host picture rates. The existing regression limits still apply to every comparison. A tie at the floor records no demonstrated benefit. Earlier run verdicts retain their original criteria.

## What the first London candidate showed

In real London storage, Chrome and Safari uploaded and verified 120 kB in 500 and 270 ms respectively after PUT acknowledgement. The signer refused short and damaged bodies. The sweeper deleted both expired origin objects and preserved the fresh control. A separate CDN read still returned the deleted bytes 60.605 seconds after origin deletion. We do not know when it first returned 404.

At 1 Mbit/s with four receive-only viewers, two comparisons showed the slowest viewer starting at 25 seconds with peer delivery alone and at 38 and 37 seconds with Bunny enabled. Both conditions had zero freezes. When CDN reads were refused, the same comparison gave 25 and 26 seconds with the helper off, and 47 and 50 seconds with it on. The host continued uploading while viewers received zero bytes from Bunny. The first such run accumulated 18 frozen viewer-seconds. The helper-off comparison also missed six repeat-spread thresholds across three room profiles. The 35th of 54 planned live runs stopped when a viewer failed the playback check. The interrupted test prefix was emptied.

These figures describe candidate `ba21bafa`. They are the reason for holding the release and retesting startup, delivery during a CDN outage, and expiry against the revised candidate. They are not observations of a production rollout.

On 10 December 2026 the four receive-only viewers running commit `4e104531` (tree `9d0617eb`) each appended verified programme media from Bunny in all three working-path comparisons. All twelve working and refused-path runs had zero frozen viewer-seconds. The helper missed the predeclared benefit threshold in two working-path comparisons. In the first, the last viewer started at 32 seconds with the helper and 25 seconds without it, beyond the five-second spread between controls. The host retained its top picture rate throughout, while its upload monitor reported pressure in 107 of 120 samples in each working-path run. The follow-up requires two current requests for the same fragment before a busy host uploads it. During the initial 15 seconds a single lookahead hint also needs corroboration. A viewer requesting its current playback gap can still obtain a single copy when the host has no observed upload pressure. This follow-up awaits native qualification.

## December 10 London qualification and follow-up

The London provider and deletion checks passed for commit `14670d0a`. The fragment requested before upload returned verified bytes 79 ms after the PUT. The cold control took 71 ms. Chrome and Safari both verified their uploads. For a fragment cached just before deletion, the last edge 200 was at 9.431 seconds and the first 404 at 10.479 seconds.

All 12 priority playback runs had zero freezes and all three refused-CDN comparisons passed. With four receive-only viewers, the last viewer started at 27 seconds in every helper-off run and at 27, 25 and 27 seconds in the corresponding helper-on runs. Total host upload savings were 9,294, 176,848 and −18,996 bytes against an observed control range of 78,046 bytes. Only the second trial met the benefit requirement.

The first shared programme PUT in that second trial took 1.888 seconds and all four viewers used the copy. In the other two trials, the first PUT took 2.882 and 2.126 seconds and outlasted the viewer’s two-second reservation. The follow-up lets the host tell requesting viewers when a corroborated PUT actually starts. For a non-urgent lookahead they may wait up to two fragment intervals, capped at the uploader timeout and measured from the original request. Only a successful PUT makes the fragment available for download. Urgent gaps and forwarding peers keep their existing paths.

A receive-only viewer with enough buffered video can also use a copy already uploaded for others. It can do so without requesting another upload. In the deterministic four-viewer check, two requests triggered one PUT, four players accepted that fragment, and the room sent zero direct host copies of it. Both that behaviour and the bounded wait need fresh native comparisons on the build integrated with the deployed release.

## Follow-up from the four-viewer Mac trials on f43bfe00

London signed uploads, Chrome, Safari and deletion expiry passed. All twelve playback runs had zero frozen viewer-seconds. Against matched controls, the helper saved 588,141 host bytes in the first ordinary room and used an extra 148,384 and 51,883 bytes in the next two. Control startup varied by two seconds. The ordinary rooms started their last viewers at 26 → 24, 28 → 28 and 28 → 27 seconds. Only the first room met the release requirement. Refused-CDN fallback passed in all three comparisons.

The first viewers requesting a fragment could hear that the host was uploading it. Another receive-only viewer could already be queued for the same bytes from the host before it heard that the shared copy was ready. The revised host announces a corroborated upload to the active receive-only group when the PUT starts. A viewer can defer its queued, non-urgent host request within the original deadline. A fragment needed for immediate playback, a transfer already delivering pieces and a forwarding peer remain available. The next fragment to append may still be several seconds ahead of playback. While the player has sufficient contiguous media and enough time for peer fallback, it may wait briefly for that same shared upload. During startup it also needs sufficient headroom below its first-picture target. An expired group request is withdrawn before any further request can commit the host to another upload. A successful PUT authorises the shared read. If the completion notice arrives without the earlier announcement, a viewer with a spare request slot can read the confirmed copy while its queued host request remains available. Either source must deliver verified bytes before the viewer can play them.

If an upload succeeds but a viewer loses its connection while fetching the programme fragment, that viewer immediately returns to peers. A 404 can still retry briefly while the edge catches up with the upload. A working initialisation file alone can otherwise admit the viewer to a failing programme path over and over. Following a programme failure, the viewer waits 30 seconds before checking the same previously uploaded fragment, if its grant is still valid. Repeated failures double that interval up to four minutes. The check uses an existing copy and incurs no new host upload. If the grant expires, a later normal availability check can admit the viewer for a new trial.

These changes keep the existing default and release criteria. Fresh London playback trials are required for this revision.

## London playback on c7612afd

The three healthy four-viewer trials saved 804,975, 972,793 and 777,457 bytes of total host upload. The helper-off controls varied by 171,251 bytes. All twelve priority runs had zero frozen viewer-seconds. With CDN reads refused, the slowest viewer started at 27 → 28, 27 → 25 and 26 → 28 seconds. The third pair exceeded the one-second range of its own controls. This held the release before the rest of the matrix.

The held run exposed an opening boundary in the common player. The host preview also waited for another fragment. After ten fragments the paused native playhead was at 40 ms and showed 19.928 seconds of video ahead. The control showed 19.951 seconds. The revised opening check can account for the measured offset between the signed programme origin and the start of the browser's continuous playable range. This requires a contiguous sequence from the first signed fragment, enough programme time and adequate delivery. The full player still measures actual first picture and freezes. New native runs record the signed and browser timelines together to test the explanation.

The earlier per-object HTTP counts missed successful downloads. Across the three healthy rooms they observed 6, 6 and 7 completions while the players verified 40, 44 and 42 downloads including initialisation. The lab now attributes a verified download to an acknowledged upload after the player checks the complete bytes and digest. Separate HTTP and application totals expose incomplete observations. Programme playback and total host traffic continue to determine the release verdict.

## London playback on 324e09df

London verified the previously requested and cold URLs 82 and 104 ms after upload. Chrome, Safari and deletion expiry passed. With four receive-only viewers, healthy delivery saved 550,223, 897,596 and 552,603 host bytes against a control range of 45,639 bytes. Of the first ten acknowledged programme uploads in each repeat, 20 of 30 reached all four viewers and 29 reached at least two. Every priority run had zero frozen viewer-seconds.

When CDN reads were refused, the last viewer started at 26 → 28, 26 → 26 and 25 → 26 seconds. The first pair exceeded the one-second spread of its own controls. The three other viewers in the held room started after ten signed fragments. The fourth viewer had 17.931 seconds playable through fragment nine. It received the bytes for fragment eleven before ten and could append both only when ten arrived. The previous native run did not record individual request times.

The default peer scheduler staggers requests to give another viewer time to supply a copy. A signed-room regression reproduced the later fragment claiming the host slot first. The revised player can ask the host promptly for the fragment needed to complete startup when the current roster confirms that all other viewers have disabled forwarding, the host advertises it, and the viewer has no working helper. A host transfer already delivering pieces can finish. The existing player thresholds still determine first play.

The Mac runner now checks all three refused pairs first, with identical browser request interception in both arms. It reports that comparison before starting the healthy pairs and retains the measurements for the full matrix. Receive-only viewers record the sequence and relative timings of peer fetch and append events through first play. This revision still needs fresh native playback qualification.

## London qualification on eb5bf755

All three refused-CDN comparisons passed. The last viewer started at 25 → 25, 26 → 25 and 26 → 26 seconds with the helper off → on. Healthy CDN delivery saved 570,978, 1,013,230 and 301,921 bytes of total host upload. All twelve priority runs had zero frozen viewer-seconds. Real uploads, Chrome and Safari reads, edge expiry after deletion and the final storage check passed.

The subsequent comparison exercised seven room profiles with both players using peers alone. All 42 native runs finished and transferred zero bytes from Bunny. Six checks held the release, all in the first repeat of three profiles. The later repeats are shown to distinguish a measured regression from a consistent change across a room type.

| Room and measurement | Repeat 1, release → candidate | Repeat 2 | Repeat 3 |
| --- | --- | --- | --- |
| Four receive-only viewers, slowest startup (s) | 26 → 28 | 25 → 25 | 25 → 26 |
| Host upload cut from 25 to 45 s, total frozen viewer-seconds | 4 → 13 | 8 → 4 | 10 → 3 |
| Same cut, longest single freeze (s) | 2 → 5 | 3 → 2 | 4 → 2 |
| Two relays and one receive-only viewer, slowest startup (s) | 25 → 26 | 25 → 25 | 25 → 23 |
| Same mixed room, final host picture target (kbit/s) | 400 → 150 | 300 → 400 | 400 → 400 |
| Same mixed room, mean host picture target (kbit/s, rounded) | 313 → 175 | 235 → 309 | 238 → 241 |

Two changes intended for helper-enabled rooms could also affect rooms with the feature switched off. The revised player uses the released startup-buffer calculation and peer-request ordering when the room service supplies no helper configuration. It still prioritises the final missing startup fragment when a configured cache is unreachable and only the host can supply it.

The lab also gave the first channel in its bandwidth queue repeated opportunities to spend the shared upload budget before another backlogged channel. The revised lab shares bandwidth across active queues by bytes and applies the same shaping to the released and candidate players. The old measurements cannot establish how much either difference contributed to the native results. Acceptance still compares actual moving frames, freezes and the host's applied picture rate in every profile.

## Peer-only startup with a slow delivery rate

A viewer can fill its initial buffer and still wait for first play when its measured delivery rate is low. In revision `ecec999e`, a receive-only viewer could give the sole host an urgent request for the first missing fragment even in rooms with no helper configured. That changed ordinary peer scheduling in the same rooms used for the release comparison.

Rooms without a configured helper now take the released player's opening-fragment decision directly. A viewer with a configured helper can still prioritise its final playable fragment during discovery. Once it has observed a cache failure, a receive-only viewer waiting with a full buffer can ask for its first missing fragment when the room confirms that the host is the sole supplier. Any fragments already verified and waiting for the decoder are skipped.

The helper-off startup and host-interruption results on the previous revision remain on hold. The interruption involved forwarding viewers, so the receive-only change cannot establish the cause of its late picture-quality recovery. The revised player requires fresh paired Mac qualification under the existing criteria.

## Four-viewer startup comparison, 11 December 2026

With the helper off, the last of four receive-only viewers started at 26, 25 and 26 seconds on the release. On candidate `19bd3b0f` the times were 26, 28 and 28 seconds. A replay of the released player gave 27, 36 and 27 seconds. The largest difference between two runs of the same release was 11 seconds. The three original controls spanned only one second. All four viewers in each of these nine rooms played without freezes. Those observations retain their original HOLD.

For fresh qualification, the owner accepts **under two seconds of extra startup time** in this room. The reference is the time taken by the released player to show moving video in the matching room. The approximately 20-second playable buffer forms part of that time.

Use eight predeclared room seeds. For each seed run the released player twice and the candidate once, varying their order. All four viewers have forwarding disabled. Both builds use the same test member IDs and per-participant random seeds within each triplet. Each viewer records two frames with advancing media time in the programme video. The lab starts the clock when it observes the host publish its first fragment. Startup is the elapsed time from that point to the second advancing frame. Take the slowest of the four viewers in each run.

The first matched run on `f184474c` captured all 120 one-second samples. The released player delivered 60 fragments and the four viewers showed moving video after 25, 26, 26 and 25 seconds with zero sampled stalls. A final clock check stopped before the lab saved the precise frame times or checked sound. Its error combined a maximum 100 ms round trip with a separate two-millisecond clock-alignment check. The other participants' final probes took 1–2 ms. The failed viewer's probe values were lost, so its exact failure is unknown. This run remains diagnostic.

In the revised lab the host marks its first observed publication on a monotonic clock and probes each viewer. The viewer timestamps the probe and its advancing frames on its own monotonic timeline. The host's send and return times bound the unknown instant of the viewer's reply. Those bounds give an earliest and latest possible startup per viewer and, by taking the maximum of each, for the last viewer in the room.

For each seed subtract the first designated released player's startup from the candidate's. At least seven of the eight differences must be strictly below 2,000 ms. Apply the same check to the two released-player runs in both directions. If either control comparison fails, the measurement is inconclusive and qualification stops. Report all eight differences, the worst case and the comparison with the second release run. A pass requires the comparison to stay below the margin even when using the candidate’s latest and the control’s earliest possible start. If measurement uncertainty straddles the margin, qualification stops as inconclusive. The scoring check also adds exactly 2,000 ms to a copy of the release measurements and verifies that it cannot pass.

This decision applies only to startup in the four-viewer receive-only room with the helper off. All other peer-only playback measurements, helper-on benefit, refused-CDN fallback, real cached errors and expiry still require their own passing results. The operator stages and checks the separate London production service before enabling it by default.

## 11 December 2026 · Correcting the programme sound comparison

The original Mac room lab asked for sound but left headless Chromium’s mute flag in place. It checked decoded bytes after pressing the first viewer’s sound button. Silent AAC also produces decoded bytes. In 66 helper-off rooms the host’s decoded audio counter advanced by about 4.48 kbit/s after 40 seconds of playback, and the end check always counted 1,001 more bytes. These recordings have no waveform measurement. Keep the old results for diagnosis and require fresh qualification.

In a separate diagnostic with the mute flag removed, each of three seeds ran the released player twice and the candidate once. The host upload limit was 300 kbit/s, shared by all traffic. With a verified 440 Hz programme tone, the host’s audio counter advanced by 92.4–92.6 kbit/s. All nine rooms ended at a 150 kbit/s picture target with zero sampled freezes. A picture target is an encoder setting. The observation does not establish a minimum quality or show the effect of enabling Bunny.

The corrected lab uses the same sound settings for both players. It checks four consecutive 100 ms windows of the synthetic tone on the captured tab and, after the timed measurement, on every playing viewer. It keeps the byte and mute checks. The signal samples establish sound at those points only. The tone check runs solely in the loopback test room. The release limits on startup, freezes, picture levels, benefit and fallback are unchanged.

The shared room queue also coalesced a compact audio capability announcement with one already queued before a later legacy greeting. In a paced handshake a quick reply could therefore leave compatible peers sending full audio metadata. Preserve the final compact announcement after that greeting under the existing rate and capacity limits. Legacy peers can still request full updates. The benefit on a real connection requires fresh measurement.

## 11 December 2026 · Checking sound while the picture is moving

The first released-player control on the sound-aware lab at `ba63dad7` started all four receive-only viewers. The final sound check encountered a paused player. Three viewers were paused in the last sample. The formal freeze metric counted 23 frozen viewer-seconds over 120 seconds. The recording has no complete viewer tone evidence and remains a failed attempt. Neither the candidate nor the helper ran in this comparison.

Four direct copies of the measured programme required about 1.38 Mbit/s before other traffic. Each viewer received about 3.18 MB for the first 74 seconds of media. The simulated host had 1 Mbit/s of upload capacity. The host kept a 400 kbit/s picture target. This run highlights a capacity limit for direct delivery and leaves the effect of the helper open.

For fresh tests, wait until the joined viewers have shown moving pictures. Then check each independently during advancing, muted picture playback. Use the ordinary sound button, require more than 1,000 newly decoded audio bytes and four consecutive 100 ms windows of the 440 Hz tone, and verify re-muting. Retain each result and the host measurement even if another viewer fails. Never resume a stalled player for the test. Record the full timed sample series including all pauses, the final state and the original startup clocks. Only provider requests observed through the last sample count towards the fault checks.

A late phone joining at second 60 has 60 scheduled samples. Retain a completed failed check for that phone. Stop the first receive-only comparison if either recording is incomplete. No startup, freeze, picture-quality, benefit or fallback thresholds change.

## 11 December 2026 · Comparing the faster release and keeping opening fragments in order

All 24 four-viewer rooms at `4bd68445` verified programme tone at the host and every viewer. The mean last-viewer start was 43.29 seconds on the candidate and 45.25 seconds over the 16 release controls. Mean total frozen viewer-seconds were 22.38 and 22.69 respectively. The release repeatability bound reached 4.87 seconds in one direction. The original verdict remains **INCONCLUSIVE**. Bunny was off throughout. These measurements cannot qualify a release or establish a benefit from Bunny.

In all eight candidate rooms the slowest starter downloaded a later fragment before an earlier missing one while building the opening reserve. Where every viewer is receive-only, distributing different fragments among viewers cannot create a new supplier. In a peer-only room with a confirmed sole host, a visible viewer approaching its full buffer now prefers the earliest eligible fragment while waiting for first playback. This order also covers the time between verification and appending the last fragment of the target buffer. The scheduler keeps the existing host turns, transfers in progress, audio settings and playback readiness rules. Relay rooms and rooms with the helper configured retain their existing opening policy. Earlier starts can leave less protection against later stalls. The complete playback comparisons still check freezes and picture quality.

For fresh four-viewer startup tests with Bunny off, the owner selected the faster of the two released-player runs within each group. Use policy `paired-faster-under-2s` and a new fixed plan of eight matched groups. Each group still consists of two release runs and one candidate run with the same participant identities and seed. Subtract the earlier last-viewer start of the two releases from the candidate’s last-viewer start. Account for clock uncertainty by subtracting the earliest possible control time from the latest possible candidate time for the upper bound. At least seven groups must have an upper bound strictly below 2,000 ms. Two definite misses hold the release. An uncertain outcome cannot pass. Print all eight comparisons, the worst delay and both released-player runs. Differences between the two release runs remain visible as a diagnostic. Previous recordings are ineligible. All other release comparisons remain in force.

## 12 December 2026 · Restore the peer-only opening choice for comparison

The sole-host ordering experiment at `cd61eda4` met the four-viewer startup limit in eight of eight groups. With Bunny off, the same recordings averaged 38.75 frozen viewer-seconds in each candidate room and 21.88 on the released player. The separate playback pairs recorded 14 → 30, 21 → 34 and 12 → 47 frozen viewer-seconds. Total upload and the target picture rate were similar. The room needed four direct copies on a 1 Mbit/s link. Opening sooner with less buffered media left less time before the receivers ran short.

Restore the previous peer-only choice among eligible downloads while preserving sequential appends and the protection for a low reserve once playing. Keep the configured helper path, the compact audio exchange, picture recovery and all qualification criteria. The pre-experiment player is a useful control. Its previous qualification remains inconclusive.

The third room with two forwarding and two receive-only viewers started 12 seconds later on the candidate. Its 400 to 150 kbit/s change took effect one sample earlier. This room has forwarding peers, so the sole-host condition does not explain the result. Allow this profile in the lab's matched peer-only comparisons to trace delivery with identical participant IDs and random seeds. These diagnostic measurements cannot count as formal release evidence. Recheck the complete candidate before shipping.

## 12 December 2026 · One relay offer at startup

Across two local diagnostic runs, the earlier peer opening reduced frozen viewer-seconds from 167 to 130 over six four-receiver pairs. Mean last-viewer startup rose from 41.07 to 43.70 seconds relative to the held candidate. These runs used three seeds twice and do not qualify the player. In the mixed rooms each of the four pairs where the first recipient’s forwarding role differed started sooner when a relay received the first fragment first. That correlation motivates a separate test.

The candidate retains the previous peer opening order. In a peer-only room with both a forwarding neighbour and a receive-only neighbour, the sharer can give a ready relay a single lead of up to 1,500 ms on media fragment 1. The relay must have a receive-only neighbour, be active and visible, and report a complete direct download of the signed initialisation object for the current stream. The host matches the receipt against its advertisement and checks current forwarding membership. A successful holder announcement, a failed send, withdrawal, disconnection or expiry releases the ordinary offers. No second relay is tried. Normal urgent access remains available. A new stream cancels the timer.

The full-stream reservation policy remains off. Set `firstCopy.mixedOpeningMs` to zero or omit it to disable just the opening offer. The setting accepts whole milliseconds up to 2,000. Rooms with a configured helper keep the existing helper path. The test harness records an anonymous host offer outcome separately from the first recorded viewer completion. A timeout can precede successful relay delivery. Neither observation changes any acceptance criterion.

## Operations

The control stack accepts a London zone, its pull origin, a Secrets Manager ARN for that zone's password and the `WebSourceEnabled` parameter. Its default, `auto`, advertises the helper when storage, the secret and the pull origin are all configured. A previously set `false` is preserved across ordinary stack updates. For the first rollout, explicitly stage with publishing off, prove that cleanup runs, then activate the qualified configuration. The room service checks for a recent successful sweep before signing. An explicit `false` remains the rollback switch. Package the Pages policy with the chosen pull origin before switching the coordinator on. Use the London test zone for synthetic qualification. A production zone requires its own short edge and browser expiry settings, CORS for `.m4s`, S3 compatibility and a tested cleanup path. The production site and the qualification origin must be able to submit browser PUTs with the signed headers.

To roll back delivery, switch off new grants and keep the storage configuration and scheduled cleanup in place until the helper prefix has drained and edge copies have expired. Already issued upload grants remain valid until their short expiry. Confirm a newly opened room receives no helper in its configuration, and check the prefix again after expiry. Keep the previous qualified Pages and coordinator versions available through the ordinary release process.

## 12 December 2026 · Judge interruptions with the helper off

The owner chose interruptions as the regression measure for the four receive-only viewers. For fresh runs, `paired-interruptions-v1` replaces the comparison with the faster of two releases and its two-second startup margin. Keep earlier decisions and recordings with the policy that produced them. This change concerns testing only. The deadline for verifying a signed upload through the London edge is separate.

Run eight pairs on the same Mac and Chrome with a 1 Mbit/s host, four receive-only viewers and programme sound. Each pair uses the same fixture seed and participant identities. The candidate goes first in groups 2, 3, 5 and 8, drawn uniformly from the 70 balanced assignments before measurement. Each room runs for 120 one-second samples. A short startup probe can miss late freezes entirely. Keep every completed room, including poor starts. A missing, failed or inconsistent capture cannot pass. A repeat of this build must use the original recordings. Retain the existing independent checks for programme tone, advancing frames, longest interruption, applied picture rates and provider failures.

For a viewer starting at sample S, the 119 intervals contain S intervals of opening wait and 119 − S intervals after startup. Count a subsequent interval as frozen when the viewer is paused or the decoded frame count fails to advance under the lab's existing measurement. This is a one-second proxy for playback. It cannot resolve a brief subsecond hitch. Sum within each room before dividing.

* The primary measure is the percentage of all post-start viewer time spent frozen.
* Check the percentage of all viewer time lost to opening wait plus freezes too. Starting later could otherwise hide a deterioration.
* Record all first-motion times, frozen viewer-seconds, longest breaks and end pauses. No absolute startup difference determines the result.

For each measure compute eight candidate-minus-release differences. Report the mean, sample standard deviation, approximate paired t interval and all individual differences. The decision uses a one-sided randomisation test of harm. Reassign the two observed time slots in each pair under the hypothesis that changing the player has no effect. Enumerate all 70 balanced within-pair assignments, counting ties against the claim of harm. Hold when a positive mean difference has p ≤ 0.025 for either measure. This splits a 5% false-alarm budget across the two predeclared comparisons. With eight pairs the smallest possible p is 1/70. The result assumes no carry-over between rooms. A pass means this screen detected no regression. Small effects can go undetected. The test does not establish equivalence.

The older three-pair check for this same profile still checks the longest freeze and picture targets. When it has verified the new matched evidence it does not grade total frozen seconds or startup twice. Other room profiles and provider qualification retain their protections. Healthy four-viewer comparisons also report changes in aggregate application delivery and host upload in kbit/s between samples zero and 119. Host totals include charged Bunny PUTs. Bytes appended, moving frames and the maximum sustainable network load are different measurements.

## 12 December 2026 · Restore ordinary peer announcements by default

The three paired peer-only rooms with two relays and one receive-only viewer at 450 kbit/s started their last viewer at 25 → 27, 26 → 33 and 28 → 29 seconds (release → candidate at `41e3e1c6`). All six rooms recorded zero frozen viewer-seconds. The second pair exceeded the three-second range of the released controls. Keep the original hold.

The relay accepted the experimental first offer in all three candidate rooms. In the second pair the last viewer actually received the first fragment sooner. Fragment 10 finished appending at 29.37 s, against 25.78 s on the release. The candidate's delivery rate was low, and fragment 12 was already verified while 11 was missing. The player retained its reserve requirement until 11 and 12 could play in sequence. First motion was at 32.84 s, against 25.85 s. This trace shows where the wait occurred. It cannot attribute the entire difference to the first offer.

Set `firstCopy.mixedOpeningMs` to zero by default. With no configured web helper the host advertises the first fragment to every eligible neighbour without waiting for one relay. The explicit opt-in experiment remains available for tests. Configured Bunny delivery, normal peer selection, buffer safeguards, picture quality checks and release criteria are unchanged.

The regression test blocks all first-fragment downloads and inspects announcements before any receiver can complete a transfer. Both the three-viewer and four-viewer mixed rooms must receive the normal offers and then append the opening in order. This checks the routing decision independently of timing. Qualify the new build with fresh recordings before release.
