# Programme listings in the host's Editor

In the host's Room controls, open **Programme listing**, paste public listing text or a supported link, then choose **Find and review**. The host selects one fixture or programme at a time. Several entries can be separated by line breaks. Search results link to their sources and identify match squads, series casts or episode participants when available. For a selected dated fixture whose squad is missing, the open host tab checks up to three times around kick-off. The host can also refresh the squad manually. A host can select their own text during a source outage, switch to the next fixture or clear the selection.

The host's tab retains the choices in room-scoped session storage. The coordinator authenticates the host and forwards the public query alone. The selected names, title and other bounded metadata accompany signed transcript passages when the Editor runs. The query, credentials, source URLs, other candidate lists and scores stay outside the model's listing field. Search results and squads are background. They cannot establish who played, scored or spoke. The independent verifier works from the original quoted speech. Switching fixtures resets pending editorial work, earlier speech and the running order for the next passage.

The lookup uses public ESPN fixture records for supported football competitions, TVmaze for programmes, cast and numbered episodes, selected publisher metadata and Wikipedia title search. Coverage varies. A dated ESPN Nations League fixture and a PBS programme page returned names in live checks. The ITVX archive listing parser was tested with representative page metadata. The particular live ITVX page was unavailable from the test environment. A host can paste its listing text instead.

## Saved-footage comparison

The operator used frozen transcripts recognised from a private recording of Spain v England in the men's UEFA Nations League on 15 November 2026. The public match reference contained 46 squad names. A second source was used to check the fixture and identities. The five cases were an early corner, a save, the opening goal, a weak replay passage and an advert. No match outcome from web search was supplied to the Editor. [England match centre](https://www.englandfootball.com/england/mens-senior-team/fixtures-results/2026-27/nations-league/spain-v-england-uefa-nations-league-sunday-15-november-2026-match-centre) · [ESPN fixture](https://www.espn.com/soccer/match/_/gameId/401861175)

For each case the harness sent the same recognised words, system prompt, model settings and empty room history through Same End's Editor adapter twice. Only the selected listing varied. The operator made ten authorised prepaid DeepSeek Editor requests, plus the adapter's six evidence checks. All five draft-request pairs matched after removal of the listing. An independent reviewer read the final returned text against pre-existing source observations before the arm assignments were disclosed.

| Live DeepSeek outcome | Without listing | With listing |
| --- | --- | --- |
| Correct published repairs of the two difficult names | 0/2 | 0/2 |
| Clear, supported reports across the three match events | 1/3 | 0/3 |
| Early corner | Clear report | Evidence check declined the draft |
| Save | Garbled verbatim fallback | Same fallback |
| Opening goal | Lead implied | Lead implied |
| Replay and advert | Both withheld | Both withheld |

The recognisable targets were Ben White and Unai Simón. Both final save cards repeated the recogniser's Bellingham surname without clearly attributing the chance. DeepSeek's listing-assisted save draft was clearer, but the evidence check rejected it. The early-corner verifier also reached different decisions on similar drafts. One generation per condition and five passages from one game cannot establish a general effect.

In a separate local Qwen3 8B comparison, the listing-assisted model named Simón in its save draft but misstated the action and score state. That draft failed verification. An invented build-up involving three listed players did initially pass. A subsequent deterministic check withholds a returned post that introduces a listed full name or surname without an identifying name in its cited words. Exact local replay of all twenty captured draft responses and thirteen verifier responses preserved all ten DeepSeek outcomes and withheld that one Qwen3 post. The guard does not address every unsupported action or timing claim.

## Verification scope

The host controls, participant visibility, multiple choices, selection, clearing, room isolation and saved state were checked in a browser. A normal signed Editor request carried the selected names. Switching to a second fixture removed the previous roster and speech. The local authenticated host route retrieved the actual Spanish and English squads and displayed all 46 names at a 390-pixel viewport. This route check and the paired provider harness were separate tests.

Closeout on 18 November 2026 passed the TypeScript check, the application build, the offline documentation validator and all 2,426 tests in the full regression command, with zero skips. Four additional local Chromium checks covered listing selection and restoration, host and viewer permissions, the signed Editor request across a fixture switch, and squad refresh.

The trial evaluated returned text. It did not establish continuous listening quality, viewer enjoyment, editorial quality for other sports or a deployed result. Private transcripts, recordings, invites, raw model replies and assignments are excluded from this repository. The reproducible operator harness is [recorded-programme-listing-editor.mjs](../../apps/family-pilot/checks/recorded-programme-listing-editor.mjs); its command-line mode runs against a local GGUF model.

## Team-sheet hints during speech recognition

In the host room, select a football fixture with a public match squad and tick **Use team-sheet names in local speech recognition (experimental)**. The switch starts off. A host who selects another fixture can enable it for that fixture. The choice persists for the selected fixture in the same room and browser-tab session.

Only team and squad names enter the live Whisper decoder on the host's device. Each audio window carries its own copy. A change drops unfinished audio for that window and suppresses late results from the old selection. Other sharers and later independent clip transcription use their usual recognition settings. The Editor still receives the selected listing in either setting. The local scoreboard reader still uses Tesseract and can pass confirmed graphic text to the Editor.

On 18 November 2026 we decoded 98.06 seconds of the same saved Spain–England broadcast twice through the production browser worker, with identical samples, boundaries, English model and decoding settings. Each of the 12 treated windows used 148 prompt tokens from the public 46-player squad and the two team names. A larger unprompted local recogniser provided a second reading. Time-aligned broadcast subtitle cues in another saved copy corroborated names. Captions can lag or paraphrase. The advert audio differed between editions. No human listening assessment took place.

| Measure | Hints off | Hints on |
| --- | --- | --- |
| Three predefined ASR name targets | 1/3, Bellingham | 0/3, with a partial Simón |
| Secondary Rice and Anderson targets | 2/2 | 2/2 |
| Supplemental opening-goal target, Kane | 0/1 | 0/1 |
| Clear reports across three match events, independent blind reading | 2/3 | 1/3 |
| Replay and advert correctly withheld by DeepSeek | 2/2 | 2/2 |
| Events selected by OpenAI | Opening goal and corner save | Opening goal |

Ben White was missed both times. The hinted save transcript recovered the goalkeeper's surname amid garbled words and lost Bellingham. The Editor reported England taking the lead in both runs. The hinted Editor described Rice taking the corner but missed the save, and its early-corner quotation omitted the corner. Some detail in the otherwise clear reports remained unsupported. Ten DeepSeek Flash Editor calls and six evidence checks returned successfully with the same listing in both arms. Ten OpenAI Luna event-selection calls also succeeded using the excerpts alone. All calls used the normal provider adapters. No private media was sent. This local branch has not been deployed.

To repeat the local recognition comparison, build the pilot and use [the recorded audio runner](../../apps/family-pilot/checks/recorded-roster-asr-browser.mjs) with the model prepared, a private PCM fixture manifest and frozen rubric outside the checkout. Set `PILOT_BROWSER` and `PILOT_VERSION` to a local Chromium executable and its version. The runner accepts the absolute manifest path, its SHA-256, the absolute rubric path, its SHA-256, and a new private output path. [The host capture check](../../apps/family-pilot/checks/programme-speech-host-browser.mjs) exercises the switch on a synthetic track during ordinary host capture.
