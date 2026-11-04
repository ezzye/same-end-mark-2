# Mark 2 improvement programme

## Current candidate: earlier-highlight presentation

[ADR-026](decisions/026-earlier-highlight-replays.md) adds signed host replay cues for existing clips, bounded automatic/manual playback identity and original-time context. Source/native and exact deployed/public gates remain open. It follows the completed automatic-moments release; no subsequent implementation is started until this gate passes.

## Released source stage: automatic local match moments

[ADR-025](decisions/025-automatic-match-moments.md) adds bounded private short drafts, audio-cue selection, delayed publication, fair local speech processing and source-preserving same-room coordinator renewal. PR 55 at b9e4639 passed all fourteen fresh deployed/public gates and independent package review. The preceding progress-aware retrieval release, PR 54, passed thirteen public gates and independent package review. Earlier timeline highlights remain selectable; deliberate automatic resurfacing is subsequent work.

## Earlier focused stage: optional shared-audio transcription — deployed; family trial pending

The owner selected shared audio-to-text alongside clips in the room timeline. [ADR-018](decisions/018-local-shared-audio-transcription.md) records PR 41 merged source `b5a4479a5be89cbaaf8a4e5fa11e0713d8507f53`, 537 unit and 54 core checks, the final 13-check local native run and 11-check manual/legacy A/V regression, and the matching 1,728-input clean rebuild. Earlier failed native attempts remain recorded; the unexpected stop in attempt 2 has no proven cause. The feature applies to regular clip rounds, not ordinary live casts. The exact merged release is deployed: all 16 downloaded package payloads and all served app/model assets match. Seven sequential public gates passed (transcription, timeline, storage, clips, chat and both A/V profiles) with frozen inputs unchanged after each. Independent review covered the source, local gates and package; owner acceptance is not asserted. Physical devices, separate networks and a full match remain separate acceptance work.

## Previous focused release: private text room feed

On 3 November the owner reports the cast seems to work better and prioritises clip-and-chat over clubs/calendars. This is a limited owner report, not a measured whole-device acceptance. The first bounded social slice is [private room text](decisions/012-private-room-feed.md), with later selectable clips, temporary laptop copies and sourced AI notes reviewed separately. PR 30 at `1f6bfef` passed independent review, 425 unit/49 control checks, controlled mixed-version native cases, a matching 1,660-input clean merged build and actual deployed/public ordinary+preview chat/media checks. The text feature is released; physical family acceptance and the next clip-card/storage stages remain open.

## Previous focused release: connected sound-priority picture recovery

The owner reports Sound priority preview was enabled, lower-data playback on 5G improved, and later picture reserve reached zero while sound continued; manual Rejoin restored the picture. This does not identify the cause. The bounded recovery is deployed in PR 28 at `9c255ed`; [preview picture recovery](preview-picture-recovery-2026-11-02.md) records the controlled comparison, independent review, 412 units/46 core checks, matching 1,656-input merged build and public lower-data ordinary/preview checks. Physical phone acceptance of this release remains the next owner check.

## Previous focus: viewer delivery health

The owner reports one fresh-page Android Wi-Fi-to-5G session recovered and also reports stuttering while watching. This single reported case does not establish a cause or qualify physical network handover generally. The viewer-local readout and optional copyable report were released in PR 27; see [delivery health](delivery-health-2026-11-02.md) for controlled and public checks. Owner acceptance remains separate.

## Previous focused release: viewer network recovery

Following the owner’s successful Android, Windows and MacBook manual playback, the next reported fault was Android losing its path on Wi-Fi-to-5G change while a fresh browser join worked. [Viewer-session recovery](network-handover-2026-11-02.md), PR 25 at `58a0974`, is now released: bounded reconnects preserve Pause/forwarding and securely reclaim the viewer’s old room place. Type/build, 386 units, 46 control/authority checks, independent source/receipt critique, a controlled native baseline/candidate comparison, exact merged/deployed payload and focused public-service checks passed. A broader physical network handover acceptance check remains open; at that release, a connected-but-stalled path remained an explicit limit. Android, Windows and MacBook are the current device priorities.

The room limit remains eight including the host. Sparse large-swarm topology, measured upload admission and optional whole-programme storage are later features; a 100-viewer claim is not made. Draft PR 23 remains separate and unreleased. No paid cloud-browser programme has resumed.

## Earlier slices and remaining programme

