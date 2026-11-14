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

The [audio close-and-reopen trial](local-coordinator-restart-20261114.md#reopening-a-received-audio-post-after-the-sharer-leaves) qualifies default disk retention and user deletion of one owner audio post after the sole supplier leaves, with fresh room admission, zero remaining peers and deliberate playback on a Mac. That close-and-reopen result is local; canonical durable-audio verification is not established by it. SF-03 stays open for other source authorities, receiver devices and network profiles.
