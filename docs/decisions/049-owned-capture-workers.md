# ADR-049: Permit owned capture workers

Status: accepted for an isolated release, pending exact deployed verification.

## Problem

The pinned capture library creates workers from locally generated blob URLs, including its timer used by fixed-frame-rate video capture. The local coordinator, AWS app response and generated public page specified only `worker-src 'self'`, which blocks those workers. A retained browser run observed a blocked blob worker; that console event does not identify its exact internal library path.

## Decision

Add `blob:` to `worker-src` on all three surfaces. Retain the existing script and connection directives. No programme media origin, CDN or HTTP fallback is introduced. This permits generated worker code within the page's existing origin and is a deliberate, narrow security-policy change. CSP cannot distinguish the application’s intended generated worker from other blob workers; this is not a provenance check.

The isolated release starts from the current main branch and excludes the pending adaptive-audio implementation. Three regressions cover actual local HTTP headers, AWS adapter headers and generated Pages policy, including the unchanged script and connection boundaries. They fail against current main before the correction. Whole-source and public capture checks remain necessary before release qualification.

## Verification boundary

Record local checks, deployed AWS and Pages identity, browser playback, and physical-device acceptance separately. Do not infer microphone or tab-audio permission, DRM capture capability, human hearing or full-event stability from this policy change.