Owner instruction, 31 October 2026: improve robustness, maintainability and clarity beyond Mark 1; add functional and social capabilities one at a time. Each feature must pass an independent adversarial gate, with findings corrected before starting the next feature. Existing browser-only and peer-media constraints remain binding. Mark 1 is the comparison baseline, not a codebase to modify.

## Order and release rule

1. **Playback stability:** reproduce and trace the six-second empty-buffer interruption, correct its cause, make buffering/recovery explicit, and preserve pause/Stop/Leave intent. This feature is released in PR 4.
2. **Maintainable session and recovery boundaries (capture slice released in PR 6):** isolate capture, media scheduling, control lifecycle and user intent behind small typed interfaces; deterministic fault tests before changing recovery behaviour.
3. **Receiver compatibility:** PR 8 removed the native Ed25519 verification dependency without changing host signing or trust policy. The following device/startup-guidance slice adds actionable failure messages and owned cleanup, with its final nineteen-check gate recorded in [device guidance](device-guidance-2026-10-31.md). Media and physical-device qualification remain separate, especially older iPads and Macs; the additional WebKit live-audio result remains unqualified.
4. **Audio resilience (preview released):** the first soundless-capture slice was released in PR 10 after its [local and public-service adversarial gates](soundless-capture-2026-11-01.md). An [opt-in local packaging/timing foundation](audio-remux-foundation-2026-11-01.md) was released in PR 11 at `61917f5` after its frozen local, critic and default-profile release checks. The [native audio-master proof](native-audio-playout-2026-11-01.md) was released in PR 12 at `bb8b7a2` after its frozen 34-check local, independent critic and exact release gates. It remains off in the normal app. [Independent sound over peers](independent-audio-peer-2026-11-01.md) is now an explicit preview released in PR 14 at `fb42b8d` after frozen local, current capture/peer/resource and public-service gates; PR 15 corrects the release probe only. It remains off by default, requires standard MediaSource and does not qualify family devices, separate-network v2 or full events.
5. **Quality adaptation (manual slice released):** the [manual pre-capture picture settings slice](picture-presets-2026-11-01.md) preserves sound and has passed its three-mode native test. An independent existing timing fixture did not qualify in the first full gate; after a bounded presented-frame fixture correction, all 71 frozen entries passed. The failure remains recorded. PR 17 at `13314bd` passed the exact archive and six public picture/sound profile gates and is released within invited-alpha scope. Bounded rendition switching, measured downgrade and fresh-video recovery remain later work. A manual preset is not automatic adaptation; no unsupported quality promises.
6. **Participant/network resilience (release qualified; network acceptance pending):** [phone/tablet defaults and startup readiness](phone-forwarding-defaults-2026-11-01.md) passed their local gates but PR 19's public preview startup failed. [Bounded signalling](room-signal-pacing-2026-11-01.md), PR 20 at `9bf8e67`, and [candidate ordering](ice-candidate-ordering-2026-11-01.md), PR 21 at `558171b`, subsequently passed their exact archive and all six public profiles. Seven paid attempts remain failed overall; the sixth and seventh ordinary-mode cases each passed 87/90 windows for both fixed-compute Linux viewers, while the preview failed. Every temporary resource was independently verified removed. A controlled [open-channel supplier preference](ready-supplier-2026-11-01.md) and [passive-link startup correction](passive-peer-startup-2026-11-01.md), implementation `af8f383cf5c521853967bdf9aebf693fb8f1238e`, now pass 376 units, the fresh 82-entry frozen suite, five native cases, 13 native UI cases and both peer suites. They do not establish the cause of the seventh run's unknown error. PR 22 merged at `d734c9a`, with all 1,650 frozen inputs matching the clean release, the deployed archive and all six fresh public profiles passing. Its eighth paid attempt passed ordinary A/V on both viewers but failed preview recovery; the whole attempt remains failed and all its resources were independently verified removed. The ninth attempt also passed ordinary mode and failed preview recovery; all nine sets of temporary resources were independently verified removed. At that stage, at the owner’s request, further automated app and paid trials were stopped and the [manual family trial](manual-family-trial-2026-11-01.md) is prepared for ordinary mode, preview off. The subsequent [batching candidate](signal-batching-2026-11-01.md) remains unreleased after its full regression was interrupted. the generated offline source itself has passed local native capture. Social work remains sequential after the current casting feedback. Later slices cover bounded capacity/forwarding, network handover and fresh signalling; optional operator TURN requires actual route/media proof. No router or Mark 1 runtime changes.
7. **Watch-together policy:** optional group delay/common start with separate local buffer and playback intent.
8. **Private room chat:** authenticated membership, encrypted peer messages, bounded history and lifecycle tests.
9. **Persistent clubs and planning:** clear storage boundary, invitations, event/calendar workflow, privacy and restoration tests.
10. **Optional community/accounts/feedback:** scoped identity and moderation services, reviewed permissions, pagination/rate/resource bounds; explicit distinction from private viewing rooms. Opt-in analytics only if carried forward as a deliberate feature.

