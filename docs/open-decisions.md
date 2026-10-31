# Fixed decisions, experiment parameters and release decisions

## Fixed owner constraints

| Decision | Basis and consequence |
|---|---|
| Separate Mark 2 repository and documentation first | Owner request, 31 October 2026. Capture evidence and architect before building; leave the Mark 1 service unchanged. |
| Strict peer-to-peer media only | Explicit owner answer. No HTTP/HTTPS media origin, CDN, web seed or download fallback. HTTPS/WSS control and application assets remain permitted. |
| Browser-only publishers and viewers | Explicit owner answer. No companion/native end-user apps or external receivers. Unsupported built-in browsers cannot be repaired by a receiver workaround. |
| TURN retained for encrypted peer traversal | Design assumption grounded in the owner's repeated request to make and test TURN. TURN-assisted traffic is relay-assisted P2P, never described as direct. |
| Stability ahead of compulsory group delay | Owner objected to synchronization delay causing picture issues. Ordinary playback has no mandatory five-minute delay; optional room synchronization is separate and must not disrupt output. |

## Chosen architecture to qualify

Immutable short BT objects, source-signed current head/epochs, persistent authenticated browser neighbor sessions, separated control/traversal/media planes, verified cache, independent audio/video output and intent state, dynamic admission and measured quality adaptation form the chosen baseline. The custom reusable transport adapter is a feasibility risk requiring T033 before wider build. These decisions are concrete directions, not achieved results or claims that stock libraries already satisfy them.

## Release decisions still required

These do not block delivery of this documentation. Assign named owners and resolve them before their build/release gate; do not improvise inside implementation.

| ID / gate | Decision to record | Proposed starting position |
|---|---|---|
| D01 / Phase 0 | Exact browsers, OS/device versions and publisher versus viewer scope | Qualify Windows/macOS desktop and Android/iOS foreground viewers first; own-browser TV support only after physical testing. No universal support claim. |
| D02 / Phase 0–G3 | Quality, lag, startup, recovery, A/V skew and stall thresholds, with sample sizes | Use the proposed verification targets, and approve a measurable 720p/1080p envelope with the source profile. Thresholds fixed before results. |
| D03 / G1 | Media confidentiality trust profile | Mandatory encrypted authenticated peer links. Decide whether operator peers may receive plaintext or only ciphertext under a separately qualified room E2EE profile. No E2EE claim until keys/nonce/AAD/decode tests pass. |
| D04 / G1 | Authority ownership, invitation admission, key storage/rotation and revocation policy | Pinned authority signs short-lived least-privilege grants; participant ephemeral keys prove possession. Full authority lifecycle and compromise drills required. |
| D05 / G2–G5 | Initial admitted room size, workload, monthly cost and test traffic ceilings | Establish measured per-device and relay capacity, protect existing users, and approve a bounded pilot. No arbitrary unlimited viewers or allocation-to-viewer conversion. |
| D06 / G3–G4 | Default reserve and cache retention under browser quotas | Experiment with 4-second reserve and bounded rolling retention; expose actual lag and explicit content-unavailable behavior. No offline-download promise. |
| D07 / G5 | Deployment providers/regions, redundancy, service owners and data retention | Stable public hostnames, independent failure domains, automated certificate renewal, privacy-minimized diagnostics and documented rollback. No home UPnP dependency. |
| D08 / Phase 7 | Whether optional watch-together and historical seeking belong in first release | Ordinary reliable live playback first. Additional timing/history policies need explicit acceptance tests. Manual invitation/reply files deferred. |

Numeric bounds in schemas are security/resource contract limits; numeric tuning and performance goals are proposed experiment parameters. Neither can be reported as measured results. Changes need consistent requirements, ADR, schema/vector and test updates.
