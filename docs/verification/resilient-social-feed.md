# Resilient social-feed contract and acceptance

Status: accepted owner direction, 13 November 2026. Every acceptance group below is open until its own evidence is recorded. This is an implementation contract, not a qualification result.

## Governing assignment

The owner explicitly assigned the [13 November brief](../goals/2026-11-13-resilient-social-feed/same-end-mk2-social-feed-brief.txt) and [agent goal](../goals/2026-11-13-resilient-social-feed/agent-goal.txt). They replace the earlier continuous-live-audio and automatic-playback completion goal. [ADR 041](../decisions/041-audio-first-goal-pyramid.md#governing-social-feed-assignment-13-november-2026) maps the existing GP identifiers without erasing earlier decisions or results.

Build an automatically populated private feed of finite, coherent posts. Prefer useful, affordable video with relevant text, then audio with relevant text, then an image with relevant text, then worthwhile text alone. A usable lower representation does not wait indefinitely for video. A richer version upgrades the same moment without duplicating it or changing playback intent.

Keep the existing browser-only peer-media foundation, immutable verified objects, forwarding consent, smaller variants, temporary copies and local transcription. No HTTP programme-media origin, web seed, CDN or central media fallback is authorised. Configured encrypted TURN paths remain separately labelled and qualified. The tracker discovers people and holders; it cannot reconstruct absent bytes.

## Post identity and representation

A versioned durable post record must bind room and publisher authority, publisher identity, capture/session identity, stable post/moment identity, per-source ordering, source/event timing and uncertainty, publication time, representation identities and hashes, text provenance and revisions, relationship links and retention/access limits. Receipt time is local observation, not a source clock. Do not silently compare different publishers' programme delays or unsynchronised clocks.

Exactly bound representations of one moment share one post. Similar commentary from different contributors is not automatically a duplicate. Related contributions retain independent authorship and signing authority. Late material says that it is earlier material received now. Corrections retain provenance and revision history. A recap covers only received evidence and declares its coverage; gaps never authorise invented action.

Poster, duration, contributor, event time or honest unknown, publication/arrival information and relevant complete text make a post understandable before Play. Distinguish source transcript, sharer caption and labelled AI summary. Text must relate to that object, not the latest available transcript from another moment. AI receives permitted transcript text and metadata, not programme media or viewer chat. Deterministic collection and useful post creation continue when AI is unavailable.

An image-only action is **Open image**. **Play** is valid only for actual video, audio or an attached animated sequence. No text-to-speech feature is assumed. Earlier successfully loaded imagery stays usable within its retention and access limits.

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
| SF-01 Populated feed | Two authorised sharers; all four formats from incoming peer content; useful complete matching text; richest affordable representation; one stable moment through upgrades. | Open. |
| SF-02 Explicit playback | Silent join, scroll, arrival, upgrade, reconnect, restore, replay and end; explicit Play; one audible owner; switching/pause/mute/per-post progress and drafts preserved through late callbacks. | Open. |
| SF-03 Recovery | Declared short/long breaks; supplier departure during transfer; tracker reconnection/outage separately; close/reopen; verified bytes reused, completed posts, duplication, recovery time and intent measured. | Open. Scoped local partial recovery has been demonstrated; the full interruption envelope remains unqualified. |
| SF-04 Missing holders | Remove every holder of one asset; keep valid context and other posts; waiting/expired/unavailable states truthful; returning holder repairs the same post. | Open. |
| SF-05 Concurrent publishers | Independent authorisation, signing, attribution and fair limits; one publisher pauses/departs while another continues; authorised peers serve real retained copies. | Open. Existing host-only signing is not this result. |
| SF-06 Delayed story | Out-of-order and late contributions, gaps, overlaps, contradictory text and corrections; separate clocks; honest recap coverage; no invented events or automatic starts. | Open. |
| SF-07 Bounded useful use | Predeclared session plus catch-up period, post cadence, storage/queue/processing limits and useful completion/coverage targets; actual intended devices and networks; independent content and usability reviews; participant/owner acceptance. | Open. |

Before each qualification run record exact source/build, devices/browsers, topology and route, session and catch-up length, cadence, rendition sizes, outage and reconnect bounds, retention/storage limits, useful completed-post targets and expected recovery. Preserve failures and unknowns. Do not relax targets after observing failure.

Review actual delivered material with a separate [stream Editor](card-stream-editor.md) and design/usability critic. Record reading, watching and listening independently; mark unperformed checks unreviewed. Source/build checks, exact deployed bytes, synthetic browser journeys, physical devices, separate networks, real-content editorial quality and owner acceptance remain separate. Report every required group as open until direct evidence proves it.

## First implementation slice

First reconcile this contract and deliver one complete peer-fed four-format click-only journey using existing components. Next qualify durable recovery and the versioned post record, then concurrent authorised sharers and the full declared experience. This ordering does not remove later requirements. Earlier continuous-source archives, saved audio returns and live-video promotion are optional historical capabilities, not blockers to this version unless a fault also prevents the new feed or its required recovery.

The [13 November first-journey report](social-feed-first-journey-20261113.md) records the passing local synthetic journeys, retained failures, resolved Editor findings, scoped publication and subsequent public-site trial. It does not close any of the seven full acceptance groups.

The [durable viewing report](durable-viewing-state-20261113.md) records PR #166, the passing local close/reopen case, exact AWS/Pages publication and the public-site capture/prepare/Play check. Per-post intent now has scoped local evidence; independent text persistence, multiple publishers and all full acceptance groups remain open.
