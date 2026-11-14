# Durable social-feed recovery increment

Status: implementation and qualification in progress. The published first increment remains the release described in [the first-journey report](social-feed-first-journey-20261113.md). This document does not establish a new deployment or close SF-03/SF-04.

## Intended behavior

Temporary storage retains a versioned local post record containing the signed parent and independently signed clip-linked representations and captions. Restoration validates the current room, source identity, signed content and expiry. A stored record grants no publishing, membership or forwarding authority. Fields not present in the signed source, including capture-session identity and event time, remain unknown.

Incomplete downloads retain individual pieces in bounded IndexedDB storage. A committed candidate piece is not reported as verified merely because it came from disk. The peer engine checks its length and hash against authenticated torrent metadata before using it, and verifies the completed object's SHA-256. The final playable post must still match the signed manifest.

The existing temporary-storage preference controls the new store as well as complete clip copies. Deleting copies fences pending writes. Storage failure leaves useful available context; it must not claim that progress was saved. Existing explicit-play controls remain authoritative on restoration and repair.

## Predeclared local browser case

Run the existing managed two-browser harness with `PILOT_SOCIAL_RECOVERY=1`. Its exact source/build, resource ledger and private report are recorded before drawing conclusions. Use one publisher and one mobile-sized viewer context on the same Mac, a local metadata coordinator, and generated H.264/AAC content. This is not a physical phone or a separate-network test.

- Session and catch-up deadline: five minutes for the complete native run; 20 seconds to observe committed progress; 30 seconds to restore text; 60 seconds for preparation after holder return.
- Input: one finite 30-second generated video post, made from independently verified media objects, plus a complete explanatory caption. No real match, AI output or human listening claim.
- Interruption: allow 80,000 outgoing bulk-channel bytes, then inject bulk loss. Require at least one committed 16 KiB piece of an incomplete media object before closing the receiver page.
- Missing holder: disconnect the only holder's peer channels and metadata socket and set its context offline. Reopen the receiver in a fresh page with the same browser storage. The original signed context must remain visible as one post without a media-readiness claim or a playback attempt.
- Return: restore the holder's connectivity with default automatic preparation enabled on the reopened receiver. Preparation must complete without pressing Get; playback may not start. Inspect actual BitTorrent piece requests and prove that committed, subsequently validated piece indexes are skipped, missing indexes are requested, and the final playback blob matches the original source hash.
- Playback: explicit Play must produce native video frames and decoded audio evidence. No playback attempt is permitted on join, restore or holder return.
- Bounds: incomplete pieces are eligible for at most five minutes, within the post's signed expiry; candidate-piece storage is capped at 1,024 pieces/16 MiB. Post metadata is capped at 64 records per room. These are implementation bounds, not full-session retention acceptance.

Raw reports, invitations, participant identifiers and diagnostics stay outside the repository. Failed runs remain part of the evidence. Resource/cleanup verification and independent critique are required before reporting the native case as passing.

## Failures retained during qualification

The first full regression run passed 3,322 of 3,323 component tests. A lifecycle fixture omitted the new storage interface; updating that mock preserved the original assertion, and the 107 affected checks passed afterward. This does not replace the required final full regression run.

Native run 1 reached the fresh-page rejoin but displayed no restored post. Both the local and AWS coordinators deleted a started room when its last participant disconnected, so the viewer could not authenticate before restoring local context. The fix preserves an empty social room until its original expiry, within the existing room cap. Original token, source and profile validation still applies. An empty room occupies a slot for the remaining lifetime, up to four hours, and is not publicly listed without a connected host. The two coordinator suites pass 53 checks; native confirmation remains pending.

The next native run adds progressive stage evidence, an explicit zero-holder check and automatic preparation on return. It uses a 600 kb/s generated video, within the existing automatic preparation size limit. The initial 800 kb/s fixture and failed run remain recorded separately. Neither run changes the source-integrity or click-to-play requirements.

Native run 2 verified one restored signed post and a committed 16 KiB candidate piece after closing the receiver page. With zero peers, zero fresh holder claims and no complete local media, the caption and waiting message remained visible, with no playback attempt. The run then failed waiting 40 seconds for the holder to reconnect, so it did not establish completed byte reuse or playback. Source inspection found that the host's reconnect path required active capture, excluding an idle host with retained posts. Correction and a new native run are required. The report inherited an incorrect fixture count of five; the actual run staged one post, as recorded by the independent review. Five minutes describes reuse eligibility, not guaranteed physical deletion from a closed browser.

