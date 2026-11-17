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

## Browser, release and public check

The final candidate ran in two Chromium 156.0.8078.4 pages, with a 390-pixel viewer and seven real adapter invocations. All twelve checks passed, including the developing penalty, glossary, complete correction, recap navigation, host/viewer equality and the goal source from the phone report. The goal appeared as “Home team scores” and “The home team has scored.” The separate Editor found it supported and non-repetitive, while noting its brevity and the nearby raw transcript. The fixture disables gathering, so it does not qualify richer whole-match writing. A separate design critic found the sampled phone cards readable and the buttons free of overlap. Neither review established listening or physical touch behavior.

PR #389 merged at `982baa2ea946f51de13ec38dedf95151034edb99`. Pages release `8d1ed77236ab27a529b687006aae7065984bed68` serves `/app-d69e49906cef683b.js`. All 38 static assets, the previous fingerprinted bundle, and public control capabilities were verified. The AWS update preserved configuration and changed only the AI module inside the existing shared deployment archive. Both function hashes and successful states were verified. The prepaid AI request limits remain absent.

A new unlisted room on that public build captured locally generated picture and speech on the Mac. Local recognition, the real AWS gateway and DeepSeek produced a correction which reached a second Chromium page over the peer connection. The ruling, offside reason and free-kick restart appeared together, its signed source opened, and recap refresh/navigation preserved the reader's selected position. The gateway returned 200. No microphone was used. Both pages used the same Mac/network; this was not another physical-phone or two-network check.

The delivered correction included **“Clay restarts”**. The signed transcript contained the same words; the authored speech script says “Play restarts.” The independent Editor read the saved result and viewed the screenshot, but did not listen. This is an actual recognition/readability limitation of the unchanged verbatim-correction policy. Delivery and fidelity to the signed transcript passed; fidelity to every spoken word and a fully polished experience are not claimed.

The candidate browser resource check passed with ten paired observations and a 1.137 GiB peak. The public native-capture check passed with twenty observations and a 2.194 GiB peak. Both retained normal pressure, their resource limits and complete cleanup. The earlier physical Pixel result belongs to PR #386; it does not qualify this increment on a phone. This release does not close the wider multi-sharer, recovery, device or owner-experience gates.
