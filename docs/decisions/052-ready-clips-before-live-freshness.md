# ADR 052: Completed clips before live freshness

Status: accepted product decision, 11 November 2026. Implementation and release evidence are recorded separately.

## Context

The owner explicitly relaxed the live condition: showing a useful delayed clip is more valuable than repeatedly starting newer transfers which never produce a picture. Live-audio recovery must not indefinitely exclude video. This changes the earlier audio-first scheduling policy; it does not relax source authentication, current room membership, content integrity, expiry, storage limits or user control.

## Decision

The default remains one automatic card stream. Prefer an eligible complete local clip when choosing from idle. Keep one selected automatic transfer through subsequent arrivals and passive layout changes; keep at most one deferred candidate. Explicit user commands and invalidation still supersede it. A confirmed native decode failure may try one eligible alternative through the normal authorisation and delivery checks.

Give admitted video a bounded opportunity to make progress while audio is recovering. Every request and transmitted frame remains charged to the existing shared limits. Verified progress may justify waiting longer; absent progress, expiry and overall duration bounds still terminate work. Delay is acceptable and must be represented honestly.

A verified, decodable recorded clip may play its own sound while the live baseline is unavailable. Preserve one audible owner, manual pause, generation fencing and failure-to-silence protection. Return to safely available programme audio without silently moving an unheard saved position forward. Missing audio remains an explicit gap or unavailable position.

Keep useful pictures, captions, transcripts and chat visible while video prepares. Keep stable in-flow poster targets for automatic preparation; hiding the video element must not prevent it from ever being selected or decoded. Present the video only when it is ready. Preserve reader position, drafts and explicit scroll intent.

Original content times and replay provenance remain visible. Availability, download completion, integrity, native readiness and actual playback are separate states. A peer claiming to have a clip is not proof that this device can play it.

## Verification

Each implementation slice needs focused tests and a separate adversarial review before the next slice. The combined increment also needs the required source checks and a focused guarded browser scenario demonstrating a slow selected transfer surviving newer arrivals, verified completed playback, useful non-video content and a respected pause. Source checks, controlled generated-media tests, deployment, household networks, physical hearing and owner acceptance remain separate evidence.

No HTTP/CDN/cloud programme-media fallback, new viewer mode, whole-programme recording or perfect uninterrupted-audio promise is introduced.

## Superseding clarification — 11 November 2026

The recorded-sound decision above applies without a reservation only when no protected retained source exists or that source has audibly ended. Once a retained return exists, an unavailable or provisional source, invalid reservation envelope, or denied or failed reservation does not authorise recorded sound. Keep the saved source position and its retention limits protected; a verified picture may be shown muted. Retry a safe reserved handoff when capacity and source playback permit. This clarification does not alter ready-first transfer and native-readiness decisions.