Playback follow-up PR 7 separately corrected fragment-boundary phase drift after the receiver gate exposed it. Its regression, actual-fragment critic and release gates closed before receiver work resumed.

These are sequential slices, not permission to start parallel feature implementations. Refine a slice into smaller features when it exceeds a reviewable change. Social features are authorized, but cannot justify weakening the playback gates. Existing useful code may be adapted only with its tests and assumptions understood; do not copy Mark 1's entire application into Mark 2.

For each feature: record the failure/need, define a measurable gate and comparison baseline, implement one bounded change, run regressions, have a separate critic challenge it, resolve findings, then record the exact release revision and evidence. A failed gate keeps the current feature open. A deployed pilot is not owner acceptance.

## First feature gate

Trace monotonic per-sequence milestones from muxer callback through object storage, head send/receipt, fetch and MSE append. Preserve source, transfer, decoder/output and user-intent state separately. Reproduce the original underrun before selecting a fix. Source audio RMS and publisher status alone do not locate delivery delay.

Require a predefined healthy observation window of at least 30 seconds, repeated three times, after an explicitly measured startup transition. Record every gap, startup latency and added live delay; do not change a pass threshold to rescue a failing run. Challenge with separately injected head/object delays, late/corrupt data, deliberate pause, cancellation and stopped sources. If the reserve cannot cover a delay, show buffering and resume safely when valid data returns. Expired retention must lead to an explicit recovery state rather than an infinite wait. Cache/queue bounds and forwarding opt-out remain tested.

## Measuring better stability

Use matching source, quality, participants and fault conditions when comparing applications. Track crashes/unhandled errors, playback interruptions and durations, audio continuity, recovery success/time, startup/live delay, resource bounds and teardown completion. Test counts and feature counts do not rank stability. Local fixtures, public-control tests, cross-network browsers, physical speakers/devices and owner trials are distinct evidence scopes. Keep failed attempts and uncertainties.

## Code quality

Prefer small named modules, typed state transitions and explicit ownership/cancellation. Keep pure scheduling/policy logic separate from browser/network effects. Bound queues, retries, timers and cached data. Add tests for observable behaviour and failure boundaries, not implementation mirroring. Avoid broad refactors in the same change as an unmeasured media fix. Keep protocol/version changes explicit and documented.

## Owner priority, 3 November

The owner reports a better test and prioritises clip-and-chat over clubs or calendars. [ADR-012](decisions/012-private-room-feed.md) records the text-only first slice and later clip, storage and AI gates. The report does not establish a cause or replace physical-device acceptance.

## Released: start a private chat room

[ADR-013](decisions/013-private-chat-room.md) records the released separate chat-room entry, the bounded viewer reconnect correction merged at `1985b95153a54317a6ce85d13ac3c9ca1122d7ad`, and its limits. A clean 1,666-input rebuild and deployed three-payload match accompanied 437 unit checks across 54 files, 51 coordinator/authority checks, and a corrected eight-check public chat-room run. Public ordinary and sound-priority cast regressions also passed: generated picture and decoded tone advanced in all 12 measured windows per mode, with a separate bidirectional chat exchange accepted while playback advanced. Both ran on one Mac; physical and separate-network acceptance remain distinct. The owner's 3 November report of improved casting and working chat, including a four-participant Android screenshot, is a narrow manual observation. No wider device or network acceptance is implied. A room supports at most eight participants and cannot be upgraded into a cast. Clip-card metadata is a separate next stage; clip capture, disk copies and AI remain future scope.

## Released: selectable clips

The owner confirmed the chat-only room works and requested selectable clips, followed by temporary laptop storage. [ADR-014](decisions/014-selectable-room-clips.md) records the first stage, released at `9ef460b` after its separate review, test and release gate. Storage was a subsequent stage.

## Deployed: temporary browser clip copies

