# ADR-074: Capped OpenAI and prepaid DeepSeek

Date: 17 November 2026. Status: released and verified within the scope recorded below.

## Owner request and provider decision

Use the included OpenAI API credit alongside prepaid DeepSeek, stop OpenAI before its free grant is exhausted, then use DeepSeek, then continue without AI. The owner activated the benefit and authorized a dedicated server key.

Use GPT-6 Luna (`gpt-6-luna`, standard tier, reasoning off) for clip captions and event selection, with DeepSeek Flash as its availability fallback. Keep DeepSeek Flash for commentary and the Editor. The initial live Luna Editor sample was factually cautious but under-prioritized a penalty and omitted an offside-check development; the independent [Editor review](../verification/openai-editor-20261117.md) holds that role pending qualification. The shared OpenAI adapter supports the Editor for bounded evaluation, but production routing does not send that work to it.

Existing prompts, source checks, corrections and glossary rules remain unchanged. Existing opted-in text inputs can go to either provider. Media and member chat are never provider inputs. The current screen-reading opt-in and disclosure remain in place. Signed records retain the actual provider internally. The accepted ADR-069 presentation remains: no provider line on reader posts; sharer settings disclose both destinations.

The 18 November graphic-reading trial was retired after the saved-footage comparison. Screenshots and picture-derived wording are excluded from provider requests. Local scoreboard recognition remains available for labelled observations. DeepSeek edits the signed speech; eligible OpenAI text requests handle clip descriptions and event selection under the existing grant. The owner reserved the 15p room-day ceiling exclusively for screen interpretation. [Historical graphic-reading trial](../verification/host-graphic-reading.md)

## Spending controls

Before every OpenAI outbound request, including any nested verifier, reserve $0.02 permanently in one shared DynamoDB grant ledger. Failed, timed-out, refused or uncertain calls retain reservations. Consistent reads and conditional writes prevent concurrent rooms and cold starts from resetting or exceeding the configured reservation ceiling.

Only the fixed Luna model and standard tier are allowed. Requests have two text messages, a complete serialized body of at most 48,000 UTF-8 bytes, no tools, no reasoning, `store:false` and at most 1,400 completion tokens. The reservation exceeds the conservative calculated maximum at the checked prices, including the highest published cache-write rate and 4,096 framing tokens. It is a conservative capacity reservation, not reported invoice spend.

The verified first grant is $106, expiring 3 December 2026 at 13:17:13 UTC. The app uses $96, leaving $10 headroom. Its immutable grant identity is shared by test calls and production. No refund, reset or new allowance is inferred from a restart or calendar date. A later verified full $200 grant can use at most $190, after checking receipt, expiry and prices. Missing, malformed, expired, changed or inaccessible grant state prevents OpenAI requests. Authentication/quota errors latch it off for that grant.

DeepSeek's free balance endpoint must report available positive funds before a generation request. Unknown or failed balance reads fail closed. No purchase, top-up or automatic recharge is performed. The account's Auto-reload was verified off.

The router has an 18-second overall deadline and at most 14 seconds per provider, within the current 20-second Lambda limit. Browser queues wait 21 seconds. Server storage overhead can still consume time; reservations remain consumed if the client or server times out. Valid empty replies and editorial refusals do not buy another model opinion.

## No-AI behavior and financial scope

An exact `COMMENTARY_UNAVAILABLE` response stops further AI requests for that room during the current page session, including reconnects. Transcripts, clips and chat continue; captions retain local recognition. Reloading starts a new session, but cannot reset the durable credit ledger. A temporary balance/storage outage can also put the room in this conservative no-AI state.

The ledger caps SE Mk2 calls through this shared store. It cannot control unrelated keys or projects in the same OpenAI organization, changed prices, operator resets or a separate store. The organization also had $5.59 older credit: free credit is used first, and unrelated usage could consume the common free pool. Therefore this is not an organization-wide guarantee that purchased credit can never be spent. No additional credit is bought automatically.

Normal subscription-authenticated Codex remains available. Linking the benefit restricts Codex authenticated with API keys belonging to the linked organization; it does not prevent SE Mk2 API calls.

## Evidence and release scope

The original dirty checkout was 539 commits behind current main. It was preserved, and the integration was ported surgically onto current source `40dd4b6`. The stale artifacts were not deployed. TypeScript, build and all 2,192 current component tests passed. Additional changed timeout and routing checks passed after the final adjustments. Documentation/schema checks passed. The actual packaged Lambda module passed an import smoke check. Independent budget/IAM review found no additional blocker after the queue timeout correction.

A local two-page Chrome fixture delivered signed Luna posts, including revisions, at phone viewport width. A proposed visible provider label was removed before release to preserve ADR-069. It used scripted output, one machine and no captured media. Real-provider output was separately read. Physical devices, separate networks, audio listening and owner acceptance are not established by these checks. See the Editor review for failures as well as successes. [Release qualification](../verification/capped-openai-release-20261117.md) records hosted-CI limits, the reproduced baseline failure and final live checks.

## Sources checked 17 November 2026

- [API credit benefit](https://developers.openai.com/api/docs/guides/chatgpt-api-credits)
- [OpenAI prices](https://developers.openai.com/api/docs/pricing)
- [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna)
- [DeepSeek prices](https://api-docs.deepseek.com/quick_start/pricing/)
- [DeepSeek balance endpoint](https://api-docs.deepseek.com/api/get-user-balance/)
