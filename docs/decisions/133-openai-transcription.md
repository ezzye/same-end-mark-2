# ADR-133: Programme sound may go to OpenAI for transcription, with the device's recogniser as the fallback

6 December 2026. Status: owner decision recorded. Not designed in detail, not built.

## The decision, in the owner's words

"I think the rule for SE mk2 can be released for openai whisper as it is only audio. So allow the use of openAI whisper with a fallback to browser only transcription when openai credits runs out or not available for some reason."

"I think my friends and relatives will more appreciate SE mk2 getting it right rather than being sometimes wrong but keeping audio on the edge only."

## Why

ADR-132 measured it: the save and near-miss rules found 4 of 17 listed actions on the words of the app's on-device recogniser and 15 of 17 on the words of a large Whisper run offline. The goal reading in ADR-131 depends on the words in the same way.

## What it changes

Until now programme sound left the host's device only over peer connections (AGENTS.md), and the hosting settings say "With shared sound, your device transcribes English." With this decision the host's device may send short pieces of programme sound to OpenAI through the coordinator, and receive text back. Video and stills are not covered. Viewers still receive sound only from peers.

## To settle before building

- Which model. OpenAI lists `whisper-1` and the `gpt-4o` transcription models for retirement on 26 February 2027; the choice should be one that outlives that date.
- Cost. Published file-transcription rates are about $0.003 to $0.006 a minute, so about $0.36 to $0.72 for a two-hour match. The room-day budget for paid image reading is 15p. Transcription needs its own allowance or the credit grant.
- What the host is told and agrees to: the hosting settings text, a tick box, and the privacy statements on the site.

## To build

- A coordinator endpoint beside `/api/commentary`, with the same origin, host and room checks, a size limit on each piece of sound, the credit grant and a per-room allowance.
- In the app, sound sent in pieces with the on-device recogniser taking over when the endpoint refuses, fails or is slow, and going back when it recovers. Lines marked with which recogniser produced them.
- Checks for each refusal and for the hand-over in both directions; the AWS template; the Mac qualification; a live run.

Nothing in this record is implemented. The site's present statement stays true until it is.
