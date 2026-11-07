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

This playback change alone does not reserve network capacity, produce smaller files, implement a resumable clip queue or qualify a whole match.

## Requirement and acceptance ledger

| ID | Required result | Evidence needed | Current gate |
| --- | --- | --- | --- |
| GP-AUDIO | Audio and essential control take precedence on every shared sender, forwarder and receiver path. | Compare audio alone with audio plus clip fetch, retry, start and cancellation on the same viable constrained path. Observe decoded output, continuity and live delay. | Open: existing reserve heuristics are not end-to-end qualification. |
| GP-RENDITION | Reduce actual audio bitrate and clip definition before withholding useful media. | Measured encoded sizes, authentic per-variant metadata, supported decoder transitions, useful sound/picture checks and a capacity drop/recovery trial. Bound concurrent encoders and memory. | Open: fixed profiles are not a rendition set. |
| GP-QUEUE | Useful delayed clips receive paced capacity before enrichment, retaining progress across holds and ordinary recovery. | Repeated clips complete on a narrow supported path, with bounded age/backlog/storage and no repeated restart waste. | Open: the current shallow freshness-led queue is insufficient evidence. |
| GP-PLAYBACK | Delayed video plays muted while live sound continues. | Controller and application controls tests, independent adversarial review, then actual peer playback with live audio advancing through clip lifecycle and deliberate pause/mute actions. | Candidate under review; native and listening gates remain open. |
| GP-TOP | New accepted events prepend; the default following view stays at a stable top presentation. | Desktop and phone-sized repeated arrivals preserve active media, position, fullscreen, pause, reading and chat drafts. Back to latest targets the top without silently unpausing. | Open: the current visible timeline still appends at the bottom. |
| GP-LIVE-VIDEO | Sustained capacity promotes to one continuous A/V event in the same room and falls back conservatively to sound and delayed clips. | A high-to-low-to-high peer-capacity sweep without recapture, duplicate sound, queue loss or repeated flapping; actual synchronised decoded output. | Open: separate legacy casting is not same-room adaptation. |
| GP-EXTRAS | Images, transcript delivery and commentary use residual bandwidth and processing. | Enrichment enabled/disabled produces the same agreed audio-continuity and admitted-clip targets; recovery remains bounded. | Open: individual asset admission is not strict shared-path priority. |
| GP-DIRECTOR | DeepSeek supplies bounded, source-grounded editorial plans, with more direction as capacity falls. | Validate real asset IDs, times, expiry, budgets, repetition and intent; reject stale or unaffordable plans and continue deterministic fallback during timeout. An independent Editor reads, watches and listens to delivered content; participants assess engagement and enjoyment. | Open: commentary and a rule-based card director are foundations, not this planner. |
| GP-EVENT | The room remains automatic and useful through an entire event and ordinary network recovery. | Retained full-event evidence on physical devices and separate networks, including audio/clip delivery, resource bounds, reconnects, useful progress and owner acceptance. | Open: short generated-content tests on one Mac cannot pass this gate. |

## Verification and release policy

Implement and review one coherent change before moving to the next. Preserve failed and unknown runs. Keep source/build checks, deployment identity, browser delivery, human listening, real-football editorial quality, physical devices, separate networks and owner acceptance distinct. Counters and green tests do not replace perceptual review.

The initial playback candidate has focused controller, player and application-control checks; broader integration, native output and release evidence must be appended before calling it qualified. Existing public PR #109 evidence remains a social/capture baseline only. No current result closes all nine gates.

The browser's initial capture and playback permission gestures remain necessary. Recovery must not claim that a stopped or revoked source is still broadcasting, or that capture permission survives closing the source. Retention remains bounded and requires a peer that still has the asset.
