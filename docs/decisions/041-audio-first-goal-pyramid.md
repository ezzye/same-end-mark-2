# ADR 041: Protect live sound, then delayed video, then enrichment

Status: historical directions below are superseded by the accepted 13 November 2026 social-feed assignment; implementation and qualification remain staged.

The current governing contract is [the 13 November social-feed assignment](#governing-social-feed-assignment-13-november-2026) below, with its [acceptance contract](../verification/resilient-social-feed.md). The 11 November brief and earlier decisions and measurements remain historical evidence of their stated scope.

## Source and scope

The owner's revised goal is `same-end-mark2-goal-pyramid-20261107.html`, received on 7 November 2026, SHA-256 `4817230d087b7017dcb043067b1e1f15539c39274a2e2db4c748430af9e17397`. Its comparison uses commit `8e864f4`; the new audit inspected the later PR #109 application, with the test-only PR #110 changes. A successful invitation or short browser test does not satisfy this product goal.

The default constrained experience is continuous source audio with delayed video clips playing silently. Transfer capacity funds essential control and live sound first, useful video clips next, and images, transcripts and commentary from the remainder. A clip may download more slowly than it plays because playback waits for verified local media. Delay does not stabilise a queue whose long-term production rate exceeds spare delivery capacity.

Where sustainable, the same room should upgrade to one continuous video presentation with synchronised sound. Each viewer adapts to its actual path and device. The source and forwarding peers must also protect shared upload capacity. A smaller rendition must exist, have its own verifiable identity and advertise measured size and source range before transfer; scaling a large downloaded picture is not bandwidth adaptation.

All programme media remains peer-to-peer. The hosted coordinator may handle membership, signalling and bounded policy metadata. DeepSeek continues to receive transcript text and permitted asset metadata, not programme video, audio, screenshots or viewer chat. TURN-assisted encrypted peer paths require configuration and separate delivery evidence; they must not be described as direct paths.

## First playback decision

Sound ownership and visual playback have separate typed state. A delayed video never automatically owns the soundtrack. Selecting, fetching, starting, pausing, finishing, failing or cancelling a video must not pause, restart, seek or replace usable live audio. The video remains muted while a native play request is pending, after it settles and after stale callbacks. New picture state must not be presented as rendered frames without native playback evidence.

The viewer retains control. A global sound mute and a deliberate programme pause apply across outputs. Pause stream pauses the programme without discarding the selected media. Pause picture pauses only pictures while live sound continues. A manually requested audio excerpt is an explicit earlier-sound choice; an automatically selected excerpt may not displace usable live sound. Reading, seeking and fullscreen still preserve the selected clip's identity. Earlier pictures retain their source time or an honest unknown-position label. The interface must distinguish continuing, muted, blocked, unavailable and ended live audio.

This playback change alone does not reserve network capacity, produce smaller files, implement a resumable clip queue or qualify a whole match. A proposed internal-timeout retention correction is described in [resumable clip acceptance](../verification/resumable-clips.md#internal-automatic-timeout-retention); its candidate verification and release remain pending.

Automatic probe continuation is a bounded admission correction, described in [ADR 024](024-progressing-clip-downloads.md#bounded-continuation-of-a-cold-automatic-probe). It preserves a useful queued choice after a short audio-safety interruption without refunding begun attempts or resetting limits. The controlled policy/RTC comparison and actual application playback remain separate checks. This partial correction does not close GP-AUDIO or GP-QUEUE, or explain a historical public failure without direct evidence.

## Requirement and acceptance ledger

| ID | Required result | Evidence needed | Current gate |
| --- | --- | --- | --- |
| GP-AUDIO | Audio and essential control take precedence on every shared sender, forwarder and receiver path. | Compare audio alone with audio plus clip fetch, retry, start and cancellation on the same viable constrained path. Observe decoded output, continuity and live delay. | Open: existing reserve heuristics are not end-to-end qualification. |
| GP-RENDITION | Reduce actual audio bitrate and clip definition before withholding useful media. | Measured encoded sizes, authentic per-variant metadata, supported decoder transitions, useful sound/picture checks and a capacity drop/recovery trial. Bound concurrent encoders and memory. | Open: fixed profiles are not a rendition set. |
| GP-QUEUE | Useful delayed clips receive paced capacity before enrichment, retaining progress across holds and ordinary recovery. | Repeated clips complete on a narrow supported path, with bounded age/backlog/storage and no repeated restart waste. | Open: local resumable staging is a partial implementation; paced queue, cadence and end-to-end priority evidence remain outstanding. See [resumable clip acceptance](../verification/resumable-clips.md). |
| GP-PLAYBACK | Delayed video plays muted while live sound continues. | Controller and application controls tests, independent adversarial review, then actual peer playback with live audio advancing through clip lifecycle and deliberate pause/mute actions. | First slice deployed in PR #111; scoped automated peer playback passed. One earlier production continuity failure remains unexplained. Human listening and wider qualification remain open. |
| GP-TOP | New accepted events prepend; the default following view stays at a stable top presentation. | Desktop and phone-sized repeated arrivals preserve active media, position, fullscreen, pause, reading and chat drafts. Back to latest targets the top without silently unpausing. | Scoped implementation released in PR #118: [newest-first presentation](043-newest-first-stream.md) preserves keyed media/read/edit anchors and targets the top. [Recorded native/public evidence](../newest-first-release-2026-11-08.md) distinguishes generated-media desktop/390-pixel component cases, actual local peer chat and separate peer-media regressions. Broader acceptance remains open: this slice is not full physical-device, separate-network, human listening or full-event qualification. |
| GP-LIVE-VIDEO | Sustained capacity promotes to one continuous A/V event in the same room and falls back conservatively to sound and delayed clips. | A high-to-low-to-high peer-capacity sweep without recapture, duplicate sound, queue loss or repeated flapping; actual synchronised decoded output. | Open: separate legacy casting is not same-room adaptation. |
| GP-EXTRAS | Images, transcript delivery and commentary use residual bandwidth and processing. | Enrichment enabled/disabled produces the same agreed audio-continuity and admitted-clip targets; recovery remains bounded. | Open: individual asset admission is not strict shared-path priority. |
| GP-DIRECTOR | DeepSeek supplies bounded, source-grounded editorial plans, with more direction as capacity falls. | Validate real asset IDs, times, expiry, budgets, repetition and intent; reject stale or unaffordable plans and continue deterministic fallback during timeout. An independent Editor reads, watches and listens to delivered content; participants assess engagement and enjoyment. | Open: commentary and a rule-based card director are foundations, not this planner. |
| GP-EVENT | The room remains automatic and useful through an entire event and ordinary network recovery. | Retained full-event evidence on physical devices and separate networks, including audio/clip delivery, resource bounds, reconnects, useful progress and owner acceptance. | Open: short generated-content tests on one Mac cannot pass this gate. |

## Verification and release policy

Implement and review one coherent change before moving to the next. Preserve failed and unknown runs. Keep source/build checks, deployment identity, browser delivery, human listening, real-football editorial quality, physical devices, separate networks and owner acceptance distinct. Counters and green tests do not replace perceptual review.

The initial playback candidate had focused controller, player and application-control checks. The release evidence below qualifies only the stated automated scope. Existing public PR #109 evidence remains a social/capture baseline. No current result closes all nine gates.

The browser's initial capture and playback permission gestures remain necessary. Recovery must not claim that a stopped or revoked source is still broadcasting, or that capture permission survives closing the source. Retention remains bounded and requires a peer that still has the asset.

## First playback release: 7 November 2026

PR #111 merged as `68dc8340fa6bcba75554a5c1f5419befa2d049f6`, with candidate `37282b42081632137a0a78cf0b62985ff5a521b2` and tree `4eb32e559b33d33159a867f2257fc780469f6672`. The deployed application SHA-256 is `7014d0d5b609049acfa0d7c0ba69c423fdf3c1eceebbc5a9c799960d219109e9`. Both AWS functions use package SHA-256 `b2f66249f2d3d290f935dd8c238c3469761b582e4b334799dd2d33c11c057188`; GitHub Pages commit `2fdbb83887470ee58f0c586bfd167a3a9c361431` serves the matching frontend through `sameend.com`. Readback verified twenty assets, including five fonts. Configuration and existing limits were preserved. This release does not add a media server.

The change separates the live/explicit-earlier soundtrack from the always-muted video presentation. Native state, async generations and viewer intent govern each output separately. Picture pause and card focus changes retain the selected picture and playback position; global pause/mute remain authoritative. Sound controls distinguish live sound from an explicitly chosen earlier excerpt.

| Evidence | Result and scope |
| --- | --- |
| Full source checks, `full5` | Build, type, component and documentation checks passed; 1,755 tests in 200 files passed without skips. The complete 2,172-file source/dependency inventory remained unchanged through qualification. |
| Candidate peer trial, `native13` | Headed Chrome for Testing on one Mac, generated moving picture and tone, real hosted coordinator and two isolated peer contexts. Sixteen checks and nine cleanup checks passed: listing, pending-request refusal, host approval, decoded live sound, muted clip lifecycle, picture/global controls, real hidden/restored window, cancellation, another clip and chat. |
| First deployed trial, `public1` | Failed a live-audio continuity/tone assertion. Cleanup and source identity passed. The failing PCM window was not retained, so the exact cause remains unknown. A later pass does not erase or explain this failure. |
| Complete deployed repeat, `public2` | The unchanged original predicates passed all sixteen checks and nine cleanup checks against the actual published frontend. All nine retained sound windows independently recomputed as passing, including the window after global Resume. |
| Twelve-cycle deployed diagnostic | Eleven cycles passed the original immediate-resume continuity predicate. In cycle six the first unpaused analyser sample was zero; the next contained the expected tone about 114 ms after Resume, followed by strict continuity. All twelve measured sampled recovery within 16–115 ms and at least one second of strict subsequent continuity, with stable sources/contexts, no dropped records and verified cleanup. The diagnostic's 1,000 ms target is a measurement criterion, not a perceptual acceptance threshold. This is a plausible transition mechanism, not a retrospective diagnosis of `public1`. |
| Independent reviews | Separate technical critics reviewed the source, release operators and actual run records. The stream Editor read an actual generated-content screenshot and found the sound/picture wording clear. Watching, listening and football engagement/enjoyment were not reviewed. |

The deployed repeat and diagnostic used the existing private-host path after the test address reached the unchanged public room-creation limit of ten per day. Anonymous directory requests, refusal before approval and approved joining were still exercised. No public admission counter was reset. Earlier PR #109 production trials separately passed the public homepage sharing flow. Do not describe the private-host repeats as fresh public-creation tests.

Private result records remain outside the repository. Their independent review SHA-256 values are `b6b3bbf4356b3b17f03ac1a95ccc5f116d8511aac2f9cf954c0882863291beef` (candidate), `aa14c30ff671b9fc8e0a22176855f26e1a9c75123de82de5a075fffb82615261` (complete deployed repeat) and `68ee76302338f463c1a5c9085d1223af74aeb619523dec384532f2bc6508beaa` (twelve-cycle diagnostic).

This evidence supports the scoped automated playback release. It does not establish human audibility, physical Android/Windows/Mac interoperability, separate-network or TURN delivery, a whole event, 100-viewer capacity, real football editorial quality or owner acceptance. The unresolved first deployed failure and the other eight architectural gates remain open; GP-PLAYBACK still requires its wider listening and device qualification.


## Playback direction superseded: 11 November 2026

The original muted-video rule above records the decision and evidence for PR #111; it is superseded for the retained-source playback path. The current direction is nearly continuous buffered source sound with brief interruptions: a verified recorded clip may take audible ownership after playback starts and the source position is safely held while reception continues. On eligible return the retained source resumes from the saved position at normal speed; a legacy path may instead return near the latest playable sound. Global sound preference and deliberate pause remain authoritative. Unsupported or blocked clip sound must not be presented as audible.

PR #123 is a scoped playback implementation, not qualification of the full goal. Controller and automated checks are not physical listening or full-event evidence; wider device, network, continuity and owner acceptance remain open. The earlier PR #111 results and the unexplained public failure remain historical evidence of their stated scope.


## Governing implementation brief: 11 November 2026

The owner's **Same End Mk 2 · Goal and prioritised implementation brief**, supplied as matching text and HTML on 11 November 2026 (text SHA-256 `c03a31383b4ed3ff2f325ef8f1a03d92d125cab6d31f98cbd00f056e5e463c9b`), governs subsequent implementation. This section extends the existing GP identifiers; it does not turn the original ledger or older test results into current acceptance. The owner explicitly requested implementation against this plan on the current Mk 2 code.

The order is protected source-audio reception, retained unheard audio and essential control; useful admitted video clips with their own sound; then supplementary pictures, transcript presentation and commentary. Apply it to the source, every supplying peer and the receiver. Delay is acceptable. The earlier ready-first decision preserves useful clip work but does not permit it to consume audio return headroom, ignore a reservation refusal or silently advance an unheard cursor. Smaller qualified media and affordable future cadence should make clips finish, rather than treating zero useful video as a successful constrained service.

Selecting or downloading a clip leaves usable source sound available. Prepare and verify the actual clip, then coordinate a single audible handoff when playback starts. Hold and silence the source playhead during the sounding clip while incoming audio continues to be received and retained. On eligible end, stop or failure, resume that saved position at normal speed. A global pause, mute, deliberate picture pause or later manual choice remains authoritative. A muted player that advances through unheard source material does not implement this hold. No implicit catch-up, seek-to-current or faster playback is permitted; an explicit skip-ahead choice must explain its effect.

Repeated clips, pauses and stalls accumulate programme delay and storage. Declare the supported event length, lag/headroom, authority lifetime and delayed tail. Reserve return-audio capacity before another clip; defer or reduce future clips if it is unavailable. A legacy recorded-only room with no protected source may use the clip's own sound, but a missing or temporarily unavailable established return does not become such a room.

### Current requirement and acceptance ledger

| Existing ID | Current required result | Current acceptance state and next evidence |
| --- | --- | --- |
| GP-AUDIO | Protect reception, saved-position deadlines, unheard retention and essential control across the full shared path, including during clips and recovery. | Open. Existing audio archive, cursor and shared sender code are foundations. The cold-restore readiness repair is released in PR #130 with a scoped local peer trial; wider qualification stays open. Saved-position archive traffic priority is the next source correction (see ADR 051). Reconcile reservation refusal and critical-source admission; compare actual incoming coverage and saved return with and without clip load. |
| GP-RENDITION | Use verified smaller audio/video before withholding a medium, within bounded source/peer processing. | Open. AAC96/AAC48 paths and smaller clip copies exist; they are not a matched real-device drop/recovery or quality qualification. Measure actual bytes, identity, source range, holders, decode preparation and useful picture/sound. |
| GP-QUEUE | Finish useful selected clips through ordinary holds, reconnects and eligible supplier changes, ahead of supplementary work. | Open. Ready-first work is a candidate. Measure useful supplier rate, first-piece delay, availability and queue; compare request windows one/two/four before widening transport. Predeclare a useful played-clip cadence or maximum gap, deadlines and bounded outstanding work. |
| GP-PLAYBACK | Sounding clips hold the actual source position while reception continues, then return there at normal speed, with one audible owner. | Open. Supersedes the original muted-video result. Qualify capture, join, sound, repeated automatic clips, return and ordinary rejoin together; include refusal, error/stop, pause/mute, missing return, and no silent skip. A clip-only trial cannot close this gate. |
| GP-TOP | One stable top presentation, newest-first entries, safe changes at media boundaries, and preserved reading/fullscreen/drafts/intent. | Open beyond the earlier scoped newest-first release. Back to latest must neither unpause nor seek audio. Keep programme position, source time, arrival time and reported match time distinct. |
| GP-EXTRAS | Supplementary transfer, generation and retries yield to protected audio and admitted clips. | Open. Compare enrichment on/off under equivalent viable paths, including source/forwarder/receiver CPU, upload, storage and memory. Already received useful context may remain visible. |
| GP-DIRECTOR | One compact bounded DeepSeek room plan selects coherent authorised real assets and programme-aligned context, with deterministic fallback. | Open. Existing commentary and deterministic direction are foundations. Qualify automatic event identity, bounded scoreboard recognition and one cached structured event provider on verified coverage/terms/cost. Keep ambiguity honest; later external state stays separate from the active programme moment. Do not send programme media or viewer chat to DeepSeek. Editor and usability reviewers must inspect actual delivered content; participants assess engagement. |
| GP-LIVE-VIDEO | Same-room sustained synchronised video at the viewer's actual programme position, preserving the fallback and unheard audio. | Open. Qualify high-to-low-to-high capacity without recapture, implicit skipping, duplicate sound, lost useful work or repeated flapping; extra bandwidth alone does not permit a jump ahead. |
| GP-EVENT | An automatic useful event and authorised delayed listening tail on a declared real-device/network envelope. | Open. Progress from two to four/eight members, weak leaves, shared upload, two-hop paths, supplier departure, suspension, storage pressure and separately qualified direct/TURN paths. Initial engineering target is two hours plus predicted delayed tail, not an achieved result. Physical-device, separate-network, editorial/human and owner acceptance remain required. |

Implementation begins with the smallest demonstrated gap in the actual two-peer audio-and-clips journey. Re-pin source and public build identities; declare profile, topology, rates/RTT/loss/outage bounds, clip duration/interval/deadline, event length and retention headroom before qualification. Record offered, selected, admitted, complete and played items and every refusal/gap/expiry. Mean bandwidth alone is not an individual completion deadline or a useful played-clip result.

Preserve signing, hashes, expiry, room authority, forwarding consent and bounded storage. Programme media stays peer-to-peer; a hosted controller may coordinate authorised bounded metadata and editorial plans. TURN-assisted encrypted traversal is allowed and needs its own evidence; no CDN or HTTP programme-media fallback is authorised. A stopped source cannot produce new programme material.

Keep source checks, exact deployment identity, controlled generated-content trials, physical devices, separate networks, whole-event endurance and owner acceptance separate. Record reading, watching and listening independently; unavailable perceptual checks remain not reviewed. None of these GP gates is closed by this ledger update.


### R41 baseline update — 12 November 2026

[PR #139](https://github.com/ezzye/same-end-mark-2/pull/139) merged as
`13ebd5cafef9de7477873f4f5daae6c7c4fe1d6b`. The reviewed application SHA-256 is
`47d01f897d1a7f2ef7ac71ba7016e937d73dce603ff641e0e9d5bb456ef28267`.
AWS package download and public Pages asset readback matched that release.
Those checks establish deployment identity, not public programme playback.

Two controlled local generated-content runs, lasting 233.153 and 211.210 seconds,
passed two automatic sounding video clips, held source positions, normal-speed
saved returns, pause through a later card and same-context page close/rejoin.
They used one Mac and two browser contexts on an unshaped local path. The three
earlier failed runs remain evidence; an intermittent retained-audio error in
one remains unexplained. A later targeted mute/stop run stopped before its
first mute action when neither sound control passed a visibility/hit test.
That run does not establish a mute or audio-playback failure.

GP-AUDIO and GP-PLAYBACK remain open: qualify actual mute/unmute, early stop,
refusal/error and missing-return cases, then compare protected sound with funded
clips on a declared viable constrained path and separate networks. Source and
archive priority implementations must be assessed on current code rather than
treating the older PR #130 entry as the latest state. GP-TOP now includes R41's
usable-only media reveal and owned synchronous layout reflow, with existing
stream-control access being reviewed under [ADR 035](035-card-stream-look.md).
These are scoped increments; GP-RENDITION, GP-QUEUE, GP-EXTRAS, GP-DIRECTOR,
GP-LIVE-VIDEO and GP-EVENT retain their wider evidence requirements above. No GP
gate is closed by these local results or by this ledger update.

The subsequent GP-PLAYBACK early-stop candidate reuses an exact retained return
already in progress rather than cancelling it with a duplicate Back to sound
request; see [ADR 049](049-preserved-programme-audio.md#repeated-saved-source-return-requests--12-november-2026).
Its paired-module reproduction and source review do not close the required native,
constrained-path, listening or event gates.


### R42 release and R43 default-processing evidence — 12 November 2026

[PR #140](https://github.com/ezzye/same-end-mark-2/pull/140) merged as
`16cb3c32e63a329a179138c20f4723917d434217`. Its application SHA-256 is
`068f8c0ac12f161d067f68eac3e2943144294a1801b1c1f17b72831716881544`.
Both existing AWS function packages and the public Pages assets were updated and
independently read back. This confirms publication identity, not public programme
playback. The owner’s README change was retained without edits.

The release keeps stream controls clear of the composer in the reviewed narrow
views and avoids cancelling an exact saved-audio return already in progress.
All 3,127 source checks passed. Separate controlled local trials passed the
210.040-second mute/end/unmute/early-stop journey and a 233.764-second automatic
two-clip, pause and same-context rejoin journey. Transcript and AI generation were
off in those two trials. The earlier failed runs remain historical evidence;
the separately reproduced pending-return fault is not a retrospective diagnosis
of the earlier intermittent retained-audio error.

R43 then exercised the unchanged R42 application on one Mac with two browser
contexts, generated fictional speech, a moving test image and a tone. The normal
transcript, commentary and clip-caption options were on. A controlled local AI
generator always returned unavailable; no external DeepSeek request was made.
This declares the tested failure condition and does not qualify normal successful
provider operation.

| Evidence | Result and limit |
| --- | --- |
| Operator source and integrity | Independent review passed 101 deterministic operator checks and the corrected current inventory. The earlier inconsistent candidate remains recorded. |
| Actual peer journey | The 216.545-second run passed two automatic sounding clip journeys, held source positions and saved returns, pause through a later card, same-recording page close/rejoin, and usable-only media observations. Independent review replayed retained playback samples. |
| Local speech and provider failure | Bounded operator assertions recorded 19 nonempty speech completions and a signed transcript matching a displayed receiver entry. Validated clip-speech proofs reached two clip-caption requests; event-selection and commentary requests also received controlled 503 responses. Raw recognised words and worker events were not retained, so independent word-level or inference-event replay is unavailable. |
| Resource envelope | 110 paired samples reported normal pressure, no swap growth and a peak owned-process ledger of 2,925,064,752 bytes, within the declared 3 GiB ceiling. This is one local envelope, not a universal device bound or a matched on/off comparison. |
| Independent stream Editor | The retained still permits a limited reading review. It cannot establish moving-picture quality, audible intelligibility, transcript fidelity across the stream, or football engagement. Those perceptual checks remain unreviewed. |

The independent quality receipt SHA-256 is
`f6a2fa8de9893c5b484ef85c1275963312d3270a3aa808b4d7ac43b3522b80d9`.
Raw diagnostics, identities, invitations and source media remain private.
No application implementation changed in this evidence-only increment.

GP-AUDIO, GP-PLAYBACK and GP-EXTRAS remain open. Next qualify refusal/error and
missing-return cases, contiguous incoming-audio coverage and useful played-clip
cadence on predeclared constrained paths, plus normal provider operation. An
advancing received edge alone does not prove contiguous retained bytes. Retain
actual delivered words and bounded media evidence for the Editor before claiming
content fidelity or coherence. GP-RENDITION, GP-QUEUE, GP-DIRECTOR, GP-LIVE-VIDEO
and GP-EVENT keep their complete requirements above, including physical devices,
separate networks, the complete event and delayed tail, and human/owner acceptance.


### 12 November 2026: owner-requested text and source-sound repairs

The owner reported reversed sentence fragments in the newest-first stream and
duplicate local sound from the original programme tab and Same End. PRs #142
and #143 shipped focused repairs; their source, browser, editorial and public
publication evidence is recorded in ADR-035. Programme audio, video and images
remain peer-delivered. The capture option does not mute or disable the outgoing
audio track and makes no unconditional local-silence claim.

GP-TOP and the broader protected-audio/automatic-clip acceptance gates remain
open. This update does not replace viable constrained-path clip qualification,
separate networks and devices, the richer director or full-event and delayed-tail
acceptance. Preserve the staged constrained-test work and resume it against the
current released source; do not treat these text/capture tests as that proof.

### R64 saved-audio ending and completed rejoin — 13 November 2026

[PR #153](https://github.com/ezzye/same-end-mark-2/pull/153) merged as
`be4c3105d694576e734dde7a592ea20396bbae17`. The application SHA-256 is
`5d2c3a41d9184f1f28c7284e1879d0533d2a03e480250611d50165991ff95f82`.
Its bounded native-end confirmation follows ADR-049; the final buffered-range,
authenticated-tick and ownership checks remain unchanged. All 3,266 local source
checks passed across 342 files, with 2,476 inventoried inputs unchanged.

One 268.038-second local Mac browser trial used two peer contexts, a generated
moving rectangle and tone, and default temporary storage. It completed two
automatic 30-second clips with soundtrack decode, held source positions and
normal-speed returns. The observed source interval was verified on disk through
its signed ending. A fresh page resumed the saved source, reached the exact
signed endpoint, saved an ended cursor, and reopened that finished cursor without
restarting programme audio during five seconds of observation. Recorded clips
could still play. The merged tree matched the qualified candidate exactly.

This proves the tested ending/rejoin condition, not uninterrupted sound. The
remaining 60.248 seconds of source advancement took 79.673 seconds, with no
additional clip holds. Eleven sampled intervals had an unchanged cursor, totaling
11.111 seconds; the longest contiguous observed hold was 2.023 seconds. Retry-wait
states were recorded, but their cause and audible continuity remain unconfirmed.
One resource sample lacked complete lifetime peaks. All 12 stills were reviewed;
human hearing, physical phones and full-event resource bounds were not qualified.

Both AWS packages and the 27 public Pages assets, including five fonts, were read
back after publication. This confirms deployment identity, not public programme
playback. The native report SHA-256 is
`3556b2bca2a4badd57c6a780b25fee88a940b54bdf28ab11738e6ed053e9eb9a`;
the independent RAW review is
`1ba4ea33b84ec39fe0db4e7ed87cf858907778cc7d08452440e65e008aef8244`.
Raw reports, process identities and source media remain private.

GP-AUDIO and GP-PLAYBACK remain open: investigate saved-tail pacing, then qualify
ordinary live-source rejoin and funded automatic clips on constrained paths.
GP-RENDITION, GP-QUEUE, GP-EXTRAS, GP-DIRECTOR, GP-LIVE-VIDEO and GP-EVENT retain
their full requirements, including separate networks, physical devices, coherent
editorial content, the complete event and delayed tail, and owner acceptance.

### R65 cached-audio history pacing — 13 November 2026

[PR #155](https://github.com/ezzye/same-end-mark-2/pull/155) merged as
`5cb6ee3f522c697a6aa2c1c0ff47f0ebb6d17ab7`; application SHA-256
`0e767eb3d65aa51f1ece4c2f56ea6ced33c961cc0009966eeb06ecf3e0a3191e`.
All 3,274 local checks passed across 343 files with 2,477 inputs unchanged.
The source's 250 ms history-request limit and the original five-second request
deadline remain unchanged. ADR-050 records the client's shared-slot dispatch
pacing and its controlled real-room reproduction.

The matched baseline and candidate used identical observation code, two local
browser contexts on one Mac, generated content, default temporary storage and no
supplementary generation. Both completed two automatic 30-second clips with
soundtrack decode, held source positions, normal-speed returns, verified incoming
audio coverage, the signed ending and a finished-cursor rejoin.

The baseline tail advanced 60.432 seconds in 79.768 seconds. The candidate advanced
60.407 seconds in 60.507 seconds, meeting the predeclared maximum five-second
excess. Flat adjacent clock samples fell from 12 to zero; new history-request
failures during the measured tail fell from 11 to zero. One failure existed
before the candidate tail, so this is not a whole-session zero-error result.
The complete journeys took 268.851 and 250.213 seconds respectively.

Native waiting and a near-empty buffer aligned with baseline history timeouts;
the returned media was local. A real-module test proves that an immediate second
valid request can be ignored by the existing source rate limiter. The baseline
did not record that exact source branch, so the comparison does not establish
unique retrospective causality. Test counters describe receiver-lifetime attempts,
and composite archive coverage alone does not prove every selected-profile copy
was available before each lookup.

Independent source, RAW and screenshot reviews and fresh process cleanup were
completed. The candidate native report SHA-256 is
`8602c014bb1f075622a7d12c0948a740adcffc01ef983e381f3621a099c979f6`;
the matched baseline is
`0e82585d98ce3c7510a7ebd07d6a10a42040a9fac2f1ccb508ab6680344dbeb7`.
Raw reports, invitations, process identities and media remain private.

This improves the declared cached-tail profile. GP-AUDIO and GP-PLAYBACK remain
open for ordinary continuing-source rejoin and constrained-path clip cadence.
Phone control overlap, separate networks and devices, human hearing and content
quality, normal successful editorial-provider operation, continuous-video
adaptation and full-event acceptance remain separate requirements.


### R68 reconnect archive admission — 13 November 2026

[PR #158](https://github.com/ezzye/same-end-mark-2/pull/158) merged as
`db6256a8b8de45c8a0ddf44ad990e765e01a46a1`; application SHA-256
`c57e83892d7d731b94eb1e40fc007cd47c8335739b7392a6210f1a79efe76691`.
All 3,283 local checks passed across 343 files with 2,478 inputs unchanged.
ADR-051 records bounded archive admission pacing: current audio is available
before waiting, incoming scratch memory is released first, and slow storage
does not acquire an unlimited delay budget. Object, byte, lifetime, authority
and saved-position limits remain unchanged.

The first continuing-source baseline ended during an inventory audit with
`changed`, which did not prove missing bytes. A newly declared ordering kept
capture active through page close/rejoin, then stopped it for the existing strict
signed-ending and stored-range checks. That baseline reopened the saved audio,
but failed overall with a receiver-capacity archive gap. A real-module
reproduction showed a third verified fragment left uncommitted when its matching
proof arrived after the two staging slots filled. All failures remain retained.

The candidate's 189.599-second local Mac trial used two Chrome contexts, a
generated moving image and tone, default temporary storage, and no supplementary
transcript, AI, caption or still generation. Two automatic clips reached trusted
native endings at 30.096 and 30.049 seconds. Each had 58 bounded source-hold
checkpoints and a normal-speed return. The saved 65.102-second position reopened
at 65.703 seconds and advanced to 73.725 seconds. Capture tracks remained live
and the host-observed received frontier advanced from 134.303 to 173.637 seconds
through rejoin. This is a page reopen in the same browser context.

After capture stopped, the signed 174.148-second ending, both original clip-time
received-edge ranges and the complete observed 0.607–174.148-second source range
were verified in storage across received renditions. Neither participant reported
an archive gap. This proves authenticated presence at audit time, not that every
byte was already durable during a clip or before page close; ordinary recovery
may have filled data. Sampled holds and native completion do not establish
uninterrupted real-time playback or physical hearing.

Independent source, RAW, fresh process-cleanup and all 11 screenshot reviews
completed. The sampled owned-process ledger peaked at 2,256,595,344 bytes. The
retained stills support reading review; continuous watching, human listening and
football usefulness were not reviewed. Existing phone-control overlap, dark
host-card text and a potentially stale jump action remain GP-TOP issues.

GP-AUDIO and GP-PLAYBACK remain open for predeclared viable constrained-path
clip cadence, ordinary network changes, storage limits and full-event recovery.
GP-RENDITION, GP-QUEUE, GP-EXTRAS, GP-DIRECTOR, GP-LIVE-VIDEO and GP-EVENT retain
their full requirements, including richer successful editorial operation,
physical devices, separate networks, the complete event and delayed tail, and
owner acceptance. This is a scoped reliability increment, not completion.

### R69 constrained shared-link audio and clips — 13 November 2026

The current application passed a declared, bounded two-peer local trial with
all host data-channel application egress sharing a 65,000-byte/s token bucket
and a 32-KiB burst. This is an application-byte model, without emulated RTT or
packet loss. Queued sends can outlive application cancellation. The configured
cap is not a measured minimum WAN capacity, and it need not bind throughout the
trial. Programme media still travelled over actual peer data channels; the
local coordinator carried metadata only.

The qualified test source was `90a8045f07fd44984dffed3b153ee00c86b5f4aa`.
Its application bundle was byte-identical to deployed R68. Build, types,
standard checks, all 3,284 component tests in 344 files and document validation
passed with all 2,480 frozen input hashes unchanged. The only implementation
changes in this increment are an opt-in browser-test profile and its small
shared-egress wrapper and behavioural test. This evidence entry changes no
application behaviour and requires no new media-service deployment.

The run declared two distinct automatic clips of roughly 30 seconds, a
120-second source-offer-to-play deadline and a maximum 150-second gap measured
from first advancing source sound through the second clip's return. In the
195.127-second run both clips reached trusted native endings, at 30.135798 and
30.048612 seconds. Their declared video-object bytes were 406,126 and 439,628;
these exclude other protocol/control traffic. Playback began 20.013 and
15.523 seconds after their offers; the maximum measured start gap, including
leading and trailing boundaries, was 55.982 seconds. Each clip had 58 sampled
held-source checkpoints, visible advancing frames and decoded recorded sound.
Source reception advanced during each clip and returned to its held position
at normal speed. These counters do not establish human audibility or
continuous perceptual observation.

The same-profile fresh-page rejoin preserved the recording and resumed from
saved source position 69.385291 seconds at 70.012683, reaching 78.024352 after
the next eight seconds. Capture tracks remained live and the host-observed
frontier advanced across rejoin. Only afterwards was capture stopped for the
signed terminal and final-object audit. Consecutive audits, each at most 170
seconds under the unchanged 180-second range API limit, verified coverage from
0.572107 to 177.72408163265305 seconds. Both original clip-time audio ranges
were complete and neither peer reported an archive gap. This establishes
presence at the final audit; recovery may have filled missing material and it
does not prove original durability before page close.

The shaper recorded no errors or drops at the declared snapshots. After the
audit its queued, native-buffered and native-unconfirmed byte counts were zero;
peak queued/native aggregate was 8,555 bytes and peak queue age was 110 ms.
These are local shaper observations, separate from receiver integrity and
playback. Sampled offer, selection and transfer counts were two each; actual
admission transitions, correlated first-piece latency and per-object useful
service remain unknown. No request-window comparison or P2 completion claim
is made.

Independent source and RAW review, fresh exact-owned process/file cleanup and
eight actual screenshot reviews completed. All 122 observed browser/helper/
driver process IDs were absent at fresh inspection; owned profiles and sampler
files were removed. Ninety-seven paired resource observations had a maximum
owned-process ledger charge of 2,246,911,968 bytes, under the unchanged 3-GiB
trial guard. This is not a measurement of unique physical RAM.

The screenshots retain existing GP-TOP issues: floating global controls cover
the in-card Pause control, host buffered-card text has low contrast, a finished
highlight can retain a jump-to-playing action, and the narrow chat placeholder
is clipped. Continuous watching, listening, representative football action and
engagement, physical devices, separate networks and the full event/tail were
not reviewed. Transcript, commentary, captions and still generation were off
for this declared transport trial; enabling enrichment within the same resource
budget remains unqualified.

This closes one local constrained-profile evidence gap in GP-AUDIO and
GP-PLAYBACK. Their real-network and full-event requirements, GP-RENDITION,
GP-QUEUE, GP-EXTRAS, GP-DIRECTOR, GP-LIVE-VIDEO and GP-EVENT remain open. Next:
qualify supplier/path freshness, first-piece and completion service, then
matched request windows and funded cadence, while preserving this protected
sound-and-clips journey. The whole product goal remains active.

## Governing social-feed assignment: 13 November 2026

The owner has now explicitly assigned the [resilient social-feed brief](../goals/2026-11-13-resilient-social-feed/same-end-mk2-social-feed-brief.txt) and [implementation goal](../goals/2026-11-13-resilient-social-feed/agent-goal.txt), published in PR #161 at `2998dfe7a58f01aabe47296b1327eff687bc8f84`. That assignment supersedes the earlier continuous-audio and automatic-playback completion requirements. The publication originally offered a proposed brief; the subsequent explicit owner assignment makes it the governing direction. Earlier decisions and results above remain historical evidence.

Build an automatically populated private feed of finite posts, preferring useful affordable video with relevant text, then audio with relevant text, an image with relevant text and worthwhile text alone. Exact representations upgrade one moment without duplicate posts, focus theft or a playback start. Every playable post requires explicit Play. Join, scroll, arrival, upgrade, replay announcement, recovery, restore, rejoin and the end of another post remain silent. One audible owner, per-post positions, pause, mute, reading anchors and drafts remain authoritative.

The [current acceptance contract](../verification/resilient-social-feed.md) and [matrix](../social-feed-acceptance-matrix.csv) retain all seven required acceptance groups, including two independently authorised sharers, durable recovery and real-content/device/network/owner acceptance. A first single-publisher implementation is only a milestone. No gate is closed by this contract update.

| Existing ID | Current requirement in this version | Required evidence and state |
| --- | --- | --- |
| GP-AUDIO | Explicitly selected finite audio or a video's own sound; one audible owner; no continuous background soundtrack or automatic source return. Protect active playback and small control/text work. | Open: SF-02 and SF-07. Test explicit starts, switching, pause, mute and late callbacks; distinguish decode from hearing. |
| GP-PLAYBACK | Only an explicit per-post Play authorises playback. All automatic collection, readiness, focus, upgrade, arrival, recovery and end triggers stay silent. Preserve per-post positions. | Open: SF-02 and SF-03; actual peer/browser trigger matrix and reopen observations. |
| GP-RENDITION | Prefer the richest useful affordable ready representation and verified smaller variants; useful words or lighter media need not wait for video. | Open: SF-01 and SF-07; actual bytes, authentic variants, readiness, one-moment upgrades and useful completion. |
| GP-QUEUE | Fair bounded preparation and eligible verified-progress recovery; an unfinished video cannot starve all other posts or publishers. | Open: SF-03 through SF-05 and SF-07; interruptions, holders, storage pressure, exact inventories and source/room limits. |
| GP-TOP | Stable newest-received posts with separate event time; arrivals behind a new-posts control during reading/watching; upgrades retain active media and drafts. | Open: SF-02 and SF-06; actual narrow/desktop reading, playing, arrival and correction cases. |
| GP-EXTRAS | Images and complete relevant source/AI text are first-class useful posts and representations, with truthful provenance and available-context fallback. | Open: SF-01, SF-04 and SF-06. Caption relevance, readable text, unavailable media and Open image actions require actual evidence. |
| GP-DIRECTOR | Bounded automatic useful collection/editing; separate source/publication/arrival timing, retained authorship, honest late labels and evidence-scoped revised recaps. AI failure leaves deterministic posts. | Open: SF-01, SF-06 and SF-07. Actual delivered words, picture, sound and participant engagement require separate Editor/usability review. |
| GP-LIVE-VIDEO | Removed from this version's completion gate. Continuous live video and synchronised audience playheads are optional historical capabilities. | Not required for this version; earlier results and unqualified profiles remain recorded, not converted into new feed acceptance. |
| GP-EVENT | Resilient useful session and catch-up period with two authorised independent publishers and real retained copies, within declared access and resource limits. | Open: all SF groups, especially SF-03 through SF-07; physical devices, separate networks, actual content, human review and owner acceptance remain required. |

Preserve browser-only peer media, signing, hashes, scoped authority, expiry, forwarding consent and finite storage. A tracker cannot reconstruct lost bytes. No HTTP programme-media origin, CDN, web seed or central fallback is authorised. Configured encrypted TURN remains separately identified and qualified. The existing AI boundary permits transcript text and metadata, not programme media or viewer chat. No TTS, public followers, engagement ranking or external platform integration is added to this core goal.

The unmerged path-measurement candidate and the subsequent bounded diagnostic trial remain isolated historical work. Their short local journeys completed two sounding clips and a rejoin but failed a continuous-audio archive check. Those failures are retained privately; the observed missing supplier-handler entry does not establish the cause. No such candidate was deployed. Retain applicable transport findings for future post recovery; do not let the superseded uninterrupted-listening target determine the new implementation order.


### Superseding supporter-feed clarification, 13 November 2026

The later [supporter-feed steering](../goals/2026-11-13-resilient-social-feed/supporter-feed-steering.txt) refines GP-TOP and GP-DIRECTOR with a compact six-family feed, member posts and replies, and a meaningful standalone DeepSeek-first automatic editorial pass. Programme media and member chat remain outside the model boundary. It also permits deliberate consent-aware selected-file and caption sharing with a safe public room request link and host approval, superseding the earlier exclusion only for this handoff; it does not authorise automated social publication or a central media origin. GP-QUEUE and GP-EVENT include tracker-coordinated churn metadata, supplier recovery and redundancy on willing authorised peers. The [contract and SF matrix](../verification/resilient-social-feed.md) integrate these requirements. All SF groups remain open; this clarification does not erase prior failures or establish implementation, qualification or owner acceptance.


### Direct room links supersede the request route, 13 November 2026

The [owner's direct-room update](../goals/2026-11-13-resilient-social-feed/direct-room-link-update.txt) supersedes the request-and-approval route described in the preceding clarification. Every outward shared post is to carry a direct link to the unlisted room. Anyone with that deliberately shared link joins immediately as an ordinary participant, without listing, access request, host approval or extra sign-in. The intentionally shareable capability grants room participation only; capture, source signing, publishing and administration require separate authority. Source consent remains required for media export. Playback requires explicit Play.

The host must be able to disable shared-link admission and explicitly enable new links; previously admitted participants may remain and resume with their own sessions. The room destination must report full, ended, expired, revoked and temporarily unavailable states honestly. Earlier approval-route trials and failures remain historical evidence of their stated scope. This correction is a requirement, not evidence of deployment, browser or device qualification, content quality or owner acceptance; all SF groups remain open.

The [direct room link qualification](../verification/direct-room-links-20261113.md) provides scoped local evidence for this correction, including a fixed preparation/playback distinction. It does not close any full SF group or establish production/device acceptance.

The later [integrated supporter-feed results](../verification/supporter-integration-results-20261113.md) add current-build local evidence for additional-source pictures/audio, two-publisher video and departure, member-post page reload and actual DeepSeek failure recovery. The separate Editor still failed the delivered stream for content quality. All SF groups remain open; portable newcomer history, broader recovery, content quality, intended devices/networks, listening and owner acceptance remain required.


### Source-bound selected clips, 14 November 2026

A newly shared clip reference includes the clip identifier, publisher public key and signed manifest digest. The receiver uses this reference when selecting the post, including its audio and picture representations. Membership, the right to publish, and permission to export an excerpt continue to use their existing separate checks.

Older clip-only references remain readable. If the local catalogue observes two owners claiming the same clip identifier, it withholds both until the ambiguity clears and the identifier leaves a bounded history of 256 recent conflicts. An old link opened by a fresh client carries no proof of which author originally shared it. Tabs running a previous client can reject the new reference format. Opening the current build in a fresh tab resolves that version mismatch.

For outward video sharing, select the last watched signed rendition of the same parent while it remains valid. Permission binds to the selected file’s manifest and the invitation binds to the parent post. When that representation disappears, ask for another choice. The [mobile results](../verification/iphone-android-selected-video-20261114.md) cover two Safari simulator runtimes and a physical Android receiver.

The [received-post catch-up and mobile trials](../verification/received-catch-up-20261114.md) record scoped SF-06 progress. The recap reuses source posts in discovery order and applies published revisions while open.
