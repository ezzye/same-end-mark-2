# ADR-045 — Centrally supplied delivery settings, local decisions

Status: implemented candidate; release and operational benefit remain unqualified.

The coordinator now includes a versioned delivery policy in its existing public configuration response. Local and AWS coordinators use the same validator and original default values. An operator can change supported delay targets and probe cooldowns without rebuilding the frontend. Missing, malformed, unsupported or unsafe settings fall back as one object to the defaults.

Each page takes one immutable startup snapshot. Its room policy owner preserves admission charges, reservations and cooldowns during ordinary recovery; engine renewal invalidates old measurement callbacks. Leaving for a new room replaces that owner’s admission state while keeping the startup settings. Active sessions do not poll for or apply configuration changes. There is no policy-age or expiry guarantee.

Decisions remain automatic and local to each receiving device. The coordinator does not infer spare capacity from membership or select one quality level for the whole room. Hard resource limits, live-audio safety, playback intent and newest-first presentation remain enforced locally. Media continues over peer connections.

This first step configures six existing timing rules. It does not introduce lower-quality media versions, a total uplink rate allocation, tracker scheduling or a measured improvement in delivery. Those require separate implementation and evidence. The existing shared sender and resumable clip queue remain the foundation for subsequent work.

Acceptance covers strict validation, unchanged defaults, independent fast/slow admission decisions, coordinator parity, and preserved accounting across app startup, room recovery and new-room boundaries. Browser playback, constrained-path benefit, deployment and physical-device use remain separate checks.

See the [delivery-policy contract](../../apps/family-pilot/docs/delivery-policy.md), [audio-first priorities](041-audio-first-goal-pyramid.md), and [newest-first presentation](043-newest-first-stream.md).

## Measured supplier ordering for finite room assets — 12 November 2026

The current card-room asset engine may explicitly opt into local, whole-object supplier ordering. The option defaults off; legacy continuous muxed media, independent/live audio and audio-archive engines retain their existing order. This does not change admission, the piece window, transfer limits or audio priority, and creates no extra probe requests. Finite audio excerpts and still images share that room asset engine with clips.

Eligible ready links are grouped by actual local queued-job count. Within the least queued group, completed objects supply newly received verified byte totals, elapsed service time and first-piece delay. Local cache hits, reverified staged bytes and failed whole-object integrity checks do not train success. The first-delay-plus-size heuristic conservatively includes observed overhead; it is not line capacity, a playback deadline or a prediction of remote queue bytes. Source/link resets and a clock epoch fence prevent old callbacks or invalid-clock samples from reviving measurements. Samples expire after the existing 180-second observation lifetime; an undetected in-place path change may remain stale within that interval.

Each least-queued ready unknown or stale link accrues its own bounded opportunities. After two eligible selections it may rank ahead; actual metadata handoff resets that opportunity. Stable ties and overlapping supplier sets must not permanently exclude an available link. A recent unavailable result yields for one ordering decision. These are opportunities within already admitted fetches, not periodic background traffic or guaranteed wall-clock service.

The policy sees local job counts and observed object service, not exact remote availability or upload load. Source-level checks are separate from a matched real-RTC comparison, constrained programme playback and a useful funded clip cadence. GP-AUDIO, GP-QUEUE and the wider goal gates remain open; sender budgets, saved-position deadlines, exact availability and request-window comparisons require their own evidence.
