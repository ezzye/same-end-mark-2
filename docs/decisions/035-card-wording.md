# ADR-035 wording follow-up: Step 2.1

Implemented on the integration branch. The owned Mac browser checks below passed; screen-reader, physical-device, and owner review remain open. Media remains peer-to-peer; copy reporting does not establish decoding, a rendered frame, sound, or playback.

| Before | After |
| --- | --- |
| Waiting for a copy | Copy availability unknown |
| Available from a participant / N peers report a copy | N person reports a copy / N people report a copy |
| Ready to play / Ready on this device | Copy on this device |
| Preparing audio… | Getting the sound… |
| Automatic transcript · Audio excerpts; speech may be incomplete or inaccurate, and offsets can restart between captures | Heard on the shared stream · automatic transcript; may mishear or be incomplete; offsets can restart between captures |
| Audio offsets on each excerpt | Audio excerpt timing in that excerpt's details; visible excerpt label remains the focus recovery target and reports host corrections |
| AI commentary · DeepSeek | AI commentary · Written from the transcript; it can be wrong. Provider and source quotes remain in details, with the warning that quotes do not verify the claim. |
| Heard in sampled clip audio, ranges, description and long caveat | AI from sampled audio: description · May be wrong; does not verify visible action. Details retain sampled ranges, whole-clip limitation and original caption. |
| Sharer's score update · Last received; may be out of date | Score update from the sharer · Last received; may be out of date |
| Role plus name, message and visible receipt | You, chosen name or Participant plus message; delivery details retain queued, accepted, unconfirmed and not-read-receipt distinctions. Names are disclosed as participant-chosen. |
| Time shown only by CSS and colour | Real Shared or Arrived label; help explains signed sharer time versus first shown on this device, neither the match clock. Grouped parts retain accessible time without a second visible timestamp. |

Audio descriptions are suppressed within a contiguous same-parent moment only for the same signed parent and identical signed caption data. Different or unavailable evidence and ungrouped items retain their own context; the audio controls and source details remain separate.

## Changed checks and limits

- `moment-roles.test.mjs`: time source, stable keyed labels, separate targets, grouping and differing caption context.
- `room-timeline.test.mjs`: receipt patching and details, correction/focus continuity, excerpt timing, source labels, media identity and provenance.
- `clip-app-lifecycle.test.mjs`: unknown versus reported availability and control state.
- `app-welcome-membership.test.mjs`: literal chosen names and delivery details.
- `local-transcription-browser.mjs`: commentary label, provider and source disclosure.
- `release-browser.mjs`: receipts are checked within delivery details.
- `clip-caption-browser.mjs`, `clip-moments-browser.mjs`, `football-story-browser.mjs`, `clip-stills-browser.mjs`, `automatic-stream-browser.mjs` and `caption-presentation-assertions.mjs`: updated sampled-audio label and retained caveats.

Focused component and actual-app tests and type/build checks do not establish native browser geometry, screen-reader behaviour, physical playback or listening, full-match stability, provider quality, or owner acceptance. The deterministic local AI fixture is not a real-provider quality assessment. Native gates must be run against the final source, including the narrow 375 px time spine. The archived-football assertion now shares the same sampled-audio presentation helper; its final public run is still required.

## Mac qualification checkpoint (6 November 2026)

- `look-wording2-card-look-geometry`: 8/8, including the 375 px time spine and score time on its own in-flow line. The earlier `look-wording1` overlap failure is retained.
- `look-wording2-viewer-layout`: 5/5.
- `look-wording2-caption-director`: 18/18 with strict sound activation, rendered video, decoded audio, sampled-audio caption/source disclosure, reader intent and director checks. The provider response is a deterministic local fixture, not DeepSeek quality evidence.
- `npm run check` and `npm test`: 103/103. Source-focused wording checks also passed.

The separate Editor reviewed the source wording and synthetic geometry screenshot. It has not yet reviewed a current football story recording or listened to audio. Passing counters do not establish enjoyment, grammatical accuracy of arbitrary generated text, or physical-device acceptance. Final-source qualification and deployment remain required.

## Transcript passage gap label (12 November 2026)

When adjacent excerpts within the same displayed passage have a positive time gap, the visible transcript label adds “may have gaps”. This signals uncertainty without asserting that words are missing; the existing details retain individual timing and gap durations. `newest-first-view.test.mjs` checks the label with contiguous and separated excerpts. This is source and fixture evidence only: actual generated content, reading, watching, listening, native layout and owner acceptance remain to be reviewed.
