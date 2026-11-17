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

## Two independently labelled football matches

The second match was held back from the implementer. An independent reader labelled a live scoring incident, its replay and a commercial before listening to recognised words or viewing any Editor output. On the Foxborough–Nipmuc recording the score moved from 0–1 to 0–2. The local windows were 1214–1246 and 1249–1278 seconds. The third window was 33–63 seconds of a separate commercial reel. The score changed after the scoring window. Neither its value nor the observer's description was supplied to the Editor.

The comparison enrolled six windows across the earlier and held-back recordings. Each arm used the same frozen recognised words, neutral programme title and its own earlier posts from that programme. A separate commercial started with an empty story. The baseline for the earlier match was reused after verifying the recognised-input digest. All other provider runs were limited to one attempt per window and arm. The full results count empty responses and gateway failures separately. Production-byte speech recognition ran offline on the Mac; actual video bytes stayed local. The public service received only generated material in its device-playback check.

The held-back baseline implied a goal and added that the move looked planned. The reviewer found that detail unsupported. Neither match met the baseline gate for an explicit, grounded goal in both headline and body at key-moment priority. The two replays yielded no fresh goal and both commercials were withheld.

| Reader measure | Baseline | Frozen candidate |
| --- | --- | --- |
| Clear, source-supported goal in headline and body at key-moment priority | 0/2 | 1/2 |
| Replay announced as an additional goal | 0/2 | 0/2 |
| Commercial withheld | 2/2 | 2/2 |
| Provider or policy failures among six requests | 1 | 0 |

On the studied match the verifier rejected the whole draft but independently recognised the goal. A real Mac Chromium viewer at phone width received the signed key-moment post “Opening goal for England” and its signed source over a private peer connection. The browser check replayed the actual provider response and did not call the provider again. The independent reviewers found the headline clear and the body repetitive. No runtime was released.

On the other match the recognised excited speech gave a garbled description of the changed tally. The first provider response returned an empty draft. The candidate did not nominate a signed scoring clause for the independent check and the viewer had no post for that goal. That miss counts against coverage. The replay and commercial stayed empty. A critic also found that the proposed fallback could assign an own goal to the wrong side. A later local revision tightened attribution and legacy verdict handling. It has no fresh independent live-match qualification.

### Repeating the score-reader measurement

Run `npm run build` in `apps/family-pilot`, then run `node checks/recorded-scoreboard-browser.mjs` with `PILOT_BROWSER`, `PILOT_VERSION`, `PILOT_SCORE_FIXTURE` and `PILOT_REPORT`. The executable, JSON fixture and new report use absolute paths. Keep the report in a private directory. The check needs local FFmpeg and the pinned Chrome executable. Its browser reads frames and the bundled OCR assets over loopback. The receipt contains observed scores, frame hashes and timing. It omits the pictures and raw OCR text.

A fixture contains a `samples` array. Each sample names a unique `id`, recording `file` and offset in `seconds`. Paths in the fixture can be relative to that file. To check the expected board, supply an `expected` object with `home`, `homeGoals`, `away` and `awayGoals`. Use `null` for a frame on which no score should be reported. Omitting the field records an observation without awarding accuracy credit. An entirely unlabelled run records an observations-only verdict and exits with status 2. Label samples before inspecting OCR. A wrong or missed labelled board gives a failing exit status.

The real sample positions were 1303, 1308, 1316 and 1323 seconds on the first match and 1219, 1230, 1242, 1254, 1265 and 1273 on the second. The later samples include the delayed board after the replay. The stock reader returned zero complete scores on ten frames. It could not corroborate the second goal. These are per-frame observations with two broadcasts; they do not measure sustained accuracy or the correctness of a live score transition.

The operator check also ran a previously verified scoreboard graphic encoded losslessly and a blank frame. It read the former correctly and withheld on the latter. The report separated those two labelled controls from the ten sampled real frames. A separately generated compressed board went unread, and a deliberately mislabelled lossless board was rejected. That challenge returned exit status 1. A run with no expected values returned status 2. All three final receipts confirmed browser cleanup and zero unexpected network requests.

The held provider comparison used local candidate `09112ca24954`. The later attribution hardening `cd6df324ea32` passed 2,285 local tests. Its provider and peer qualification has not been repeated. Both receipts belong to experimental code outside the production release.
