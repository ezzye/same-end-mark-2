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

## Operations

The control stack accepts a London zone, its pull origin, a Secrets Manager ARN for that zone's password and the `WebSourceEnabled` parameter. Its default, `auto`, advertises the helper when storage, the secret and the pull origin are all configured. A previously set `false` is preserved across ordinary stack updates. For the first rollout, explicitly stage with publishing off, prove that cleanup runs, then activate the qualified configuration. The room service checks for a recent successful sweep before signing. An explicit `false` remains the rollback switch. Package the Pages policy with the chosen pull origin before switching the coordinator on. Use the London test zone for synthetic qualification. A production zone requires its own short edge and browser expiry settings, CORS for `.m4s`, S3 compatibility and a tested cleanup path. The production site and the qualification origin must be able to submit browser PUTs with the signed headers.

To roll back delivery, switch off new grants and keep the storage configuration and scheduled cleanup in place until the helper prefix has drained and edge copies have expired. Already issued upload grants remain valid until their short expiry. Confirm a newly opened room receives no helper in its configuration, and check the prefix again after expiry. Keep the previous qualified Pages and coordinator versions available through the ordinary release process.
