# ADR-115 · Long reports: a signed format for the Editor's long form

26 November 2026. Extends ADR-114 at the owner's request: reports longer than 1,500 characters.

## What changes

**Version 5 of the signed post.** `semk2-commentary/5` is a `recap` of up to 4,000 characters (5,200 bytes), with the same fields as versions 2 and 3 and its own signing domain. Nothing else may use it: a version 5 post must be a `recap`, and unless the sharer has edited or removed it, it must be longer than a passage. A report that fits 1,500 characters is still sent as a version 3 passage, so nothing changes for it. With its two citations a version 5 post stays inside the 8 KiB a post may occupy and travels in the existing parts (at most four). When two full excerpts would not fit beside a long text, the desk keeps the place's citation and drops the second.

**Readers say they can read it.** A reader sends `commentary-hello/4` before the earlier hellos. A sharer sends version 5 whole only to peers that said so. Every other peer receives the signed version 2 opening that is already made for passages: the report's headline and first sentence, followed by a short note about the full report. The note lets the opening pass the earlier reader’s two-sentence readability check. A reader that first held the opening takes the whole report at the same revision once its hello is processed. Pages on the previous release ignore the new hello and the new version.

**Filling a place.** `commentary.fillReport` replaces a held place with the report under the report's own bounds, keeps the place's citation exactly, and may be used once per place. The Editor's ordinary revision path keeps its 1,500-character bound.

**How long a report is.** The gateway now takes up to 36 excerpts over 7 minutes (request body up to 48 KB) and gives the writer a `target`: 60% of the length of what was said, between 1,200 and 3,600 characters. A report is never asked to be longer than its material. The desk files one about every 4 minutes once 220 unreported words have been said. Output is capped at 1,400 tokens, inside the existing cost bound.

**Folded in the feed.** Live and saved reports over 1,700 characters are shown folded to about 20 rem with "Read the full report", and opens in place. The folded card is about as tall as the held place, so the feed stays scannable and barely moves when a report is written.

## Evidence

- `checks/async-reports.test.mjs`, 12 tests. The new one signs a 3,100-character report through two connected readers: the reader that offers hello/4 receives it whole in parts; the reader on the earlier formats receives the signed opening; the signature rejects cutting, relabelling and a change of version; a reader holding the opening takes the whole report at the same revision; the sharer can edit and remove it; a short report still goes as version 3.
- `checks/async-report-browser.mjs`, Chrome 153, sharer at 1280 px and reader at 390 px, with a 2,600-character scripted report: place 432 px, folded report 494 px, card moved 0 px, opened report 2,009 px and its text equal to what was sent.
- Real DeepSeek Flash, 36 excerpts a report, Will Trent and Divergent speech of 23 November, two runs: 8 reports of 1,594 to 2,815 characters in 6 to 8 paragraphs, 3.2 to 6.1 seconds each; 7 passed the desk's checks first time and one was sent back for copying speech. About 2,900 prompt and 570 completion tokens a report, roughly $0.0016.
- The Node files that touch the changed modules show no new failures against `aa534a12`.

## Not verified

- Two releases talking to each other in real browsers. The mixed case is covered by the unit test only.
- A real match, real phones, Safari, Firefox, the Mac qualification.
- Football: with about 600 words in 4 minutes of commentary the target comes out near 2,000 characters; not yet read.

## Limits

- The lasting page shows a saved report at full length; only the live card folds.
- 4,000 characters is what fits one post with its proof. Anything longer would be a second post or a different carrier.
- Reports are now about 4 minutes apart instead of 3, so there are fewer of them.