Idle social-room hosts now reconnect with their existing in-memory credentials and original expiry, without starting capture or playback. Explicit Leave, page closure and expiry fence those attempts. This retry path has eight attempts with a maximum eight-second delay; longer outages after retry exhaustion remain outside the demonstrated case.

Native run 3 passed the disconnected-holder recovery path, including authenticated reuse of a saved piece and explicit playback. Its declared bulk-loss threshold was not reached, so it proves disconnection, not injected loss. Native run 4 added a positive loss observation: 79,206 bytes sent and 10,240 dropped before holder disconnection. A fresh receiver page restored the signed post and candidate progress. Automatic preparation on holder return made no Get or Play request; the recorded piece index was skipped on the actual wire, and the completed 2,491,374-byte playback blob matched the original source hash. Explicit Play produced native frames and AAC decoded-byte growth. The full run took 48.597 seconds; the return-through-playback interval was 35.509 seconds. Neither counter is a human listening assessment.

Independent raw reviews confirmed the scoped observations and resource records for runs 1–4; fresh exact-owned cleanup checks followed each run. The second complete regression run passed 3,327 tests in 349 files, plus build, types and document checks, with unchanged frozen inputs and no skipped tests.

A separate Editor read the actual waiting and playing card screenshots. It found two misleading labels: a stale first-post waiting message and the generic use of “highlight” for recorded content. Both have been changed to neutral post/clip wording. Final checks of those copy changes, publication and public verification remain pending. Reading and static-image review are distinct from unperformed motion and listening review, real-match assessment and owner acceptance.

## Final release evidence, 13 November 2026

The final copy-corrected source passed the third complete regression run: build,
types, standard/component/document checks, 3,327 tests in 349 files, with no
skipped, cancelled or failed tests. All 2,620 frozen inputs remained unchanged.
The recorded precommit HEAD differs from the candidate commit; every one of the
25 committed changed paths is present in that matching inventory.

Native run 5 passed all seven recovery checks on the final bundle. The trial
observed 79,206 bytes sent and 10,240 dropped before disconnection. The receiver
restored one signed post without a holder or unsolicited playback. The saved
piece was reused; after the holder returned, the wire requested only missing
indexes, and the final playable bytes matched the source. The return-through-play
interval was 35.482 seconds. The separate Editor confirmed both targeted wording
corrections in actual waiting and playing screenshots. Its remaining presentation
notes were non-blocking; this was static-image review, not motion or listening
acceptance.

PR #164 merged as `b9251d9fc7d01f09b869f80c781abcf4436b0f3b`, with the exact
qualified candidate tree. Both existing AWS functions were updated, and their
downloaded ZIPs and all 30 members matched the prepared package. Existing
configuration, concurrency, origins and bucket public-access protections were
preserved. Pages commit `8b97379d3a249c6e3ca73c7a19d703d883031280` built and
deployed successfully in run `43433638080`. The actual build checkout, all 27
served assets including five font files, apex redirect and AWS frontend assets
were verified. Older content-addressed application files were retained.

The public native journey on `https://www.sameend.com` passed four checks:
normal homepage tab capture, automatic finite-video preparation, explicit Play
and production configuration. It captured one video and one audio track from a
generated canvas and tone. The receiver prepared its video in 43.093 seconds;
Play produced 15 native frames and decoded audio growth from 0 to 2,048 bytes.
The test reported no unexpected network requests. Independent raw review found
24 complete resource samples within the declared limits, zero observed swap
growth and unchanged frozen inputs. Fresh exact-owned cleanup confirmed all
47 known browser/driver/helper process identities absent after the run.

These are one-Mac, two-context synthetic tests. They do not establish intended
physical-device, separate-network, TURN, real-football, human-hearing, endurance
or owner acceptance. The source repository's hosted composer job
`43432728254` did not start: zero steps ran, and GitHub reported failed account
payments or a spending-limit restriction. Local checks and the successful Pages
build are separate results; hosted source CI is not green.

