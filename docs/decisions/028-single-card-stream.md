# ADR-028: One card stream and visible first video

Status: source/native gate passed; exact merged/deployed qualification remains separate.

## Problem and owner evidence

On 4 November the owner reported no video clips and rejected the experience despite the earlier automated gates. The prior source normally waited five minutes before its first baseline clip. Separate viewing choices, explicit Start watching, optional source pictures and a detached video player made the requested experience easy to miss. The exact cause of the owner's session is unknown.

## Decision

The normal product has one host action (Start private stream) and one viewer action (Join and watch). Host capture is Share screen and sound. The first complete ten-second draft is automatically shared without requiring transcription or AI. This introductory baseline does not consume the independent speech-event cooldown. Later baseline and publication limits remain; sustained denser cadence is a separate feature.

All existing room updates appear as styled cards. Source-derived pictures have their own authenticated parent-bound timeline entries. Video playback uses one stable element mounted in the selected clip or replay card. New text updates do not replace that element. Sound starts muted, with an explicit in-card sound action. Browser permission rejection retains the ready clip and presents Play this clip. Pause intent is distinct from browser permission blocking and survives same-room recovery. An automatic preview must not resume a deliberately paused host.

Automatic clip and picture preferences are independent. Both default on and are disclosed before Join and watch; choosing neither prevents automatic media retrieval without hiding the cards. Manual Play and picture retrieval remain available. Optional local transcription, external transcript-only DeepSeek and temporary browser storage retain separate explicit opt-in. The default source picture preference applies to automatic moments, manual recording and regular rounds.

The stream follows a new ready clip only while following, without taking focus from typing or moving a reader away from an older card. Jump to playing clip is explicit. Expiry/unavailability clears playback and releases its object URL. Capture originals and clones stop on stop/leave. Older continuous-cast profiles remain compatibility paths, hidden from the ordinary welcome.

## Constraints

Programme media remains peer-to-peer with no HTTP/CDN/cloud origin or fallback. Existing clip, room, memory, storage, expiry, peer-count, rate and automatic retrieval limits remain. One default stream does not promise reliable event understanding, dense full-match coverage, hundred-viewer scale, every network, physical-device compatibility or an enjoyable match experience. Audio in this correction is the selected source audio carried by a video clip; it adds no new standalone audio generation.

## Qualification

The previous owner's rejection is retained. Local generated-media checks and exact deployed checks must be recorded independently; neither substitutes for the owner's next family trial. Test evidence must distinguish verified data, rendered frames, decoded audio, speaker audibility, physical devices and separate networks.

### Source/native correction gate, 4 November 2026

The final candidate passed type checking, build, 806 component checks and the strict-permission eight-check first-card native scenario. The latter recorded the first viewer clip at 10,085 ms, advancing host preview, two distinct video clips and an earlier replay inside their cards, trusted sound action, decoded synthetic tone, paused-sound intent, reader preservation and normal owned-browser/capture cleanup. All 117 recorded inputs matched before/after and independent critic rehash. The real browser allowed the later unmuted clip; rejection/retry is covered separately by component fault tests, not claimed as an observed native rejection.

The 74 coordinator/core checks passed. A thirteen-check storage scenario and nine-check generated football story passed before the final fresh-host initialization correction. Exact final deployed checks must rerun those scenarios; these earlier receipts are retained with their actual scope. Storage checked fresh consent, peer serving after source closure, corruption, denial, deletion and expiry. The story checked clip-bound transcription evidence, caption/commentary cards, supplied score/editorial/chat and earlier replay. Its score-report hint did not establish goal understanding. The generated local provider returned four text responses; this is distinct from actual DeepSeek confirmation.

Retained unsuccessful checks include old fake-DOM compatibility failures and the first native fixture's ambiguous details selector. The critic found and the correction fixed default pictures ignored by manual/rounds, paused playback overridden by capture start, and initial host preview suppressed after ordinary teardown. No owner acceptance or full-match result is inferred from these passes.
