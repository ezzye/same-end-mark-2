# ADR-046 — Parent-bound optional clip renditions

Status: pure contract candidate, unwired and unqualified.

The original signed clip remains the single moment, timeline and replay identity. A separately signed, bounded rendition envelope binds the exact parent identity and manifest to an independently signed child clip representation. This avoids changing the exact v1 card and manifest seen by existing clients. The child is internal to the envelope and must not be broadcast as a second timeline card.

The initial fixed profile is `small-video/1`; its total signed media and manifest sizes must be strictly smaller than the parent and at most 2 MiB. Validation checks both source signatures, the detached binding, parent expiry and duration relationship, and a hash-verified child manifest using the existing v1 object rules. These checks authenticate metadata and bytes, not the truth of visual equivalence or audiovisual alignment. Actual encoder output and independently decoded media need separate evidence.

This contract alone does not generate, announce, store, forward, select or play an alternative. Later work must account for both representations under existing bounds, retain original resume progress and user intent, and protect live audio. Mixed-version and constrained-device behavior remain open. See the [contract](../../apps/family-pilot/docs/clip-rendition-contract.md), [startup delivery policy](045-startup-delivery-policy.md), and [audio-first priorities](041-audio-first-goal-pyramid.md).
