# Build roadmap and maintainable module plan

This is one architecture to qualify and then implement. It does not authorize live tests, infrastructure deployment or application construction during this documentation task. Mark 1 remains a reference, not the codebase to copy wholesale. Existing user rooms and services are outside this work.

## Proposed repository structure

Keep the first implementation in this separate repository, as a modular TypeScript workspace. Share browser-safe domain code; isolate operating-system and service adapters. Pin actual package versions only after the transport and media feasibility gates. Do not split into many independently deployed services before load and ownership justify it.

```text
apps/viewer-web/          browser join, player, diagnostics and non-technical UI
apps/publisher-web/       browser capture, encoder capability checks and source controls
services/control/        authority, room lifecycle, metadata, signaling and admission
services/edge-peer/      optional managed BT seeder and optional backend transport bridge
packages/contracts/     schemas, canonical encoding, parsing and compatibility
packages/authority/     membership, source identity, epochs and signature verification
packages/media-source/  capture adapters, encoded ladder, packaging and immutable objects
packages/bt-engine/     pinned metainfo/wire engine and integrity; no UI/network policy
packages/peer-session/  reusable WebRTC adapter, auth, ICE and stream lifecycle
packages/scheduler/     deadline-aware piece requests, cache coverage and fairness
packages/cache/         verified object storage, bounded retention and pin/eviction policy
packages/playout/       timeline, decoder adapters, A/V output, intent and adaptation
packages/capacity/      measured peer admission, lease and directional relay accounting
packages/telemetry/     safe event contracts, optional local evidence and redaction
infra/                  reproducible relay/control/peer deployment and monitoring
fixtures/               synthetic known A/V, protocol vectors and failure cases
checks/                 contract, component, integration and physical-run harnesses
```

These are logical ownership boundaries, not instructions to duplicate shared state. Browser source and viewer may share one web application shell. Coturn is a pinned external service, not a custom TURN implementation. An optional native edge peer is operator infrastructure; native end-user clients and external receivers are excluded.

`contracts` is a leaf dependency. `authority`, `bt-engine` and `cache` consume contracts; session transport owns connections and emits wire streams; scheduler chooses requests using authenticated descriptors and verified cache; playout consumes only verified media. Neither UI nor peer manager can seek or resume a player directly. Admission owns reservations; a tracker cannot grant capacity. The source owns epochs and production, while authority owns permission to replace it. Limit the control service's access to metadata: it cannot import an encoded-media store or media-serving handler.

## Phase gates

| Phase | Deliverable | Exit evidence and stop condition |
|---|---|---|
| 0. Freeze design | Owner constraints, named release scope, latency/quality/cost envelope, threat model and module ownership | Resolve [release decisions](open-decisions.md); approve test permissions separately. No speculative feature build. |
| 1. Contracts and trust | Strict parsers, schemas, signature/authority and epoch handling in independent browser/server implementations | G1/T001–T004/T022–T023 pass, including published cross-implementation vectors, replay/fork tests and key compromise response. Current documentation fixtures are inputs, not completion evidence. |
| 2. Transport feasibility | Two real browser peers, one retained neighbor session, actual standard BT wires and sustained immutable object exchange | T005/T006/T008/T009/T033 pass, including direct and forced TURN and constant session/allocation counts under object churn. Compare full pipeline deadlines. If failed, revise object/session ADR before continuing. |
| 3. Media feasibility | One browser publisher creates source ladder and known synthetic A/V objects; independent browser decodes verified objects | G3 on at least Windows desktop browser, macOS desktop browser, Android and iOS candidate viewers. Producer support separately named. Actual moving frames and audio markers required; a time counter is insufficient. Unsupported combinations remain out of scope. |
| 4. Multi-peer delivery | Source-rooted forwarding, multiple suppliers, fair scheduling, controlled managed peer seeders and capacity admission | G2 topology tests and T024/T025; measured available upload/CPU/memory, cache coverage and sustainable fan-out. No fixed two-viewer rule and no unlimited fan-out assertion. Conditional native bridge tests only if used. |
| 5. Mobile and failure recovery | Intent-preserving handover/restart, bounded make-before-break, accurate audio/video progress and compact recovery UI | G4 physical separate-NAT and cellular cases, ≥30 repetitions per advertised transition, suspend/resume and longer-than-buffer failure. Do not reuse a same-NAT probe as cellular proof. |
| 6. Production operation | Redundant relay/control/peer deployments, automated certificates, credentials, capacity alarms, staging, drain and rollback | G5 with external vantage, 3-hour full programme/credential refresh soak and bounded failure injection. No home-router or manual-certificate dependency. |
| 7. Product and release | Accessible browser UI, invitations/roles, consent, room controls and optional watch-together policy | G6 owner review against the advertised device matrix and recorded failures. Pilot first; quality/availability claims limited to tested scope. |

These gates deliberately put the risky foundations before wider UI development. They still require experiments: an architecture cannot establish browser, network or encoding behavior without testing it. A failed gate is a design input, not a reason to add another hidden playback mode or retry loop.

## Component contract acceptance

Each module has one owner, public interfaces, explicit units, bounded resources, cancellation, error reasons and contract fixtures. Tests exercise meaningful invariants and actual interoperability; avoid implementation-mirroring tests that pass without verifying useful behavior. The peer-session integration fixture must prove that no connection-per-object behavior escapes through a library wrapper. Cache tests prove bytes cannot reach output/forwarding before integrity verification and cannot be evicted while pinned. Playout tests prove user pause survives route replacement and audio reserve cannot be labeled picture reserve.

Keep configuration in versioned profiles rather than constants scattered through UI and recovery callbacks. Emit state transitions with session/generation identity; reject old callbacks at the owning component. Export typed failure reasons so diagnostics can identify whether membership, source, peer, bytes, decoder, audio gesture or output failed. Store no media or raw signaling in telemetry.

## Delivery and change discipline

A phase produces a reviewable change, test evidence, updated support matrix, sanitized configuration hashes, open defects and rollback. Preserve the original test scope and unfavorable results; a later success adds evidence rather than replacing the failure. Record dependencies and licenses before shipping. Do not import the Mark 1 application wholesale: reuse only independently assessed components behind these interfaces.

Before each phase, budget the complete phase, device/network cost, evidence and stop limits under the standing usage guidance. At a ceiling save evidence and replan. Do not buy infrastructure, run a large traffic test, change firewall/router settings or publish a service under documentation-task authorization. Repository publication of these notes is separate from service deployment.
