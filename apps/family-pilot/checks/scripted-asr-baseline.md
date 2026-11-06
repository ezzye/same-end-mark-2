# Scripted narration baseline (local diagnostic)

Run from `apps/family-pilot`, with the pinned browser and its exact version, a fresh report path, and an explicit absolute path and SHA-256 for the archived-football fixture manifest:

```sh
PILOT_BROWSER=/absolute/path/to/Chrome \
PILOT_VERSION='exact browser version' \
PILOT_ASR_MANIFEST=/absolute/path/to/manifest.json \
PILOT_ASR_MANIFEST_SHA256='64 lowercase hex digits' \
PILOT_ASR_REPORT=/absolute/path/to/new-private-report.json \
node checks/scripted-asr-browser.mjs
```

The manifest must identify the separately stored 90-second generated narration, its SHA-256, and all nine intended script segments. The report is private: it includes the script and recognised words. No fixture media is committed. The temporary bundle uses the current shared speech worker and pinned local production worker/runtime/model, separately from the app bundle. Only loopback fixture and ASR assets are served. No capture, peer connection, AI gateway or provider is used. One lease submits nine sequential 160,000-sample windows at 16 kHz; decoded length, truncation and zero padding are recorded. Any padding or trimming makes full coverage incomplete and prevents a score. Encoding and generated-speech pronunciation may differ from the intended script; the script is not independently verified by listening.

The report calls its metric **agreement with the intended TTS script**. It is not independently heard ground truth, broadcast transcription accuracy, or evidence for physical devices, live capture, P2P, or a full match. NFKC normalization, lowercase and runs of Unicode letters/numbers define tokens; punctuation separates tokens, with no special handling of numbers, names or contractions. The bounded Levenshtein alignment uses deterministic tie order match, substitution, deletion, insertion. The reference denominator is the whole nine-segment ordered script; per-window word error rates are not calculated because scene bounds are not word timestamps. A missing or failed window, invalid segment timing, omitted segment, padded or trimmed input, failed audit or missing resource evidence yields null agreement. The lexical flags are literal occurrences, not checks of meaning or factual truth.

Fresh normal system pressure is required. Observed owned-process ledger at 3 GiB, critical pressure, two warning observations at least 15 seconds apart, or any swap increase from preflight stops the run. System pressure and swap are global and the cause cannot be inferred. Ledger at 2.5 GiB and summed RSS at 1.5 GiB are flags, not stops. Missing telemetry fails closed. These are this diagnostic's conservative policy, not a claim that a previous archive run used the same limits. The ledger and RSS readings are non-atomic sums of observed owned processes and can miss short-lived processes or count shared memory more than once. A 240-second execution deadline covers setup and inference; individual operations have shorter deadlines, while bounded cleanup and its audit follow. A late browser or sampler completion has an owned cleanup handler; if settlement cannot be observed, cleanup is unknown and the run fails. Reports preserve failures; use a new report path for each attempt.
