# Card-stream and domain release evidence — 6 November 2026

This ledger separates source checks, application deployment, staged static hosting, public checks and user acceptance. It records the scoped results supplied for this release and keeps earlier failures visible. It contains no invitations, credentials, private host paths or raw diagnostics.

## Card-stream design release

- PR 93 merged as `2eac4fa`; its application bundle hash prefix is `74445ae`.
- The final source revision `b240ad3` passed 1,347/1,347 component checks, 151 standard checks, type checking, build and documentation checks.
- Twelve scoped browser gates passed: the eleven owner-requested gates plus the geometry gate. The strict caption case set passed 18 cases; the new-below readability set passed 6.
- The downloaded deployment archive had 22 payload entries. The 20 served assets, including all five pinned fonts, matched the expected source. Archive payload count and served-asset count describe different scopes.
- The application was deployed at 12:32 UTC; subsequent public A/V checks at Lambda passed.
The eleven owner-requested gates were `viewer-layout`, `card-stream`, `dense-card-stream`, `automatic-stream`, `clip-leanback`, `clip-replay`, `media-anchoring`, `local-transcription`, `match-context`, `football-story` and `app`, each using its `*-browser.mjs` check. The separate geometry gate was `card-look-geometry-browser.mjs`. ADR-035 retains its shorter examples list.

- Programme media remains peer-to-peer. These checks do not demonstrate broad reliability, separate-network delivery, physical-device support or uninterrupted full-match playback.

The initial final-component run passed 1,334/1,347 and retained 13 failures. Twelve were due to older test fixtures lacking the native button dataset/style API; one anchoring assertion expected the old callback syntax. The fixtures/assertion were corrected without production changes, and the final component suite passed. The first `look-latest1-geometry` run timed out at its outer limit; its normal exit/cleanup remained unknown. A later native census found its recorded process identities absent. A competing observer loop was the working hypothesis, not a proven cause; the bounded observer fix and fresh geometry run passed. The first `look-final1-card-stream` run also failed before its second capture at an unlabelled comparison in `later-unmuted-video`; the evidence and subsequent test-source precondition change are retained in ADR-035. None of these earlier failures is represented as a pass.

## Domain and delivery update

- PR 94 merged as `84555d8`, application bundle hash prefix `573f7d4`, and was deployed at 13:29 UTC.
- The stated domain-update checks passed: 1,358 component checks, 18 automatic-delivery checks and the native application gate.
- A broad pre-cutover capture failed after 22 seconds. Its cause is unknown and remains an unresolved failed result.
- PR 95 (`ad6bb77`) changed the test timeout/diagnostic handling. A fresh static-host test passed 11/11 cases covering CSP, CORS, framing, creation, join, chat, rejoin, visible 30-second video, decoded audio, image and cleanup.
- That test used staged static fulfillment. It does not prove public DNS, TLS or HTTPS for the custom domain.

Direct Pages creation for the private Mark 2 repository returned HTTP 422 because the current plan does not support that setup. The reviewed 23-file/20-served-asset artifact is published from the existing public `ezzye/same-end` repository's dedicated `mark2-live` branch using legacy Pages, commit `628e9945`. Its Pages build and deployment succeeded. The custom-domain name and DNS configuration are retained. A temporary `www` detachment was restored. Subsequent actual public checks passed all 20 assets (size, hashes and MIME), certificate validation, apex-to-www and HTTP-to-HTTPS redirects, and the public generated A/V smoke. The old publisher is paused; Mark 1 source and backend were not deleted. The first public asset attempt stopped after 19 entries because its MIME table omitted the text notice; its bytes already matched, the table was corrected, and a fresh full 20-asset run passed.

## Still open

- Overall football-story quality, beyond the passing public worker/model and card-stream checks. Browser navigation preserved a harmless fragment through the apex redirect and completed startup.
- The automatic transcript garbled the scorer/name and score in the actual reviewed test. Generic clip headings and repeated media blocks also limit scanning. The Editor input supports sampled frames and text, not listening or continuous-motion review.
- Physical devices, separate networks, speaker/listening quality, screen readers, full-match continuity and owner acceptance.

