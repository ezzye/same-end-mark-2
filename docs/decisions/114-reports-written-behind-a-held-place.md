# ADR-114 · Reports are written behind a held place, and the room asks its viewers

26 November 2026. Builds on ADR-113; amends ADR-057 and ADR-058 for one new kind of writing. The owner likes the amount of video and pictures now in a room and wants more and longer text: reports and articles made from the transcript, between the videos, pictures and sound. Longer writing takes longer than a clip or a photo to produce, so it cannot simply be posted when it is ready: it would land after media that happened later. He asked for a placeholder at the right point in the timeline, replaced when the text arrives. He also asked for the room to put questions to its viewers in chat, so their answers can help with context.

## What changes

**A report desk beside the live desk.** `src/report-desk.ts` runs on the sharer's laptop next to the live desk and never waits for it. When the programme has said at least 160 words that no report has covered, and it is 90 seconds since speech began or 3 minutes since the last report, the desk:

1. takes the unreported excerpts: at most 24, spanning at most 5 minutes;
2. **holds a place**: signs and sends an ordinary version 2 Editor post of kind `recap` with the fixed headline "Report coming" and text "More to follow.", citing the latest excerpt;
3. asks the gateway for the report on its own request line (`purpose: 'report'`), so short posts, captions and clip selection are not queued behind it;
4. **fills the place**: replaces that post with the report through the existing Editor revision (`commentary.revise`), which keeps the post's id, its position and its first citation.

A report gets two attempts of 22 seconds. The second carries notes on what was wrong with the first (too short, copied speech, unfinished sentences). If neither produces a report, or the minutes held nothing worth one, the place is withdrawn. Pacing is `REPORT_PACING` in that file.

**The place needs no new signed format.** A held place is a valid post under the released rules, and the report is a valid Editor update (version 3 passage, up to 1,500 characters). Readers on the previous release treat "More to follow." as thin copy and do not show it, then show the report when it arrives. Current readers show the place as a card with a dashed edge and shimmering lines, tall enough that the page moves little when the words arrive, and replace its contents in place. `report-contract.mjs` recognises a place by its signed fields; `src/report-place.ts` decides what a reader shows.

**A place that will never be filled is not shown.** A withdrawn, never-written place is hidden instead of reading "Commentary removed". A reader also stops showing a place 3 minutes after first seeing it, in case the sharer left mid-report. When the desk starts it withdraws any place left by an earlier session.

**The lasting page records the place at once.** A room's page orders posts by when each was first written to it. The held place is therefore written to the page when it is held, so the report keeps that position; it is removed if the place is given up. Readers of a lasting page are shown a live place even before the page lists it. The held position is retained for ordering while a saved-only reader hides the unfinished card.

**The report writer is separate from the live desk's adapter.** `report-writer.mjs` has its own prompt and none of the live desk's claim checks. It is one DeepSeek Flash call through the existing provider router, inside the existing cost bound (two messages, at most 1,100 output tokens). It asks for three or four paragraphs, 900 to 1,300 characters, in the house voice and the writer's own words, and fits the result to the signed limit by whole paragraphs and sentences. The gateway (`infra/commentary-handler.mjs`) accepts `purpose: 'report'` with up to 24 signed excerpts over 5 minutes and a context of its own (`validateReportContext`): the programme title, names from the listing, the headlines and openings of the room's latest posts, viewers' answers, questions already asked, and sub-editing notes.

**Citations anchor a report; they do not prove each sentence.** ADR-113 found that post length is capped by evidence: two quotations of 120 characters cannot support 1,200 characters under the live desk's checks. A report still carries one or two exact quotations from the signed excerpts it leans on most, chosen by the gateway from the writer's references, so every reader can verify it rests on the sharer's signed speech. Whether each sentence follows is not checked. This is the owner's stated standard of 16 November: the text can be wrong as subtitles can be wrong, and a slip in three paragraphs leaves the gist. The live desk's stricter checks are unchanged.

**A lighter readability rule for the long form.** `readableNarrative` was written to catch broken recognition and refuses ordinary English such as a sentence opening with "Where" or ending on a preposition; half the first real reports tripped it. `readableReport` in `src/public-narrative.ts` applies to `recap` posts only: paragraphs of two or more finished sentences, no recognition markers, no stuck words.

**The room asks, viewers answer.** The writer may return one question a viewer could answer from the screen. The desk posts at most one every five minutes under the name “Room”. A viewer can reply normally or choose **Send to room and DeepSeek** after seeing a disclosure in the reply form. The host only collects explicitly opted-in signed replies to its own questions. Ordinary chat and replies stay between participants. The consent marker is signed as part of the member post and omitted from its legacy chat copy. The report writer receives up to six answers of 160 characters as name hints, without member names, identifiers or signatures. The client rejects links, likely contact details and obvious instructions.

**A switch.** The coordinator advertises `commentary.reports: 1`. A page that does not see it writes no reports, so the site and the gateway can be released in either order.

## Evidence

- `checks/async-reports.test.mjs` (11 tests): contract bounds; a place and its report through real signing, a reader who held the place and one who arrives later; the gateway and router; the desk under a hand-turned clock (hold before request, fill, retry with notes, give up, orphan cleared, nothing after leaving); questions and answers.
- `checks/async-report-browser.mjs`, Chrome 153 in the cloud container, a sharer at 1280 px and a reader at 390 px with a scripted gateway held open: the place appears on both before the report is requested; a programme photo published meanwhile lands after it; the report fills the same card with no change in order and 0 px movement of the card (416 px place, 492 px report on the phone); the room's question appears in the reader's chat, the reader's typed answer reaches the next report request; a report that fails twice leaves no card and no "removed" notice.
- Real provider, DeepSeek Flash, recognised speech from the Will Trent and Divergent rooms of 23 November, 24 excerpts a report (`.local/improvements/async-reports-on-aa534a12/provider-run/` on the owner's Mac): 18 reports in three runs. 17 returned a report of 802 to 1,488 characters (median about 1,330) in 3 or 4 paragraphs, all passing the desk's checks first time under the final rules; one reply was not valid JSON, which the desk's second attempt covers. 2.2 to 4.4 seconds each; about 2,250 prompt and 330 completion tokens, roughly $0.001 a report, so about 2 cents an hour of room at one report every three minutes.

## Not verified

- A real match or film in a live room with a real capture, on real phones. The provider run used saved drama speech; football reports have not been read.
- An independent editorial reading of the reports. The author read them: they are fluent and hang together, and they also state inferences as fact in places (who is whose mother, which scene is where).
- The Mac qualification, Safari and Firefox.
- How much the page moves when a report is longer than its held place on small phones (76 px in the check).

## Limits and next steps

- A report was at most 1,500 characters here. [ADR-115](115-long-reports.md) adds the longer signed format.
- If the sharer's page dies in the seconds between holding a place and filling it, the lasting page keeps a "Report coming" post until the owner starts the writing again or prunes it.
- Clip and photo captions are unchanged. The same hold-then-fill pattern would give each media card a fuller paragraph.
- Viewers' answers reach the report writer only. Feeding them to the live desk's names needs its context format extended.
- Questions are asked whenever the writer offers one. Whether they are welcome in a family room is for the owner to judge in use.
