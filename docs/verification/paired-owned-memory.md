# Paired owned-process memory observations

Status: operator measurement candidate; independent focused review passed, full regression and a new native trial remain required.

This is macOS test instrumentation. It is not part of an end user's programme path and does not establish unique physical RAM, physical hearing or full-match stability.

## Why the measurement changed

Two generated-tab audio trials passed real capture, signed P2P delivery and decoded tone checks, then stopped before clip-handoff qualification. The first had incomplete lifetime-peak telemetry. The second retained a valid same-user process row whose returned lifetime maximum was 49,152 bytes below its returned current footprint. Current aggregate ledger usage was below the configured limit and system pressure was normal. Those trials remain incomplete.

A bounded same-user allocation experiment reproduced peak-below-current values in 593 of 200,000 first reads. In those observed cases a later measured peak covered the earlier current value. This supports testing a different observation interval; it does not prove the exact cause of the browser trial's anomaly.

Apple's published [XNU resource collector](https://raw.githubusercontent.com/apple-oss-distributions/xnu/xnu-12377.121.6/bsd/kern/kern_resource.c) obtains the lifetime maximum before the current footprint obtained by [the task-rusage helper](https://raw.githubusercontent.com/apple-oss-distributions/xnu/xnu-12377.121.6/osfmk/kern/bsd_kern.c). That published version is older than the tested machine's kernel. Matching installed source was not established. A single returned structure must not be assumed to be an atomic memory snapshot on that evidence alone.

## Candidate method

The native helper emits schema 2 with two complete sequential sets, A then B. Each read verifies the explicit PID's same-user identity before and after collection. The collector also requires both sets to match the recorded owned census by PID, UID and process start time, and checks the census again afterwards.

- Keep the actual current and peak values in both sets and their monotonic windows. Never substitute `max(current, peak)` for a missing or inconsistent peak.
- Require valid nonzero peaks in A and B. Compare the later measured peak in B with that same process's earlier current value in A. This comparison corroborates A; it does not assert that B's peak necessarily covers B's current value.
- Independently apply the 3 GiB limit to each complete current-ledger census sum, A and B. Do not treat one PID as the aggregate or silently combine different timestamps into a new total.
- Check both pressure and swap observations, including both preflight readings. The first valid preflight swap reading is the baseline; growth over 256 MiB stops the run.
- Missing or changed identity, incomplete census, invalid/zero required counters, failed corroboration, overflow, timeout, non-normal pressure or exceeded limits stop qualification.
- Keep the first raw same-call discrepancy as an observation even if the paired comparison succeeds. Do not reclassify the earlier stopped trials as passes.

The private browser report retains bounded raw A/B evidence and windows for every paired observation: at most 240 records, 64 rows per set and 32 KiB per paired snapshot. Truncation or incomplete retained evidence stops qualification. No raw process identities or reports belong in the repository. Legacy synthetic collector inputs remain explicitly labelled; the new browser guard requires schema 2.

These are sequential identity-checked observations over a time interval. Per-process ledger sums can include shared accounting and are not guaranteed to represent unique physical RAM. RSS remains informational. Periodic sampling can miss short-lived processes or between-sample events.

## Startup admission and asynchronous census

A third attempt stopped before pages or sharing began because the browser's process membership changed during its first observation. It remains stopped; the new method had not qualified programme playback in that attempt.

The candidate now has a separate startup-admission phase. Only an exact membership-change result may wait for another observation, before any pages or programme activity. Every measurable pair is validated first so churn cannot hide bad identities, counters, peaks, pressure, swap or an exceeded limit. Attempts and unmeasured intervals remain private evidence. Admission has a five-second cutoff and at most ten attempts; work starts only after a complete valid paired census. Runtime guard failures never use this retry path.

The audio trial explicitly opts into asynchronous runtime inventory for both checkpoints and periodic observations. Reads are serialized and bounded, overlapping periodic ticks are skipped, explicit checkpoints persist their private receipts, and close fences late commits and drains reads before the existing verified shutdown. A drain failure remains a failed audit; graceful close is still attempted and the private profile is retained. Initial ownership/readiness and ordinary shutdown verification remain separate. Other drivers retain their existing default behavior.

Startup memory during an unmeasured admission interval is not qualified. The method does not convert that interval into zero usage or a measured bound.

## Evidence and remaining checks

Focused tests cover ordered pairs, identity and census changes, missing/zero/inconsistent values, aggregate limits for both sets, pressure and swap, overflow, timeout, bounded diagnostics and cleanup. A separately reviewed native attempt must use pinned helper and browser hashes, unchanged application inputs, normal preflight and the owned-process cleanup protocol. Passing these tests does not qualify the football experience.

## Confirmed owned-process exit during a combined observation

Procedure `combined-native/2` permits one new complete observation when the
first helper fails before its A reading for an exact previously known,
non-root owned process. The native failure must identify its own before-census
PID, UID, start time and parent, match the existing owned identity, and report
only the specified identity-before `ESRCH`/zero-return condition with normal
helper exit code 3. An independent existence check must confirm that PID is
absent and the root is present. Unknown identity, changed parent, PID reuse,
permission errors, root loss and other collector failures remain fatal.

Before the new invocation, persist the failed attempt and helper identity as
bounded private evidence, then recheck absence, root presence and cancellation.
The fresh invocation must independently satisfy the unchanged complete
before/A/B/after census and ownership validation. It supplies both pressure
and swap readings and all required counters; no values from the failed
invocation are substituted. A second failure stops the observation.

The accepted observation starts at the actual fresh invocation, not at the
failed attempt. The operator must retain the original coverage clocks, maximum
five-second gaps, resource limits and overall deadlines. Recorded failed
attempts do not extend an observation window. Receipt or cleanup uncertainty
still fails qualification. The per-owner diagnostic history is bounded.

This changes test instrumentation only. It does not recover the exited
process's unsampled lifetime peak or establish uninterrupted memory bounds.
Earlier stopped trials remain stopped: an older failure without the helper's
before-census identity cannot qualify for this rule retrospectively. Source
tests and static review do not qualify native behavior or programme playback.
