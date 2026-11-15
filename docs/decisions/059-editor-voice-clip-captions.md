# ADR-059 — Clip captions in the Editor's voice

Status: patch on `63eaa5a` (PR #306), 15 November 2026. Not merged, deployed or released. Component checks pass; a bounded real-provider run on author-created text was read by the author. No capture, device, listening or editorial acceptance.

## Decision

When the Editor is on, the sharer's request for a clip caption carries a small context and the gateway writes the caption in the Editor's voice. The context is the sharer's source note, the content profile, and the notebook's programme line and people. It carries no posts, threads, sub-editing notes or explained terms, and the gateway and adapter refuse a caption request that does.

**The notebook can help spell a name; the clip must establish who acted.** The context is background for spelling only. After the existing caption checks (exact quotes from the clip's own signed samples, length, football score policy) an Editor-voice caption is refused whole if:

- it uses any word of three letters or more from the context (a name, a side, a role from a notebook note, the occasion from the sharer's note) that the clip's own sampled words never use, common function words aside;
- it has a capitalised word, other than one opening a sentence, that the clip's own words never use; or
- it ties a named subject to one of the recognised football actions when no sampled excerpt does so in one clause (`hasUnsupportedActorClaim`, as for posts).

The review case is a test: with "Okoro" and "Halden" in the notebook and a clip that says only "A shot from distance finds the net.", the caption "Okoro strikes from distance and scores for Halden." is refused.

A refused caption is not repaired or retried. The clip shows whatever description it would have had without a caption. Refusals are frequent by design: in the provider run about half of the requests were declined.

## What changed

- `editor-prompts.mjs`: `editorCaptionPrompt(profile)`. It reuses the evidence rules of the plain caption (`CLIP_SOURCE_RULES`, `QUOTED_SUPPORT`, `JSON_SHAPE`, now exported from `commentary-prompts.mjs`; `COMMENTARY_PROMPT` and `CLIP_CAPTION_PROMPT` are byte-identical to before).
- `deepseek-commentary.mjs` and `infra/commentary-handler.mjs`: `context` is accepted for `clip-caption` as well as `editor`. Without `context` the caption path is unchanged.
- `editor-actor-policy.mjs`: `hasNameFromOutsideClip`.
- `src/commentary-controller.ts`: `captionContext()`. `src/app.ts` adds it to the sharer's caption request when the coordinator's Editor flag is on and the desk is enabled.

## Limits

The check is lexical. It does not establish that a name the clip does use belongs to the action in the caption beyond the narrow action list. It treats a sentence-opening capital as ordinary, so a name from nowhere that opens a sentence is caught only when it is also in the context. It will refuse honest captions that happen to share a word with the sharer's note. Captions remain AI-written and carry the existing label.

## Checks

- `checks/editor-caption.test.mjs` (4): scripted provider replies through the real adapter, the lexical check, prompt and payload, and the authenticated gateway with a signed clip sample.
- `checks/editor-desk.test.mjs`: `captionContext()` contents and absence in plain mode.
- `checks/editor-caption-provider.mjs`: manual provider run on fictional clips. On 15 November: ten requests, five accepted, five declined, no accepted caption named anyone the clip did not.
- Shared Editor code changed, so the attribution tests (`checks/editor-actor-policy.test.mjs`), the signed-correction tests in `checks/editor-desk.test.mjs` and the Firefox outage check (`checks/editor-reconnect-browser.mjs`, six of six in headless Linux Firefox and Chromium) were rerun and pass.
