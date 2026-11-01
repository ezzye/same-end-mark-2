# 007 — Isolated muxed family-pilot profile

Date: 31 October 2026. Status: implemented pilot profile, with qualification still in progress.

The owner explicitly requested continued implementation and tests toward real family screen/audio sharing across separate networks. This authorizes `apps/family-pilot`, an isolated metadata-control deployment and bounded cloud browser/device tests. It does not change the strict peer-media or browser-only constraints and does not modify Mark 1 infrastructure.

The baseline's separate audio/video objects and three-rendition qualification remain the intended wider architecture. For a first usable, measurable source-to-viewer slice, this pilot uses **one muxed H.264/AAC fMP4 timeline** from one browser encoder/muxer output, a verified init object and subsequent approximately two-second complete media objects. Common mux timing avoids pretending that independently normalized track clocks are aligned. This removes audio-only prioritization and quality switching from pilot scope; it is not a second hidden renderer or HTTP fallback. MSE and capability-qualified ManagedMediaSource consume the same verified bytes and source timeline.

The pilot has its own `semk2-pilot/1` live-head format. It is not asserted compatible with `semk2/1` contracts. The browser keeps an ephemeral Ed25519 source key; the invitation pins the public key, and viewers verify canonical signed heads, room/epoch/freshness, object identity and digests. Authenticated coordinator metadata establishes membership and discovery. A magnet alone does not supply this changing authority/index. Peer sessions use actual BEP 3 wire semantics with reused logical slots, not proprietary unverified chunk messages.

The cloud deployment serves assets, authorization, signaling and signed metadata only. Programme objects are neither accepted nor served by HTTP. Cloud browsers and device-grid viewers are explicitly test participants. Google STUN is currently address-discovery infrastructure only; no cloud TURN is used. Networks with no usable direct path remain unsupported until an explicitly participant-controlled relay profile is implemented and qualified. There is no universal browser/network claim.

Source defaults and bounds are documented in the [pilot README](../../apps/family-pilot/README.md). They are not achieved throughput, capacity or quality results. A successful short cross-IP test does not pass full T033, forced TURN, all physical platforms or full-event operation. The test suite preserves negative results, finite samples, device provenance and cleanup status. Owner acceptance remains distinct from automation.

[ADR 010](010-independent-audio-pilot.md) adds a separately negotiated independent-audio preview. The muxed v1 profile remains the default; that extension does not change this record’s historical rationale or qualify the wider baseline.
