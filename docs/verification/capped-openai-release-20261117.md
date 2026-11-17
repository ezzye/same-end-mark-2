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

Published and verified: source merge `ddb5b17ef4145be4af78827480078e698d05571d` (PR #392), Pages commit `747cafb8faba9d907902d57ab56007da4bc0ae76`, frontend `/app-1b9db8ab827ddb9a.js`. The public index and app bytes matched the reviewed files; Pages deployment succeeded. Both live Lambda CodeSha256 values matched package SHA-256 `20381366b7d7a2d7fd59109a4059b9715f3bc6c5c44741a401124e39719ff64b`. CloudFormation completed successfully, the dedicated server key matched its authorized local file, the $96 grant configuration was verified, and DeepSeek remained configured. No key was added to the control function or frontend.

One real production gateway request used a newly created private pilot room, ticket-authenticated host and signed fictional clip transcript. It returned HTTP 200, `gpt-6-luna`, nonempty text and matching exact source evidence. The first cleanup helper failed to parse AWS CLI stdin JSON; a mode-600 temporary-file request then conditionally removed only the exact empty test room, and a separate consistent read verified its absence. No existing room was changed. The probe's AI_REQ record expires normally.

The live durable ledger had **$0.32 reserved against $96**, including qualification and the production request. This is a conservative reservation total, not actual invoice spend. Exhaustion, fallback and no-AI states were verified with deterministic tests; real balances were not deliberately exhausted. No unverified calendar renewal is enabled.
