# Adversarial stream Editor

The Editor is a separate review role, independent of the feature author and the design/usability critic. It reviews the content that a viewer actually receives. It does not replace the signed-source checks, the delivery policy, or the viewer's own judgment.

## Review evidence

For each reviewed run, record the source commit and application hash, fixture/source identity, browser/device/network scope, exact artifact and time, findings, corrections, and re-review outcome. Keep private invitations, identifiers and raw diagnostics out of this repository. The run ledger must retain failed and unknown results.

Record these separately:

- **Read:** actual displayed transcript, AI commentary, captions, score, editorial and chat; compare each claim with its own source. Compare recogniser output with intended speech separately from checking whether AI followed the recogniser.
- **Watch:** correctly associated video and images, their ordering, visible controls, caption relationship, replay context and pacing. A still proves only that sampled frame. A silent UI recording does not establish sound.
- **Listen:** correctly associated playable video/audio, speech intelligibility, stadium/speech balance, continuity, clipping and whether the transcript matches what can be heard. Decoded samples, RMS and passing playback counters do not constitute listening.

A reviewer without the required playback or perception capability marks that part **not reviewed**, rather than inferring acceptance from technical checks. Exported media and silent UI recordings may have different clocks; do not claim synchronisation without measuring their mapping. No programme media is uploaded to an external AI provider for this review. Local test evidence remains private until checked for sensitive material.

## Editorial questions

1. **Clear and grammatical:** Can a person understand each sentence at phone size? Are names, punctuation, headings, source labels and times clear? Is the essential story visible before long delivery details?
2. **Accurate and informative:** What happened, who was involved, what is the latest received sharer-supplied score (which may be out of date), and what remains uncertain? Is each assertion supported by the appropriate source? Audio-derived AI must not claim to verify visible action.
3. **A coherent match:** Do adjacent cards build an understandable sequence? Sharing/arrival time is distinct from match time. Earlier footage and repeated highlights must not imply another goal or a new live event.
4. **Engaging and entertaining:** Does each item add useful context, action, atmosphere or room conversation? Are there playable clips, useful images and intelligible sound rather than repeated generic text? Does the sequence give a viewer time to absorb a moment without burying the next one? These are recorded editorial judgments, not a guarantee of audience enjoyment.
5. **Honest under constraint:** Is a missing or delayed copy distinguishable from pause, muted sound, unavailable playback and a network failure? Are automatic omissions understandable without presenting incomplete evidence as a complete account?

## Findings and release decisions

Report severity, exact evidence, why it matters to a viewer, the proposed correction and the result after correction. False or unsupported match/visual claims, wrong clip associations, unreadable controls or absent promised video block the affected acceptance claim. Confusing chronology or excessive repetition requires a correction or an explicit unresolved limitation. Pure polish is tracked without erasing more serious gaps.

Code checks, source integrity, deployment, visible frames, listening, provider quality, physical-device use and owner enjoyment remain separate acceptance states. One controlled run cannot guarantee the grammar, truth or entertainment value of all later generated content. The overall football experience remains unaccepted until supported by actual viewer evidence.
