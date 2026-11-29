# Same End Mark 2

This repository is an architecture and specification baseline. The current request authorizes documentation, evidence analysis, contracts and document validation; it does not authorize implementing or deploying the application.

**Follow-up authorization, 31 October 2026:** the owner's subsequent request to investigate and see what can be built authorizes the isolated local experiment under `experiments/transport-spike`. The paragraph above records the original documentation task. This follow-up does not deploy a service, resume Mark 1 operations, qualify the full application, or change the product constraints below. Record narrow experimental evidence separately from release qualification.

## Product constraints

**Family-pilot authorization, 31 October 2026:** the owner subsequently explicitly requested continued implementation and testing until real browser screen/audio sharing can be used across family networks, including bounded AWS/cloud browser test resources. This authorizes the isolated `apps/family-pilot` build, test-only cloud participants and metadata-only control deployment. It supersedes the original documentation-only and local-experiment scope statements; it does not authorize CDN/HTTP media, a cloud media origin or changes to Mark 1/router services. Test participants remain ordinary peers and must be labelled separately from physical family devices. Qualification and owner acceptance remain evidence-based.

- Distribute programme video, sound and full captured stills only through peer connections. On 21 November the owner approved one small public programme-photo thumbnail per opted-in listed room. Its coordinator copy replaces the previous thumbnail and is available until withdrawal or room expiry (ADR-090). For a signed Wikipedia background card, the owner permits a viewer’s browser to load the referenced Wikimedia thumbnail directly. Send no referrer or credentials. Wikimedia access applies only to those encyclopaedia thumbnails.
- TURN-assisted encrypted peer links remain part of the network traversal design, consistent with the owner's prior TURN requirement. State this definition explicitly; do not present a TURN route as a direct route.
- Device coverage must be expressed through verified browser capabilities. Viewers are browser-only and cannot be redirected to companion apps or external receivers. Do not claim every browser or network can participate.
- Keep availability, network connectivity, media integrity, decode readiness, rendered frames, audio readiness and user playback intent as separate states.
- Mark 1 observations are evidence of their stated scope only. Proposed Mark 2 targets are not achieved results.
- Do not copy raw diagnostic reports, room invitations, credentials, private addresses, device identifiers or user content into this repository.

## Maintaining this baseline

- Use the README document map and requirements/evidence identifiers. Update related contracts, ADRs and acceptance tests together when a decision changes.
- Preserve measured results and rejected hypotheses; add corrections instead of silently rewriting history.
- For changes to the generated content stream, use a separate adversarial Editor as well as the design/usability critic. Follow [the stream Editor review contract](docs/verification/card-stream-editor.md): review actual delivered content, and record reading, watching and listening separately. Assess grammar, clarity, source fidelity, chronology, information, engagement and entertainment. Mark unavailable perceptual checks as not reviewed; technical counters do not substitute for them.
- Follow the operator's active usage-budget instructions. Use bounded economical delegates, retain verification, record actual usage separately from value or acceptance, and never infer a hard spending cap or quota conversion.
- Do not contact other people or resume live Mark 1 checks as part of documentation work.
- The current product goal is [a page that stays](docs/goals/2026-11-22-a-page-that-stays/README.md). It takes precedence over earlier product goals and changes [live rooms](docs/goals/2026-11-21-live-rooms/README.md) only where it says so; the live rooms phone acceptance test, chat and public preview rules, and peer-media constraints still apply.
- For work on the DeepSeek Editor, read and keep current [the AI Editor goal, plan and handover](docs/goals/2026-11-15-ai-editor/README.md): owner decisions, phase status, file map and log.

Viewer experiences are browser-only by explicit owner decision: nobody needs an app to join, read, watch or post, and there are no external receiver devices. **Owner decision, 22 November 2026:** a room's owner may also run the Same End room keeper (`apps/room-keeper`), an optional desktop app for Mac and Windows that keeps their room and its posts on their own computer. It is a shell around the web app, never a second client and never a workaround for a browser that cannot take part. **Owner decision, 28 November 2026:** the same holds for an optional Android app (`apps/android-keeper`), which lets a phone keep a room with its screen off and is downloaded from the site, not from a shop. Native operator peers remain optional infrastructure.

For a Mark 2 release, run the Mac qualification on the reviewed PR head before merging and verify its GitHub commit status. Verify the separate result on the merged commit before deployment. The owner can request a run with an exact-SHA PR comment. An operator on the Mac can use the local command. See [Mac release checks](docs/mac-release-checks.md) for both paths and the scope of the evidence.
