# ADR-064 — Live reporting from the shared commentary

The host can use the Editor to turn signed speech-recognition excerpts into short live reports. A separate opt-in lets the host add the score and match clock read on the same screen. Both features work within the existing signed post format.

## Editorial decisions

Posts aim for two to four complete sentences when the excerpts support that much detail. A short, accurate report is preferable when little has happened. Recognition errors can be omitted and grammar repaired. The source note and notebook guide spelling. They do not establish which team made a pass, where a ball was played, or which goalkeeper made a save. Ordinary negation allows normal reporting. An explicit correction preserves the speaker’s account under the existing correction-evidence rules.

For rewritten posts the gateway asks DeepSeek to compare both headline and prose with the cited quotations and their full signed passages, in source order. The extra request shares the existing eight-second deadline. A whole clean source passage can be quoted directly. An unsupported football headline can use a neutral title. An unsupported action or location can use a complete, clean, fresh cited excerpt or result in no post. Two short, adjacent and related fresh passages can form a signed update in their original order. Otherwise the source remains readable. A model-written football heading must be grounded in the source or it gets a neutral heading. The local sub-editor may request one revision. Exact quotes, authorship, revision and AI labelling allow a reader to inspect what the speakers said. Recognition and paraphrase can still be wrong.

## What a viewer sees

A group of transcript lines folds only when all of its current signed excerpts are cited by a standing Editor post. A reader can open the source words. Uncited passages stay visible. Clip cards can show the headline and prose of a reporting post whose evidence places it within that clip. A verified association is required. An unrelated post must not describe the clip. The ordinary caption remains available when there is no match, including captures without verified clip timing.

By owner decision on 16 November, the host starts with local English transcription, DeepSeek commentary and scoreboard reading enabled. The host can turn off each option before sharing or in the room. Scoreboard reading starts when the host supplies a live capture and permits the score to appear in room posts. Recognition runs on the sharer’s machine. Two matching readings confirm a candidate score. A small, capture-scoped history permits delayed reporting. An ambiguous change, an unreadable frame or missing timing can leave a report without a score. The viewer sees the score and optional match clock above the copy, labelled as an automatic reading that may be wrong or from a replay. The model neither supplies that line nor receives scoreboard images. Older clients can read the text in the signed post. Corrections and verbatim quotations retain their exact wording and do not carry a score suffix. The score is omitted if it would exceed the existing character or byte limit.

## Evidence and limits

The submitted trial reported five accepted passages alongside a misattributed save and an invented byline. The local real-provider review used newly authored passages with a known source. It found an invented throw-in position, an unsupported shot and an error when a proposed correction cited two excerpts. These cases informed the release checks. Acceptance requires reviewing the actual copy, including headlines, and a room test that carries a signed post and a captured scoreboard through to a viewer. A small fixture set cannot determine accuracy across broadcasters or a whole match.

The relevant checks cover the Editor desk, actor and action grounding, live-text sub-editing, screen readings, newest-first source and clip presentation, and newcomer delivery. Use the local generated fixtures for repeat trials. Keep credentials, private room links, raw captures and diagnostic archives outside the repository.

In the final source-first provider sample, eleven of twelve fictional passages produced signed-format candidates and one declined. Held-out football copy preserved a referee waving play on and a player already warming up. The simple football set produced three supported rewrites. Other test runs included unsupported statements which the independent reader recorded; this sample is not an error-rate estimate.
