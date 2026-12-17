# AI Editor: goal, plan and handover

Started 15 November 2026. This is the working record for the DeepSeek Editor. It is written so that a person or model with no memory of the earlier sessions can continue. Update the **Status** table and the **Log** every time work is done. Read `AGENTS.md` first; its constraints all apply.

## Goal (owner's words, condensed)

Same End recovers the narrative from a shared screen and conveys it with the richest media each connection can afford. An authored object-based programme starts from a known narrative; this app has to work it out. The owner wants an AI Editor that behaves like the journalist and desk editor of a live text page: it understands what the screen is telling, shapes the text into engaging copy, and leads people to the best pictures, sound and video.

Why it matters: video then audio are the best content but cost the most on a peer-to-peer link. Text costs almost nothing and pictures little. If the words and pictures are excellent, bandwidth is saved without losing engagement. The Editor is therefore the main bandwidth-saving feature.

First use: sharing football with family. It must be flexible enough for any video, audio or text screen.

## Decisions made by the owner (15 November 2026)

1. **House style:** a warm fan among friends. Humour is welcome. The Editor may put questions to the room.
2. **No factoids.** No outside facts about people, teams or events. **Explainers are allowed,** with wording taken only from a vetted glossary per profile (`apps/family-pilot/editor-glossary.mjs`); the model chooses the term and never writes the explanation. The owner expects football wording to date as uses expand, so glossaries are data keyed by profile and a profile without one gets no explainers.
3. **Raw transcript** may be quoted and shown when the passage is complete and makes sense on its own. Fragments and garbled recognition stay behind a disclosure.
4. **The Editor may revise its own posts**, marked "Updated".
5. **Order:** Phase 0, then Phase 1 to the last, in order.
6. **Scope:** football first, any screen content supported through profiles.
7. **Keep more on the sharer's laptop** (transcript at least, ideally stills, sound and more video) so late editorial decisions still have material.

8. **No input from the room.** The Editor does not accept questions or any other text from members. The owner regards it as a security risk: member text could carry instructions to the model. Member chat must never reach DeepSeek in any form, including quoted inside a post, the running order or a notebook. The Editor may ask the room questions; replies stay as chat between people.
9. **Working method.** Document as the work goes, in this file. Delegate to cheaper agents where quality is not affected: well-specified pure modules, checks, and mechanical edits are suitable; prompts, contracts, security boundaries and anything that changes what viewers read stay with the lead model and are reviewed before acceptance.

Following the saved-footage trials, speech supplies editorial evidence. Programme subtitles are ignored, and the cloud image reader is retired. Local numeric scores can annotate a signed room post after the Editor has written it.

## Fixed boundaries

The host may opt to search a published programme listing and select one fixture or episode as background for the Editor. Only structured names and programme metadata from that selection may accompany the signed words. Search providers receive the public listing query. Room chat, private commentary and media stay outside that lookup. The independent verifier continues to use the original cited speech. See the [programme listing trial](../../verification/programme-listing-context.md).

- Only text goes to DeepSeek: signed transcript, the sharer's source note, and the room's recent AI posts. Never audio, video, pictures or member chat. The sharing screen explains the active inputs, including the bounded programme listing that can accompany a passage.
- Every factual claim in a post needs an exact quotation from a signed transcript excerpt. The gateway checks quotations as substrings. A quotation does not prove the claim follows.
- The Editor cannot see the screen and must not write as if it can.
- The 15p room-day allowance is specific to paid screen interpretation. The Editor uses text under the existing provider terms. Group transcript words into coherent passages and prioritise the most useful posts. Shared media stays peer-to-peer.
- Viewers receive programme media from peers. A configured cloud worker can prepare a smaller version for the publisher to verify and share. [Private media ladder](../../../apps/family-pilot/infra/media-ladder-cloud.md)
- Explicit Play only. Nothing the Editor adds may start playback.
- If DeepSeek fails, transcript and clips continue.
- Component checks are not editorial acceptance. Real-provider output must be read by someone other than the author. Keep failed runs on record.

## Status

