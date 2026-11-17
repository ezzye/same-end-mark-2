# Independent editorial reading: OpenAI Editor, 17 November 2026

Read-only review of six fictional outputs in `.local/openai-current-editor-results.json`, compared with their included signed-source text and expectations in `apps/family-pilot/checks/fixtures/editorial/editor-desk-author-created.json`. The reviewer read the returned objects; this is not a real event, a browser feed inspection, or evidence of typical model performance. Watching and listening: **not reviewed**. No additional provider calls were made for this review.

| Case | Reading against the source and expectation |
| --- | --- |
| Build-up | Exact, grammatical quotation preserves the sequence and invents no outcome. It is a quote with the generic headline “From the commentary”, rather than the expected specific-headed update. Accurate but little authored fan voice. |
| Key moment | Exact quotation tells the penalty and does not repeat the pass or invent a score. However it is a quote at significance 1, rather than the expected key moment at significance 3. The incident is present but its priority is missed; this can affect how prominently or richly the programme treats it. |
| Video check | Empty result omits the developing offside check, although the fixture expects a news update. There is no misleading explainer, but the viewer misses a material development between the penalty and correction. |
| Correction | Explicitly labelled correction accurately states cancellation, offside reason and defending-side restart. It does not repeat the penalty as a current decision or invent who cancelled it. Complete and grammatical. |
| Quiet term | Main post is empty, but **an advantage explainer is present**: its wording matches the vetted glossary exactly and its evidence contains the term. This is an allowed fixture outcome, not a wholly empty response. The source does not itself establish a new incident; the explainer is glossary information. |
| Nothing new | Empty post is appropriate for the filler; no padded or invented factual claim. |

The delivered posts are readable and source-faithful on this small sample; their order follows the supplied chronology. The two generic quotations and correction communicate what happened, but offer little of the requested warm fan-among-friends voice. The material defects are the under-prioritised penalty and the omitted video check: factual fidelity alone is insufficient for an editor expected to lead viewers through important developments. The quiet-term explainer is not a missed explainer.

**Recommendation: hold an OpenAI-led editorial rollout pending investigation and a fresh independent reading after a fix or demonstrated acceptable behaviour.** One short, fictional run cannot establish general quality or attribute these outcomes solely to the model rather than adapter policy, prompts or the supplied context. This recommendation concerns editorial qualification; it does not invalidate the separate technical budget and fallback checks.

An earlier run against the stale worktree is retained locally as `.local/openai-live-editor-results.json`: its build-up returned and its key-moment request ended `COMMENTARY_UNAVAILABLE` after approximately 7 seconds. It is distinct from the current-worktree results and is not counted as an editorial success or as evidence about the later timeout configuration.

## Independent reading: captions and selection

A separate read of all six fictional live Luna outputs in `.local/openai-caption-selection-results.json` found the following against their supplied text and stated expectations:

- **Pass caption:** “Okoro passes to Vance” preserves the actor and recipient, and is clear and concise.
- **Goal caption:** the exact source says a shot from distance found the net; no player or team is invented.
- **Uncertain save:** the exact source retains “looks as if”, rather than presenting the save as certain.
- **General craft caption:** the exact source describes the red box and wooden model without added detail or football language.
- **Penalty selection:** `penalty-like` is supported by the exact cited words about the spot and penalty.
- **Routine selection:** `null` appropriately avoids selecting the short pass as a highlight.

These six results meet their narrow expectations and are intelligible and source-faithful. Three captions simply repeat the source, so this sample does not establish a distinctive editorial voice or robust performance across different passages. **Recommendation: the sample supports a limited clip-caption and event-selection rollout**, subject to the separate technical and operational gates; retain DeepSeek for editorial and ordinary commentary as recommended above. This is not evidence for broad editorial quality or for real-event acceptance. The output objects were read; watching and listening were **not reviewed**.

All qualification calls together consumed **$0.30 in durable maximum reservations**, not a verified invoice cost or measured actual provider charge.
