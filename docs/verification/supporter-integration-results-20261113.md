# Integrated supporter-feed increment — 13 November 2026

This is a scoped release candidate, not completion of the social-feed goal. The runtime tested at `d1ee654f81b0e500ea73b751c8e631a37b363696` combines direct room admission, independently granted additional publishers, separate additional-source pictures and audio, local member-post retention, and bounded commentary-job recovery. Programme objects remain peer-to-peer. Playback still requires explicit Play. Retained-publisher metadata portability is separate, unmerged work.

The full local run passed 3,540 tests in 379 files, build, type checking and documentation validation. Its 4,734 frozen source, dependency, model and build inputs remained unchanged. The application SHA-256 was `45fca68454c9383fcd04abc1f1e8c7501f6e25f9454a99420858f98fe9a3be29`.

| Actual local browser run | Observed result | Scope limit |
| --- | --- | --- |
| Additional-source assets 5 | Eight checks passed. A source-bound picture was rendered from exact verified bytes. An audio-only post remained silent until explicit Play, then generated AAC was decoded and matched its signed descriptor. | Three contexts on one Mac; generated picture and tone, not human hearing or separate networks. |
| Member retention 1 | Seven checks passed. Messages, replies and the unsent draft survived page reload through actual IndexedDB. An authenticated same-ID arrival replaced the unsigned saved observation without duplication. Restored copies gained neither own-share authority nor delivery receipts. | Page reload, not process shutdown, portable history, cross-device restoration or returning-author export rights. |
| Spoken commentary 7 | Fourteen technical checks passed. After one injected request failure, one actual DeepSeek Flash call produced source-linked commentary received and rendered by the peer. Local ASR and transcript fallback were observed. | Fictional generated speech. Clip captions were disabled and event selection locally declined; these paths are not qualified by this run. |
| Two publishers video 7 | The current-build case passed: independent capture and signed posts, explicit video playback, retained selection and draft after owner departure, and a new surviving-publisher post received and played with decoded generated AAC. | Local generated tabs, not physical devices, WAN, full-session stability or human listening. |

All four results received independent raw-evidence and exact-owned cleanup reviews. The video review confirmed generated frames before and after capture resize, retained selection and draft after owner departure, and a newly issued surviving-publisher post with decoded generated AAC after explicit Play. Private diagnostic artifacts remain outside the repository. Earlier failed trials remain failed; a later pass does not establish their unknown causes.

## Editorial result remains a failure

The separate Editor reviewed actual source text, model inputs and output, delivered peer rows and a static screenshot. Recognition errors and fragments, uncertain correction linkage, repeated caveats and poor time orientation prevented standalone supporter-post acceptance. The provider's cautious description of corrupt transcription did not make the stream an engaging account of a match. Reading and static-image review were performed; motion, perceptual listening, real football and owner acceptance were not. No source-truth answer key was used to repair recognition.

Technical request recovery is therefore supported, while content quality remains open. The next quality work must produce complete supported text, preserve uncertainty, move raw fragments and machine details into expandable source details, and avoid presenting incomplete or misleading output as share-ready. Additional publishers still lack the owner's transcript/AI path and source-specific outward-export consent.

## Remaining integrated gates

All SF-01 through SF-07 remain open. Required follow-through includes useful retained-post delivery to newcomers after publisher departure, authenticated portable member history and own-post recovery, tracker restart/churn, bounded retained capacity at a declared useful cadence, selected-post fallback, actual caption/event-selection and multi-source DeepSeek quality, physical-device and separate-network checks, target-specific sharing, listening and owner acceptance. Public deployment, provider readback and public browser behavior are separate from these local results. No completed global gate or production deployment is claimed here.
