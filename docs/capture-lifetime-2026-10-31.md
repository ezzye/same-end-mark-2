# Second improvement: capture lifetime during startup

Baseline: deployed playback-stability revision `a87f7413b0a0fed2ae036c6c7b89bd35fc8e99a8`. If a user closed the shared tab while a valid room response was held, both capture tracks ended but startup stayed busy for more than the three-second observation window. Releasing the old response eventually settled the UI and left a stale invitation in its field. This was reproduced with actual generated-tab `getDisplayMedia`, not inferred from source inspection alone.

## Ownership boundary

`src/capture-lifetime.ts` watches the exact first audio/video tracks selected for encoding. It attaches their ended listeners synchronously and rechecks liveness afterward. It composes capture ending with session cancellation, preserves a typed capture-ended reason, and removes its track and parent listeners when observation ends. It does not take ownership of stopping the caller's tracks.

The app starts this observation before identity creation, room creation, tickets, socket welcome or encoder preparation. The publisher API separately observes its own input lifetime so callers outside the UI have the same startup protection. The nested observers own different spans and dispose independently. A bounded, signal-aware wait suppresses late identity results; the browser's underlying WebCrypto operation itself is not cancellable.

Room requests and pending socket joins preserve the capture-ended reason. Object delivery, head publication and timers carry their source generation and signal. The invitation is displayed only after the publisher is ready, and Leave clears it. Old ended events cannot stop a replacement cast. The room control connection remains usable after an established capture ends so remaining verified media can finish.

Ordinary Stop removes capture observation before deliberately stopping tracks and permits graceful delivery of final objects. Leave explicitly cancels the retained lifetime, including a lifetime whose observation was already disposed. Old Stop completions cannot publish a terminal head or overwrite the state of a replacement cast. Ending a capture is presented as a normal user choice, with screen/sound-specific wording rather than a crash message.

The critic found that the first join-error implementation chose its error after cleanup had aborted the signal, incorrectly masking genuine failures as cancellation. The final implementation chooses the intended error before cleanup; invalid invitations, expired/rejected tickets, socket errors and ticket timeouts stay visible.

## Acceptance

The complete fifteen-check local stability suite passed on the final candidate, including:

- A twelve-case capture-lifetime matrix: actual shared-tab closure; audio/video ended during held identity, room response, ticket response, socket welcome and video preparation; and an old ended event after a replacement cast started. It checks the normal reason text, post-event settlement within the three-second test bound without releasing the held work, no stale invitation/room UI, ended capture tracks, no late encoded head, and zero leftover track-ended listeners.
- Five independent join-failure UI scenarios plus the existing request-timeout and picker-cancellation regressions.
- Existing codec ownership, cancellation, unsupported/changing audio, audio-format, native-control, three 30-second healthy playback windows, delivery-delay recovery, pause and final-drain checks.

The independent critic also exercised normal Stop: final media sequences and a terminal head were delivered, capture tracks ended, and the viewer drained to real media completion. A held preparation operation preserved the exact capture-ended reason object.

The final suite evidence is `.local/improvements/suite-2026-10-31T20-55-00-856Z/result.json`, with `capture-lifetime.json`, `audio-native.json` and `playback-stability.json` in that private directory. All fifteen checks passed, all twelve capture cases passed and capture cleanup errors/warnings were empty. Earlier matrix attempts exposed harness readiness, creation-quota and shared-browser teardown issues; their reports remain retained. Each final fault case uses a fresh browser process and forced shutdown fails the gate.

## Release

PR 6 merged as `1cb8386d8e442a7258606af5a4e15d711f5c3424` and was deployed to the existing isolated coordinator. A download of the actual deployed Lambda archive matched all three rebuilt merged entries. The browser asset SHA-256 was `b7b238356d3bbf923bd94ecf8faa4c01d516a781b3bc7fe9d843ba99a2498337`.

The production-control smoke passed 11/12 A/V intervals and 12/12 source-health samples; the first tone threshold missed despite 60 decoded frames and 2.003 seconds of playhead progress. The waiting counter was one at the first sample and two at the last; durations were not measured. Stop, the approximately fifteen-second request timeout, track ending and normal browser cleanup passed, with no viewer errors or unexpected observed HTTP route. The independent critic recomputed the intervals and compared the deployed archive with the rebuilt files. These private receipts are `archive-1cb8386-receipt.json`, `deployed-1cb8386.zip` and `release-1cb8386-result.json` under the app's `.local/improvements` directory.

This establishes the recorded public-control/local-peer smoke, not uninterrupted viewing. It does not establish physical-device or full-event acceptance. Unconsumed room/ticket reservations retain the existing bounded server expiry; cancelling a response the client never received cannot prove immediate deletion of unknown server metadata. The separately recorded [cross-network run](network-qualification-2026-10-31.md) tested the preceding deployed runtime, not this later code.