| Phase | What | State |
| --- | --- | --- |
| A second recording of the play | Save a rejected goal from the host's live picture and distinguish the passer from the scorer | [Local comparison and viewer review](../../verification/live-goal-copy-20261217.md) |
| Football action and attribution | Protect the finish and hold unsupported scorer claims | [Local timing, playback and scripted review](../../verification/goal-window-recovery-20261216.md) |
| Host programme listing | Host selects public fixture or episode metadata for the active passage | [Implemented on a feature branch and tested on five saved-footage passages](../../verification/programme-listing-context.md). No increase in published name accuracy on the trial. |
| Team sheet during host speech recognition | Optional names in local Whisper decoding before the text reaches either provider | [Paired saved-footage trial](../../verification/programme-listing-context.md#team-sheet-hints-during-speech-recognition). Three primary names scored 1/3 without hints and 0/3 with hints. The switch defaults off. |
| Slice 1 | Editor purpose, structured posts, signed version 2 posts, feed presentation, clip link | Integrated with current Mark 2. [ADR-057](../../decisions/057-live-desk-editor.md) |
| 0 | House style; glossary explainers; provider runs and tuning | Done for author-created text. [Provider record](../../verification/editor-desk-provider-run-20261115.md) |
| 1 | Session transcript, notebook, ninety-second window, selection | Built and checked. [ADR-058](../../decisions/058-editor-desk.md) |
| 2 | Sub-editing with one retry, developing posts, pacing | Built and checked. The second model read of key moments was decided against |
| Football breaks | Confirm the end of this game before the last summary or a whistle clip | [Local paired test and limits](../../verification/football-closing-call-20261216.md) |
| Current football play | Check whether the cited action supports a doubled lead and distinguish a later save from a rebound | [Scripted browser comparison and review](../../verification/current-play-20261217.md) |
| Speech and scores | A damaged spoken football score can be withheld while the goal remains in the post | [Published capture and scope](../../verification/editor-score-speech-20261117.md) |
| Corrections | Ruling, reason and restart from one signed source | [Matched capture, real provider and release evidence](../../verification/decision-passage-20261117.md) |
| 3 | Scene, quote and recap kinds; "Key moments so far" | Built and checked in Chrome. The summary opens a displayed Editor card or the exact signed correction that represents it |
| 4 | Clip captions, sharing an Editor post and identifying its sources | Released on sameend.com in PRs #308–310 and #312. Cited words stay fully readable in place. |
| Drama | Live family film/TV reading, dialogue exchanges, optional public programme credits, screen changes and scene clips | [ADR-080](../../decisions/080-films-and-drama.md). Physical viewing and audience reaction are recorded separately in the 20 November release report. |
| 5 | Profiles | Football and general built, chosen by the sharer. Optional local scoreboard trial in ADR-062 |
| 6 | Local retention: stills, sound, more video | **Not started** (session transcript done in Phase 1) |
| Reports | Longer writing filed behind a held place; the room asks viewers for names | Built and checked in Chrome and against the real provider. [ADR-114](../../decisions/114-reports-written-behind-a-held-place.md). Not yet run on a real match or real phones |
| Moments and summaries | Sparse editing across profiles, with timed round-ups when no break is announced | [ADR-130](../../decisions/130-the-moments-and-a-call.md). Local signed-desk and provider checks cover the timed fallback, brief recaps, general-programme selection and exact corrections. Longer general evidence can still result in an omitted post. |
| Commentary goal reading | A goal heard in the shape of the commentary: provisional, confirmed, overturned | [ADR-131](../../decisions/131-commentary-goal-reading.md). Measured on 170 real matches from public research transcripts; on the held-out third the confirmed reading found 65% of goals against 22% for the spoken cue in use. Switched off: not measured with the app's recogniser or with sound, and not yet used by the Editor. |
| 7 | Bandwidth and significance-driven delivery | Viewer Save data released in PR #311 and measured on the public site. Fewer routine clips at the source and human experience comparisons remain open. |
| — | Two-page browser run (Chromium, real provider) | Chrome and WebKit passed the earlier desktop checks. Firefox recovery now has a [dedicated outage test](../../verification/editor-reconnect-20261115.md). |
| — | Real capture, local speech recognition and delivery to a physical Android phone | The [first production run](../../verification/editor-desk-mac-release-20261115.md) delivered a signed post. The independent reader flagged a team attribution, addressed by PR #305. |
| Reporting and names | Viewer feed shows grounded reports and media. The sharer keeps source review and exact programme context helps repair misheard names. | [ADR-112](../../decisions/112-programme-names-for-misheard-names.md) and [ADR-113](../../decisions/113-reporting-not-transcripts-in-the-room.md). The scripted two-browser trial delivered the report, clip and decoded photo and checked the rejected quote, host controls and Catch up. |

## How the AI path works today

All paths are under `apps/family-pilot/`.

1. **Speech to signed transcript.** `src/local-transcriber.ts` recognises the tab's sound on the sharer's laptop. `src/live-transcript-publisher.ts` groups it into excerpts of at most ten seconds. `src/transcript-room.ts` signs and sends them. Contract: `transcript-contract.mjs`.
2. **Host controller.** `src/commentary-controller.ts` queues new excerpts (at most 48, ten minutes), picks the oldest window of at most six excerpts within 25 seconds (`src/commentary-editorial.ts`, `src/commentary-window.ts`), and sends one request at a time through the shared queue `src/ai-request-queue.ts`. With `editor` in its context it sends purpose `editor` plus the running order from `src/editor-context.ts`.
3. **Gateway.** `infra/commentary-handler.mjs` authenticates the host, verifies transcript signatures, validates the Editor context (`editor-contract.mjs`), reserves quota, then calls the adapter.
4. **Adapter.** `deepseek-commentary.mjs` builds the DeepSeek request. Prompts: `editor-prompts.mjs` (Editor), `commentary-prompts.mjs` (plain commentary and clip captions; keep these two strings byte-identical unless a decision record says otherwise), `event-selection-prompt.mjs` (clip moments). It verifies quotations, applies `numerical-score-policy.mjs`, and normalises significance to the kind.
5. **Signed post.** `src/commentary-room.ts` signs the result as `semk2-commentary/2` (kind, headline, significance, text, evidence) and sends it to peers, who validate it. Version 1 remains valid.
6. **Feed.** `src/timeline-view.ts` renders the post (`commentaryRow` and the `item.type==='commentary'` update). Styles are in `index.html`. "See the clip" uses `src/transcript-fragment-placement.ts` and signed programme positions.
7. **Switch.** The Editor is used only when the coordinator config has `commentary.editor: 1` (`infra/aws-control.mjs`; `server.mjs` sets it only with `commentaryEditor: true`). Wiring is in `src/app.ts` at `commentaryController.attach`.

Clip moments use a separate path. `src/transcript-event-selection.ts` selects speech cues. `src/clip-context-moments.ts` keeps up to 60 seconds of footage, or 90 seconds when retaining score or Editor context, within 6 MiB. `src/clip-window-source.ts` checks packet timing. `src/clip-presentation.ts`, `src/app.ts` and `src/programme-status.ts` keep the sound label and playback controls consistent.

For football reports, `src/break-cue.ts` and `src/report-desk.ts` separate announcements from forecasts. `src/editor-uncertain-score.ts` checks joint mentions. `src/commentary-controller.ts` and `src/commentary-contract.ts` apply the evidence check before publication. The cue for a video can remain useful when a name is uncertain.

## Working in this repository

- Code style is dense single-line TypeScript and JavaScript. Make edits with exact string replacement and assert each replacement matched once.
- `apps/family-pilot`: `npm run check` (TypeScript), `npm run build`, `npm test`. Further suites are listed in `package.json`. New test files must be added to the `test` script.
- If dependencies are stale, run `npm install` first. On 15 November the owner's checkout lacked `twitter-text` and `fake-indexeddb`.
- Running checks on a different operating system from the one that installed `node_modules`: esbuild's binary will not match. Either set `ESBUILD_BINARY_PATH` to a matching binary of the locked version, or copy the app and the `transcription` folder elsewhere and run `npm ci` there.
- In that Linux copy, one `npm test` check ("additional source alone grants exact video, audio and image exports…") fails under load on unchanged `HEAD` and passes alone. Treat it as pre-existing.
- `tools/validate_docs.py` needs the Python packages in `requirements-dev.txt`.
- Every content change needs: a decision record under `docs/decisions/`, an entry in `docs/decisions/README.md`, checks, and an honest statement of what was not verified.
- Real-provider check: from `apps/family-pilot`, `DEEPSEEK_API_KEY=<key> node checks/editor-desk-provider-fixture.mjs`. At most five calls on fictional text in `checks/fixtures/editorial/editor-desk-author-created.json`. Never write the key to a file or to output.

## How the desk works now (after ADR-058)

Read this before the per-phase notes below, which were written before the work and are kept as history.

- `src/commentary-controller.ts` is the desk. With `editor` in its context (an `EditorDesk`: `story`, `brief`, `profile`, `revise`) it owns the session transcript, the notebook, the list of explained terms and the sub-editor's notes. Its Editor branch is the block beginning `if(c.editor){` in `run()`.
- `src/editor-context.ts`: `editorStory` (standing posts, which are revisable), `editorBrief`, `composeEditorContext` (assigns ids p1 to p4, bounds the context).
- `src/editor-notebook.ts`, `src/editor-subedit.ts`, `src/session-transcript.ts`, `src/story-so-far.ts`: pure modules with their own checks.
- `editor-contract.mjs`: every bound and shape (`EDITOR_LIMITS`, kinds, context, notes, explainer, result). Change limits here.
- `editor-prompts.mjs`: `editorPrompt(profile)`. `editor-glossary.mjs`: glossaries per profile.
- `deepseek-commentary.mjs`: the Editor branch resolves notes, the explainer and `revises` after the post is verified.
- `src/commentary-room.ts`: `revise()` issues the signed update; `apply()` holds the peer-side rule.
- `checks/editor-desk-provider-passage.mjs` replays a fictional passage through the real provider the way the desk would. Use it after any prompt change: `ESBUILD_BINARY_PATH=… DEEPSEEK_API_KEY=… node checks/editor-desk-provider-passage.mjs` (set `EDITOR_PASSAGE=editor-desk-passage-general.json` for the general profile).

Next work, in the owner's order: Phase 4, then on-screen text, then Phases 6 and 7. All of these touch the feed, capture, storage or delivery and should be verified in a browser with two peers, which the 15 November session could not do.

## Plan by phase

Each phase ends with: checks added, decision record written, this file's Status and Log updated.

### Phase 0 — Clear the ground

- [x] House style in `editor-prompts.mjs` (`VOICE`, `ROOM`).
- [x] Explainer kind kept (`EDITOR_KINDS` in `editor-contract.mjs`).
- [x] Provider run 1 (owner, 15 Nov): structure worked; faults were added colour, news merged into an inaccurate explainer, a flat key moment, title-case headlines. Prompt revised.
- [ ] Provider run 2 with the revised prompt; read and record it the same way.
- [x] Explainers now come from the vetted glossary (owner agreed). Football has nine entries; check them against the current Laws of the Game.
- [ ] The client does not yet send `profile`; the adapter defaults to `football`.

### Phase 1 — Understand the narrative

Aim: the Editor sees build-up and outcome together and holds an account of the whole event.

1. **Session transcript log.** *Module done (`createSessionTranscript`: `reset`, `observe`, `list`, `range`, `get`, `size`, `clear`; 11 checks in `checks/session-transcript.test.mjs`). Still to do: wire it in `src/app.ts`: call `reset(roomId, sourceKey)` where the host's transcript source starts or changes, `observe(transcripts.list())` wherever `commentaryController.observe()` is called, and `clear()` on leaving. It becomes useful when step 3 reads from it.* Design: `src/session-transcript.ts`: an in-memory, append-only list of signed excerpts for the current source, with revisions replacing earlier ones, cleared on source change and on leaving. Bound it (suggest 2,000 excerpts, about three hours). It never leaves the laptop by itself.
2. **Longer window for the Editor purpose only.** Today: six excerpts, 25 seconds. Target: twelve excerpts, 90 seconds. Touch points: `commentary-contract.mjs` (`validateCommentaryInput` count and 25,000 ms span; add a separate `validateEditorInput` so plain commentary is unchanged), `deepseek-commentary.mjs` (count limit, the `/^[1-6]$/` reference pattern), `fresh-refs.mjs` (already count-based), `src/commentary-window.ts` (`MAX_COMMENTARY_WINDOW_MS`), `src/commentary-editorial.ts` (`editorialWindow`), and the handler's 20,000-byte body cap (twelve excerpts of 1,200 bytes plus context is close to it; raise for the Editor purpose only). Evidence stays at two quotations, so the 4 KiB signed post is unaffected.
3. **Notebook.** Replace the last-four-posts running order with a structured record the model maintains. Shape (suggested): `programme` (one line), `people` (name as recognised plus the excerpt reference that named it), `phase` (one line), `threads` (open items, each with an excerpt reference), `settled` (closed items). The model returns `notebook` operations beside the post: add, close or drop, each citing a fresh excerpt reference. The host applies only operations whose reference is valid, keeps the notebook in memory, and sends it as context next time. Bound it (suggest 2,400 bytes) and drop oldest settled items first. A correction or transcript revision removes entries that cite the revised excerpt. Keep it unsigned and host-local at first; publish it later only if viewers need it.
4. **Selection.** Change the prompt from "report this window" to "choose the one development in the fresh excerpts most worth telling a friend; return the empty result for routine passages".
5. **Checks.** Contract bounds; notebook operations with bad references rejected; correction removes entries; plain commentary limits unchanged; a ten-minute fictional passage fixture for the provider run.

### Phase 2 — Edit before and after publishing

1. **Sub-editing rules in code** (new `src/editor-subedit.ts`, pure): repeated opening words across consecutive posts, banned stock phrases, name spelling against the notebook, at most one closing question in consecutive posts, headline not equal to the first sentence. On failure, one retry with the specific note appended to the request; a second failure drops the post.
2. **Second read for key moments only.** A short call that checks the post against its quotations and tightens it. It consumes a 30-second slot, so limit it to significance 3.
3. **Developing posts.** Let the Editor revise its own earlier post when an open thread closes. `src/commentary-room.ts` already supports revisions through `edit`; it currently sets `edited: true`, which the feed shows as "Edited by sharer". Add a distinct signed marker for an Editor update (this changes the entry format, so it needs a version decision), and show "Updated". The evidence of a revision is currently required to be identical (`apply`); an update that cites a new excerpt needs that rule relaxed for Editor updates only.
4. **Pacing.** Hold a routine post while a key moment is pending; minimum spacing after a key moment.

### Phase 3 — Desk formats

All from transcript and published posts only. New kinds need `EDITOR_KINDS`, the prompt, labels in `src/timeline-view.ts` (`EDITOR_KIND_LABEL`) and styles.

- **Scene-setter:** one opening post once the notebook's `programme` line exists.
- **Quote:** a verbatim line from the speakers. Text must equal a quotation; show it as a quote. Only complete sentences that make sense alone (owner decision 3).
- **Story so far:** a pinned summary of three to five lines, rebuilt after each key moment from published posts, stating the period covered. Needs a pinned slot in the feed and a signed message type, or a reserved post id that is revised in place.
- **Recap:** at a recognised break or ending (`hasEndingCue` in `src/commentary-window.ts`), from the notebook and published posts.

### Phase 4 — One voice across all text

- Clip captions (`CLIP_CAPTION_PROMPT`, `src/clip-caption-controller.ts`) get the notebook as context and the house style.
- Outward share text drafted by the Editor (`src/selected-media-share.ts`, `src/selected-chat-share.ts`); add a Share action to AI posts.
- Raw transcript cards move behind a "Source words" disclosure when an Editor post cites that passage; shown in full when complete and sensible, or when the Editor is silent.

### Phase 5 — Profiles and other screens

- Split football-specific text out of the prompts, the key-moment definition, the moment selector's kinds and hints (`src/transcript-event-priority.ts`, `event-selection-prompt.mjs`), the score policy and the user-facing wording into a `football` profile. Add a `general` profile.
- The sharer chooses the profile when sharing; default football. Send it as `profile` in the Editor context (`src/editor-context.ts`); the gateway and adapter already accept it.
- Each profile may add a glossary in `editor-glossary.mjs`. Keep entries general and timeless, within 400 characters, free of scores, with whole-word `match` terms.
- On-screen text: a new on-device step that reads text from captured frames, signs it like transcript, and sends only the text to DeepSeek. The sharing screen discloses the local and cloud reading paths. See the [current graphic reader](../../verification/host-graphic-reading.md).

### Phase 6 — Keep more on the sharer's laptop

| Kept | How long | Estimated size | Enables |
| --- | --- | --- | --- |
| Signed transcript | Session | About 1 MB per match | Notebook, summary, recap (Phase 1) |
| Small stills, one every two seconds | 10 minutes | A few MB | Pictures chosen after the fact; picture strips |
| Sound only | 10 minutes | About 7 MB at 96 kbit/s | A sound clip for any recent post |
| Video | 3 minutes (now 1 minute, 6 MiB) | About 18 MB | A clip for a key moment confirmed late |

Sizes are estimates, not measurements. Check first whether the sharer's saved programme audio (`src/audio-archive-store.ts`, `src/live-audio-history-archive.ts`) can be cut by position; if so the sound store needs no new recording. Measure laptop memory over a full match before raising the video ring in `src/clip-context-moments.ts`.

### Phase 7 — Spend bandwidth by significance

- Text is the post; picture, sound and video attach to the same post as each connection allows.
- Routine: text. Notable: text and picture. Key moment: text, picture, video offered. Significance becomes an input to each viewer's own delivery choice (`src/adaptive-delivery.ts`, `src/clip-representation-policy.ts`), not a central allocation.
- A data-saver setting for viewers.
- Fewer routine clips published by the sharer.
- Measure bytes per viewer per minute in words-and-pictures, plus-sound and plus-video modes on one scripted passage, and ask viewers what they felt they missed.

## Log

- **15 Nov 2026.** Reviewed the code. Built slice 1 (ADR-057). Owner rejected factoids, asked for a journalist and editor of the text, set the decisions above, and asked for this record. Phase 0: house style written into the Editor prompt; explainer kept. Editor checks (11) pass after the prompt change. Not done: provider run (no key available to the session), browser and peer runs, independent reading. Could not read the BBC Sport live page (the site declines automated reading); the live-page format in the plan is from general knowledge. Next action: owner runs the provider check, then Phase 1 step 1.
- **15 Nov 2026, later.** Owner ruled out any input from the room to the Editor (security) and asked for delegation to cheaper agents where quality is unaffected. Phase 1 step 1: `src/session-transcript.ts` and its 11 checks were written by a delegated cheaper agent from a written specification, then reviewed and re-run by the lead model, which removed a reliance on `this` in `range`. TypeScript passes. The module is not yet wired into `src/app.ts`. Next action: wire it, then Phase 1 step 2 (longer window for the Editor purpose).
- **15 Nov 2026, provider run 1.** The owner ran the five-call check and supplied the output. Recorded and read in `docs/verification/editor-desk-provider-run-20261115.md`. `VOICE`, `KINDS` (explainer) and `HEADLINE` in `editor-prompts.mjs` revised; 11 Editor checks pass; revised prompt not yet run. Next action: owner re-runs the check; then wire the session transcript and start Phase 1 step 2.
- **15 Nov 2026, glossary.** Owner agreed to glossary explainers and flagged that football wording must not be built in. Added `editor-glossary.mjs` (profiles `football`, `general`), adapter substitution and no-post rules, contract check, optional `profile` in the context, new feed caveat, a sixth fixture case (`quiet-term`). 14 Editor checks, plus the timeline, adapter and gateway suites (178 in all), pass; TypeScript passes. Not run against the provider. Next action: owner re-runs the provider check (now six calls).
- **15 Nov 2026, the desk.** The owner supplied a DeepSeek key for the session (not stored anywhere) and asked for the full implementation. Built Phases 1 to 3 and the profile choice (ADR-058). Two pure modules were written by delegated cheaper agents from specifications and reviewed. About 46 real provider calls on fictional passages were made and read; faults found were fixed in code or prompt and are recorded. `npm test` 1,365 of 1,366 (the known load-dependent failure); TypeScript and build pass. Not done: Phases 4, 6 and 7, on-screen text, any browser or peer run, independent reading, commit, deployment. Next action: owner review; two-peer browser run; then Phase 4.
- **15 Nov 2026, browser run.** Owner asked for testing on several browsers and an Android phone over USB, then deployment. Added `checks/editor-desk-browser.mjs` and a test-mode hook; ran it in headless Chromium in the session VM with the scripted and the real provider (both passed) and with a Firefox viewer (failed: unstable peer connection, cause not established). `npm test` 1,365 of 1,366 as before. The session could not run commands on the owner's Mac, so real capture, the phone and deployment were not done; exact steps were handed to the owner. Next action: owner runs the browser check on the Mac, commits, deploys through the existing script, tests on live and feeds back; then Phase 4.


- **15 Nov 2026, Mac release qualification.** Integrated the submitted desk with the post-first room, preserving member posting, explicit playback and the current capture controls. A developed post retains its earlier signed sources; a rejected revision does not update the notebook. A changed transcript invalidates a settled note derived from it. The gateway requires fresh supporting evidence. Corrections with clear signed wording retain that wording even if the provider proposes unsupported details. Viewer disclosures retain inspectable quotes and offsets below the headline. See the [Mac release checks](../../verification/editor-desk-mac-release-20261115.md).

- **15 Nov 2026, unnamed passer.** The physical receiver trial showed a model joining a named attack to an unnamed pass. For football, the gateway now takes a complete fresh signed passage when a nearby delivery has no clear actor. Derived headlines, revisions and notes are discarded on fallback. The production transcript replay with real DeepSeek yielded “The goalkeeper makes a save.” Focused tests exercise alternative model wording, different teams, skipped excerpts, stale sources and correction precedence. An empty provider decision remains valid.

- **15 Nov 2026, Firefox outage.** An empty end-of-candidates message closed the signalling connection. The coordinator now passes this message to the peer. The sharer also replays retained, signed Editor posts when the peer channel opens. The [outage checks](../../verification/editor-reconnect-20261115.md) distinguish a stable connection from recovery of an actual missed post.

- **15 Nov 2026, Editor-voice captions (ADR-059, patch on `63eaa5a`).** Phase 4 is being ported onto current main one slice at a time; the earlier Phase 4 working tree was based on PR #205 and must not be deployed. Slice 1: the sharer's clip-caption request carries the note, profile and notebook names when the Editor is on. The independent review found the first candidate accepted a scorer and side taken from the notebook; the adapter now refuses any caption that uses a context word or a mid-sentence name the clip's own words do not. Remaining slices, in release order: share a specific AI post (signed post reference in the link, newcomer taken to the card), Source words (mark cited excerpt ids and revisions only, keep focus and scroll), Save data (recheck queued automatic video when the setting changes, keep manual requests, measure bytes on the receiver). On-screen text is approved as an optional trial; local retention waits for the capture-timing fix.

- **15 Nov 2026, Phase 4 captions on current main.** The submitted word-membership check accepted a reversed pass and a claim supported only by an uncited sample. The integrated caption policy selects a complete cited utterance with limited, order-preserving editing. Both accepted and declined cases left the peer’s video playable in local Mac browser checks. See [ADR-059](../../decisions/059-editor-voice-clip-captions.md) for the policy, fallback and limits. The remaining three slices are separate.
- **15 Nov 2026, share one Editor post (ADR-060 §1, patch 2).** The sharer's link carries `ai:<entry id>:<source key>`; a newcomer is admitted and taken to that card; a missing post leaves the room usable; the source line is added at export outside the editable caption. Newcomer check: `checks/editor-share-newcomer-browser.mjs`.

- **15 Nov 2026, source words (ADR-060 §2, patch 3).** Only excerpts whose exact id and revision a standing Editor post cites are marked, by attribute and an edge line; nothing is dimmed or hidden.

- **15 Nov 2026, Save data (ADR-060 §3, patch 4).** Optional key-moments-only automatic video for a viewer; queued and running routine video is dropped when the choice changes, requests are kept, and received video bytes are counted on the receiver. A measured saving on a real capture is still to do.

- **15 Nov 2026, capture timing (ADR-061, patch 5).** The contextual recorder bounds media time zero by the selected capture request and the first encoded packet; old or uncertain capture falls back. Component-tested only; the Mac Chrome captures must be repeated. Retention limits unchanged.

- **15 Nov 2026, on-screen text trial (ADR-062, patch 6).** Optional, sharer only, off by default. The recogniser (tesseract.js, pinned, same-origin, 7 MB) loads only when ticked; stills are cropped and read in the page and never sent; a reading is shown to the sharer as unconfirmed and reaches the room only as the sharer's own post. Generated graphics only so far: four of six scores read, none wrong. Real broadcast pictures and capture impact are unmeasured.

### Mac integration and release evidence, 15 November 2026

The original six-patch bundle is a historical input. Use current main for further work. Clip captions were released in #308. The direct Editor-card link, cited source words, viewer data saver and export attribution went live in #309–312. A real Chrome host and Firefox newcomer exercised the private link on the public site. A scripted provider response isolated signing and room delivery. This round did not rate new provider writing or listening quality.

On identical generated material served peer to peer, unrestricted and Save data viewers automatically received 672,947 and 308,219 verified payload bytes respectively. A manual request fetched the remaining 364,728 bytes, and the clip played. Conditions, payload accounting and limits are in [ADR-060](../../decisions/060-editor-posts-in-the-room.md).

Capture timing went live in #313. Two Mac Chrome sessions each produced a playable 30-second clip from the rolling recording. Waiting an extra five seconds in the picker produced a playable short fallback instead. [ADR-061](../../decisions/061-capture-origin-bounds.md) records the measurements.

The optional local score reader is the final slice. The first Mac trial read five of six generated scores correctly, left one unread and read all six clocks. Real broadcast accuracy and the effect on long-running capture are open. Readings remain in the sharer’s draft until sent. Longer retention, automatic use of the reading by the Editor and reducing routine publication by the sharer remain separate decisions.

- **15 Nov 2026, daily AI ceilings raised (patch on `70431068`).** Owner decision: raise the daily ceilings to support normal room use across a full day. The shared public-room ceiling (was 100, at most 512) and the all-rooms ceiling (was 512) are both 100,000. Unchanged: one AI call per room every 30 seconds, 240 per room, 80 per source when extra publishers are granted. The live stack keeps its previous parameter value unless the release is run with `PUBLIC_AI_DAY_LIMIT=100000`.

- **15 Nov 2026, owner revision.** Remove the daily, room and publisher AI allowances and fixed request spacing. The AI Lambda uses the AWS account’s available concurrency. Signed requests still require an active authorised room and each request ID can reach the provider once. Refresh an older tab to use the new browser scheduler.

- **16 Nov 2026, live text is the feed (ADR-064, patch on `1bb0906`).** Owner decision after watching Spain v England: transcripts are source, not copy; posts must be complete, grammatical and longer; clips need full text; state the score where possible. The Editor now rewrites recognition text into two to four full sentences, the sub-editor enforces it, ordinary "not" and "actually" no longer force a verbatim correction, read transcript folds behind "Read the source words", clips show the Editor post that covers them, and the app appends the scoreboard reading as a score line. Gateway Lambda and site both change. Provider sample: five of five passages accepted, with one misattribution and one embellishment noted in the ADR.

- **16 Nov 2026, release review.** Rebased the live-text change on the published tab-recovery fix. Tested with new fictional passages and an independent reader. A stale score and an uncited transcript must never be presented as evidence for an Editor post. The visible scoreboard setting explains that enabling it permits publication. See ADR-064.

- **16 Nov 2026, host defaults.** The owner chose local English transcripts, DeepSeek commentary and local scoreboard reading as defaults. Hosts can change them before capture and in a room. Leaving a room ends recognition and keeps the host’s choice for the next room in that page. The scoreboard reader resumes with the current choice when the room reconnects to the same captured tab.

- **16 Nov 2026, post to social sites (ADR-065, patch on `2fdbfb4`).** Owner decision: reposting to public social media with a link back to the room should be easy, including from a MacBook, whose share sheet offers none of the sites. Share dialogs now offer site links built from the prepared text. Instagram and TikTok can only be given copied text and the clip file. Site only. No social site was opened in testing.

- **16 Nov 2026, the goal "open, easy, useful, entertaining" (ADR-066 to ADR-071, patches on `2fdbfb4`).** See `docs/goals/2026-11-16-open-easy-useful-entertaining/`. Passages of up to 1,500 characters in a new signed format (`semk2-commentary/3`); the gateway holds the Editor to the gist of what was said and refuses only an invented decisive event (`EDITOR_STANDARD=strict` restores the old rule). Valuable moments per programme, a boxing profile and glossary, key-moment clips prepared first. Words read from the sharer's screen reach the Editor as `screen`; in football the Editor may write a score only when it is the scoreboard's. AI badges, caveats, provider lines and the line on shared text are removed. Share opens with the text, link and sites ready. The message box stays on screen on a phone. Changes the gateway Lambda and the site. Not run against the provider since the screen context was added; not tried on real capture, a phone, Safari or the social sites.

The [boxing replay trial](../../verification/boxing-replay-20261117.md) compares actual gateway output and signed room cards for a replay and a fresh knockdown. A boxing evening with friends remains an open acceptance check.

17 November 2026 — [A complete referee ruling](../../verification/decision-passage-20261117.md) records the speech-window and evidence-quote fixes, their effect on the received post and outstanding qualification.

- **17 November, uncertain spoken score.** Kept the supported goal when a signed recogniser excerpt mangled the score. Verified the Editor body and its attached video on the published site. [Observed text and review](../../verification/editor-score-speech-20261117.md).

- **17 November, standalone scoring calls.** When the signed words establish the home or away side has scored but the spoken tally is garbled, the Editor can report the goal without guessing a score. A subsequent review or disallowance reaching the same passage takes precedence while the post is being prepared.

- **17 November, score position.** The physical viewer exposed a separate inference. “Needs one more” can follow a goal without establishing that a team was behind. For that class of call, the Editor checks deficit or lead wording against its citations before posting.

[Standalone scoring calls and the 5G viewer](../../verification/standalone-goal-after-score-cleanup-20261117.md) records both releases, the ruling race and the public phone results.

- **17 November, cited detail without padding (local patch).** Removed the transcript word-count minimum, asked the Editor to size a coherent account to distinct cited facts and avoid ambiguous headlines, and passed cited quotations and their context to the live-text verifier. See [ADR-073](../../decisions/073-cited-detail-without-padding.md). Real-provider comparison, independent editorial reading, device checks and release remain open.

- **17 November, goal headline tripwire (local patch).** A bounded provider replay prompted narrow protection for unsupported “score from the right/left” and “crosses into the net” relations. Each must be present in one cited quote; qualified and correction cases are left to existing policies. See ADR-073.

- **17 November, cited-detail release.** PR #389 published the frontend and gateway after independent code, editorial and design review, real-provider comparison and a passing two-peer browser check. The public native-capture correction also reached its peer and recap. The recognised word “Clay” remains a verbatim-correction readability limitation; a fully polished match and this increment on a physical phone remain unqualified. [Release and evidence](../../verification/editor-cited-detail-20261117.md).

### 17 November 2026 — bounded second provider

[ADR-074](../../decisions/074-capped-ai-providers.md) adds the owner-approved OpenAI credit benefit, a dedicated key and a durable reservation cap. Independent reading held Luna out of the Editor role: DeepSeek retains commentary/Editor; Luna is qualified on the recorded fictional cases for captions and moment selection, with prepaid DeepSeek fallback and explicit no-AI behavior. Current-source tests passed; [live release verification](../../verification/capped-openai-release-20261117.md) records the deployed hashes, successful guarded production caption, private-room cleanup, and pre-existing desktop qualification gap. No media or room chat is added to provider inputs. The original dirty checkout remains preserved.

### 17 November — private recorded football, actual two-provider qualification

[Recorded-football evidence](../../verification/real-recorded-football-20261117.md): both existing live provider routes and the persistent credit configuration were verified. Six real generation attempts used actual local recognition; an accepted scene was independently rejected for an unsupported detail, and later caption/Editor replies failed validation. No raw media was sent to providers. The separate signed-media/transcript browser journey passed, but provider output was not part of that delivered stream. Editorial acceptance stays open; this increment changes tests and evidence only.

- **17 November, first-touch attribution.** A [saved-match replay and private peer-room trial](../../verification/football-first-touch-20261117.md) reproduced an invented touch, checked a targeted fix and delivered one independently reviewed post. Its match context was thin.

The [two-match source and receiver check](../../verification/decisive-football-editor-20261117.md#two-independently-labelled-football-matches) reports the first independently confirmed goal post, one missed goal and the recorded-frame score-reader results. The experimental runtime remains held from release.

- **18 November, goal coverage and overlapping highlights.** A confirmed scoreboard change can accompany the same video selected by signed speech or an Editor event. The [two-match recogniser comparison and receiving-room checks](../../verification/score-on-spoken-highlights-20261118.md) record why the larger offline recogniser is held. The Foxborough goal still lacks a reliable team attribution in the tested transcript.

- **18 November, opening a corrected ruling.** A viewer can reach a correction even when its duplicate Editor card is folded into the transcript, and a cold peer receives the cited proof for Catch up. [Matched phone-width receiver checks and review](../../verification/correction-navigation-20261118.md).


- **18 November, programme listing context.** A host can resolve one or several listings against public sources and select the active fixture or programme. The [paired Editor trial](../../verification/programme-listing-context.md) records two unresolved names in both DeepSeek conditions, the lost early-corner update, the independent blind reviews and the subsequent replay of a roster-name safeguard. The feature remains optional.

### 18 November 2026 — Readable paragraphs and affordable media

[ADR-076](../../decisions/076-narrative-and-affordable-moments.md) updates the live desk, receiving feed and clip director. The reader retains complete passages while new speech arrives, with short or damaged source words available in details. Sharers can still post notes. Current scores come from programme evidence. The quiet-period director provides periodic chances to receive video, sound or an image of the same programme interval. Review of a whole live event and audience enjoyment remains open.

### 20 November 2026 — Films and scripted television

The host can start a film room at the homepage. The drama Editor writes from fresh signed speech, checks its account against that speech, and can quote a full exchange by source reference. Local measured cuts, black transitions and confirmed time or title cards can lead to a clip. Online programme credits supply background in the host’s chosen listing. Character mappings and episode details that could reveal later developments stay out of the drama prompt. Audio and pictures remain outside the text provider. See [ADR-080](../../decisions/080-films-and-drama.md) for the detailed behaviour, older-client support and the limits of visual interpretation.

### 20 November 2026 — Background cards and opinions

The [background-card decision and evidence](../../decisions/081-worth-knowing.md) covers Wikipedia lookups grounded in current speech or a selected listing, source credits when sharing, and optional opinions checked against the programme report. The room keeps the main report when the external lookup or opinion check fails.

### 26 November 2026 — Programme names and reporting

Programme lookup checks the selected title and episode before passing verified names to the Editor. Name repair uses the heard words, rejects ambiguous matches and guards actor and character attribution. The shared feed, catch-up and export suppress automatic transcript copy. Signed evidence still supports peer verification, and the sharer can inspect and correct it. The separate model comparisons informed this review. Real programme quality and physical-device playback are measured separately from the scripted candidate.

### 26 November 2026 — Reports behind a held place, and the room's questions

[ADR-114](../../decisions/114-reports-written-behind-a-held-place.md). A second desk, `src/report-desk.ts`, files a report of up to 1,500 characters on every three minutes or so of speech. It signs a place-holding post first, so the report sits where those minutes belong while clips and photos keep arriving, then replaces it through the existing Editor revision. The writer is `report-writer.mjs` behind `purpose: 'report'` at the gateway; its citations anchor a report to the signed speech without proving each sentence. The room may ask viewers one question every five minutes in chat (`src/room-questions.ts`); viewers can explicitly share a short answer with DeepSeek as a hint for names. Ordinary chat and replies stay between participants. Checked with unit tests, two real pages with a scripted gateway, and 18 real DeepSeek reports on saved drama speech. Not yet seen on a real match, real phones or the Mac qualification. Longer than 1,500 characters needs a new signed format.

[ADR-115](../../decisions/115-long-reports.md), the same evening: reports up to 4,000 characters in a new signed version 5, sent whole to readers that offer `commentary-hello/4` and as the signed opening to others; the writer is given a target length from how much was said; long reports are folded in the feed. Eight real reports ran 1,594 to 2,815 characters.

### 4 December 2026 — Football moments and match summaries

[ADR-130](../../decisions/130-the-moments-and-a-call.md) places the live stream first and keeps goals, major chances and their supported corrections in the football feed. The live desk keeps reading the transcript. The report desk looks for signed speech cues at half-time and full-time, then uses the matching programme’s earlier moments and closing speech. It waits for the coordinator to advertise the new summary context before requesting one. Qualification includes an adversarial review of the provider’s actual output.

### 5 December — sparse Editor qualification

The report desk writes a timed round-up without waiting for another excerpt, can file again after another period with new moments, and replaces an unfinished timed round-up when a break is announced. A single grounded sentence can fill a short recap. At full-time, the earlier story keeps a scorer or other outcome where simply taking the first sentence would lose the event.

General-programme coverage uses compact writing and numbered choices for exact, bounded quotations. The source verifier still checks attribution and context, and can reject or request one narrower draft within the original timeout. Explicit corrections keep their complete signed ruling. In fictional live-provider trials, short music and discussion passages yielded readable posts, routine microphone adjustment yielded none, and a correction linked to the previous venue announcement. A longer music excerpt also exposed excess quotations that kept a post out of the sparse room. See [ADR-130](../../decisions/130-the-moments-and-a-call.md).

### 5 December 2026 — Commentary goal reading

[ADR-131](../../decisions/131-commentary-goal-reading.md) adds `football-goal-tension.mjs`, its fitted weights and `scripts/goal-tension-bench.mjs`. The benchmark replays real English commentary with marked goal times through the detectors. The spoken goal cue in use found 22% of goals on held-out matches; the new confirmed reading found 65% with about one other report a match. In the app the reading can ask for footage through `onScoringHighlight` and is off (`highlights.goalTension`). Next: measure it with the app's own recogniser and with the sound cue on broadcast audio, then let the Editor mark a post "Updated" from `confirmed` and `overturned`. No browser, device, provider or Mac run.

### 16 December 2026 — Match time and the action before the score

[ADR-144](../../decisions/144-background-host-and-score-panels.md) records a first-half report that advanced play and inferred a result. In the family pilot, `src/report-desk.ts` checks football timing and result phrases against citations before filling a held place. `checks/async-reports.test.mjs` exercises revision and abandonment. `src/score-digits.ts`, `src/score-strip.ts` and `src/screen-reading.ts` add local corroboration only for the video watch. Use the [review and replay checks](../../verification/quiet-host-and-small-score-20261216.md) for scope and unresolved cases. Verify the delivered account and footage separately on the next programme.

### 16 December 2026 — Checking the final whistle

[ADR-145](../../decisions/145-when-a-match-ends.md) separates an actual call of the whistle from a preview, a question and news of a different match. The reader comparison reproduced a missing half-time report after a false full-time post. The checks cover the report desk, recovery and automatic football footage. See [the local qualification and its limits](../../verification/football-closing-call-20261216.md).

### 16 December 2026 — Keeping the finish and checking the scorer

[ADR-146](../../decisions/146-keeping-the-finish.md) records the response to a missing late goal and a report that credited the wrong player. The host checks the cited call before accepting a scorer from a joint mention. An unsupported repeat stays out of the feed. Separate [cut and playback tests](../../verification/goal-window-recovery-20261216.md) check actual action, including a delayed score and a damaged sound track. The scripted desk passed. The cause of the original loss remains uncertain.

### 17 December 2026 — A second chance to keep the play

[ADR-147](../../decisions/147-another-recording-of-the-play.md) lets the host check the existing live picture when a goal fails export. `live-goal-window.ts` translates the action across the independent capture clocks. `clip-context-moments.ts` checks the selection and owns the publication allowance. A numeric change can now reach further back when it arrives ahead of the score vote. `editor-uncertain-score.ts` distinguishes an assist from an unsupported finish and checks a cited scoring clause. The [comparison and viewer checks](../../verification/live-goal-copy-20261217.md) separate a simulated failure from testing on two laptops.

### 17 December 2026 — Checking an equaliser against the play

[ADR-148](../../decisions/148-keeping-the-play-when-the-scoreboard-flickers.md) follows a save that was described as a goal. In the family pilot, `src/editor-uncertain-score.ts` checks the citation and its signed context. `src/commentary-controller.ts` and `src/report-desk.ts` ask for a supported account once, then withhold an unsupported result. `clip-caption-evidence.mjs` checks equalising language in the short caption. `src/goal-event-cue.ts` and `src/moment-speech-hint.ts` distinguish a rebound call from a question. The [verification notes](../../verification/intermittent-score-video-20261217.md) cover the five scripted room cases, their limitations and separate checks on the picture. Testing the writer against the original spoken passage remains open.

Review of [ADR-148](../../decisions/148-keeping-the-play-when-the-scoreboard-flickers.md) exposed a lost confirmation when an offside call and a decision arrived together. The desk checks the time of the signed decision against the flag, including when both are fresh. The short ruling can support a key-moment report without a second recording. [The browser comparison](../../verification/intermittent-score-video-20261217.md) records both omissions and the corrected results.

### 17 December 2026 — A save after a goal

[ADR-149](../../decisions/149-reporting-the-current-play.md) follows a different wrong headline. In the family pilot, `src/editor-uncertain-score.ts` checks the order of the signed calls and the context of a doubled lead. `src/commentary-controller.ts` checks a live football key moment and `src/report-desk.ts` permits cited history in a summary. `clip-caption-evidence.mjs` also covers this implied score. The [local comparison](../../verification/current-play-20261217.md) preserves the wrong outputs, a withheld retry and a genuine rebound. The original writer input is unknown. A fresh match with real recognition and writing remains a separate check.
