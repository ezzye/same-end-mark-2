# Corrections in the supporter feed

A previous live-provider caption introduced a shot when the supplied text only described a goal call followed by a correction to a save. An exact citation did not support that additional action. The new adapter checks recognised corrections in both commentary and sampled clip captions. A model selection can use a complete qualifying sentence from the fresh cited excerpt. The guard declines unsupported reversals, truncated alternatives and apparent subsequent qualifications. Its English-language cues are conservative. This is not general entailment checking or an improvement in recognition accuracy.

A separate correction heading can supply the neutral “Transcript correction” label when the model selects a complete contrast from the nearby fresh statement in the same source. Both excerpts accompany the signed commentary. The heading is a deterministic addition. Ordinary well-supported action summaries can continue to use DeepSeek paraphrases. Ambiguous, unsupported or unfinished input may produce no update.

On the receiver, a complete single-excerpt correction with explicit alternatives can appear as an automatic transcript. Incomplete, flagged and structurally uncertain fragments retain their existing treatment. A viewer who has both a visible transcript and a current verbatim AI copy sees the source once. An independently useful AI explanation remains a separate post. The duplicate suppression preserves the sharer's editing controls, active interactions, existing discussions and nonidentical signed revisions.

## Measured before and after

- The actual baseline commentary run handled the simple save correction. The baseline clip call failed quote matching. In the pass case its answer carried forward an actor from a garbled clause. For an unfinished correction it returned the earlier goal call with a vague goalkeeper reference. These are separate observations from the older recorded invented shot.
- Four actual candidate DeepSeek calls used only fictional source text. Both save requests returned “Correction: it was a save, not a goal.” The split-heading case selected “It was a pass, not a shot.” The ordinary cross and catch produced a paraphrase. The independent Editor found the isolated pass sentence lacked its correction context. A formatting replay of that same model selection with signed-source identity and offsets added the heading and retained both references. It did not require another provider call.
- An unmodified receiving Chrome tab at 390 pixels received the signed source in a local WebRTC room. The initial app hid an intelligible free-kick correction in the fragments disclosure. A later test showed the whole visible save transcript twice, once as AI. On the release candidate, the peer received both signed messages and showed one transcript card. The split-heading replay produced a readable AI card with the pass-versus-shot correction and both source offsets in ascending order. The host used a local fixture hook for signed publication. This did not exercise ASR or live provider dispatch from a captured tab.
- The Editor read the real provider outputs and rendered receiver cards. The examples were fictional text. No one assessed video, intelligibility, speaker output or a broadcast in this run. These checks contribute to SF-01 and SF-06. Longer real-content editing, other correction forms, mobile use and owner acceptance remain open.

## Published release and receiver checks

PR #270 merged as `b0c7bd0` and the Pages release is `6f72387`. On 15 November 2026 the public manifest and all 29 asset hashes matched the staged release, including `/app-875398a4ef436687.js`. Both AWS functions returned the reviewed archive digest. The release passed all 3,991 registered tests.

An authenticated request to the public commentary service presented a signed earlier goal call followed by the unfinished “Correction: the goalkeeper”. It returned HTTP 200 with empty text and no citations. This was the tenth and final provider dispatch across the baseline and candidate trials.

A separate unlisted room used normal Mac tab capture of generated speech with local English transcription enabled and AI dispatch disabled. The desktop receiver displayed “The referee gave a free kick, not a penalty, the players are waiting for the free kick.” The independent Editor confirmed the decision and its negation survived. Recognition dropped the spoken opening “Correction.” and joined the final two sentences with a comma. This example leaves recognition accuracy on noisy real broadcasts open.

Three fresh mobile browser journeys used a private invitation to a Mac sharing generated moving football and synthetic speech. Viewers selected a peer-delivered video and its separate audio post. The independent reviewer inspected the received frames, controls, and available decoder counters.

| Receiver | Video | Separate audio |
| --- | --- | --- |
| iPhone 13 simulator, Safari, iOS 26.5 | Get and Play. The native clock advanced from 0:01 to 0:06 of 0:30 and the pitch changed. | 0:02 to 0:06 of 0:29. |
| iPhone 18 Pro simulator, Safari, iOS 27.0 | Get and Play. The native clock advanced from 0:01 to 0:06 of 0:30 and the pitch changed. | 0:01 to 0:06 of 0:29. |
| Android 16 emulator, Chrome 157 | 15.6 seconds from Get to Play-ready. The clock advanced from 0.202 to 2.707 seconds and frames from 8 to 46. The muxed audio track decoded. | 0.455 to 2.959 seconds and 8,110 to 32,274 decoded bytes. At most one unmuted media element played during the switch. |

All three simulated receivers used the Mac’s network. Android observed the expected script path. The Mac verified the script hash, and native Safari ran in fresh simulators during the same release window without script instrumentation. iOS 26.5 was the oldest installed runtime. Physical iPhone, older iOS, audible quality, cellular handover and protected NOW programme sharing remain unverified on this build. The attached Pixel was locked. Both temporary iPhone simulators were removed and the Android emulator was stopped. The mobile host left its room. Its first automatic browser cleanup audit was incomplete following a process census error. A scoped second check confirmed the browser exited and removed its test profile.
