# Editor provider run 1 — 15 November 2026

Scope: the owner ran `node checks/editor-desk-provider-fixture.mjs` from `apps/family-pilot` with his own key and supplied the JSON-lines output. Five sequential real `deepseek-flash` calls on the author-created fictional passage in `checks/fixtures/editorial/editor-desk-author-created.json`. The prompt appears to be the house-style version (first revision of `VOICE` and `ROOM`); the working tree was uncommitted, so no commit identifies it.

This is direct adapter text only. It did not use the app, the gateway, a room, speech recognition or peer delivery. The reading below is by the author of the feature, not an independent Editor. Reading only; nothing to watch or hear.

All five responses passed the adapter contract. Prompt tokens ran from 1,737 to 1,930 per call, with 1,664 or more served from the provider's cache after the first call. Completion tokens ran from 21 to 99.

## Output and reading

| Case | Kind, significance | Headline | Text | Reading |
| --- | --- | --- | --- | --- |
| build-up | update, 2 | Okoro Threads Vance Through | Okoro slips a pass through the defence and sends Vance in behind. A first real opening — can they make it count? | **Fault.** "A first real opening" is not in the source: an added count and judgement. Otherwise action-led and in voice. Headline in title case. |
| key-moment | key-moment, 3 | Penalty to Halden After Foul | Vance is brought down by the goalkeeper, and the referee points to the spot. A penalty to Halden. | Accurate. Does not retell the pass. **Flat:** close to a restatement of the source, no feeling, no question to the room. "Foul" in the headline is an inference from "brought down". |
| term | explainer, 1 | VAR Checks Possible Offside | The video assistant is checking whether Vance was offside when the pass was played. Offside means an attacker is in a position ahead of the last defender when the ball is passed to them — if so, play is stopped. | **Fault, three parts.** (1) News labelled as an explainer at the lowest significance: the check on a penalty is the story. (2) The explainer names a player and retells events, against its rule. (3) The definition is loosely wrong: the law refers to the second-last opponent and the ball, and being in that position is not by itself an offence. "VAR" was not said by the speakers. |
| correction | correction, 3 | Penalty Struck Off for Offside | Correction: the penalty isn't happening. Vance was offside, so the referee cancels the spot kick and play restarts with a free kick to the defending side. | Good label, headline and voice. **Minor fault:** the source does not say the referee cancelled it. |
| nothing-new | empty | — | — | Correct abstention on filler. |

## Findings

1. The structure works: kinds, significance, headlines, continuity with the running order, abstention and the correction path all behaved as designed.
2. The model adds small unsupported colour (a "first", an unnamed actor). Exact quotations cannot catch this.
3. News and explanation were merged, and the explanation was inaccurate. This is the predicted weakness of explainers written from the model's memory.
4. The house style is only partly there: the build-up and correction have some warmth; the key moment has none.
5. Headlines came back in title case.

## Corrections made after this run

`editor-prompts.mjs` was revised:

- `VOICE`: no added counts, firsts, superlatives or judgements; do not name who did something when the excerpt does not; use the speakers' own words instead of abbreviations they did not use; a key moment should carry some feeling without new facts.
- `KINDS`, explainer: only when there is no development to report; news always comes first; nothing but the general meaning of the term; names no person or team; say only what is certainly true, loosely worded if need be, otherwise return nothing.
- `HEADLINE`: sentence case.

The 11 Editor component checks pass after the change. The revised prompt has **not** been run against the provider. These five outputs are not relabelled as passes.

## Open

- Re-run the same five cases with the revised prompt and read them the same way.
- Done after this run, with the owner's agreement: explainer wording now comes from a vetted glossary per profile and the model only chooses the term (ADR-057). Not yet run against the provider. The fixture gained a sixth case, `quiet-term`.
- Independent Editor reading remains required.

# Later runs the same day

After the owner supplied a key for this purpose, the following bounded runs were made from the session against `deepseek-flash`, about 46 calls in all. The key was passed in the environment of each command and written to no file. All inputs are author-created fictional text. Reading is by the author, not an independent Editor. Reading only.

## Run 2: the six-case fixture, glossary explainers as a kind

Structure and abstention held; headlines came back in sentence case; the glossary wording was exact. Faults: the video check was again filed as an explainer and the news was lost; the key moment retold the pass with an unsupported "again"; the correction said "we'd just been given", taking a side. These led to explainers beside the news, the ban on "again" and on "we", and the rest of ADR-058.

## Passage runs: `checks/editor-desk-provider-passage.mjs`

The runner drives the adapter as the host desk does: one request per window, earlier excerpts as context, running order with revisable posts, notebook, sub-editing with one retry, explainer pacing.

**Football passage, nine windows (`editor-desk-passage.json`).**

