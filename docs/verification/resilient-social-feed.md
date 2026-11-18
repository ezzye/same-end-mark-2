# Resilient social-feed contract and acceptance

Status: accepted owner direction, 13 November 2026. Every acceptance group below is open until its own evidence is recorded. This is an implementation contract, not a qualification result.

## Governing assignment

The owner explicitly assigned the [13 November brief](../goals/2026-11-13-resilient-social-feed/same-end-mk2-social-feed-brief.txt) and [agent goal](../goals/2026-11-13-resilient-social-feed/agent-goal.txt). They replace the earlier continuous-live-audio and automatic-playback completion goal. [ADR 041](../decisions/041-audio-first-goal-pyramid.md#governing-social-feed-assignment-13-november-2026) maps the existing GP identifiers without erasing earlier decisions or results.

The later [supporter-feed steering](../goals/2026-11-13-resilient-social-feed/supporter-feed-steering.txt) refines this assignment for compact presentation, member participation, automatic editorial content and deliberate sharing. Build an automatically populated private feed of finite, coherent posts. Prefer useful, affordable video with relevant text, then audio with relevant text, then an image with relevant text, then worthwhile text alone. A usable lower representation does not wait indefinitely for video. A richer version upgrades the same moment without duplicating it or changing playback intent.

Keep the existing browser-only peer-media foundation, immutable verified objects, forwarding consent, smaller variants, temporary copies and local transcription. No HTTP programme-media origin, web seed, CDN or central media fallback is authorised. Configured encrypted TURN paths remain separately labelled and qualified. The tracker coordinates churn metadata, supplier discovery and recovery and supports bounded redundancy across willing authorised peers; it cannot reconstruct absent bytes. Recovery and redundancy remain peer-to-peer requirements, not evidence of a central media service.

## Post identity and representation

A versioned durable post record must bind room and publisher authority, publisher identity, capture/session identity, stable post/moment identity, per-source ordering, source/event timing and uncertainty, publication time, representation identities and hashes, text provenance and revisions, relationship links and retention/access limits. Receipt time is local observation, not a source clock. Do not silently compare different publishers' programme delays or unsynchronised clocks.

Exactly bound representations of one moment share one post. Similar commentary from different contributors is not automatically a duplicate. Related contributions retain independent authorship and signing authority. Late material says that it is earlier material received now. Corrections retain provenance and revision history. A recap covers only received evidence and declares its coverage; gaps never authorise invented action.

Poster, duration, contributor, event time or honest unknown, publication/arrival information and relevant complete text make a post understandable before Play. Distinguish source transcript, sharer caption and labelled AI summary. Text must relate to that object, not the latest available transcript from another moment. AI receives permitted transcript text and metadata, not programme media or viewer chat. Deterministic collection and useful post creation continue when AI is unavailable.

An image-only action is **Open image**. **Play** is valid only for actual video, audio or an attached animated sequence. No text-to-speech feature is assumed. Earlier successfully loaded imagery stays usable within its retention and access limits.

## Supporter experience, editorial creation and sharing

Present a compact dark single-column feed with author and truthful time, natural text above appropriately proportioned media, subtle dividers and accessible touch and keyboard controls. On phones room controls sit behind a Room control. Keep a small room header and ordinary member composer; member posts and replies belong in the feed. Visible Reply and Share controls must lead to real actions. Do not invent counts or conceal actionable failures; move long provenance, transcripts and diagnostics to disclosure or room settings. Preserve reading anchors, selected posts and reply drafts.

The feed supports six post families: member-written chat and replies; automatic video with matching text; automatic audio with matching text; relevant stills with source-grounded text; complete transcript with separately labelled AI interpretation; and standalone AI commentary or factoids. A post must stand alone with meaningful event context, complete language, accurate timing and a grounded relationship to its media. Do not publish fragments, generic filler, unsupported claims or invented capture-gap events. Richer verified variants upgrade the same moment; useful complete text need not wait for media. External facts require an allowed cited source and inference is labelled. Commentary derived from audio must not claim visual verification.

A meaningful automatic editorial pass uses DeepSeek first when available and permitted, with bounded calls, queues, cadence and resources. It selects or develops coherent standalone moments from permitted shared-tab transcript and metadata; distinguish recognition, quotation, caption and generated interpretation. Programme video, audio, images and member chat stay outside the model boundary. Deterministic useful creation continues if AI is unavailable; do not equate a model call, template or a cosmetic card with editorial quality. Verify actual source fidelity and media/text correspondence through the independent Editor review.

Permitted posts offer deliberate sharing with a reviewable standalone caption, appropriate source/AI attribution, selected authorised media and a direct link to the unlisted room. Anyone with that deliberately shared link can join the room immediately as an ordinary participant, without a listing, access request, host approval or additional sign-in. The link may contain an opaque, intentionally shareable room-join capability; it must not contain host or administrator credentials, a source private key, publisher grants or another member's session token. Joining does not authorise capture or publication. The host can disable shared-link admissions and later enable new links; disabling stops new joins through the old link while existing participants remain connected and can resume with their own admitted sessions. Full, ended, expired, revoked and temporarily unavailable states must be truthful at the room destination. Playback remains paused until explicit Play.

The source sharer controls external export of their capture; members control their own chat. A reply shared outward must stand alone without disclosing another member's private words. No export of another person's private text or non-exportable media without applicable permission. A crawler's ordinary page request must not join a participant or reveal private programme content or membership.

Where supported, native file sharing hands the selected verified file and caption/link to a share app; otherwise provide download media and copy caption/link for manual attachment. Validate target-specific text and media constraints, including X weighted character counting. A composer URL alone does not attach peer media; an unsupported audio attachment needs a qualified alternative. Report copying, downloading, opening a composer or handing off as those actions, never as a completed post. Cancellation preserves the post and draft. No automatic social posting, account automation, crawler access to private blobs or central programme-media origin is implied.

## Explicit playback and stable reading

Only an explicit Play action for the selected post may initiate media. Joining, scrolling/focus, arrival, replay announcement, richer upgrade, reconnect, restoration, another post ending and background preparation never authorise a start. Restore the post and its saved position in a paused state. Native readiness, availability and the user's play intent remain distinct.

Keep preparation bounded and automatic, separate from playback. Do not obtain silence by disabling all downloads or hiding every post until an automatic player happens to mount it. Available words remain useful while richer assets prepare; expose small truthful availability states without making a wall of empty media promises.

Allow one audible player. Playing another post pauses the previous one and preserves its position. Mute changes sound preference without starting, seeking or switching media. Deliberate pause remains authoritative over pending decode/play work, arrivals and stale callbacks. An ended or stalled post never starts another post or a background source soundtrack. A locally available selected post may finish during an interruption while its authority remains valid.

Default ordering is newest received posts with event time shown separately. While the viewer reads or watches, arrivals wait behind a new-posts control and do not move the active post. Upgrades, opening latest and timeline navigation do not start media. Preserve keyed media nodes, per-post position, fullscreen, reading anchor, drafts and selection where the browser permits them; report unavailable preservation honestly.

## Delivery, retention and recovery

Protect active playback and small control/text work, then fund useful video fairly within actual source, supplier and receiver capacity. Video is an editorial preference, not permission for one stalled asset to occupy every slot. Use real smaller variants and adjust future duration/cadence; keep finite queues, retries, processing and storage. Do not silently evict the playing post or replace verified progress with repeated fresh transfers.

Save available post records and eligible verified transfer progress under versioned, bounded storage. Reconcile inventories and discover current holders on return. Qualify partial-piece persistence across page closure rather than inferring it from today's complete-file copies. If progress cannot be restored, state that the transfer is restarting. Source departure, tracker outage and media-peer outage are separate cases.

When no valid holder remains, preserve valid words and provenance, mark the media waiting/unavailable/expired as appropriate and continue other posts. A returning authorised holder repairs the same post without duplicating it. Neither stored data nor an old invitation extends access or serving permission. Declare how long posts, valid access and temporary copies survive.

At least two authorised sharers must contribute concurrently, with independent identities, signing keys and capture sessions. The host grants and revokes publishing authority before the UI enables capture. Seeding does not grant publishing permission. One sharer stopping or leaving must not end the other capture or remove other posts. Per-sharer and room-wide limits and fair scheduling remain bounded. Retained copies must actually exist on a willing authorised peer before claiming resilience to publisher departure.

## Full acceptance groups

The [machine-readable matrix](../social-feed-acceptance-matrix.csv) maps these groups to GP identifiers. All seven remain required; a first single-publisher journey is a milestone, not completion.

| Group | Required observations | Current status |
| --- | --- | --- |
| SF-01 Populated feed | Two authorised sharers; all six post families including member posts/replies; meaningful DeepSeek-first automatic editorial pass and useful complete matching text; richest affordable representation; one stable moment through upgrades. | Open. |
| SF-02 Explicit playback | Silent join, scroll, arrival, upgrade, reconnect, restore, replay and end; explicit Play; one audible owner; switching/pause/mute/per-post progress and drafts preserved through late callbacks. | Open. |
| SF-03 Recovery | Declared short/long breaks; tracker-coordinated churn metadata, supplier recovery and authorised-peer redundancy; supplier departure during transfer; tracker reconnection/outage separately; close/reopen; verified bytes reused, completed posts, duplication, recovery time and intent measured. | Open. Scoped local partial recovery has been demonstrated; the full interruption envelope remains unqualified. |
| SF-04 Missing holders | Remove every holder of one asset; keep valid context and other posts; waiting/expired/unavailable states truthful; returning holder repairs the same post. | Open. |
| SF-05 Concurrent publishers | Independent authorisation, signing, attribution and fair limits; one publisher pauses/departs while another continues; authorised peers serve real retained copies. | Open. Existing host-only signing is not this result. |
| SF-06 Delayed story | Out-of-order and late contributions, gaps, overlaps, contradictory text and corrections; separate clocks; meaningful standalone editorial pass and honest recap coverage; no invented events or automatic starts. | Open. |
| SF-07 Bounded useful use | Predeclared session plus catch-up period, post cadence, storage/queue/processing limits and useful completion/coverage targets; actual intended devices and networks; independent content and usability reviews; deliberate consent-aware selected-file/caption export and direct unlisted room entry; immediate viewer joining; explicit playback; disable and re-enable; honest full or unavailable states; participant/owner acceptance. | Open. |

Before each qualification run record exact source/build, devices/browsers, topology and route, session and catch-up length, cadence, rendition sizes, outage and reconnect bounds, retention/storage limits, useful completed-post targets and expected recovery. Preserve failures and unknowns. Do not relax targets after observing failure.

Review actual delivered material with a separate [stream Editor](card-stream-editor.md) and design/usability critic. Record reading, watching and listening independently; mark unperformed checks unreviewed. Source/build checks, exact deployed bytes, synthetic browser journeys, physical devices, separate networks, real-content editorial quality and owner acceptance remain separate. Report every required group as open until direct evidence proves it.

## First implementation slice

First reconcile this contract and deliver one complete peer-fed click-only journey using existing components: capture, automatic meaningful post, explicit playback by another member, member post or reply, authorised share preview/export, then immediate entry through a valid direct room link and useful retained/current posts for the newcomer. Next qualify durable recovery and the versioned post record, then concurrent authorised sharers and the full declared experience. This ordering does not remove later requirements. Earlier continuous-source archives, saved audio returns and live-video promotion are optional historical capabilities, not blockers to this version unless a fault also prevents the new feed or its required recovery.

The [13 November first-journey report](social-feed-first-journey-20261113.md) records the passing local synthetic journeys, retained failures, resolved Editor findings, scoped publication and subsequent public-site trial. It does not close any of the seven full acceptance groups.

The [durable viewing report](durable-viewing-state-20261113.md) records PR #166, the passing local close/reopen case, exact AWS/Pages publication and the public-site capture/prepare/Play check. Per-post intent now has scoped local evidence; independent text persistence, multiple publishers and all full acceptance groups remain open.

The [compact supporter feed report](compact-supporter-feed-20261113.md) records PR #170, the scoped local and public journeys, retained failures and exact release readback. All seven full acceptance groups remain open.

The [supporter integration preflight](supporter-integration-preflight-20261113.md) identifies the remaining export-permission, independent-publisher and transcript-only DeepSeek dependencies. It is a source assessment, not proof of those capabilities.

The [peer-delivered replies report](feed-replies-20261113.md) records PR #171, the final local and public trials, exact release readback and retained failures. Full-page persistence of member chat/replies remains part of SF-03 and is still open; this release preserves drafts within the current page rather than claiming durable conversation recovery.

The [selected-post export report](selected-post-export-20261113.md) records source-consented video and own-text export, PR #172, exact AWS/Pages publication, passing local and public peer/browser trials, and retained test-loader and public-trial failures. Combined image/audio export, real native/X target compatibility, multiple publishers and all full acceptance groups remain open.

The [direct room link report](direct-room-links-20261113.md) records the scoped 14-check local journey: immediate unlisted-room entry, automatic preparation with explicit Play, selected-post entry and host-controlled link generations. It retains earlier failures and keeps production, device, editorial and all SF acceptance groups separate.

The [two-sharer and late-joining member report](two-sharer-feed-and-member-recovery-20261114.md) records the combined default editorial and selected-media checks on two independent captures, the separate signed parent/reply relay after both authors left, and the unqualified cases. It does not close any full acceptance group.

The [tracker capacity recovery report](tracker-capacity-recovery-20261114.md) records bounded social-room stale-connection probing and the preserved lost-slot reproduction. Its local adapter checks and the separate later PR #180 AWS package readback are distinguished in the [two-sharer and recovery ledger](two-sharer-feed-and-member-recovery-20261114.md); real stale-socket recovery and tracker restart are not established. The report also records the PR #179 public synthetic clip-caption, deliberate peer playback and selected-file export case, its two failed attempts and editorial limits. All seven acceptance groups remain open.

### One post as media arrives

The receiver journey for SF-01 and SF-02 uses one signed 30-second generated moment, one publisher and one phone-width Chromium receiver on loopback. The receiver reads the caption, opens the peer-delivered JPEG and deliberately plays AAC. While the same post's H.264/AAC video arrives, the original audio continues, the composer keeps focus and selection, and the reading anchor stays in place. Choosing Play video directly stops the audio. The trial requires exactly two explicit play actions, peer requests for signed objects, unchanged source inputs and verified browser cleanup. Run the existing social feed browser check with `PILOT_ONE_MOMENT=1`.

The first run on candidate `c3e6a3b` passed in 30.3 seconds. The recorded anchor moved 0 pixels. The browser recorded decoded AAC for both deliberate plays. The independent critic inspected the opened still and caption in the saved 390-pixel-wide view. The generated picture and tone do not qualify football editorial quality, physical hearing or a separate network. Preparation was deliberately staged to exercise each arrival.

During the broader regression suite, legacy clip fixtures without a manifest exposed an unchecked caption lookup. The correction treats these clips as having no matched AI caption. Qualified captions are indexed and checked against the specific room, source, clip, manifest and duration. Existing lifecycle and playback tests exercise the incomplete-metadata path.

### Matching incomplete transcripts to a post

PR [182](https://github.com/ezzye/same-end-mark-2/pull/182) merged at `0d34091` and shipped on www.sameend.com at Pages commit `2d484aa`. The corrected source passed 1,251 standard and 3,651 component checks, types, build and document validation. All 27 current public assets matched their staged digests and MIME types. Fresh desktop and phone-width browsers loaded the public bundle and showed the room creation control. The AWS coordinator was unchanged. The hosted source-repository check could not start because of the account billing restriction.

An incomplete transcript now appears in the details of a post only if its signed recording position, including uncertainty, fits one identified clip. Other excerpts remain in the pending disclosure. A signed time match identifies the recording interval. It does not establish that speech corrects an event visible in the clip.

The local signed-peer case on `564a2d0` uses two real Chromium contexts, a generated moving pattern and source-signed test words. The receiver validated the clip, transcript and position messages. The excerpt moved from the first clip to the second, into pending when neither matched, and back to the first. Each transition kept one copy. A focused correction button followed the excerpt. The viewer retained its chat draft, text selection and playback intent during the tested updates.

The 390-pixel and 1,280-pixel contextual captures include the disclosed words and their uncertainty warning. An earlier case at 390 and 1,280 pixels tested the renderer with injected positions only. A previous peer run timed out without identifying the wait. A second failed peer run recorded that an excerpt had correctly matched the second clip while the fixture incorrectly expected pending. The corrected fixture uses a third recording with no matching clip to exercise pending. These synthetic cases do not certify ASR accuracy, real football editorial quality, physical hearing, WAN recovery or owner acceptance. SF-01 through SF-07 remain open.

### Verified public release on 14 November

PR [183](https://github.com/ezzye/same-end-mark-2/pull/183) merged as `0e9da05`. The final source `a0166da` passed the build, TypeScript checking, all 1,260 standard and all 3,660 component tests, and document validation. The matched signed-peer case passed its nine checks on that build. The earlier full-suite failure involved a focused element without a dataset. The corrected lookup handles it, and the existing scroll/focus regression passed. GitHub reported that its source-repository composer job could not start due to the account billing restriction. Its native job was skipped.

The [Pages deployment](https://github.com/ezzye/same-end/actions/runs/43558466238) completed for `81995615`. The public manifest and all 27 current asset digests, lengths and MIME types matched the staged release. Cold mobile-width and desktop browsers loaded the canonical app, displayed the primary sharing control, made zero play calls, and had no access to the signed-transcript fixture controls. PRs 182 and 183 changed the canonical Pages frontend; the AWS coordinator did not require an update.

A separate public-domain trial created one unlisted room on the production coordinator. Three Chromium contexts on one Mac loaded the exact deployed index and application. Two authorised sharers captured separate generated tabs. A viewer joined by link, exchanged chat, received distinct peer posts, and deliberately played video from each. When the first sharer left, the other published a new post that the viewer received and played. The trial passed all eight checks in 117 seconds. It used generated tones and pictures, disabled the editorial provider and simulated directory listing/review responses locally. The run did not test physical devices, cross-home networks, real football editorial quality, human listening, or a real external social handoff. The signed transcript-placement case was separate from the public capture trial.

The [local coordinator restart and offline Play trial](local-coordinator-restart-20261114.md) adds scoped SF-03 evidence. An established viewer explicitly played a saved video during a process outage, retained its pause after recovery, and a new viewer received the same post after following the original link. A subsequent same-Mac trial closed the original sharer, restarted the tracker, and verified that the sole remaining viewer supplied the same playable clip to a newcomer. The full disruption and real-device matrix remains open.

The [prepared audio outage trial](local-coordinator-restart-20261114.md#playing-an-already-received-audio-post) adds bounded open-page audio evidence for SF-02 and SF-03. It covers automatic peer receipt, explicit Play during coordinator loss, and pause and deliberate resume across a local restart. A separate canonical-site test also played the verified audio after isolating the receiver from the coordinator and peers, and preserved its pause on return. Physical-device qualification remains open.

The [audio close-and-reopen trial](local-coordinator-restart-20261114.md#reopening-a-received-audio-post-after-the-sharer-leaves) qualifies default disk retention and user deletion of one owner audio post after the sole supplier leaves, with fresh room admission, zero remaining peers and deliberate playback on a Mac. That close-and-reopen result is local. Three canonical attempts did not complete the journey; the latest recorded a daily address admission limit, not a playback failure. Canonical durable-audio playback after reopening and deletion remain open. SF-03 stays open for other source authorities, receiver devices and network profiles.

The [automatic sampled-speech case](primary-caption-context-20261114.md#primary-source-playback-with-the-editorial-provider-unavailable) adds scoped SF-01 and SF-02 evidence. A peer played an automatically captured video on request and received its signed speech sample when the editorial provider was unavailable. The post and selected share preview label that provenance. The generated fixture supports a technical and presentation check. It leaves real football editing, listening and the wider supporter journey open.

The sampled-speech change shipped in [PR 190](https://github.com/ezzye/same-end-mark-2/pull/190). The final client passed the build, type checks, 1,270 standard and 3,707 component checks. The repository document checker initially rejected an operator-specific path. The correction changed one Markdown file, with 4,800 other inputs identical, and the document checker passed. [Pages deployment](https://github.com/ezzye/same-end/actions/runs/43566169266) published all 27 verified assets. Phone-width and desktop cold-start checks showed zero unsolicited play calls. The speech and playback journey was local. The canonical room-creation limit prevented a separate public-room run from this test address that day.

The [two-post recovery case](available-during-repair-20261114.md#recorded-outcome) adds SF-02, SF-03 and SF-04 evidence. During a real peer repair, the receiver continued playing an unrelated saved post, retained its unsent draft and chose when to switch to the repaired video. Returning to the audio restored the saved position. This trial covers one generated pair of posts and a single local holder.

The [additional-sharer speech and audio case](primary-caption-context-20261114.md#additional-sharer-receiver-audio-post-and-share-preview) adds scoped SF-01, SF-02 and SF-04 evidence. A newly approved publisher supplied its own clip and recognised speech. A separate viewer received and deliberately played the signed audio and reviewed its export caption. The independent Editor checked the exact post and captured source waveform. Durable restoration of an additional publisher’s sampled transcript after it departs, physical listening and a real social handoff remain open.

The [additional-sharer audio export](selected-post-export-20261113.md#downloading-an-additional-sharers-audio-with-its-sampled-transcript) adds SF-07 evidence for the actual downloaded file and complete selectable caption when the OS clipboard is unavailable. The source author, recognition uncertainty and selected-post link remained present. No social post was sent.

The [Pixel file and release record](retained-publisher-caption-context-20261114.md#physical-pixel-file-check-and-release-14-november-2026) separates physical playback of a locally supplied generated export and a cancelled Android share sheet from the still-unperformed phone room and peer-transfer journey. All full acceptance groups remain open.

The [three-peer handover trial](available-during-repair-20261114.md#switching-to-a-new-holder-during-an-object-transfer) adds SF-03 and SF-04 evidence for alternate-holder discovery during an active clip download. Fresh peer advertisements let a receiver recover the remaining pieces without retrying the verified first piece. The test uses ordinary peer inventories and controlled timing. The tracker retains publisher/post commitments. Per-clip holder freshness and link measurements are currently maintained by peers; tracker-side holder, capability and health hints remain open.

The [four-context shared-post journey](direct-room-links-20261113.md#a-shared-post-from-a-second-publisher-reaches-a-fresh-browser) adds evidence for deliberate play, independent publisher attribution and direct admission. A fresh member played the selected publisher’s video on request while the exporting member shared its audio and sampled caption. All seven SF groups still require the remaining acceptance checks.

The [retained caption and direct-link trial](retained-publisher-caption-context-20261114.md#a-friend-opens-the-shared-post-after-both-publishers-leave) adds SF-01, SF-02, SF-03 and SF-07 evidence. A newcomer joined immediately through an actual selected-post link after the owner and publisher left. It received the original publisher’s caption and played the same video bytes from the remaining holder. The three attempts, revised caption presentation, separate export permission and qualification limits are recorded there. The complete requirement groups remain open.

### Preparing video while reading or listening, 14 November 2026

A background download previously attached the shared video player to a post before anyone pressed Play. This could cover a useful preview with empty controls. Playback presentation now follows a deliberate selection. A post can offer Get video next to its caption, still or playable audio when a supplier has the video. Once the verified copy is ready it offers Play video.

Three local peer-room trials on candidate `98cdd2a` used generated material, two native Chromium contexts on one Mac and the normal peer media path. Each had an independent review of the terminal evidence. No external model calls were needed.

| Trial | What the receiver did | Observed result |
| --- | --- | --- |
| Capture, read and play | Received a newly captured clip and its sampled transcript. Opened the video, paused it and resumed. | The ready card showed its poster and Play video. The player remained parked until the click. The receiver decoded a 275,529-byte H.264/AAC clip. Pause at 1.19 seconds retained the frame. Explicit resume advanced from 1.26 seconds. The run took 49.9 seconds. |
| Upgrade one moment | Read text, opened the still, played the audio, chose Get video, then chose Play video. | The same post retained its caption. Audio continued throughout retrieval. Draft, selected text and reading position survived arrival. The measured anchor moved 0 pixels. Only the two chosen plays occurred. The run took 29.5 seconds. |
| Tracker outage | Received a signed audio post before the local coordinator stopped. Played it during the outage, paused, rejoined and resumed. | A fresh HTTP request failed while the tracker was down. The browser decoded the cached clip. It stayed paused across restart, then resumed the same audio at 2.80 seconds after a pause at 2.72 seconds. The run took 19.7 seconds. |

The independent Editor read the sampled transcript and inspected the ready, playing and paused cards, plus a frame from the generated clip. The ready action and playback state were visible. The seek label and the collapsed caption disclosure could be clearer. The generated scene and independently probed audio track provide limited editorial evidence. The Editor did not listen to this capture. The earlier physical Pixel check established audible speech in a locally supplied export. A cellular peer-room journey and real football editorial acceptance remain separate.

The [physical Pixel room trial](retained-publisher-caption-context-20261114.md#hearing-a-post-in-a-room-on-the-physical-pixel) adds SF-01 and SF-02 evidence. With Wi-Fi off, the phone played a peer-delivered post on request and the owner heard the commentary. A repeat measured the object channel and matched the complete stored MP4 to its source. Production room admission, complete end-to-end interface identification and after-departure playback on the phone remain open.

### A receiver sees a historical football post

On the PR #198 production client, two Chrome contexts on one Mac used a private coordinator to share a verified offline archive page. The footage shows the same 2022 Ecuador–Qatar penalty on repeat. The test page adds generated English narration to the original stadium sound. The source credits Mehr News Agency and identifies Mehdi Mortazavian as the uncredited author. The original and its attribution terms are on the [Wikimedia Commons file page](https://commons.wikimedia.org/wiki/File:2022_FIFA_World_Cup%27s_first_goal_by_Enner_Valencia_of_Ecuador_against_Qatar.webm) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

The first attempt stopped at a harness assertion that expected automatic viewer preparation despite the explicitly selected manual video retrieval profile. No capture occurred. The second ran for 78.9 seconds using the same release bundle. The sharer automatically created a signed post. The receiver got a signed picture and sampled transcript, deliberately played the audio representation, requested the video and played the verified 1,940,282-byte MP4. No media crossed the tracker and no model provider requests were made. The separately qualified default preparation path appears in the three generated-media trials above.

The independent Editor examined six decoded video frames and read the actual post and outward-share preview. The source said “Enner Valencia” and “one nil”. The local recogniser displayed “An Valencia” and “one no”. Its uncertainty label was visible, but the editable outward caption inherited both errors. The replay and generated-narration context appeared in small text within the recorded picture, and the sampled words did not convey the full archive context. The receiver-returned audio and video matched their reported hashes. Speech intelligibility and stadium balance by ear were unreviewed for this archive. The owner hearing result on the Pixel applies to the separate fictional speech trial. A full-match editorial assessment and accurate names, scores and replay context remain open.

The deployed source was PR [198](https://github.com/ezzye/same-end-mark-2/pull/198), merge `f538fdb`. Build, types, 1,286 standard checks, all 3,739 component checks and documentation validation passed locally. GitHub could not start the separate source check due to an account billing or spending-limit restriction. The [Pages deployment](https://github.com/ezzye/same-end/actions/runs/43578961410) succeeded at `169cbe2`. All 27 canonical public assets matched their staged digests and MIME types. Fresh mobile-width and desktop browsers loaded the new application with a working room-creation control and zero unsolicited play calls on the homepage. A new production room on the physical phone remains outside this evidence.

### A sharer explains a replay and the room creator sees admission failures

A local two-peer Mac browser run captured the same historical penalty with generated narration. The receiver read the source note alongside uncertain speech recognition, opened the still, decoded the audio and played the video on request. The share preview preserved the attributed note and edited caption on reopening and when preparing the authorised copy. The independent Editor found the archive context readable. Two recogniser errors survived the test edit. The draft exceeded X’s character limit. No social post, external model call, human listening trial or physical receiver was part of this run. The first run stopped at share preparation when its local test policy rejected the coordinator’s link request. The next run allowed the specific local operation and completed.

The public coordinator logged five daily address-limit refusals around a reported Mac sharing failure. Its public creation policy allows ten successful room reservations per address per UTC day. A separate owner-path production creation returned HTTP 201. The client now displays the coordinator failure beside the homepage creation actions and formats the retry time locally. The timestamp correlation does not identify an individual browser. No capture of the NOW programme was observed.

On a later retry on sameend.com, the owner reported successful tab sharing and seeing the NOW programme on the sharing Mac. The owner had not checked a receiving phone. The cause of the first failure and what a peer could see or hear from this source remain unconfirmed.

### Captions people can share outside the room

SF-07 now has [web composer and caption evidence](selected-post-export-20261113.md#an-exported-mp4-in-the-x-web-composer-14-november-2026). In two independent runs of the archive journey, the receiver obtained the video, opened its share preview and prepared a caption using one actual room link. The default was 149 weighted characters and the fixture-supported correction was 270. The preview retained the original uncertain words on request, the member’s edit on reopening, the separate archive note and the source credit. When clipboard access failed, the full caption remained selectable. Withdrawing export permission cleared the prepared copy from the dialog.

The first qualification attempt received a 403 from its local harness and changed inputs during execution. The next reached the share preview, but its approved edit with the previous labels exceeded the target. Those failures remain in the local evidence. The complete recognised passage stays available on the post and in the preview; the app never cuts it mid-sentence to satisfy the counter. Source restrictions and rights to republish material remain the sharer’s responsibility. The archive was never sent to X. The composer check used a different, generated file. End-to-end native X handoff on Android and iOS and full-session recovery qualification remain open.

SF-03 through SF-05 have [an additional-publisher disk recovery result](retained-publisher-caption-context-20261114.md#recovering-an-additional-sharers-video-from-a-reopened-viewer). A willing viewer automatically retained an original video, reopened its page after the publisher left and served the matching clip to a fresh participant. The tracker commitment, saved object hashes and deliberate playback were checked separately. Tracker placement, matched physical-device churn and other media remain open. In the third [physical phone trial](retained-publisher-caption-context-20261114.md#physical-phone-requesting-a-video-from-a-reopened-laptop), the Pixel used mobile data to retrieve and deliberately play the saved clip directly from the reopened laptop on Wi-Fi. The generated picture and audio decoded.

SF-01, SF-03 and SF-05 now include [the reopened captioned-post journey](retained-publisher-caption-context-20261114.md#keeping-the-caption-with-a-saved-video-after-reopening). A fresh viewer received the additional publisher’s signed context and deliberately played the matching clip after the publisher left and the sole holder reopened its page. The transcript came from generated speech; the response was a local fixture. Editorial quality across a real match, broader churn, and the corresponding mobile caption journey remain open.

The [physical caption recovery trial](retained-publisher-caption-context-20261114.md#release-and-physical-receiver-follow-up) completes one cross-network case for SF-01, SF-03 and SF-05. A Pixel on mobile data received the original signed words and deliberately played a retained video from the only remaining laptop on Wi-Fi in 14.969 seconds. The previous failed attempts, transport counters, fixture/editorial limits and open acceptance groups are recorded with the result.

The [two-viewer departure trial](retained-publisher-caption-context-20261114.md#two-late-viewers-get-the-same-video-from-one-remaining-laptop) adds SF-02, SF-03, SF-04 and SF-05 evidence. Two willing members automatically saved a clip. When the publisher, owner and one holder left, two new viewers got and deliberately played the same video from the remaining holder. Last-holder absence and return have separate component coverage. The full device, scale and recovery groups remain open.

The [individual peer-link recovery ledger](individual-peer-link-recovery-20261114.md) adds local SF-03 and SF-04 evidence for replacing one failed publisher–receiver connection in a three-member room. The final baseline did not recover within 25 seconds; three candidate trials repaired in 829 ms, 1,197 ms and 1,136 ms (the last on the exact release candidate bundle) while the healthy member's connection, chat and receiver draft survived. One trial kept the healthy owner on the older application. Generated media then crossed the replacement connection and played on request. This is local candidate evidence; production, physical-device and full disruption qualification remain separate, and all complete acceptance groups remain open.

The [physical Pixel and release check](individual-peer-link-recovery-20261114.md#physical-pixel-and-public-release) extends SF-03 evidence to a cellular receiver. The phone kept its chat connection and draft, repaired its link to the Mac in 1.625 seconds and played the matching generated video on request. The public frontend was separately deployed and checked. This trial used local signalling; broader network disruption and production room admission remain open.

The [last-holder return trial](last-holder-return-20261114.md) adds native SF-03 and SF-04 evidence. A receiver kept a signed caption, chat and draft while all suppliers were away. When the sole saved copy returned, the receiver saw its video request progress and deliberately played the matching file in 8.017 seconds.

The [public release and Pixel trial](last-holder-return-20261114.md#public-release) record the combined client and the separate Wi-Fi-to-cellular transfer. The Pixel could deliberately retrieve and play the source-matching clip from an active sharer. Physical last-holder disappearance and public creation remain separate acceptance cases.

The [adjacent speech comparison](adjacent-speech-on-a-football-post-20261114.md) records a receiver reading a cross and its outcome together, including the recognition error, local speech fallback, delayed companion repair and separate Wi-Fi-to-cellular playback evidence.

[Public release and cellular playback](adjacent-speech-on-a-football-post-20261114.md#public-release) records the verified application, scope of the mobile trial and remaining real-programme checks.

The [phone post-sharing trial](mobile-post-share-20261114.md) follows a source-authorised selected file and direct room link, including the original chooser timeout, preserved drafts and the distinction between invoking the phone chooser and the receiving app saving a file.

[Android handoff and public release](mobile-post-share-20261114.md#public-release-and-independent-review) records the exact client, separate newcomer journey and receiving-app limits for SF-01 and SF-02.

[Corrections and replays on recorded clips](clip-source-corrections-20261114.md) covers source wording on qualified speech, a comparison with actual DeepSeek outputs, and reconciliation of older signed captions and late corrections.

[Public release and physical correction playback](clip-source-corrections-20261114.md#physical-pixel-and-release) adds scoped SF-01, SF-02 and SF-06 evidence for the signed reading on a cellular receiver.

[Second-sharer release and cellular receiver](clip-source-corrections-20261114.md#second-sharer-release-and-cellular-checks) records a corrected source reading, the family approval flow and bounded mobile playback evidence.

[Paused post through tracker restart](social-feed-recovery-20261113.md#paused-post-through-tracker-restart) records SF-02 and SF-03 evidence for a physical cellular viewer, original invitation, expiry handling and the public client. Other device, churn and owner gates remain open.

[Cellular viewer while the last holder is away](last-holder-return-20261114.md#cellular-viewer-while-the-last-holder-is-away) adds physical SF-03 and SF-04 evidence for absent suppliers, useful fallback media and restoration from one returning disk-backed peer.

[Cellular viewer changes video supplier mid-download](available-during-repair-20261114.md#cellular-viewer-changes-video-supplier-mid-download) records SF-03 and SF-04 partial-transfer reuse on the actual phone, with both early and late replacement offers.

[A cellular viewer reopens a partly downloaded video](available-during-repair-20261114.md#a-cellular-viewer-reopens-a-partly-downloaded-video) records SF-02 and SF-03 evidence for ordinary page closure, verified retained pieces, fresh Get and Play, and the separate two-size selection result.

[A smaller video from an ordinary tab with sound](natural-smaller-video-20261114.md) adds physical SF-01 through SF-03 evidence. A Pixel on mobile data deliberately played a peer-delivered smaller version of one signed post. The original and smaller version contained the same 1,294 AAC packets.

[Smaller video from a second room member](additional-publisher-smaller-video-20261114.md) describes the publisher, viewer and retained-copy paths, including what a new arrival can obtain after the original sharer leaves.

[Physical and public two-sharer playback](additional-publisher-smaller-video-20261114.md#qualification-and-release) adds scoped evidence for SF-01, SF-02 and SF-03, including a cellular viewer getting an already-admitted smaller clip from a remaining holder and a late viewer playing a clip on the production site.

[Sharing the video a supporter watched](iphone-android-selected-video-20261114.md) records SF-02 and SF-07 evidence on two iPhone Simulator runtimes and a cellular Pixel. The viewer can export the exact authorised small file, and opening Share preserves the available screen space.

[Android 16 peer transfer repair](iphone-android-selected-video-20261114.md#android-16-peer-transfer-repair) adds WebView 133 Get and deliberate Play evidence to SF-02. The phone could read the signed note before the fix. Preparing and playing the video exercised a separate peer transport path.

[Consecutive room viewers](consecutive-room-viewers-20261114.md) measures access to the same pre-existing signed post after the first viewer leaves and records the bounded announcement-retry regression. The SF-02 and SF-03 groups remain open.

[Selected video recovery from a partial holder](late-fragment-handover-20261114.md) records two regression cases for same-object supplier discovery, including a returning member, and a separate real WebRTC complete-holder transfer with playable generated media.

See the [four-minute two-sharer room and saved-post timing checks](sustained-room-and-reopened-post-time-20261115.md) for repeat-post and zero-peer reopen evidence.

[Transfer during a coordinator outage](inflight-tracker-20261115.md) records a bounded native trial in which an existing peer supplied verified pieces while the local coordinator was down.

[Selected audio preparation on mobile](selected-audio-preparation-20261115.md) records a controlled stalled-start comparison for SF-02, including the first trusted tap, cancellation and explicit retry. The native iPhone evidence uses simulators.

[Preparing another video while watching](queued-video-20261115.md) records the simultaneous-viewer, reopen and playback-continuity checks for SF-02, SF-03 and SF-07.

[Source-grounded transcript corrections](transcript-corrections-20261115.md) records real provider outputs, an independent editorial review and a signed peer presentation check. The corrected account and its original source wording remain distinguishable.

[Mobile post playback and late preview placement](mobile-post-preview-20261115.md) records the public iPhone and Android receiver checks, the moving Play button and the focused SF-02 comparison.

[Sharing a clip after its caption changes](corrected-outward-caption-20261115.md) records the SF-06 and SF-07 checks for an open share dialog, a member's draft, an authorised exact file and a fresh viewer following its private link.

[Opening a shared reply after its authors have left](reopened-member-reply-20261115.md) records the SF-03, SF-06 and SF-07 checks for a sole holder reopening its tab and serving an older conversation to a newcomer.

The published follow-up to the [shared-reply recovery check](reopened-member-reply-20261115.md) also held the exact original reply in view during initial history delivery. A subsequent intentional scroll and draft were preserved on a new arrival. This is scoped evidence for SF-03, SF-06 and SF-07.

The [two iPhone simulator and Android emulator checks](mobile-post-preview-20261115.md) cover deliberate playback of the peer-received video and separate audio on the release containing that follow-up.

The [two-sharer resource trial](sustained-room-and-reopened-post-time-20261115.md) records the outstanding match-length gate and measured browser baseline. [Additional-source caption startup](primary-caption-context-20261114.md) records which clip identities reach caption processing when speech model preparation spans several completed clips.

The [public receiver checks for PR 286](mobile-post-preview-20261115.md#public-receiver-check-for-the-secondary-caption-release) record the deliberate audio and video plays on Safari 26.5 and 27.0 simulator runtimes and Chrome on Android 16. The [matched caption experiment](primary-caption-context-20261114.md#secondary-publisher-cold-start-on-15-november) identifies the first clip recovered by the new handoff and the later misrecognised score.

The [steady download and received post](primary-caption-context-20261114.md#steady-model-download-and-a-peer-post) add SF-01/SF-04 evidence that source-linked words can reach a viewer when a real speech-model shard takes longer than 30 seconds. The P2P playback and editorial checks remain scoped to the tested generated material.

The [public post on the steady-download release](primary-caption-context-20261114.md#production-playback-and-editorial-review) was deliberately played with visible video progress. Its two adjacent signed speech windows belonged to the same clip. The Editor found material errors in the goal and lead wording. This adds SF-02 playback evidence while keeping editorial accuracy open.

The [physical Android receiver](mobile-post-preview-20261115.md#physical-pixel-on-the-steady-download-release) played received video and separate audio on mobile data. The listener was unsure about speaker output. The [two-model fixture comparison](primary-caption-context-20261114.md#comparing-two-local-english-models) records recognition quality, inference time and the decision to retain the shipped model.

The [abrupt owner-closure trials](mobile-surviving-publisher-20261115.md#abrupt-owner-tab-closure-on-mobile-data) add SF-02, SF-04 and SF-05 evidence. A cellular viewer resumed the surviving member’s already prepared post. In a separate local room the viewer first played the departed owner’s saved video, then deliberately played a new post containing a picture introduced on the surviving sharer’s tab after closure. Fresh-post playback after this disruption on cellular remains open.

[Returning to an explicitly played post](explicit-post-bookmarks-20261115.md) records the SF-02/SF-03 interrupted-selection regression, the saved video and audio component evidence and the expanded-post reading-anchor failure on rejoin.

[Recovery using a different signed copy](clip-holder-recovery-20261117.md) adds scoped SF-03 and SF-04 evidence. After loss of the original supplier, an offered smaller copy was retrieved and played on request. Removing every complete holder left the verified partial in place. The public room playback trial and the controlled peer departure were run separately.

[Homepage and invitation recovery](startup-recovery-20261117.md) records SF-03 and SF-07 evidence. The released app retried an interrupted settings read, opened a member's shared post, restored a cached homepage and let two viewers play a new highlight from a deliberately shared tab. The earlier timeout at the Share button had no configuration trace and its cause remains unknown.

[Reading a received correction in Catch up](recap-corrections-20261117.md) records the SF-06 comparison after a reversal and six later notes, independent narrow-screen review and public release checks.

[A complete referee ruling](decision-passage-20261117.md) adds SF-06 evidence for a correction, its reason and the restart in one received post.

[Keeping received words when a sharer leaves](retained-source-words-20261117.md) extends SF-02 and SF-03 coverage to an already received second-sharer clip, playback with a mobile chat draft, and withdrawal of the original grant.

[A returning holder serves a saved clip](returned-holder-catalogue-20261117.md) extends SF-03 and SF-04 with a newcomer arriving while the complete copy is offline and a timed discovery comparison after a cold disk restore.

[When only the smaller saved file survives](returned-small-holder-20261117.md) extends SF-03 and SF-04 to an additional sharer’s smaller rendition and a viewer who rejoins with just that file.

[Two native publishers and creator departure](surviving-publisher-20261117.md) records two successful initial peer plays and a still-failed fresh-post gate. The observed goal phrasing was not selected; this does not establish a transport or authority failure. SF-05 remains open.

[Proportionate Editor detail](editor-cited-detail-20261117.md) records PR #389, independent reviews, real-provider and public native-capture evidence, and the remaining recognition/quality limits. SF-06 remains open.

The [unchanged-fixture native retry](surviving-publisher-20261117.md#unchanged-fixture-native-retry) subsequently passed the local fresh-survivor gate after the natural goal cue fix: three deliberate peer plays, a fresh post about 38 seconds after creator departure, preserved pause/draft/mute, and 2.491 GiB peak with no swap growth. This does not qualify a physical phone or separate network. The owner held further capture tests, and the concurrent provider integration was regression-tested separately. SF-05 remains open.

[Private recorded-football qualification](real-recorded-football-20261117.md) adds a capture-free real-media SF-01/SF-02/SF-06 check: local recognition, paced signed words, P2P video played on request to its end, and independent review of actual provider output. The technical journey passed after correcting two test assumptions; editorial quality failed. Live capture, devices, source listening and the full goal remain open.

[First-touch attribution in football commentary](football-first-touch-20261117.md) extends SF-06 with a paired regression and a real DeepSeek post observed in a private local peer room. Full editorial qualification remains open.

[Video availability and measured Play](video-playback-readiness-20261117.md) records the distinction between a holder advertisement, a complete local copy, and a viewer actually presenting moving frames after choosing Play. SF-01, SF-02 and physical-device acceptance remain open.

The [three-window real-football Editor check](decisive-football-editor-20261117.md) records a missed goal classification, replay and commercial controls, and the decision to hold the experimental runtime.

[Room creation and invitation continuity](open-room-creation-20261117.md) records the removal of both creation-frequency quotas and the fixed room pool. The public cutover retained an old invitation, admitted a viewer through a newly listed room and delivered a signed, playable post in a separate unlisted room. Cross-network recovery and multi-sharer editorial quality remain separate acceptance gates.

The [two-match Editor evaluation](decisive-football-editor-20261117.md#two-independently-labelled-football-matches) recorded one clear signed goal from two independently labelled incidents. The other goal was missed and the runtime remains held. A separate [physical Pixel check](open-room-creation-20261117.md#new-ordinary-room-ids-on-a-physical-pixel) verified deliberate peer playback in a newly allocated room on 5G.

[Repairing one damaged piece after page closure](post-reopen-piece-repair-20261118.md) adds SF-02 and SF-03 evidence for a returning viewer who completes the original highlight from an alternate holder after the sharer leaves.

[Screen-score highlights](score-change-highlights-20261118.md) records the primary host's automatic selection and the receiving viewer's playback evidence under SF-01, SF-02 and SF-06.

SF-02 and SF-03 also include [the viewer’s ongoing download during a delayed authenticated welcome](inflight-tracker-20261115.md#replacement-tracker-opens-before-the-room-is-authenticated). The final two-browser run on one Mac advanced over the established peer connection, retained all committed pieces across handover and decoded the selected clip after an explicit Play.

[Two sharers’ video bookmarks](two-publisher-video-bookmarks-20261118.md) records explicit Get and Play on iOS 27 Simulator Safari, distinct pause positions across two signers, and the interrupted close-and-rejoin check under SF-02 and SF-05.

[Score changes on speech-selected clips](score-on-spoken-highlights-20261118.md) records one signed highlight with both sources of evidence under SF-01, SF-02 and SF-06. It also records the real provider comparison on the two previously labelled matches.

[Opening the current ruling](correction-navigation-20261118.md) records Key moments navigation, revision-zero proof replay into a late viewer’s Catch up, and readable source revisions under SF-03 and SF-06.

The [selected-file size check](selected-post-export-20261113.md#file-size-when-choosing-how-to-share-a-moment) distinguishes the signed size before preparation from the assembled size at handoff. Native receiving applications and separate-network checks remain individual SF-02 gates.

[Sharing a selected post’s caption and room link](selected-post-link-without-media-20261118.md) records local SF-02 and SF-07 caption-only checks and two exact native Files saves on the prior public release in iOS 27 Simulator Safari. The Files caption collision and automatic video preference reset on link reload remain recorded limitations.

[Remembering video choices across a shared-post reload](selected-post-link-without-media-20261118.md#remembering-a-viewers-video-choices) follows up the Safari reset. The Chromium receiver test covers a new tab, a full refresh, available peer media and deliberate Get and Play under SF-02, SF-03 and SF-07.

[Two supplier departures](two-supplier-departures-20261118.md) records a failed baseline and a four-browser Get that reused verified pieces through both departures.

[File selection after a closed viewer returns](post-reopen-piece-repair-20261118.md#choosing-a-file-after-reopening) adds SF-03 evidence for two available qualities on one Mac. The matched trial records transferred payload, verified piece reuse, time to ready and the file that actually played.

The [scoreboard outcome trial](scoreboard-outcomes-20261118.md) adds single-match, single-sharer evidence for SF-01 and SF-06. A peer read who moved ahead on a delayed highlight, with both readings in screen order. A second match still lacked enough machine evidence to name the scoring side.

The [native-capture cellular trial](scoreboard-outcomes-20261118.md#native-capture-to-the-cellular-pixel) separates a positive physical 5G playback of a signed clip from a missed automatic post. The phone received zero score clips in the native trial although the Mac displayed both scoreboard values. The complete physical SF-01 journey remains open.

[Replying to a highlight in a busy room](replies-in-busy-rooms-20261118.md) records an SF-01 and SF-07 failure after 224 earlier posts, the corrected conversation view and the scope of its browser check. [Dark scoreboard highlights](dark-scoreboard-highlights-20261118.md) records a native Mac capture and deliberate playback on a physical Pixel over 5G, with both score states in the decoded clip.

[One Spain–England highlight on 5G](replies-in-busy-rooms-20261118.md#from-the-sharing-mac-to-the-pixel-and-a-new-viewer) records the signed score card, deliberate playback on a physical Pixel, an acknowledged reply and a fresh viewer landing at that post. The two earlier omissions and the incomplete host link cleanup remain part of the SF-01, SF-02, SF-06 and SF-07 evidence.

[Reading a score across a gap](score-reading-through-a-gap-20261118.md) records how a viewer can receive a corroborated screen observation while the recording lacks a safe score-change bracket. It contributes to SF-01 and SF-06.

[A score after its video export fails](score-reading-through-a-gap-20261118.md#a-confirmed-change-whose-clip-cannot-be-exported) adds SF-01 and SF-06 evidence for delivering useful text to the connected viewer and a late joiner.

[The host turns shared post links off and on](selected-post-link-without-media-20261118.md#the-host-turns-shared-post-links-off-and-on) records what a member sees when preparing a post, how the same draft becomes shareable again, and the distinction between source permission and new room entry. This contributes to SF-01 and SF-07.

[A football highlight after the sharer leaves](retained-highlight-cellular-20261118.md) records a fresh 5G Pixel receiving a selected post from the sole remaining holder and playing through its natural end. The owner heard football audio. This contributes physical-device evidence to SF-01, SF-02, SF-03 and SF-07. The linked [repair regression](post-reopen-piece-repair-20261118.md#playing-the-repaired-file-to-the-end) separately checks page closure and damaged partials.

[Programme words on an automatic highlight](programme-words-on-highlights-20261118.md) records when the viewer can read source-timed text before requesting the video, when the app withdraws a claim, and why the real Spain–England penalty still needed better recognition.

[Writing a caption for a shared highlight](capture-cue-share-20261118.md) records the automatic recording cue that appeared in a member’s copied post, the corrected share flow, and a blind comparison that rejected shifting the football speech samples.

[Keeping drafts and playback positions when the room is open twice](room-drafts-across-tabs-20261118.md) records a reproducible lost comment, two-tab recovery, and the remaining Safari 26.5 two-publisher check under SF-02 and SF-05.

[Playing a saved highlight on a phone](automatic-local-video-20261118.md) records the SF-01/SF-02 check for Automatic choosing between a complete local copy and a smaller advertised one.

[Recovering playback from a saved copy](video-decoder-recovery-20261118.md) extends the SF-01 and SF-02 deliberate-Play and transfer evidence. It compares which file the viewer decoded and which bytes the peer supplied after an error.

[Returning to a saved video post on cellular](reopen-bookmarked-rendition-20261118.md) records an actual tab closure, a selected-post link, local bytes and deliberate Play under SF-01, SF-02 and SF-05. It distinguishes the single-copy control from a reproducible wrong-file restart when two sizes were saved.

[Two video sharers on iPhone Safari 26.5](two-sharer-safari-confirmation-20261118.md) records source attribution, publisher confirmation, deliberate playback and the surviving publisher under SF-01, SF-02 and SF-05.

[Getting a clip without starting playback](get-and-play-touch-targets-20261118.md) records the transition from an available download to deliberate playback, including a native Safari touch that selected the neighbouring audio button on the first candidate.

[A scoreboard reading in Catch up](screen-score-in-catch-up-20261118.md) records signed readings and manual score reports in the five-item recap, navigation to the source, and preservation of an already-open selection under SF-06.

[Reopening and retrying a saved audio post](local-coordinator-restart-20261114.md#retrying-a-saved-post-with-the-sharer-offline-18-november) adds the canonical no-peer audio recovery and opt-out checks, and a matched temporary storage read failure under SF-02, SF-03 and SF-04.

[Deliberate Get and Play on a physical Pixel](get-and-play-touch-targets-20261118.md#requesting-the-download-on-a-physical-pixel) adds two cellular SF-02 trials. A clip prepared automatically or by tapping Get remained stopped until a separate tap on Play.

[Reading a returning viewer’s saved audio and pictures](local-coordinator-restart-20261114.md#reading-saved-audio-and-pictures-when-a-viewer-returns) records SF-02, SF-03 and SF-05 coverage for a multi-room saved library, scoped media reads and deliberate playback after a retry.

[Saved audio recovery on a physical Pixel](local-coordinator-restart-20261114.md#physical-pixel-with-temporary-storage-enabled-for-the-trial) records SF-02 and SF-05 evidence for cellular peer delivery, the original sharer’s departure, explicit Retry and Play at the saved bookmark, and verified opt-out deletion.
