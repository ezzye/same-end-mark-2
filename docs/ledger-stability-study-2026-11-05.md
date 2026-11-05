# Separate native ledger stability study

This is test tooling, not a new application mode. The deployed video/card-stream runtime is unchanged. A passing study does not qualify physical family devices, remote networks, audible speakers, football recognition quality or owner enjoyment.

## Why a separate metric

The original browser-process RSS gate has a 1.5 GiB soft budget and 3 GiB sampled stop. The current three-context combined video/transcription diagnostic exceeded the soft budget. That failure remains recorded. Summed process RSS can count shared pages repeatedly and does not identify one device's application charge.

The optional macOS collector uses the public SDK's `proc_pidinfo` and `proc_pid_rusage` V4 for explicit, same-UID process identities from the existing owned-browser audit. It checks the PID, start time and census before and after sampling. Missing, zero or inconsistent metrics remain unavailable; they never become a successful zero measurement. CPU counters use Mach absolute-time ticks. Compilation and sampling have bounded deadlines, and closing the collector drains pending work.

The new metric is the sequential sum of owned processes' physical-footprint ledger charges. It is neither unique physical RAM nor an atomic measurement. Per-process lifetime peaks are noncoincident. Global memory pressure and swap observations describe the test Mac, not solely the browser. Transient or reparented processes can be missed; the existing ownership audit states its limits.

## Predeclared protocol

The separate `ledger-v1` study requires an independently saved, hashed main protocol and matching supplement before launching. The harness validates their IDs, exact numeric limits, matching method, bundle digest and unchanged bytes at completion. It does not accept arbitrary files merely because their hashes match.

- Real capture duration: at least 7,200 seconds; host plus desktop and phone-sized viewer contexts in one owned Chrome for Testing on one Mac.
- Generated moving screen and replayed fictional speech; actual tab capture, local ASR and signed P2P delivery. A deterministic local text provider exercises commentary pacing without sending programme media to a provider.
- Ledger soft budget 2.5 GiB; sampled hard stop 3 GiB. At most 512 MiB growth after the first sample at or after 60 seconds; host main JavaScript heap at most 256 MiB.
- Resource samples every 15 seconds, with a maximum 30-second gap. Stop on incomplete measurements, critical/unknown pressure, two warning observations at least 15 seconds apart without an intervening normal reading, or at least 1 GiB swap growth.
- Both viewers must show increasing visible decoded frames, changing visible pixels and nonzero decoded audio while logically playing, unmuted and at positive volume with a running audio context. These observations do not prove physical speaker sound.
- Fresh transcript source intervals must continue at all three roles. Exact displayed body and formatted time are correlated with uniquely verified source-signed entries. Ambiguous content, retransmissions, recreated rows and corrections cannot earn fresh-result credit. This is content correlation, not a claim that DOM rows carry cryptographic IDs.
- Media progress is assessed in 60–90-second windows. Commentary requests and local provider calls must continue across the separate longer windows. Timing uses wall and monotonic clocks; a divergence over five seconds invalidates the run.
- Initialization and final capture snapshots, complete owned-process cleanup, unchanged protocol/source hashes and no recorded errors are required.

The original RSS stop is inactive only in this explicitly selected new study. Original `passed` and `resourceQualified` remain false when their historical conditions fail; `studyQualified` is a separate result. A short rehearsal exits unsuccessfully because it cannot satisfy duration, even when every other check passes.

## Operator usage

Install the existing development dependencies, build the app, and prepare its local ASR assets as described in the application documentation. Supply absolute paths to the owned Chrome for Testing binary, a fresh private report, the three declared protocol files and their SHA-256 values. Set `PILOT_SOAK_MEMORY_STUDY=ledger-v1`, `PILOT_SOAK_SECONDS=7200`, `PILOT_BROWSER`, `PILOT_VERSION`, `PILOT_REPORT`, `PILOT_SOAK_MEMORY_PROTOCOL_FILE`, `PILOT_SOAK_MATCHING_PROTOCOL_FILE`, `PILOT_SOAK_MEMORY_PROTOCOL_SHA256` and `PILOT_SOAK_MATCHING_PROTOCOL_SHA256`, `PILOT_SOAK_STARTUP_PROTOCOL_FILE` and `PILOT_SOAK_STARTUP_PROTOCOL_SHA256`, then run `node checks/full-match-soak-browser.mjs` from `apps/family-pilot`.

Keep a frozen full input manifest and the exact tested source bytes alongside the private report. One owned browser at a time; never personal Chrome. Wait for a terminal result and cleanup before launching another run. An observation timeout is not completion. Do not edit frozen inputs during a run or treat a rehearsal as the two-hour study. No paid cloud participants, external media uploads or production deployment are needed for this test-only change.

Focused tests: `node --test checks/owned-process-memory.test.mjs checks/ledger-study-policy.test.mjs checks/rendered-transcript-evidence.test.mjs checks/startup-readiness.test.mjs`.

## Evidence status

The collector and study policy have 28 focused checks, including unavailable metrics, pressure, clocks, queue drain, frozen pixels, provider stalls, signed evidence and ambiguous transcript matching. A 180-second rehearsal passed every non-duration criterion. The stricter logical-audio rehearsal also completed with only duration failing. A first two-hour attempt stopped before capture because the browser process census was still changing; it is a retained setup failure, not a memory-limit breach or application failure. A separately declared startup supplement permits a maximum ten-second pre-capture readiness interval, records every attempt and preserves the original system guard/baseline. The first complete sample enters the original guard immediately; active-study missing metrics still stop without retries. The actual two-hour study remains pending. Do not infer success from this document.


A later baseline diagnostic was intentionally interrupted after 1,245 seconds to investigate a host-only offscreen-video counterexample. Cleanup, source/protocol integrity and all 89 native observations were complete. It did not qualify: in addition to incomplete duration, aggregate ledger charge reached about 2.806 GB, above the 2.5 GiB soft target, and late growth exceeded 512 MiB. Known OS pressure remained normal, swap did not grow, and the sampled ledger hard stop was not reached. Some viewer windows also lacked video progress. These are retained failures and unresolved causes, not full-match acceptance.

That receipt also exposed an acquisition problem: a nominal 60-second interval could yield timestamps 59.988 seconds apart, making the strict 60–90-second policy skip a sample and then reject the following 120-second span. Future acquisition is scheduled at 61 seconds. The actual required 60–90-second window is unchanged, and the previous receipt is not relabelled as passed. The host offscreen-video condition is separate from the study's viewer-focused media gates and must be checked explicitly before claiming the whole stream works.
