# Editor detail and headlines — 17 November 2026

Candidate code `5f3efb1`, following the [physical Pixel check](pixel-clip-words-20261117.md). This record initially covers code and provider review. Browser and release qualification are recorded separately below when completed.

## Problem and bounded change

The phone received a goal post that repeated the attack and cross across three paragraphs and added a return to the field absent from the cited words. A prompt asking for 90–180 words and a sub-editor minimum based on transcript length could pressure the writer to pad repeated speech.

Posts now fit the distinct cited information. The word-count minimum is removed. The model verifier receives the selected quotations and their source passages for context. A narrow independent headline guard replaces two observed unsupported goal relations with `Goal`: scoring from a left/right location, and a cross into the net. A location must match the cited location. Explicitly supported wording stays available. Corrections and qualified/replay accounts keep their existing handling.

This is not general semantic verification. Other phrasing and qualifications can evade the narrow headline guard. Model checks can be wrong, quoted recognition can be wrong, and evidence substrings do not establish the truth of a paraphrase.

## Real provider comparison

The private comparison made 15 real DeepSeek calls. Its goal fixture used the exact two quoted passages visible in the Pixel evidence, in source order. It did **not** reconstruct the full original live request. Routine, correction and garbled-score fixtures were authored text. No media or private member chat was sent.

| Case | Baseline | Candidate before headline safeguard |
| --- | --- | --- |
| Goal | Three paragraphs, repeated “one more”, unsupported “pull one back” headline | Two sentences, no invented return to the field; headline still over-linked the attack direction and goal |
| Routine | Source-quotation fallback | Source-quotation fallback |
| Reversal | Evidence-shape rejection | Verbatim correction including the reason and restart |
| Garbled score | Source fallback repeated the garbled score | Goal report without an invented numerical score |

An adversarial proposal about players returning was rejected by the real model verifier. A proposal headed “Ball crosses into net” was accepted. That failed model check is preserved and motivated the deterministic headline safeguard. Adapter tests then exercised both observed headlines with the verifier forced to approve, plus supported and opposite-direction counterexamples. The post body and citations remain intact.

The provider reported 30,692 prompt tokens, including 24,192 cached tokens, and 1,001 completion tokens. These are a small paired sample, not an estimate of the provider's overall error or fallback rate.

## Independent reviews

The separate stream Editor read the recorded source and outputs. It judged the shorter goal and clean garbled-score handling useful, but blocked the over-linked goal headline until the safeguard was added. It also identified the awkward clip caption as a separate, pre-existing pipeline issue. Reading was performed; listening and watching were not part of this provider comparison.

The independent code review found no changed correction/score/fallback branch regression. The lead review caught a direction comparison that could accept left as support for right. Both directions now have adapter regressions. The reviewer explicitly limited acceptance to the observed patterns.

## Automated checks

Type checking and the production build passed. The final full-suite run passed 2,164 checks and failed three static-package checks because this isolated checkout lacked the pinned recognition-model files. After linking the existing pinned local model and rebuilding, the affected static-package files passed all nine checks. Earlier failures from an old dependency symlink and an unbuilt checkout are retained in the private logs. No product check was removed or relaxed to conceal them.

Private evidence lives under the operator workspace `work/editor-repetition-n17`. It contains provider inputs/results, source and package hashes, complete failed and successful logs and bounded resource records. Raw room identifiers, credentials and wire diagnostics are not committed.

## Qualification still needed for this increment

A guarded two-peer browser run, independent reading of its rendered posts, exact release readback and the affected public flow remain required before claiming this increment live. The earlier physical Pixel result belongs to PR #386; it does not qualify this candidate on a phone. This change does not close the wider multi-sharer, recovery, device or owner-experience gates.
