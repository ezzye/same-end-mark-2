# ADR 041: Protect live sound, then delayed video, then enrichment

Status: accepted product direction; implementation and qualification are staged.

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

## Owner priority update, 11 November 2026

The owner relaxed the live condition on 11 November 2026: useful completed delayed clips take precedence over repeatedly starting newer material which never appears. The earlier audio-exclusive requirements and evidence above remain historical. The revised target gives selected video a bounded, charged opportunity during audio recovery and permits recorded clip sound without requiring a usable live baseline. Single sound ownership, explicit pause and honest saved-position/gap handling remain required. See [ADR 052](052-ready-clips-before-live-freshness.md); implementation and qualification are recorded separately.
