# Same End Mark 2

This repository is an architecture and specification baseline. The current request authorizes documentation, evidence analysis, contracts and document validation; it does not authorize implementing or deploying the application.

## Product constraints

- Media distribution is strictly peer-to-peer. Do not introduce an HTTP/HTTPS origin, CDN, media-download fallback or central media server.
- TURN-assisted encrypted peer links remain part of the network traversal design, consistent with the owner's prior TURN requirement. State this definition explicitly; do not present a TURN route as a direct route.
- Device coverage must be expressed through verified browser capabilities. Browser-only end users cannot be redirected to companion apps or external receivers. Do not claim every browser or network can participate.
- Keep availability, network connectivity, media integrity, decode readiness, rendered frames, audio readiness and user playback intent as separate states.
- Mark 1 observations are evidence of their stated scope only. Proposed Mark 2 targets are not achieved results.
- Do not copy raw diagnostic reports, room invitations, credentials, private addresses, device identifiers or user content into this repository.

## Maintaining this baseline

- Use the README document map and requirements/evidence identifiers. Update related contracts, ADRs and acceptance tests together when a decision changes.
- Preserve measured results and rejected hypotheses; add corrections instead of silently rewriting history.
- Follow the operator's active usage-budget instructions. Use bounded economical delegates, retain verification, record actual usage separately from value or acceptance, and never infer a hard spending cap or quota conversion.
- Do not contact other people or resume live Mark 1 checks as part of documentation work.

End-user publisher and viewer experiences are browser-only by explicit owner decision. No companion/native end-user apps or external receiver devices. Native operator peers are optional infrastructure, never a client workaround.
