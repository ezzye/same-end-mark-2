# ADR-057 — DeepSeek live-desk Editor

> Extended and in places superseded by [ADR-058](058-editor-desk.md): the running-order builder, the explainer as a model-chosen kind, the six-excerpt window for the Editor and the rule that a revision cannot change a post's label no longer describe the current candidate.

Status: implementation candidate on the working tree, 15 November 2026. Not merged, not deployed and not released. Component checks pass; no real DeepSeek call, browser journey, independent stream Editor review or owner acceptance has been performed. SF-01 and SF-06 stay open.

## Why

The owner asked for the AI to behave like the journalist and editor of a live text page: understand what the shared screen is telling, shape the lowest-bandwidth content (text) into engaging copy, and lead members to the best matching video and audio. An authored object-based programme starts from a known narrative and realises it as media. Same End works the other way round: the narrative has to be recovered from the shared tab, then conveyed with whatever representation each connection can afford.

Before this change the grounded commentary path (ADR-019) produced one cautious, unlabelled paragraph per request. Each request saw at most 25 seconds of transcript and no account of what the room had already been told. It could not mark a decisive moment, vary its voice, avoid repeating itself, or point to the clip that shows what it describes. Independent Editor reviews recorded the result as faithful but not engaging.

## Decision

Add an `editor` purpose to the existing text-only AI gateway and adapter, and use it for the host's commentary slot when the deployment advertises it.

**Input.** The same bounded, source-signed transcript window as commentary (at most six excerpts within 25 seconds, fresh excerpts marked), plus an unsigned **running order**:

- `brief`: the sharer's own source note (at most 71 characters, one line).
- `story`: the room's latest standing AI posts, at most four, each with kind, headline and text.

The running order is built on the host at dispatch time from the published commentary list. Withdrawn posts and posts whose transcript was later corrected are left out. A sharer's edit is included as edited. The context is at most 2,800 bytes; the oldest post is dropped first if it does not fit.

**Output.** One structured post or the empty result:

- `kind`: `key-moment`, `update`, `atmosphere`, `explainer` or `correction`.
- `headline`: one line, at most 60 characters.
- `text`: at most 400 characters and 640 bytes, as before.
- `significance`: 1 to 3. A key moment is always 3; only a key moment or a correction can be 3; an explainer is always 1.
- `evidence`: one or two exact quotations from the signed excerpts, as before.

The prompt asks for a live reporter's voice: lead with the action, present tense, short varied sentences, no stock hype, continuity with the running order, no repetition of it, and an optional closing question to the room. All existing source cautions, chronology rules, quoted-support rules and the numerical-score policy still apply; the score policy now also covers the headline.

**Signed post.** Editor posts travel as `semk2-commentary/2`, which adds signed `kind`, `headline` and `significance` under a new signature domain. Version 1 entries remain valid. A later revision may change the words or withdraw the post; it cannot change the version, kind or significance, and it can only clear the headline on withdrawal. The largest post with two full proofs fits the existing 4 KiB frame.

**Presentation.** The feed shows the kind beside a permanent AI label (for example "Key moment · AI"), the headline above the copy, and key moments set larger. In the social feed, a post whose cited words fall inside exactly one clip's signed programme position shows **See the clip**. That control moves the reader to the clip and focuses its own Get or Play control. It never fetches or plays; explicit Play remains the only way to start media.

**Rollout switch.** The coordinator's configuration carries `commentary.editor: 1`. A client without that flag keeps plain commentary. The AWS adapter sets the flag; the local server sets it only when asked, so existing browser fixtures with plain generators are unchanged. Deploy the gateway, adapter and coordinator together.

## What is sent to DeepSeek

Transcript text, as before, plus the sharer's source note and the room's recent AI posts including the sharer's edits to them. Programme audio, video, pictures and member chat are still never sent. The in-app disclosure beside the DeepSeek choice, the private-sharing notice and the homepage summary now say this. The gateway validates the context before reserving quota and does not store it.

## Owner decision recorded here: explainers

The supporter-feed steering said an ungrounded memory must not become a factoid. The owner's later request asks for educative content. The `explainer` kind is the narrow reading adopted: a general, timeless definition of a term that a cited excerpt actually uses, with no facts about any person, team, competition, date, record or statistic and no judgement on the decision. It is labelled "Explainer · AI" with the caveat "General background written by AI, not taken from the broadcast. It can be wrong." The restriction is prompt guidance. No validator can prove an explainer is correct or stays within it. Remove `explainer` from `EDITOR_KINDS` to switch the kind off; the adapter then rejects it.

## Owner decisions after the first slice (15 November 2026)

