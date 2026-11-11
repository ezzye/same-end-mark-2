# ADR-046 — Parent-bound optional clip renditions

Historical status at this decision: pure contract candidate, unwired and unqualified. See the dated integration note below.

The original signed clip remains the single moment, timeline and replay identity. A separately signed, bounded rendition envelope binds the exact parent identity and manifest to an independently signed child clip representation. This avoids changing the exact v1 card and manifest seen by existing clients. The child is internal to the envelope and must not be broadcast as a second timeline card.

The initial fixed profile is `small-video/1`; its total signed media and manifest sizes must be strictly smaller than the parent and at most 2 MiB. Validation checks both source signatures, the detached binding, parent expiry and duration relationship, and a hash-verified child manifest using the existing v1 object rules. These checks authenticate metadata and bytes, not the truth of visual equivalence or audiovisual alignment. Actual encoder output and independently decoded media need separate evidence.

This contract alone does not generate, announce, store, forward, select or play an alternative. Later work must account for both representations under existing bounds, retain original resume progress and user intent, and protect live audio. Mixed-version and constrained-device behavior remain open. See the [contract](../../apps/family-pilot/docs/clip-rendition-contract.md), [startup delivery policy](045-startup-delivery-policy.md), and [audio-first priorities](041-audio-first-goal-pyramid.md).


## Integration note — 11 November 2026

The family pilot now contains optional host preparation, signed rendition inventory and per-clip selection. Following a settled automatic original transfer interrupted to protect live audio, the draft fallback may select an authenticated smaller child only when its remaining payload is strictly less than the original's retained-piece remainder. It uses a fresh delivery admission and keeps the parent as the visible moment. Two same-family resume reservations share the existing retained-memory limit; original progress is retained until the child is verified and committed. A classified resumable child failure or audio-safety hold keeps both live entries; a fatal child integrity failure invalidates the child entry only and preserves an unexpired original. This is code-level integration, not proof of native codec behavior, constrained-network delivery, physical listening or owner acceptance. The original contract validation and historical qualification conditions above remain in force.


## Temporary family storage — 11 November 2026 (qualification pending)

The clip-family storage candidate retains a complete smaller child with its signed parent and envelope, independently of the original bytes. Restoration registers the parent once and restores the child mapping; only actually retained representations are announced after storage authorization. A reloaded holder must be able to serve verified child objects to another capable peer after the source leaves. Legacy peers retain the existing rendition handshake and must never be told that a child is an available original. No on-wire format changes are introduced.

Both representations share the existing disk quota, family pins, expiry and scoped deletion rules. Database migration, operational-failure preservation, rollback limits and required native evidence are specified in [ADR-015](015-temporary-clip-storage.md). This candidate is not an all-room archive or proof of full-match, physical-device or live-audio continuity.
