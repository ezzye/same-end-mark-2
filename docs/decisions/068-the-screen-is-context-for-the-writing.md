# ADR-068: The screen is context for the writing

Date: 2026-11-16
Status: Accepted direction; implementation revised for privacy and score attribution, not released.

The host can enable local screen recognition alongside the Editor. The recogniser reads the top band of the shared picture. Only a confirmed, fresh structured scoreboard (two team codes and ordered scores, optionally a clock), or a confirmed standalone round number, is sent as Editor context; raw recognised words and surrounding overlays are not sent. Both structured readings require two matching consecutive samples and expire after 20 seconds. A failed or absent frame clears the reading. The source note and transcript have their separate disclosed paths. A round is recognition context, not evidence that an event is happening now. More general captions and names are not passed to the model.

The model is forbidden from writing a football score. The app can append a grammatical, signed sentence using the ordered scoreboard reading from a confirmed sample near the cited event, with its match clock and sample time when available. The sentence reports what the board showed at that time, so an older highlight keeps its historical score. It is omitted for quotations and corrections, uncertain score transitions, unmatched event times or when it would exceed the passage limit. Existing signed score-line formats remain readable. A sample can still be a replay, even when recognition and timing agree.

The gateway's factual check asks that claims follow from the excerpts, allowing speech-recognition repairs without invented details. This is a model-based check, not proof; live-provider and real-capture evaluation remain necessary.

## 17 November 2026 — scores and rounds near either edge

Use one frame of the shared tab per sample. Read the upper and lower 28% on the sharer’s laptop, serially, with one worker and a bounded canvas. A lower score needs a clock from the same graphic. A round needs a standalone label. Two consecutive matching readings in the same band are required. Text alongside a score, incompatible clocks or boards, and mixed score/round graphics make the reading unusable. A missed frame clears the current context.

The host can add the observed score or round to a draft. The room receives the draft when the host posts it. An Editor request can still carry only the existing bounded fields. Even a perfect reading can describe a replay or ticker. The signed score sentence reports the time shown on screen and retains support for earlier posts.

See the [generated-frame and native-tab trials](../verification/lower-score-and-round-20261117.md) for measured coverage and misses.
