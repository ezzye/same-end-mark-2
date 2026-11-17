# 073 — Cited detail without padding

Status: released in PR #389 on 17 November 2026. [Provider, browser, public release evidence and limitations](../verification/editor-cited-detail-20261117.md).

A physical-phone delivery exposed a goal post which repeated the same attack and cross across paragraphs, used an ambiguous headline about a cross and a goal, and asserted an aftermath absent from its cited words. The previous prompt sought 90–180 words and the sub-editor demanded a longer passage whenever the fresh transcript contained enough words. Repetition in speech is not evidence of distinct reportable developments, so this pressure could invite padding.

The Editor is asked for a coherent standalone account proportionate to distinct cited facts, to state each development once, and to keep headline actions unambiguous. The raw word-count minimum and retry are removed. The live-text model check now receives each selected quotation and its full source passage for context, and is instructed to require support in the quote; uncited excerpts are not a source of new claims. Corrections keep their existing path. Clip-caption instructions are unchanged.

Automated checks verify the prompt, the removal of length pressure and the quotations sent to the verifier. Substring checking and a model verdict cannot prove semantic entailment or prevent all repetitions. At the initial patch stage no browser, physical device, provider or deployment check had been made. The subsequent comparison and independent reading are recorded above; short or withheld output may increase when two bounded quotes cannot support a longer account.

The first real-provider comparison found that the verifier accepted an ambiguous cross-into-net headline, while the generated phrase “score from the right” could combine two separate quotations. A narrow football headline tripwire replaces either unsupported relation with “Goal” only for unqualified goal reports. A matching relationship must occur in one quotation; negated, replay and correction contexts stay on their existing paths. This covers only the named patterns, not general semantic inference.

[First-touch grounding](../verification/football-first-touch-20261117.md) records the saved-match failure, the narrower source requirement and the independent review.