The owner confirmed that explainers stay and that factoids about people, teams or events are out. The house style is a warm fan among friends, with humour welcome and questions to the room encouraged; the `VOICE` and `ROOM` paragraphs of the Editor prompt were rewritten to say so. The 11 Editor checks pass after that change. No provider output has been read in the new style. The full plan and status are in [the AI Editor handover](../goals/2026-11-15-ai-editor/README.md).

## Explainers from a vetted glossary (15 November 2026, later)

The first real-provider run produced an explainer that merged news with a loosely wrong definition of offside ([record](../verification/editor-desk-provider-run-20261115.md)). The owner accepted the recommendation to stop the model writing explanations.

- `apps/family-pilot/editor-glossary.mjs` holds vetted wording per programme profile. `football` has nine entries; `general` has none. The owner noted that football wording will date as other uses arrive, so the glossary is data keyed by profile: a new kind of programme needs a new profile entry and nothing else, and a profile without a glossary gets no explainers.
- The model is sent only the list of glossary terms. For an explainer it returns the term; the adapter substitutes the vetted headline and text.
- The adapter returns no post when the term is unknown, the profile has no glossary, no quoted excerpt uses the term as whole words, or the running order already holds that explainer.
- The result contract rejects an explainer whose text is not exact glossary wording. A sharer's later edit is not bound by this, as with any post.
- The context may carry `profile` (`football` or `general`). Without it the adapter uses `football`. The client does not send it yet; the sharer's choice of profile is later work.
- The feed caveat for an explainer now reads "General background from the Same End glossary, chosen by AI. Not taken from the broadcast."
- The football entries were written from general knowledge of the Laws of the Game and have not been checked against the current published Laws.

Fourteen Editor checks now pass, including glossary bounds, whole-word matching and each no-post case. The glossary path has not been run against the provider.

The section "Owner decision recorded here: explainers" above describes the first, free-written design and is superseded by this one.

## Limits

- Exact quotations show that words occur in signed input. They do not show that the post follows from them, that recognition was right, or that the labelled event happened. A kind and a significance are editorial labels.
- The running order is asserted by the host and is not evidence. The prompt forbids using it or the brief to support a claim; nothing enforces that semantically.
- Significance is normalised to the declared kind in the adapter so that a labelling slip does not cost a provider call. A response outside the contract is still rejected whole.
- Cost and cadence are unchanged: the Editor uses the commentary slot, the shared 30-second spacing and the existing room, source and day quotas. The system prompt is longer (about 8,000 characters), so each call uses more input tokens.
- Moment selection for clips is unchanged (ADR-038). The Editor does not create or prioritise clips; it links to a clip that already exists. Using significance to order clip creation or delivery is not implemented.
- No recap or catch-up post, no outward share action on AI posts and no second publisher's Editor are implemented.
- English only, as before.

## Evidence

Component checks only, run in a Linux VM against a fresh install of the locked dependencies, not on the owner's macOS checkout:

- `npm run check` (TypeScript) and `npm run build` pass.
- `checks/editor-desk.test.mjs`: 11 checks covering context and field bounds, the adapter's request and normalisation, headline score decline, the authenticated gateway with real Ed25519 proofs, signed version 2 posts and tampering, the 4 KiB bound, the running order, and the host controller in Editor mode with a mocked response.
- One added rendering check in `checks/room-timeline.test.mjs` and one clip-link check in `checks/newest-first-view.test.mjs`.
- The `COMMENTARY_PROMPT` and `CLIP_CAPTION_PROMPT` strings are byte-identical to before; shared paragraphs were only exported.
- `npm test`: 1,311 of 1,312 passed. The one failure, an export-permission timing check, passes alone and fails the same way on unchanged `HEAD` in that VM. A further 166 commentary, queue, caption, event-selection and transcript-card checks outside `npm test` passed.
- Not run: `tools/validate_docs.py` (its pinned Python dependencies did not install in the VM), the complete independent unit suite (it did not finish in the VM), and every browser, peer and native check.

Mocked provider responses are test inputs, not model-quality evidence.

## Required next evidence

1. A bounded real-provider run: `DEEPSEEK_API_KEY=… node checks/editor-desk-provider-fixture.mjs` makes at most five sequential calls on author-created text and prints source, context and output for reading. Retain failed and empty cases.
2. Independent stream Editor review of those actual words for voice, fidelity, chronology, repetition, headline accuracy and each explainer, with reading recorded separately from watching and listening.
3. A native two-peer run with the flag on: signed version 2 delivery, the clip link against real programme positions, sharer edit and removal, and provider failure falling back to source transcript posts.
4. Design and usability critic review of the headline and key-moment presentation at phone width.
5. Deployment through the existing release process, with readback of the gateway, adapter and coordinator together.
