# Same End Mark 2

A separate architecture, specification and limited browser family pilot for live peer video sharing. It carries forward evidence from Same End Mark 1. **The implemented family pilot is in `apps/family-pilot`; the wider Mark 2 specification remains a qualification target.**

The owner's subsequent 31 October investigation/build request also produced an [isolated local transport experiment](experiments/transport-spike/README.md) and a [research and evidence addendum](docs/investigation-2026-10-31.md). The experiment is synthetic and is not the Mark 2 application or a completed T033 qualification. The original documentation baseline remains separately identifiable at commit `589be3ea5dfa1988278e5df15844f9c6a1ae0cea`.

The owner chose **strict peer-to-peer media** and **browser-only publishers/viewers** on 31 October 2026. There is no HTTP/HTTPS media origin, CDN, web seed, companion app or external receiver fallback. TURN is retained as an encrypted, relay-assisted peer path, consistent with the owner's earlier TURN requirement; it is always labeled separately from direct connectivity. HTTPS/WSS may carry application assets, authentication, signaling and signed metadata. Operator seeders are ordinary peer participants, not media URL servers.

“Any internet device with a screen” is the product ambition. Browsers lacking the required peer transport, codecs or playback facilities, and networks that block every permitted peer route, cannot be covered under these constraints. The [device matrix](docs/device-support.md) makes that boundary explicit. Pilot evidence is configuration-specific; the full device matrix and performance targets remain unqualified.

## Family pilot implementation

The owner subsequently requested a usable live screen/audio pilot and cross-network test suite. [`apps/family-pilot`](apps/family-pilot/README.md) contains that separate, limited browser implementation and an isolated metadata-only AWS coordinator. It uses the explicitly versioned [muxed pilot profile](docs/decisions/007-family-pilot.md) and an opt-in [independent-audio preview](docs/decisions/010-independent-audio-pilot.md); the full baseline and T033 qualification remain separate. Physical-platform, long-run and owner acceptance claims must follow current recorded evidence. Mark 1 services and routers are unchanged.

See the [implemented Mark 1 / Mark 2 comparison and current test limits](docs/mark1-mark2-comparison-2026-10-31.md). The [phone forwarding/startup slice](docs/phone-forwarding-defaults-2026-11-01.md) records its current local qualification and pending release checks.

The [manual picture settings record](docs/picture-presets-2026-11-01.md) records the released smaller-picture setting, native encoder-level correction, adversarial findings and exact local/public release gates. These scoped tests are not family-device acceptance.

The [released audio and timed-transcript foundation](docs/decisions/037-audio-now-timeline.md) provides continuous P2P audio, recording-bound positions and exclusive sound ownership. Local and public-service checks passed; family devices, physical listening, full-match stability, transcription accuracy and a completed football experience remain separate.

The [released lean-back stream](docs/decisions/039-lean-back-media.md) plays available focused video automatically, keeps a picture area on every video, and retains loaded pictures through same-room recovery. Controlled local and public-service checks and an independent rendered-image review passed; physical-device, full-match and owner acceptance remain separate.

The [transcript-led director candidate](docs/decisions/038-transcript-led-moments.md) uses timed words to suggest contextual clips under the existing text-only AI consent and budget. It is not yet released or qualified in a native browser.

## Start here

| Document | Purpose |
|---|---|
| [Architecture](docs/architecture.md) | Components, responsibilities, media path, trust and failure boundaries |
| [Lessons learned](docs/lessons-learned.md) | Failures and corrections that the new design must address |
| [Evidence ledger](docs/evidence/mark1-evidence-ledger.md) | Twenty-three scoped evidence records, including unsuccessful and unverified results |
| [Requirements](docs/requirements.md) | Forty numbered requirements, with strict P2P and browser-only scope |
| [Architecture decisions](docs/decisions/README.md) | Chosen direction and tradeoffs, including immutable torrents, signed heads, traversal and playout |
| [Protocol and schemas](specs/protocol.md) | Exact message shapes, units, limits, signatures, reusable peer sessions and control contracts |
| [Build roadmap](docs/build-roadmap.md) | A coherent module plan and qualification gates before product development |
| [Verification plan](docs/verification-plan.md) | Thirty-three planned tests and the evidence required before claims or release |
| [Traceability](docs/traceability.md) | Requirements mapped to lessons, decisions, contracts and tests |
| [Open decisions](docs/open-decisions.md) | Fixed owner choices, proposed experiment parameters and remaining release decisions |

Read the evidence before carrying forward a Mark 1 assumption. The pinned source baseline is `ezzye/same-end` commit `762cf3dc667afa4377e3b559cd3218c83084d42a`. Private local reports are not included. Their sanitized provenance and limits are recorded in [the structured ledger](docs/evidence/experiments.json); this is not an archive of every historical diagnostic or chat.

## Supporting specifications

- [Primary browser media pipeline](docs/media-pipeline.md): one source-to-output path, separate encoder/viewer qualification and verified MSE/MMS append.
- [Immutable media and BitTorrent](docs/media-and-bittorrent.md): actual BT wire exchange, live indexing, source authenticity, retention and browser/backend interoperability.
- [Connectivity and recovery](docs/connectivity-and-recovery.md): fresh ICE credentials, globally bounded negotiation, handover and useful-path verification.
- [Capacity and quality](docs/capacity-and-quality.md) and [resource model](docs/resource-model.md): measured fan-out, bitrate adaptation, buffering, bandwidth and relay accounting.
- [State and interfaces](docs/state-and-interfaces.md): separate connectivity, verified media, decode/output and user intent.
- [Device support](docs/device-support.md), [security and privacy](docs/security-and-privacy.md), [operations](docs/operations.md) and [primary references](docs/references.md).
- [Acceptance matrix](docs/acceptance-matrix.csv): every requirement mapped to future tests; planned results remain planned.

The mandatory five-minute synchronization delay is removed from ordinary playback. Optional watch-together timing is a separate policy. Buffer displays distinguish audio from video, and waiting UI must expose progress without covering a working picture. A connected tracker, relay allocation or full audio buffer never establishes that video is rendering.

The largest technical qualification risk is transferring many short immutable torrents without creating a new peer connection and TURN allocation for each object. The proposed adapter reuses authenticated neighbor sessions and carries unchanged BT wires over bounded logical streams. **T033 must prove that design before the application is built around it.** Stock WebTorrent support for that pooling is not assumed.

## Check this documentation

Use Python 3.11 or later in an isolated environment:

```sh
python3 -m venv .local/venv
.local/venv/bin/python -m pip install -r requirements-dev.txt
.local/venv/bin/python tools/validate_docs.py
```

The check validates schemas and synthetic examples, invalid-input controls, a public Ed25519/JCS vector, internal links, ID coverage, the acceptance matrix and a limited privacy scan. It performs no network or device tests. It cannot certify the architecture, production cryptography, media decoding, real TURN fallback or universal browser compatibility. [Baseline validation](docs/baseline-validation.md) records the actual checks performed for this documentation release.

Change requirements, contracts, decisions and acceptance mappings together. Preserve failed experiments and corrections. Follow [AGENTS.md](AGENTS.md) before implementation; do not substitute weaker transports or successful fixtures for real end-to-end evidence.