The earlier failed runs and pending statements above describe their recorded
points in qualification. This addendum resolves the final-copy, publication and
public-path checks only. All SF acceptance gates remain open.

## Remaining full-goal requirements

This case does not prove persistent playback positions, reading anchors or drafts; independently durable transcript-only/editorial posts; all supplementary media bytes; two concurrent authorised publishers; permanent loss of every stored copy; longer retention; real-match editorial quality; intended physical devices; separate networks or TURN paths; endurance or owner acceptance. The [full acceptance matrix](../social-feed-acceptance-matrix.csv) remains open. Those requirements remain part of the assigned goal.

## Paused post through tracker restart

In the previous client, a Pixel that had paused a verified clip at about two seconds could return to a player with no selected source and its time reset to zero when the room coordinator restarted. The host's private invitation field could also be empty during recovery. The original component test checked for unsolicited playback and missed the lost player. The first phone checks read a stale peer-ready indicator. A repeat required new coordinator welcomes on both devices and confirmed the failure.

The updated viewer retains a paused post that has already played while its signed card and room access remain valid. A pending first play, expired access and changed card do not qualify. The host retains the invitation during reconnection. The independent critic checked stale media events and found another issue in the resume path at room expiry. The release retires expired media and rechecks access both when playback is requested and when a delayed native playback event arrives. An independent Editor reviewed the physical phone card. The paused player now gives a recovery message with its position, when known, and the applicable resume control.

The recorded physical test took 69.1 seconds. The Mac used Wi-Fi, the Pixel used mobile data with Wi-Fi off, and the two peers exchanged generated media directly. USB carried the phone’s connection to the local coordinator and device control. The media travelled on the selected WebRTC peer path. A separate coordinator process was stopped and restarted with its durable room metadata. While it was down, the Pixel deliberately played its verified copy. After fresh welcomes it was still paused at 2.106 seconds on the same post, element and source. The invitation, mute, draft and reading position survived. The player stayed paused through a three-second observation and advanced only after the user action. Chat worked afterward. The downloaded object matched the sender's hash. The browser decoded video and audio. Nobody assessed subjective listening in this run.

In an unlisted production room, a Pixel on cellular joined by direct invitation and exchanged generated messages both ways with the Mac. Its generated clip was already prepared; a deliberate Play produced progressing frames. After pausing at 2.514 seconds, the same player and source remained paused at that position for three seconds and resumed after a deliberate action. The matched cellular peer path and owned cleanup were verified. The player was muted; listening was not assessed. No production coordinator outage or owner acceptance was tested.

[PR 222](https://github.com/ezzye/same-end-mark-2/pull/222) merged as `48715217864f5ed351c7980d2b882614f2e1bfd2`. Build, type checking, standard tests, 3,824 component tests and docs validation passed locally. [GitHub Pages](https://github.com/ezzye/same-end/actions/runs/43611117342) published `be70d431dbdf8ffed5489824cc9d0f687f77ca84`. All 29 listed public files matched expected bytes and MIME types. Cold desktop and phone-sized browsers and the offline family guide download/fallback were checked separately. The earlier public admission change in [PR 221](https://github.com/ezzye/same-end-mark-2/pull/221) was verified active on the AWS coordinator. The tracker interruption in this trial occurred on the local test coordinator.

The checks cover one retained generated post. Complete-room recovery, physical mid-transfer supplier loss, all-holder absence and return, TURN, prolonged resource use, actual NOW reception and owner acceptance retain their separate gates. The original failed phone runs were retained. The first public trial created a room but timed out while using the pasted-invitation route, before the phone joined. The subsequent trial opened the received link directly. GitHub reported that the source CI job did not start due to an account billing or spending-limit restriction.

### When every holder leaves

A separate physical trial put the original generated video on the Mac and a disk-indexed copy in a second browser context. The cellular Pixel held the signed post without a complete local video. Its initial data-channel path to the holder was matched to Mac Wi-Fi and phone cellular interfaces. After the publisher and holder closed, a check stopped before the full five-second absence observation. The final phone snapshot showed one clip row, no player source and zero Play calls. This attempt did not establish that a returning holder restored the clip. Earlier attempts stopped in the caption and network measurement steps. All three restored the phone tabs and USB forwarding state. The controlled four-context result remains recorded in the [earlier holder-return trial](last-holder-return-20261114.md).
