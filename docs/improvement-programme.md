# Mark 2 improvement programme

Owner instruction, 31 October 2026: improve robustness, maintainability and clarity beyond Mark 1; add functional and social capabilities one at a time. Each feature must pass an independent adversarial gate, with findings corrected before starting the next feature. Existing browser-only and peer-media constraints remain binding. Mark 1 is the comparison baseline, not a codebase to modify.

## Order and release rule

1. **Playback stability:** reproduce and trace the six-second empty-buffer interruption, correct its cause, make buffering/recovery explicit, and preserve pause/Stop/Leave intent. This feature is released in PR 4.
2. **Maintainable session and recovery boundaries (capture slice released in PR 6):** isolate capture, media scheduling, control lifecycle and user intent behind small typed interfaces; deterministic fault tests before changing recovery behaviour.
3. **Receiver compatibility:** PR 8 removed the native Ed25519 verification dependency without changing host signing or trust policy. The following device/startup-guidance slice adds actionable failure messages and owned cleanup, with its final nineteen-check gate recorded in [device guidance](device-guidance-2026-10-31.md). Media and physical-device qualification remain separate, especially older iPads and Macs; the additional WebKit live-audio result remains unqualified.
4. **Audio resilience (preview released):** the first soundless-capture slice was released in PR 10 after its [local and public-service adversarial gates](soundless-capture-2026-11-01.md). An [opt-in local packaging/timing foundation](audio-remux-foundation-2026-11-01.md) was released in PR 11 at `61917f5` after its frozen local, critic and default-profile release checks. The [native audio-master proof](native-audio-playout-2026-11-01.md) was released in PR 12 at `bb8b7a2` after its frozen 34-check local, independent critic and exact release gates. It remains off in the normal app. [Independent sound over peers](independent-audio-peer-2026-11-01.md) is now an explicit preview released in PR 14 at `fb42b8d` after frozen local, current capture/peer/resource and public-service gates; PR 15 corrects the release probe only. It remains off by default, requires standard MediaSource and does not qualify family devices, separate-network v2 or full events.
5. **Quality adaptation (manual slice released):** the [manual pre-capture picture settings slice](picture-presets-2026-11-01.md) preserves sound and has passed its three-mode native test. An independent existing timing fixture did not qualify in the first full gate; after a bounded presented-frame fixture correction, all 71 frozen entries passed. The failure remains recorded. PR 17 at `13314bd` passed the exact archive and six public picture/sound profile gates and is released within invited-alpha scope. Bounded rendition switching, measured downgrade and fresh-video recovery remain later work. A manual preset is not automatic adaptation; no unsupported quality promises.
6. **Participant/network resilience (first slice locally qualified):** [phone/tablet/Save-Data receive-only defaults and a startup-readiness correction](phone-forwarding-defaults-2026-11-01.md) passed the independent local 77-entry, UI and five-case native gates. Merge and exact release checks remain pending. Later slices cover bounded capacity/forwarding policy, reconnect and fresh signaling; explicitly labelled optional operator TURN only after actual route/media proof. No router or Mark 1 runtime changes.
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
