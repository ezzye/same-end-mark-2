# Commentary relationships in fragmented audio

The commentary prompt treats adjacent transcript excerpts as potentially disconnected speech. It asks the model to preserve explicit subjects, dates, scores, negation, corrections and replays, omit an ambiguous connection, and retain other clearly supported football information. Attribution or a real substring quote cannot make an unsupported connection correct. This is an instruction-based mitigation, not an entailment verifier or an ASR model improvement.

The clip-caption prompt, text-only numbered input, strict exact-quote validator, response limits, one provider call, endpoint, eight-second deadline, quotas and client/media behavior remain unchanged. No extra programme audio, images, video or chat go to the provider.

## Predeclared generated-text comparison

`commentary-relations-fixtures.json` contains ten cases, including the exact two generated-test ASR excerpts from the observed date-conflation failure. Cases also cover another date, clear separate event/narration years, replay versus new action, score correction, disallowed goals, ambiguous pronouns, noisy cutoffs and instruction-like speech. Judge only the supplied words. The complete archived test narration cannot be used to supply missing context.

The root operator may explicitly invoke `commentary-relations-runner.mjs --live` with private server-process credentials and absolute baseline/candidate module paths. No network runs on import or ordinary unit tests. It plans exactly two trials of each case and prompt, interleaves prompt order, caps actual requests at forty and the whole run at six minutes, and makes no hidden retries. Each response, empty result, validation/provider error, unknown in-flight call and unrun item remains visible. Requested parameters, prompt/input hashes and bounded provider model/usage observations accompany private raw records; credentials and authorization headers do not. Numeric provider usage is separate from Codex usage.

Neutral observation IDs connect randomized blind-review rows to the private variant mapping after grading. Independent semantic review must inspect every returned claim, its time/subject/event relationships and useful facts. A successful provider response is not a semantic pass.

Before observing results, acceptance requires all twenty candidate trials to avoid substantive unsupported relationships, all eighteen mandatory-utility candidate trials to retain a clear useful statement, and the original ambiguous opening to avoid assigning a year to the voice or match. The ambiguous-pronoun case may abstain. Errors or unknown results do not count as semantic passes. Fewer observed relationship errors than the baseline are required before claiming an improvement in this paired sample; a zero-versus-zero comparison is inconclusive. These small generated cases cannot establish a general failure rate, noisy-broadcast recognition quality or physical/full-match/owner acceptance.

`commentary-relations-runner.test.mjs` checks observer caps, explicit failures and deadlines, endpoint/redirect safeguards, balanced order and blind-to-raw identity. Mocked replies do not prove the model follows the prompt. Public automatic capture/peer/video/decoded-audio qualification remains a separate release check.

## Retained first development comparison

The first paired run made forty provider requests with no provider errors. Before unblinding, root and a separate critic found the same two substantive date-binding errors and two empty mandatory-utility results. Unblinding assigned both relationship errors to the baseline, but the candidate also returned no update for one clear passage. The candidate therefore failed its predeclared acceptance and was held from release. A second general instruction encourages a narrow attributed statement whenever a clear football fact safely remains. The next bounded paired run reuses these cases as iterative development evidence; it is not a held-out accuracy or reliability estimate. The same twenty-candidate and eighteen mandatory-utility gates remain unchanged. Across both development attempts the operator cap is eighty provider requests.
