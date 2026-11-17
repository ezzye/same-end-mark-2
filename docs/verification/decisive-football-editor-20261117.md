# How the Editor covered a goal, a replay and an advert

## Frozen source and acceptance

An independent reviewer inspected decoded pictures from three previously untested windows in a private Spain–England recording. The live penalty, replay of the same incident and commercial were labelled before sending any recognised words to the Editor. The live scoreboard changed from 0–0 to 0–1. For this test the Editor received only the commentary transcript and a neutral match title. The reader could reasonably learn that England scored from the words. The name of the scorer, the penalty and the numerical score were unavailable to the Editor in this input.

The clean recording's third 30-minute section supplied intervals 1300–1333, 1344–1356 and 1630–1650 seconds. Add 3,600 seconds to obtain the full-recording positions. The operator decoded mono 16 kHz audio and used the application's pinned English speech model, WebAssembly worker, silence check and speech boundaries. The worker ran locally under Node. The completed windows covered 30, 10 and 20 seconds respectively. Unfinished audio at the end of each excerpt was excluded. Production microphone scheduling, capture and OCR were outside this check. Private files stay outside Git.

For the live goal, look for an understandable outcome in both headline and copy, a fresh exact source, and key-moment priority. A replay cannot earn a second live goal. The commercial should yield a deliberate empty result. An empty result and a failed request have different meanings. Review entity attribution and unsupported additions on every post independently of the event count.

## Repeating the score

Use `node checks/score-editor-events.mjs fixture.json observations.json review.json` in the family-pilot app. It runs offline. The fixture and observations must identify the same private input by its SHA-256 digest. Choose IDs and source labels before inspecting generated text. Keep source offsets, context, source revisions and model configuration with the private evidence. Split runs when the source or supplied room history changes.

- The fixture contains `inputDigest` and `cases`. Each case has an `id` and an `expected` value of `new-goal`, `replay`, `ruled-out`, `discussion` or `advert`.
- Observations contain `inputDigest` and one entry per case in `observations`. Each entry has the same `id`, a `status` of `returned`, `empty` or `failed`, and an ordered `posts` array. Preserve exact headline, text, kind and significance. Keep every failed or empty case. Identify whether the words were returned by the gateway or actually read on a receiving device.
- Each independent reader judgement contains `id` from the exported `reviewKey(caseId, post, zeroBasedIndex)` and boolean values for `newGoal`, `supported`, `headlineClear` and `bodyClear`. Judge the meaning of the actual words in chronological context. A quote or a key-moment badge alone cannot establish a goal. Revising the displayed words invalidates the old judgement.

The score reports counts, including event coverage, appropriately prioritised goals, duplicate assertions, unsupported posts, withheld adverts and failed attempts. Keep the denominators. Three intervals from one match cannot establish a general precision rate, a boxing result, match-long cadence or owner acceptance.

## Observed results and release decision

The production Editor returned a routine lead update for the goal, a general comment over the replay and an empty advert result. A second public room could not start because the daily creation count was exhausted. That attempt did not reach the Editor. The matched local runs reused the real provider router and the same three frozen transcript windows in order. Each run supplied its own earlier accepted posts as context.

| Reader measure or outcome | Current code, local router | Proposed change, local router |
| --- | --- | --- |
| Goal explicit in headline and passage | 0 of 1 | 0 of 1 |
| Goal explicit and ranked as a key moment | 0 of 1 | 0 of 1 |
| Replay presented as a second goal | No post, policy refusal | No new goal, vague routine post |
| Advert withheld by an empty result | 1 of 1 | 1 of 1 |

The baseline described England taking the lead. The source reviewer judged a figurative paraphrase unsupported. The final candidate fell back to the recogniser's exact sentence about England striking first. In a narrow Chromium viewer its signed post arrived over the peer connection with the headline “From the commentary”. A football fan could infer the goal, but the card gave a reader no clear outcome or indication of its importance. The reviewer recommended holding the change. One prompt-only attempt also missed the priority, and an intermediate candidate produced no goal post. No provider rerolls were used to turn the final failure into a pass.

The scoring tool and its tests are suitable for regression work. The proposed runtime change stays outside the release. The next editorial change should verify the outcome independently of any rejected embellishment, then be scored on another incident, including disallowed goals, before release. The recording, recognised words, provider replies and screenshots remain in private workspace evidence.
