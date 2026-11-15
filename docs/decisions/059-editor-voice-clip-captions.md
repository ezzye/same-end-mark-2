# ADR-059 — Evidence for the Editor’s clip captions

Status: accepted for Phase 4, 15 November 2026.

## Decision

When the sharer enables the Editor, its clip-caption request includes the source note, the selected profile, and the notebook’s programme and people. DeepSeek sees that background and up to two signed transcripts sampled from the clip. The browser sends an empty story, with no room conversation. The adapter omits notebook threads and settled items from the provider request. Requests for plain captions keep their existing prompt and payload.

The Editor selects a self-contained account of the action. It can keep a complete sampled utterance or make a limited order-preserving edit, such as “Well, Okoro plays a pass to Vance.” becoming “Okoro passes to Vance.” The gateway checks the proposed text against the utterance disclosed to viewers. Scoring and correction passages retain their existing, stricter evidence rules. Neither the source label nor the notebook supplies missing identities, recipients, spellings or scorelines.

A policy refusal produces no AI caption and does not trigger a retry. The viewer can still play the clip, read available sampled speech with its recognition label, and see the sharer’s note. A malformed or unavailable provider response follows the existing bounded failure handling.

## Why

The submitted patch rejected “Okoro scores for Halden” when the clip named neither. An independent review found it still accepted a reversal of passer and recipient when both names appeared in the original sentence. Word membership also allowed invented names at sentence starts and could borrow support from an uncited sample. Checking the complete cited utterance preserves the relationships and qualifications people can inspect.

This limits the Editor’s freedom to paraphrase. It can decline a truthful rewrite or an authentic name misspelt by recognition. A faithful caption can repeat a recognition error. It describes sampled speech and does not independently verify the picture or the match.

## Verification

- The regression suite exercises the original anonymous-goal case, reversed roles, attribution to an observer, an invented sentence-opening name, source spelling, uncertainty, and uncited evidence. Positive cases include an unchanged scoring passage and a compacted pass.
- The request tests check the plain path, the host-only context and the authenticated gateway with a signed clip sample.
- On the integration Mac, two local Chrome sessions transferred captured test video with sound. With a scripted valid answer the viewer received the signed caption. With a scripted policy refusal the viewer received a playable clip and labelled sampled speech. Both journeys exercised explicit playback. Neither test measures accuracy on a football broadcast.
- The provider check reports accepted captions, empty decisions, policy refusals and malformed responses separately. No accepted captions or a transport failure makes the check fail. The original submitter’s provider and Linux results describe the earlier patch.
