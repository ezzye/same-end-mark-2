# Integrated supporter-feed increment — 13 November 2026

This is a scoped release candidate, not completion of the social-feed goal. The runtime tested at `6541303c31ebb5aeda78bb7d9065647f96a147ce` combines direct room admission, independently granted additional publishers, separate additional-source pictures and audio, local member-post retention, and bounded commentary-job recovery. Programme objects remain peer-to-peer. Playback still requires explicit Play. Retained-publisher metadata portability is separate, unmerged work.

The latest full local run passed 3,547 tests in 382 files, build, type checking and documentation validation. Its 4,741 frozen source, dependency, model and build inputs remained unchanged. The application SHA-256 was `c59f38f770fa73ad40caa683d41614800f8465e08f29c0a6d40cd422027ade46`. Earlier full runs that failed on outdated test stubs remain recorded failures. The following four native journeys used the earlier `d1ee654` runtime; the subsequent publisher-reload journey below used `6541303`.

| Actual local browser run | Observed result | Scope limit |
| --- | --- | --- |
| Additional-source assets 5 | Eight checks passed. A source-bound picture was rendered from exact verified bytes. An audio-only post remained silent until explicit Play, then generated AAC was decoded and matched its signed descriptor. | Three contexts on one Mac; generated picture and tone, not human hearing or separate networks. |
| Member retention 1 | Seven checks passed. Messages, replies and the unsent draft survived page reload through actual IndexedDB. An authenticated same-ID arrival replaced the unsigned saved observation without duplication. Restored copies gained neither own-share authority nor delivery receipts. | Page reload, not process shutdown, portable history, cross-device restoration or returning-author export rights. |
| Spoken commentary 7 | Fourteen technical checks passed. After one injected request failure, one actual DeepSeek Flash call produced source-linked commentary received and rendered by the peer. Local ASR and transcript fallback were observed. | Fictional generated speech. Clip captions were disabled and event selection locally declined; these paths are not qualified by this run. |
| Two publishers video 7 | The current-build case passed: independent capture and signed posts, explicit video playback, retained selection and draft after owner departure, and a new surviving-publisher post received and played with decoded generated AAC. | Local generated tabs, not physical devices, WAN, full-session stability or human listening. |

All four results received independent raw-evidence and exact-owned cleanup reviews. The video review confirmed generated frames before and after capture resize, retained selection and draft after owner departure, and a newly issued surviving-publisher post with decoded generated AAC after explicit Play. Private diagnostic artifacts remain outside the repository. Earlier failed trials remain failed; a later pass does not establish their unknown causes.

## Publisher reload follow-up — 14 November 2026

A direct-link participant now restores its session and verified signing-key pair together. A still-valid, source-specific grant therefore survives ordinary page reload without a second approval or automatic capture. Revoked and expired grants remain fenced. Corrupt, legacy or unavailable session storage produces a fresh viewer identity; it cannot promise grant recovery and may temporarily leave the old membership slot occupied.

The actual local native reload trial passed 13 checks in 106 seconds. It created a link through the host's own text-post share UI, admitted the additional publisher, obtained its owner-approved grant, then reloaded with the owner present and again after the owner left. The coordinator retained the same member, source and grant. No automatic capture or playback was observed around reload. The remaining viewer kept its earlier verified post, selection and unsent draft. After explicit tab reselection, a new surviving-publisher post was received and played on request, with decoded video and generated AAC sound.

The separate critic inspected raw observations, the complete frozen input inventory and resource/cleanup records. Fresh cleanup verified 83 owned process identities absent. Membership was sampled every 10 ms; this cannot exclude shorter transient peaks. This is one Mac with generated tabs, not browser-process shutdown, physical-device, WAN, human hearing, editorial or owner acceptance. The native report hash is `8406900419373a2a70b80bbad0c16894f6180c16ec47be99626011b19d3dd1c7`; independent review is `37f5cc023adea207e101436ec31575f8705f4561621d56c4f086465f6a7a0bc7`.

The GitHub hosted check did not start because account billing/spending limits blocked the job. Local validation is recorded separately; hosted CI is not claimed green. Publishing and public behavior remain separate release gates.

## Editorial result remains a failure

The separate Editor reviewed actual source text, model inputs and output, delivered peer rows and a static screenshot. Recognition errors and fragments, uncertain correction linkage, repeated caveats and poor time orientation prevented standalone supporter-post acceptance. The provider's cautious description of corrupt transcription did not make the stream an engaging account of a match. Reading and static-image review were performed; motion, perceptual listening, real football and owner acceptance were not. No source-truth answer key was used to repair recognition.

Technical request recovery is therefore supported, while content quality remains open. The next quality work must produce complete supported text, preserve uncertainty, move raw fragments and machine details into expandable source details, and avoid presenting incomplete or misleading output as share-ready. Additional publishers still lack the owner's transcript/AI path and source-specific outward-export consent.

## Remaining integrated gates

All SF-01 through SF-07 remain open. Required follow-through includes useful retained-post delivery to newcomers after publisher departure, authenticated portable member history and own-post recovery, tracker restart/churn, bounded retained capacity at a declared useful cadence, selected-post fallback, actual caption/event-selection and multi-source DeepSeek quality, physical-device and separate-network checks, target-specific sharing, listening and owner acceptance. Public deployment, provider readback and public browser behavior are separate from these local results. No completed global gate or production deployment is claimed here.