| Run | Result | Faults read |
| --- | --- | --- |
| 1 | Scene, build-up developed into the penalty in place, check reported as news, correction, empty on filler, save, goal, grounded recap. Notebook tracked people and threads correctly. | The correction replaced the penalty post in place, erasing it. Three explainers in nine posts. "A gap worth watching" added. No question to the room. |
| 2 | Correction now a new post; one explainer; question on the penalty. | "That one came out of nothing much, which is often the way with a strike from range": invented judgement and generalisation. "Best answer" in the recap. |
| 3 | Accurate throughout; no sub-editing faults; recap grounded. 25,993 prompt tokens (19,200 cached) and 1,219 completion tokens over nine calls. | Restrained: the save post left out the save, and the goal carried no question. Voice is safe but could be warmer. |

Feed from run 3, in order: "Cup night at a full Harbour Road" (scene); "Penalty to Halden after Vance is brought down" (key moment, updated in place from the build-up, ending "What do you make of that one?"); "What a penalty is" (explainer); "Long wait for offside check on the penalty" (update); "Penalty cancelled, Vance was offside" (correction); "Dunn heads straight at the goalkeeper" (update); "Okoro scores from distance for Halden" (key moment); "Half-time at Harbour Road" (recap).

**General profile, four windows (`editor-desk-passage-general.json`, a fictional baking final).**

| Run | Result | Faults read |
| --- | --- | --- |
| 1 | No football wording; numbers kept; warm and light. | "All that quiet panic over buttercream": invented feeling. Two questions in a row; the retry did not fix it, so the key moment was published with the fault. |
| 2 | — | The first call was rejected by the adapter for an over-long quotation. The result post then replaced an already updated post, collapsing three moments into one. |
| 3 | Scene, the cracked tier developed once into the judges' verdict, the win as a new key moment with a question. | The scene added "That's the whole task between them and the end of it". The judges' verdict was labelled a key moment, which is arguable. |

## Corrections made from these runs

A correction is never an update in place. A post develops at most once. Explainers are spaced three minutes apart and never follow a correction. A second closing question in a row is removed in code. An over-long exact quotation is shortened by the adapter instead of refused. The prompt forbids describing how a key moment came about, how anyone felt or how good it was unless the excerpts say so.

## What these runs do not show

Real speech recognition, with its misheard names and broken sentences. The gateway, a room, peers or a browser. Anything watched or heard. General quality across real matches. An independent reading. The remaining fault, small added colour, was reduced by prompt changes but not eliminated, and no check in code can catch it.

# Two-page browser run, 15 November 2026

`apps/family-pilot/checks/editor-desk-browser.mjs` opens a private room in two real browser pages against the local coordinator with the Editor advertised. The host publishes signed fixture transcripts through a test-mode hook (`sameEndPilotTest.enableFixtureEditor`, inert outside test mode); they pass through the real desk controller, the local authenticated gateway and the provider; the viewer must receive the signed posts over peer data channels and render them.

Scope: generated text only. Headless Playwright browsers in a Linux arm64 VM on one machine, loopback peers. No capture, speech recognition, media, physical device, separate network, listening or independent Editor reading.

| Host | Viewer | Provider | Result |
| --- | --- | --- | --- |
| Chromium 145 | Chromium 145, 390 px wide | scripted | Passed all ten checks |
| Chromium 145 | Chromium 145, 390 px wide | real `deepseek-flash`, four calls | Passed all ten checks |
| Chromium 145 | Firefox 146 | scripted | **Failed.** The peers connected and two signed transcripts arrived, then the chat connection was re-established about five times and the host had no ready peer when the post was issued, so no Editor post was sent. Editor posts have no catch-up. Cause not established; desktop Firefox is listed only as a candidate viewer in `docs/device-support.md`. |
| Chromium 145 | WebKit | — | Not run: the browser would not start in the VM. |

Checks in a passing run: the gateway advertises the Editor; peers connect; the first post reaches the viewer; every Editor post shows its kind with the AI label and a headline; a key moment at significance 3; the correction is its own post; the build-up post was updated in place and shows "Updated"; a glossary explainer with exact wording and its caveat; viewer and host show the same signed posts; "Key moments so far" lists the key moment and the correction and stays closed until opened.

The author looked at the phone-width screenshots of the real-provider run. The posts, labels, headlines, explainer caveat and the opened summary render. Noted for design review: the provenance line sits above the headline and is long; a correction's line in the summary reads "Correction: Penalty cancelled: …" with two colons. Private screenshots and reports are under the ignored `.local/improvements/editor-desk-20261115/`.

Not done and not possible from the session: Chrome, Edge or Safari on the owner's Mac with real tab capture and speech recognition; an Android phone over USB; deployment. The session could not run commands on the Mac itself.
