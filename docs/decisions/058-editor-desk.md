# ADR-058 — The Editor as a live desk

Status: implementation candidate on the working tree, 15 November 2026. Not merged, deployed or released. Component checks pass and bounded real-provider runs on author-created text have been read by the author. No browser or peer run, no independent stream Editor review, no owner acceptance. SF-01 and SF-06 stay open. This record extends [ADR-057](057-live-desk-editor.md); where they differ, this one holds.

## Owner decisions this implements

A warm fan-among-friends voice with humour and questions to the room. No factoids. Explainers only from a vetted glossary. No input of any kind from members to the Editor. Raw transcript may be quoted when complete and sensible. The Editor may revise its own posts, marked "Updated". Football first, any screen content through profiles. Keep more on the sharer's laptop.

## What changed

**A longer read.** The Editor purpose accepts up to twelve signed excerpts spanning ninety seconds (`validateEditorInput`). Plain commentary keeps six excerpts and twenty-five seconds. Earlier excerpts of the same source that the desk has already handled ride along as context, never from before a correction. The gateway body limit rose from 20,000 to 32,000 bytes; each purpose's own validator still bounds its input.

**Session transcript.** `src/session-transcript.ts` keeps the signed excerpts of the current source in memory on the sharer's laptop (2,000 at most), cleared on source change, opt-out and leaving.

**Notebook.** `src/editor-notebook.ts` is the Editor's running record: a programme line, people as recognised, open threads and how earlier threads settled. The model proposes notes, each citing an excerpt in the request. The adapter keeps a note only if it is well formed and bound to a supplied excerpt; a person's name must occur in that excerpt. The desk applies notes in code, sends the notebook back as context, and removes what a later-corrected excerpt taught it. The notebook is unsigned, host-local background. It is never evidence.

**Selection.** The prompt asks the Editor to choose the one development most worth telling, to tell a build-up and its outcome as one post, and to return nothing for routine passages.

**Sub-editing.** `src/editor-subedit.ts` checks each post in code: a repeated opening, stock phrases, more than one question, a question after a question, a headline that is a question or a copy of the first sentence or in title case, and a near-miss spelling of a recognised name. A faulty post is sent back once with the specific notes (`revise` in the context). If it fails again, a key moment or correction is published anyway and anything else is dropped. A second closing question in a row is removed in code without a retry; that is the only repair made to wording, and it cannot change what a post reports.

**Developing posts.** A story post the Editor may replace carries a short id. If the new post completes the same moment, the model names that id and the desk issues a signed revision of the earlier post with `updated: true`; the feed shows "Updated". Only an unedited, current `update`, `key-moment` or `atmosphere` post is offered, and only once. A correction is always a new post. Peers accept a change of words, label and evidence only on such an update; every other revision rule is unchanged.

**Pacing.** A routine post is held for forty seconds after a key moment. Explainers are at most one every three minutes and never follow a correction.

**Explainers beside the news.** The first provider runs showed the model filing news as an explainer. `explainer` is no longer a kind the model can choose. The model may name a glossary term in `explain`; the adapter attaches the vetted wording and a quotation from an excerpt that uses the term, and the desk publishes it as a separate post once per term per source.

**Desk formats.** New kinds: `scene` (one opening post), `quote` (the speakers' exact words; the contract and peers require the text to occur in a cited excerpt), `recap` (at a break or the end, rounding up what the running order and notebook record). "Key moments so far" (`src/story-so-far.ts`) is assembled on each device from signed key-moment and correction headlines, adds no wording, and sits in a closed disclosure above the feed.

**Profiles.** The sharer chooses "Football" or "Something else". The profile selects the key-moment definition, whether the shared caution about scores applies, the score policy and the glossary. `general` has no glossary and no score rule.

**House style.** The prompt carries the voice, forbids added counts, firsts, superlatives, unnamed actors, substituted jargon and taking a side, and states that the Editor never receives or answers messages from the room.

## Boundary

DeepSeek receives signed transcript text, the sharer's source note, recent AI posts, the notebook, the sub-editor's notes and the list of terms already explained. All are derived from transcript or typed by the sharer. Audio, video, pictures and member chat are never sent. The in-app disclosures were updated for the first slice; the notebook and sub-editing notes are derived from the same transcript and AI posts and add no new source.

## Limits

- Quotations show that words occur in signed input, not that a post follows from them. Notes other than a person's name are the model's reading of the cited excerpt.
- Sub-editing is style only. It cannot tell whether a post is true.
- The model still adds small unsupported colour at times; see the provider record.
- The glossary's football entries were written from general knowledge and have not been checked against the current Laws of the Game.
- "Key moments so far" covers only posts the device has received. Its placement above the feed has not had a design or scroll-anchor review in a browser.
- One request every thirty seconds is unchanged. A sub-editing retry spends one of them. The system prompt is about 11,500 characters; in the provider runs most of it was served from the provider's cache.
- English only.

## Not implemented

- A second model read of key moments (decided against for now: it would delay the post by a slot).
- Clip captions in the Editor's voice with notebook context: see ADR-059 (patch).
- A Share action that takes a newcomer to the chosen AI post; marking only cited source words; rechecking queued routine video when Save data changes.
- Reading on-screen text.
- Keeping stills, sound and more video on the sharer's laptop.
- Significance-driven delivery, a data-saver setting and fewer routine clips.

The last three groups change capture, storage and peer delivery. They need browser and peer verification that was not available in this session.

## Evidence

Run in a Linux VM against a fresh install of the locked dependencies, not on the owner's macOS checkout.

- `npm run check` and `npm run build` pass.
- `npm test`: 1,365 of 1,366. The one failure, an export-permission timing check, also fails under load on unchanged `HEAD` in that VM and passes alone.
- New or extended checks: `checks/editor-desk.test.mjs` (22), `checks/editor-notebook.test.mjs` (16), `checks/editor-subedit.test.mjs` (16), `checks/session-transcript.test.mjs` (11), one rendering check and one clip-link check in the timeline suites. A further 166 commentary, queue, caption, event-selection and transcript-card checks outside `npm test` pass.
- `COMMENTARY_PROMPT` and `CLIP_CAPTION_PROMPT` are unchanged.
- Real-provider runs: [record](../verification/editor-desk-provider-run-20261115.md).
- Not run: `tools/validate_docs.py`, the complete independent unit suite, every browser, peer and native check.

## Required next evidence

1. Independent stream Editor reading of the provider output.
2. A two-peer browser run with the flag on: version 2 delivery, an update in place, an explainer, the clip link, "Key moments so far", the profile choice, sharer edit and removal, provider failure.
3. Design and usability review at phone width, including whether the pinned summary disturbs the reading position.
4. Real speech recognition as input: the author-created passages are clean text.
5. Deployment through the existing release process with the gateway, adapter and coordinator together.
