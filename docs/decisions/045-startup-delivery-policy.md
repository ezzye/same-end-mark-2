# ADR-045 — Centrally supplied delivery settings, local decisions

Status: implemented candidate; release and operational benefit remain unqualified.

The coordinator now includes a versioned delivery policy in its existing public configuration response. Local and AWS coordinators use the same validator and original default values. An operator can change supported delay targets and probe cooldowns without rebuilding the frontend. Missing, malformed, unsupported or unsafe settings fall back as one object to the defaults.

Each page takes one immutable startup snapshot. Its room policy owner preserves admission charges, reservations and cooldowns during ordinary recovery; engine renewal invalidates old measurement callbacks. Leaving for a new room replaces that owner’s admission state while keeping the startup settings. Active sessions do not poll for or apply configuration changes. There is no policy-age or expiry guarantee.

Decisions remain automatic and local to each receiving device. The coordinator does not infer spare capacity from membership or select one quality level for the whole room. Hard resource limits, live-audio safety, playback intent and newest-first presentation remain enforced locally. Media continues over peer connections.

This first step configures six existing timing rules. It does not introduce lower-quality media versions, a total uplink rate allocation, tracker scheduling or a measured improvement in delivery. Those require separate implementation and evidence. The existing shared sender and resumable clip queue remain the foundation for subsequent work.

Acceptance covers strict validation, unchanged defaults, independent fast/slow admission decisions, coordinator parity, and preserved accounting across app startup, room recovery and new-room boundaries. Browser playback, constrained-path benefit, deployment and physical-device use remain separate checks.

See the [delivery-policy contract](../../apps/family-pilot/docs/delivery-policy.md), [audio-first priorities](041-audio-first-goal-pyramid.md), and [newest-first presentation](043-newest-first-stream.md).
