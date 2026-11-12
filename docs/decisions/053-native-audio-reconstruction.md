# ADR 053: Preserve confirmed audio pause during native reconstruction

Date: 12 November 2026

**Status: source candidate; independent review and actual native qualification are recorded separately.** This decision extends [ADR 051: durable room audio](051-durable-room-audio.md) and [ADR 052: saved-audio deadlines](052-saved-audio-deadlines.md). Links are relative to the existing decisions directory.

After a local end-of-stream during an audio profile handoff, the retained bridge may need to close and rebuild its native player at the already confirmed audible cursor. A synchronous programme availability update during that reconstruction can ask whether live audio was safely paused after the old native player has closed. Previously that check could fail even after the bridge had committed the exact cursor and silenced the element, leaving the programme in a sound-error state.

The bridge may retain the previously established pause proof only during that exact reconstruction. The proof requires the current owner, unchanged restart generation and authenticated recording, epoch and profile, the same ledger cursor, and an element that remains muted, paused and not seeking, with no held reservation. It does not advance the cursor, release a lease, permit simultaneous sound owners, or clear a sound error generally. When these conditions are absent the existing checks continue to fail closed. The proof ends when reconstruction completes.

An actual programme and retained-bridge regression with a controlled native renderer reproduced the reentrant availability update and verified recovery at the same cursor. Focused checks also cover retired ownership, seeking, unmuting and callback reentry. These tests substantiate the source behavior; they do not establish that the same operation caused the earlier native trial failure. Actual browser replay, sustained constrained audio, physical hearing, separate-network behavior and owner acceptance remain separate evidence. This change adds no user-facing controls or interface.

## Controlled evidence and remaining gates

The source review accepted the narrowly fenced proof. The exact baseline reproduces the stuck safety state in the coupled programme and retained-bridge regression; the revised source passes that regression and defensive owner-retirement cases.

A subsequent 240-second, one-Mac fixed-fixture browser run recovered at the first three observed local-drain reconstruction boundaries and passed its early source-audio check. That trial still failed overall: a ready automatic video did not start, and a later live start remained blocked. The run does not qualify repeated clip playback, whole-clip sound, a constrained path or this release. Preserve these failures and investigate them separately; do not turn partial recovery into a passing trial.

Ordinary-capture browser qualification and publication must be recorded separately for the clean release build. Separate networks, physical devices and hearing, complete-event plus delayed-tail stability, and owner acceptance remain open. No request-window default, media route, user control or deliberate seek behaviour changes in this decision.