After the selectable-clip release gate passed at `9ef460b`, the next stage is the opt-in, bounded browser cache in [ADR-015](decisions/015-temporary-clip-storage.md). The storage stage was reviewed and deployed in PR 36 at `10d8a5dc7df1b993eace9d8c9160d82657b6e50e`; its clean build matched 1,679 inputs and the deployed three-payload package. The 486 unit tests, 51 coordinator/authority checks and local browser checks are recorded separately in ADR-015. The deployed storage UI passed thirteen controlled public checks, selectable clips passed ten and capture-free chat passed eight; ordinary and sound-priority casts each passed all twelve sampled advancing generated A/V windows. Owner acceptance remains separate. It does not add AI or scheduled capture.

## Released: unified room timeline

The owner reports that clips and temporary browser copies work and requested a unified scrolling conversation, followed by optional regular clip rounds. [ADR-016](decisions/016-room-timeline.md) records the first stage released after independent review and its own public gate. Optional regular rounds are now a separate released stage in [ADR-017](decisions/017-recurring-clip-rounds.md).

The recurring-clips stage was merged in PR 39 at `31cd90c` after its separate local critic gate. ADR-017 records 518 unit and 51 coordinator checks, a real two-round native timing sample, and the seven-case deployed gate with matching reviewed payloads. The owner then supplied live-reporting examples with mixed chat, screen clips, scores, facts, AI commentary and transcripts, and selected shared audio-to-text next. The subsequent transcription stage is recorded in ADR-018. AI commentary, score extraction and sourced facts remain separately gated and are not added by the transcript release.


## Released: grounded AI commentary

[ADR-019](decisions/019-grounded-ai-commentary.md) records the opt-in text-only DeepSeek stage, released through PRs 43–45 at `2014f31`. Its final source passed independent review, 549 independent tests, 74 control/provider tests, actual deployed generated-text and duplicate-request checks, exact seventeen-payload deployment verification and seven public browser gates. Failed provider attempts and their corrections are retained separately. Physical family devices, external household networks, full matches and owner acceptance are separate. Only after that gate did implementation of actual-clip audio descriptions begin.


## Released: actual-clip audio descriptions

[ADR-020](decisions/020-content-linked-clip-descriptions.md) records optional descriptions from the completed clip's locally decoded audio, released in PR 46 at `f014390`. The final independent gate includes 594 unit and 74 core tests, exact 1,758-input/seventeen-payload deployment verification, eight public-service gates and an additional signed 29-second clip with two actual ten-second recognition windows. The original caption remains and the sampled scope is explicit. Failed preparation/fixture attempts and unqualified device/network/full-match acceptance are preserved. Only after that gate did match context and editorial implementation begin.


## Released: sharer score and editorial context

[ADR-021](decisions/021-sharer-match-context.md) records PR 48 at `23c6a22`, released after 621 independent tests, 74 core checks, a twelve-gate native run, exact 1,767-input/seventeen-payload deployment, nine public-service gates and independent artifact review. Source-only context, replay/tombstone bounds, private draft reset and combined message backpressure are explicit. Picture implementation began only after that deployed gate passed; [ADR-022](decisions/022-peer-clip-pictures.md) records its separate released feature.


## Released: peer-shared clip pictures

[ADR-022](decisions/022-peer-clip-pictures.md) records PRs 49–50, the deterministic last-peer recovery correction and the actual deployed `15a5d85` gate. The 668 independent tests, 74 core checks, basic/combined native runs, exact 1,782-input/seventeen-payload rebuild and all eleven deployed acceptance areas passed independent review. The timeline fixture was corrected separately to distinguish an intended hidden picture from injected markup; its failed original receipt is retained. Images remain local/P2P, and a viewer may retrieve one without the full video. Only after closing this feature did work on automatic viewing and a simpler presentation begin. Physical-device, household-network and full-match acceptance remain separate.


## Released: automatic room viewing

After the picture feature and its corrected timeline fixture passed all eleven deployed acceptance areas, [ADR-023](decisions/023-automatic-room-viewing.md) adds a separately gated automatic viewer and simpler feed presentation. PRs 52–53 released the repaired viewer at `a5b7f75`: 694 independent tests, 74 core checks, sixteen local viewer/cancellation cases, thirteen storage cases, exact 1,786-input/seventeen-payload deployment, all twelve fresh public acceptance areas and independent review passed. Earlier public failures are retained separately. Short automatic match-moment source capture remains a subsequent feature.


## Candidate: slow but progressing clips

After the automatic viewer release gate closed, [ADR-024](decisions/024-progressing-clip-downloads.md) separates an idle download from a clip still making authenticated piece progress. It retains full verification before play and automatic data/total-time limits. Source/native review passed; exact merged/public release is pending. Automatic match-moment capture and deliberately replaying earlier clips remain subsequent features.