The source Editor review and synthetic screenshot are not actual-story playback review. No provider-quality, audience response, overall reliability or owner-enjoyment result is claimed. See [ADR-036](decisions/036-static-domain.md) for the host boundary and [the Editor protocol](verification/card-stream-editor.md) for review scope.

The offline family/private-start guide checks passed seven cases: actual apex fragment/startup, responsive offline opening, save/reopen, exact family payload, private access retained, and download fallback. Native sharing was mocked; no message or file was sent. The first guide check was started from the wrong working directory and refused browser launch because its private test directory was not secure; the corrected app-directory run passed.


## Actual public card stream and Editor

The first optional Editor export failed while fetching the browser's selected Blob, after signed clip delivery and moving video/decoded sound had passed. It made zero text-AI requests, discarded incomplete media evidence and cleaned up. Fetch failure is established; CSP causality is not. PR 96 (`51aea3d`) added an Editor-viewer-only registry of actual Blobs, bounded to 16 entries and 16 MiB total, with revocation/page-exit cleanup. Its two checks include aggregate overflow and reclaimed capacity. Production CSP and app logic were unchanged.

The fresh actual `www.sameend.com` run passed all 14 checks: source parity, joining, capture, supplied chat/score/editorial, signed peer video, moving picture/decoded audio, signed pictures, separate AAC-only audio, local English ASR, gateway commentary and clip caption, replay without another score update, source labels, screenshots, privacy and cleanup. It made two successful text-gateway requests under a four-POST ceiling. The independently matched deployed handler uses the existing DeepSeek endpoint and `deepseek-flash`; no provider billing-console receipt is claimed. The 120-call prompt study remains closed.

Private Editor evidence includes a silent viewport recording, selected H.264/AAC video, independently hash-matched AAC-only audio and redacted card DOM events. The video export is bound by selected player/card/URL and signed length, not an independently established whole-video hash. The files are separate, not a synchronised recording. Sampled frames were inspected for privacy before Editor review. DOM presence is not proof that an item was in the viewport. The fixture repeats one archived 2022 Ecuador penalty with generated test narration; it does not represent a new live match.

The independent Editor found the selected caption visibly labelled as fallible AI from sampled audio and both responses cautious within their supplied ASR. It also found a material speech-quality problem: the scorer/name and score were garbled in actual transcript text. Generic headings and repeated picture/sound blocks burden scanning. A wording example also awkwardly contrasts the goal with the voice being generated. These findings are retained; the experience is not editorially or owner accepted. Audio input was unsupported, so no listening result or continuous-motion review is claimed.

Source inspection confirmed another real defect: the replay caption could be AI text while its disclosure was hidden inside closed details. PR 97 merged as `e2e5e0d` and keeps the AI/audio-derived/uncertainty/nonvisual caveat immediately after the replay caption. Original caption and times stay in details, controls and keyed media ownership remain. Source `93be969`, bundle `7a39a78`, passed 1,360 component checks, 160 standard checks, type/build/docs, eight native replay cases and thirteen layout cases. Independent design/source review found no scoped blocker. The existing service was updated at 14:16 UTC with all 22 downloaded payloads/20 served assets matching, credentials and origins preserved. Static commit `145fff3b` retains the previous fingerprinted app during cache transition. The final public parity check passed all 20 current HTTPS assets and redirects; the previous app script still served its exact prior bytes during cache transition. The final public A/V smoke also passed. The fresh final public card-stream run passed all 14 checks with two successful text requests under the four-POST ceiling. It verified the selected card’s own signed AI caption, exact replay text and visible disclosure with details closed, then captured the full replay card. A fresh independent Editor inspected the full public replay screenshot and actual gateway text: disclosure is legible with details closed, includes AI/sample-audio/uncertainty/nonvisual limits, and the caption matches the response without claiming a second goal. This scoped replay finding is closed; ASR, scanning, wording, engagement and experience findings remain open. Audio and continuous motion were not reviewed.
