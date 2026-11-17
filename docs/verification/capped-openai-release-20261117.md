# Capped OpenAI release qualification — 17 November 2026

## Candidate and scope

The implementation extends existing text-only provider routing; GPT-6 Luna handles captions and moment selection, DeepSeek Flash retains the Editor, and a shared durable reservation cap precedes every OpenAI call. See [ADR-074](../decisions/074-capped-ai-providers.md) and the [independent editorial reading](openai-editor-20261117.md). No secret or private room link is included here.

The original dirty working tree was preserved. The candidate was ported onto main `40dd4b6`; the final reader presentation preserves ADR-069 without provider labels. The candidate's functional source was checked at `15fe604`.

## Passed checks

- TypeScript and production build with clean locked dependencies; Mediabunny integrity guard retained.
- All 2,192 component tests before the final narrow routing/presentation adjustments, followed by 68 focused provider/budget/gateway checks and 125 timeline/queue checks after those adjustments.
- Schema/document validator; CloudFormation validation; complete 38-asset Pages hash manifest and packaged Lambda import smoke check.
- Independent reservation/IAM review; no findings in automated PR review at the initial code head.
- Six real fictional Luna caption/selection cases accepted by an independent Editor. Luna's Editor-role defects are retained in the separate review, and that role stays with DeepSeek.
- Scripted signed Luna posts delivered across two local Chrome pages, including revisions and corrections. Final UI check explicitly confirmed no AI/provider lines on the writing. This did not call a real provider or capture media.
- Composer component checks 9/9 on Chrome 156.0.8078.82 and 47 applicable Node regressions.

## Hosted CI and baseline failure

GitHub Actions did not start the composer job: the account annotation reports failed recent payments or a spending limit that needs increasing. No account limit or payment setting was changed; a failed hosted run is not described as a pass.

The exact workflow browser, Chrome 157.0.8103.38 for macOS ARM64, was downloaded and verified against the workflow's pinned byte count and SHA-256. Its local phone-width peer case passed. The desktop peer case failed “name, message and Send controls must all be fully visible.” The identical test on a clean detached `40dd4b6` baseline reproduced that failure; both runs had unchanged input hashes and successful browser cleanup. This is a pre-existing local qualification gap, not a passing desktop test and not fixed by this API integration.

Private reports remain under `apps/family-pilot/.local/provider-ui-check/`: `composer-peers-157.json`, `composer-baseline-157.json`, and `no-ai-provider/report-chromium.json`. These establish one-machine browser behavior only. Physical phones, separate networks, listening and owner acceptance are not established.

## Release state

The reviewed CloudFormation change set modifies the existing control/commentary functions and adds narrowly scoped ledger IAM keys; it removes no resources. Its function-URL and API integration changes are dynamic references to the unchanged control-function identity. The existing repository's empty audio-policy parameter is also brought into stack configuration; the empty value retains default behavior.

Live hashes, actual gateway evidence and cleanup are added after publication. Production grant configuration uses the same durable ledger as qualification, including $0.30 of permanent reservations so far; that is not actual invoice spend. No unverified calendar renewal is enabled.
