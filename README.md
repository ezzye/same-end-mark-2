# Same End Mark 2 — alpha

![Same End alpha: buffered source sound, delayed video moments and a private group](assets/readme/alpha-overview.svg)

**Share the experience of a live browser tab with people you want beside you, even when a full video stream is too much for the connection.**

Same End is moving from controlled testing into an **invitation-based alpha** at **[www.sameend.com](https://www.sameend.com/)**. It brings buffered source sound, short video moments with their own sound, pictures, transcripts, optional AI commentary and group chat into one private browser room.

Football is the first focus. The wider aim is to help friends, family, colleagues and people with shared interests experience live content together across different devices and connections.

**[Open the alpha](https://www.sameend.com/) · [Report an issue](https://github.com/ezzye/same-end-mark-2/issues/new) · [Read the implementation guide](apps/family-pilot/README.md)**

> Alpha means ready for early users to try and help improve. It does not mean every browser, network or full-length event has been qualified. You need a private room invitation to join. The public homepage currently lets you share a tab and create an unlisted private room, or create the room before sharing. Hosts may list their room and approve invitation requests; a listing does not make its programme public.

## Why try Same End?

A live event is more enjoyable when you can react to it together. A conventional shared video stream can be demanding on the sharer's upload and each viewer's connection. Same End explores a different experience: **keep the shared sound going, deliver video clips next, and add pictures and words when capacity remains.**

- **Stay involved on a constrained connection.** Nearly continuous buffered audio provides the thread of the event. Highlights can play their own sound, then return to the source position you left.
- **See the moments that matter.** Automatically generated clips bring earlier action into the stream without asking the sharer to edit each one.
- **Share the reaction.** Chat sits beside the programme moments, rather than in a separate conversation.
- **Join through a browser.** Viewers use a private invitation on a phone or computer; there is no companion app to install.
- **Help shape the product.** Real household networks, devices and reactions will tell us what laboratory checks cannot: whether this is easy, reliable and enjoyable.

It is especially worth trying with a small group whose connections differ. The alpha is intended for a short, informal trial before relying on it for a whole match.

## See the alpha

![Two actual alpha screenshots: a football replay card and clip playback controls](assets/readme/alpha-screenshots.jpg)

*Actual app screenshots from recorded trials: an archived football fixture in the 6 November replay UI (left), and generated test media in the 7 November playback UI (right). These are not a live room, a new match or a device-compatibility claim. Magenta areas in the test image conceal run-specific text. Both images predate the 11 November buffered-sound controls and saved-position return, and the 12 November receiver feed that hides media until native readiness. They illustrate earlier trials, not today's placeholder or progress-card behaviour.*

### Comment beside the action

![Live desktop room: the message composer remains beside the scrolling stream](assets/readme/persistent-chat-desktop.jpg)

![Live narrow layout: the message composer is above Your stream](assets/readme/persistent-chat-mobile.jpg)

*Public-site verification on 8 November 2026 with synthetic messages in an unlisted two-tab room. The desktop editor sticks to the left of the stream; narrower layouts put it above **Your stream**. The same fields retain the draft, name and cursor across arrivals and resizing. The mobile image shows the initial in-flow position; pinned reading was checked separately. These are historical browser viewport checks, not physical-phone or programme-playback acceptance; their sound controls predate the 11 November update. See [ADR-044](docs/decisions/044-persistent-room-composer.md) and the [release record](docs/room-composer-release-2026-11-08.md).*

## Audio first, video clips next

![Delivery and listening diagram: receive source audio, hold its listening position for a sounding clip, then resume; enrichment and continuous-video goals](assets/readme/delivery-priorities.svg)

**Source audio is the foundation; delayed VIDEO CLIPS are the next delivery priority.** The current retained-audio path keeps receiving source sound while a playable highlight takes over with its own recorded sound. At takeover, the source listening position is saved and paused. When the clip ends or stops, eligible source playback resumes from that saved position at normal speed. Repeated highlights therefore add delay rather than deliberately skipping unheard source audio. Only one soundtrack owns the output; mute and deliberate pause remain authoritative.

This is nearly continuous buffered listening, with brief planned or network interruptions, not a guarantee of an uninterrupted waveform. **Back to sound** returns to the saved position when available; a legacy path may instead return near the latest playable sound and jump ahead. Pictures, transcripts and commentary remain lower delivery priorities. Seamless promotion to continuous video and enforcement of the complete shared-capacity hierarchy remain goals.

**Smaller video clips are now a released first step.** The sharer's laptop can prepare one optional 320×180, 15 fps copy when it saves bytes. Each viewer automatically chooses an available original or smaller copy using achieved transfer performance; both belong to one moment. The smaller video copy keeps its AAC packets unchanged. Separately, supported source-audio paths now offer automatic selection between AAC 96 kbit/s and AAC 48 kbit/s mono using verified delivery and playback health. This is a released step towards smaller media before withholding it, not completion of the full bandwidth hierarchy. See the [9 November release evidence](https://github.com/ezzye/same-end-mark-2/pull/121) alongside the [goal and acceptance ledger](docs/decisions/041-audio-first-goal-pyramid.md).

## What the alpha does

| Feature | How it helps |
| --- | --- |
| Buffered peer-to-peer source audio with supported AAC quality selection | Keeps receiving while highlights play, with local selection of supported 96 kbit/s or 48 kbit/s mono audio. |
| Automatic short video clips and optional smaller copies | Adds moving pictures without continuous full-video delivery; automatic per-viewer selection can use a smaller verified copy when available. |
| Pictures and sound-only versions of clips | Offers lighter ways to follow a moment when video is slow or unwanted. |
| Automatic English transcription on the sharer's laptop | Groups completed text into chronological passages, with unfinished text in an optional disclosure and possible gaps labelled. Recognition does not upload programme audio to a speech service; names, scores and context can still be misheard. |
| Optional DeepSeek commentary and clip descriptions | Turns supplied transcript text into labelled context. These are fallible text-based summaries, not independently verified observations of the game. |
| A newest-first room stream showing usable received media | Video and audio cards wait for exact-source native readiness; pictures wait for successful loading. Longer transcript passages and chat share the stream; reading, typing and pause retain control. |
| Exclusive sound ownership and saved-position return | A playable highlight can use its recorded sound, then return to retained source audio where you left it. Global sound controls, manual choices and pause remain explicit. |
| Photographic homepage and private-room directory | A shared broadcast design makes sharing, creating an unlisted room and sending its link the primary flow. Listed rooms require host approval; atmosphere photos are not programme previews. |
| Peer forwarding and bounded recovery | Willing viewers can help supply media; reconnect attempts and bounded retained clip progress can recover some interrupted transfers. Forwarding uses their upload. |
| Connection and transfers panel | Separates room/peer state, recent content-channel traffic, saved-copy indexes and local playback progress, without treating connection or sent bytes as proof of playback. |
| Default-on temporary browser copies, with an off/delete choice | Saves complete original/smaller clips and supported programme audio actually received or created here. Verified saved audio and the last heard position can support reopening within the active room. This is not a permanent or complete archive. |

The default experience creates moments automatically; nobody needs to act as a central editor. Optional score and note controls are available, but scores are not automatically verified.

**The direction is audio first, with richer media as capacity allows.** The released alpha combines buffered audio with automatically delivered clips, pictures and text. Seamless automatic switching to continuous full video, perfect event selection and a fully autonomous football director are not completed features. The separate live screen/audio pilot remains documented in the [implementation guide](apps/family-pilot/README.md).

The [13 November resilient social-feed brief](docs/goals/2026-11-13-resilient-social-feed/README.md) proposes a private multi-sharer feed with explicit playback and delayed material. It is a published brief for assignment, not implemented behaviour or evidence that the running app's goal has changed.

## Try the alpha with a friend

1. **Open [Same End](https://www.sameend.com/).** To watch, open a private invitation or request one from a listed room using your display name and an optional message. Keep the requesting page open; after approval, choose **Join room**. Approval does not reserve a seat. If no rooms are listed, you can still create your own or use a private invitation.
2. **Sharers: use a laptop.** Choose **Share a tab and create private room** in desktop Chrome or Edge, review the transcription/AI choices and enable the tab’s sound-sharing option. Or choose **Create a room without sharing yet**. These public-site controls do not require a private hosting shortcut; operator setup for restricted deployments is covered separately in the [implementation guide](apps/family-pilot/README.md). The browser is asked to suppress the original tab's local sound, but it may ignore that request. Same End can play captured sound locally only for a confirmed browser-tab capture; local playback stays quiet for screen/window or unknown capture types while remote sharing continues. See [sharing-laptop playback](apps/family-pilot/docs/host-playback.md). Keep the sharing laptop awake and this page open.
3. **Invite a small group privately.** Use **Copy private room link** in the host controls. The room starts unlisted. Optionally list it and approve individual requests. The current pilot limit is eight participants including the sharer; anyone holding a valid invitation can join until it expires.
4. **Viewers: open the invitation.** A complete invitation goes straight into the room’s shared feed, with a tuning-in screen while connecting. Use the sound/play control when the browser requires it. Give capture, transcription and peer transfers time to prepare.
5. **Let the stream run.** Watch available clips, read the words and try chat. **Enable sound** / **Mute sound** apply to the whole stream. Use **Latest** for stream navigation and **Back to sound** for the displayed sound-return behaviour; after the source ends the label can become **Back to final sound** or **Back to stream**. Reading, manual choices and deliberate pause retain control. A conditional sound-choice prompt can reveal **Follow current shared sound**; opening the choice does not confirm it. Read its skip warning before confirming, because this can discard unheard saved commentary.
6. **Return or clear your copies deliberately.** Temporary copies are attempted automatically unless you previously turned them off. Closing the page retains successfully saved copies; reopen the private invitation to rejoin the active room and attempt saved-position restoration. **Leave**, storage off and deletion clear this room's local copies; other participants may retain theirs. Browser storage denial, eviction, missing data or room expiry can prevent restoration.
7. **Tell us what happened.** A useful first trial is 10–15 minutes, ideally with one person on another household connection. Please report successful experiences too.

Share only content you are entitled to share. Browser capture does not bypass protected content or grant redistribution rights.

## How it works technically

The working application lives in [`apps/family-pilot`](apps/family-pilot/README.md). The repository also contains the wider Mark 2 architecture and qualification programme; those targets are distinct from released alpha behaviour.

![Architecture diagram separating hosted control metadata from peer-to-peer audio, video clips and pictures](assets/readme/peer-architecture.svg)

*Solid arrows show peer media; dashed lines show hosted control. Willing viewers can also forward verified media to other participants. The diagram is a simplified explanation of the current alpha, not a capacity guarantee.*

### Capture and prepare at the edge

The sharer's browser captures a user-selected tab/screen through browser permission controls. It encodes H.264 video and AAC audio into fragmented MP4. A bounded local recording supplies selected clips, derived pictures and sound-only clips; a separate peer-audio path carries source sound and can supply supported AAC renditions. The viewer's bounded retained-audio store separates reception from the position already heard.

English speech recognition runs locally on the sharer's laptop. Its model download is approximately 31 MB and uses additional processing and memory. Transcription and optional AI features are enabled by default with disclosure and opt-outs before sharing. When enabled, the DeepSeek gateway receives transcript text for commentary and sampled clip descriptions; it does not receive programme audio, video, pictures or chat.

### Coordinate centrally, distribute between peers

A hosted AWS control plane uses HTTPS, API Gateway WebSockets, Lambda and DynamoDB for room creation, authentication, participant coordination and bounded signalling/metadata. Static application files, fonts and transcription assets are served over HTTPS.

**Programme media travels between participating peers over persistent WebRTC data channels**, using immutable BitTorrent objects. Viewers check source signatures, piece hashes and whole-object integrity before playback or forwarding. This allows viewers holding a useful copy to help distribute it, reducing dependence on the sharer sending every copy alone.

There is no HTTP programme-media origin, CDN media fallback or web seed. TURN-assisted encrypted peer links are permitted by the architecture and would be labelled separately from direct connections, but **no TURN relay is currently configured in this pilot**. Networks that block the available direct peer routes may therefore fail to connect. Peer-to-peer transport is not a promise of anonymity: participants can learn connection information.

### Choose delivery and playback separately

The coordinator supplies validated delivery settings once at page startup; each receiving browser makes its own automatic decisions using recent verified peer transfers and playback health. Active pages do not poll for policy changes, and the coordinator does not allocate the room's upload capacity or select one quality for everyone.

The sharer can prepare a separately signed smaller clip in a bounded local worker. Viewers verify its binding to the original moment and its bytes before playback or forwarding; it does not create a duplicate card. Unsupported or failed preparation leaves the original path available. Verified partial downloads can be retained within existing limits across supported holds, timeouts and recovery. At a settled automatic retry, an authenticated smaller copy may replace a held original when its full payload costs less than the original's verified remaining payload; original progress is retained until the smaller copy is verified and committed. Normal admission and sound protection still apply. Partial transfers are not made persistent by temporary disk copies.

For finite clips, pictures and recorded audio excerpts, supplier choice considers locally queued requests and completed hash-verified delivery history. This is a local estimate, not a central tracker allocation or a promise of faster Internet delivery; ordinary source-audio ordering remains separate.

A session-local sender scheduler gives live audio, saved-position audio repair, control and chat priority before optional object data is handed to WebRTC. Audio-health checks can also hold automatic optional-media requests. These measures cannot pre-empt bytes already in the network, measure spare broadband capacity or guarantee uninterrupted sound. All peer lanes still share the actual connection.

The player separately manages source sound, video clips and sound-only clips. Downloading or preparing a clip does not take over sound. A sounding clip must start successfully and reserve retention headroom before holding the source cursor and borrowing the output. Retained source audio resumes at its saved position when available; native playback progress is required before the interface describes sound as playing. A new source or recovery that would discard unheard saved audio requires an explicit viewer choice.

Same-room recovery preserves retained audio and intent. Its bounded network retries can renew after a completed, remotely verified current-room audio transfer; cache-only or partial transfers do not renew them. Reading, typing, manual choices and pause remain separate from connection state. A connected coordinator or received metadata is not proof of decoded pictures or audible sound.

For troubleshooting, expand **Connection and transfers**. Its recent rates cover observed content-channel traffic, not total network usage or available bandwidth. Saved-copy figures are local indexes, not a fresh integrity scan or a catalogue of everyone else's storage. The panel is read-only and does not change retries. See the [measurement boundaries](apps/family-pilot/docs/transfer-dashboard.md).

### Temporary storage and returning to a room

Under the default-on preference, the browser attempts to save supported verified media locally after authenticated attachment; explicit off/delete choices are remembered where settings allow. Programme audio and its committed heard position are separate from clip storage. Rejoining can restore that position and repair missing authorised audio from a current peer that still holds it, even after the original sharer has left. The source's private signing key is not persisted. Stored provenance never replaces fresh room membership or fetch permission.

Storage failure is visible and does not turn this into a cloud archive. A missing saved position must not silently become a jump forward; retry or an explicit current-source choice may be needed. See the [durable-audio contract](docs/decisions/051-durable-room-audio.md) and [clip-storage history and later increments](docs/decisions/015-temporary-clip-storage.md).

## Alpha limits worth knowing

- **Small rooms and bounded retention.** Rooms normally last four hours. Up to 64 signed clip cards are retained for at most thirty minutes; their media can disappear sooner if no peer retains a copy. Closing the sharer's browser stops its capture.
- **Browser and network support varies.** Start with a current desktop Chrome on the sharing laptop. Phones are viewer/chat clients; this is not a claim that every phone or browser works. See [device support](docs/device-support.md).
- **AI and transcription make mistakes.** A misheard score or name can propagate into commentary. Automatic selection can miss an event or choose an unhelpful moment. AI is labelled and optional.
- **This is not exact watch-together synchronisation.** Received sound, an earlier clip, broadcast delay, sharing time and the match clock are different things.
- **Data and battery still matter.** Audio, media downloads, retries, model preparation and optional forwarding consume resources. Preparing smaller clips adds work on the sharer's laptop; availability and savings vary. Delivery allowances are not a mobile-data cap.
- **Persistence is temporary and incomplete.** Browser-managed IndexedDB can retain complete original/smaller video copies and supported source audio with its last heard position. Audio has separate logical limits of 64 MiB per room / 128 MiB across rooms, additive to the clip store's 32 MiB per room / 128 MiB across rooms. Browser eviction, quota, expiry and unavailable peers can leave gaps. Pictures, separate sound-only clips, chat, transcripts and unfinished transfers are not covered by this archive. Fresh membership and serving permission are required for peer repair; this is not unlimited rewind, an offline library or all-room catch-up.
- **Real-world acceptance is still open.** A new local trial applied one shared 65,000-byte/s application-egress budget to the sharer. Two automatic 30-second sounding clips completed, with saved-position returns and same-context reopening. This is not a WAN minimum-speed result: RTT/loss were not emulated, enrichment was off, and final stored coverage does not establish that every byte was durable before reopening. Physical hearing, real-device/network behaviour, editorial quality, full-event endurance and owner acceptance remain open.

See the [released audio foundation](docs/decisions/037-audio-now-timeline.md), [automatic-viewing release record](docs/decisions/039-lean-back-media.md) and [card-stream release evidence](docs/card-stream-release-2026-11-06.md) for what was actually checked. [Transcript-led event selection](docs/decisions/038-transcript-led-moments.md) is separate candidate work, not a released capability.

- **Known interface limits.** Reviewed trials still show floating playback controls overlapping an in-card Pause control, low-contrast host-card text and clipped narrow chat text. A previous desktop sticky-composer check also failed; the cause remains unresolved. Later hosted checks did not execute because GitHub reported an account payment/spending restriction, so they provide no passing qualification.

## Feedback: help us make the alpha useful

**If you have repository access, [open a GitHub issue](https://github.com/ezzye/same-end-mark-2/issues/new).** Use a title beginning with `Alpha feedback:`, `Bug:` or `Suggestion:`. If you cannot access issues, send your feedback privately to the person who invited you and ask them to pass it to the organiser.

Please include:

- What you tried, what you expected and what actually happened.
- Whether you were sharing or viewing; device, operating system and browser/version.
- Wi-Fi or mobile data, and whether the participants were on the same or different networks.
- Approximate date/time and trial duration; whether sound, pictures, clips, words and chat worked.
- Whether it recovered, and what you pressed before or after the problem.
- What made it enjoyable or frustrating, and the one change most likely to make you use it again.

Redacted screenshots or a short sequence of steps help. **Do not post room invitations, hosting shortcuts, access keys, raw connection diagnostics, private addresses, personal conversations or programme recordings.** Describe a connection failure first; the organiser can arrange a safe diagnostic follow-up.

We particularly want to know: **could you follow the event, feel part of the group, and use it without someone constantly fixing things?**

---

## For contributors and technical reviewers

The following documents retain the architecture, evidence and development detail behind the alpha.

## Start here

| Document | Purpose |
|---|---|
| [Revised social-feed goal for assignment](docs/goals/2026-11-13-resilient-social-feed/README.md) | Original brief plus current supporter-feed design/steering and copy-ready agent goal; implementation and qualification tracked separately |
| [Architecture](docs/architecture.md) | Components, responsibilities, media path, trust and failure boundaries |
| [Lessons learned](docs/lessons-learned.md) | Failures and corrections that the new design must address |
| [Evidence ledger](docs/evidence/mark1-evidence-ledger.md) | Twenty-three scoped evidence records, including unsuccessful and unverified results |
| [Requirements](docs/requirements.md) | Forty numbered requirements, with strict P2P and browser-only scope |
| [Architecture decisions](docs/decisions/README.md) | Chosen direction and tradeoffs, including immutable torrents, signed heads, traversal and playout |
| [Protocol and schemas](specs/protocol.md) | Exact message shapes, units, limits, signatures, reusable peer sessions and control contracts |
| [Build roadmap](docs/build-roadmap.md) | A coherent module plan and qualification gates before product development |
| [Verification plan](docs/verification-plan.md) | Thirty-three planned tests and the evidence required before claims or release |
| [Traceability](docs/traceability.md) | Requirements mapped to lessons, decisions, contracts and tests |
| [Open decisions](docs/open-decisions.md) | Fixed owner choices, proposed experiment parameters and remaining release decisions |

Read the evidence before carrying forward a Mark 1 assumption. The pinned source baseline is `ezzye/same-end` commit `762cf3dc667afa4377e3b559cd3218c83084d42a`. Private local reports are not included. Their sanitized provenance and limits are recorded in [the structured ledger](docs/evidence/experiments.json); this is not an archive of every historical diagnostic or chat.

## Supporting specifications

- [Primary browser media pipeline](docs/media-pipeline.md): one source-to-output path, separate encoder/viewer qualification and verified MSE/MMS append.
- [Immutable media and BitTorrent](docs/media-and-bittorrent.md): actual BT wire exchange, live indexing, source authenticity, retention and browser/backend interoperability.
- [Connectivity and recovery](docs/connectivity-and-recovery.md): fresh ICE credentials, globally bounded negotiation, handover and useful-path verification.
- [Capacity and quality](docs/capacity-and-quality.md) and [resource model](docs/resource-model.md): measured fan-out, bitrate adaptation, buffering, bandwidth and relay accounting.
- [State and interfaces](docs/state-and-interfaces.md): separate connectivity, verified media, decode/output and user intent.
- [Device support](docs/device-support.md), [security and privacy](docs/security-and-privacy.md), [operations](docs/operations.md) and [primary references](docs/references.md).
- [Acceptance matrix](docs/acceptance-matrix.csv): every requirement mapped to future tests; planned results remain planned.

The mandatory five-minute synchronization delay is removed from ordinary playback. Optional watch-together timing is a separate policy. Buffer displays distinguish audio from video, and waiting UI must expose progress without covering a working picture. A connected tracker, relay allocation or full audio buffer never establishes that video is rendering.

The largest technical qualification risk is transferring many short immutable torrents without creating a new peer connection and TURN allocation for each object. The proposed adapter reuses authenticated neighbor sessions and carries unchanged BT wires over bounded logical streams. **The wider T033 qualification remains required; the limited alpha does not establish it.** Stock WebTorrent support for that pooling is not assumed.

## Check this documentation

Use Python 3.11 or later in an isolated environment:

```sh
python3 -m venv .local/venv
.local/venv/bin/python -m pip install -r requirements-dev.txt
.local/venv/bin/python tools/validate_docs.py
```

The check validates schemas and synthetic examples, invalid-input controls, a public Ed25519/JCS vector, internal links, ID coverage, the acceptance matrix and a limited privacy scan. It performs no network or device tests. It cannot certify the architecture, production cryptography, media decoding, real TURN fallback or universal browser compatibility. [Baseline validation](docs/baseline-validation.md) records the actual checks performed for this documentation release.

Change requirements, contracts, decisions and acceptance mappings together. Preserve failed experiments and corrections. Follow [AGENTS.md](AGENTS.md) before implementation; do not substitute weaker transports or successful fixtures for real end-to-end evidence.

## Site-wide broadcast design

The homepage, invitation entry, host controls and joined room share a dark broadcast palette, self-hosted fonts and pinned real photographs. The main flow is **share a tab → create a private room → copy its invitation**. Room cards use labelled atmosphere photography, never public previews of private media. See the [8 November design and release record](docs/sitewide-design-release-2026-11-08.md) for implementation, review, deployment evidence and limits.

### Newest-first stream

Newest accepted moments now appear at the top, with stable reading, typing and selected-media anchors and **Back to latest** navigation to the top. Clip attachments remain with their parent and surviving cards/players update in place. PR [#118](https://github.com/ezzye/same-end-mark-2/pull/118), merged at `cc625e3d6996b51fe39e70a101b26f7d0079f83d`, publishes the feature-qualified frontend alpha while retaining the sitewide design.

The [release record](docs/newest-first-release-2026-11-08.md) ties final source `7001c93fdddeb84fd4a79402195b8751ee030eb7` to the native checks, separate design/Editor review, exact public asset readback and the public trial's actual scope. Controlled desktop and 390-pixel browser cases, real local peer chat and the separate existing peer-media regressions are distinct evidence. Physical phone behaviour, separate-household networks, physical listening and full-event acceptance remain open. [Implementation and acceptance contract](docs/decisions/043-newest-first-stream.md).

For the 8 November release, the overall qualification workflow failed: broader peer lean-back and programme-capture gates stopped on resource telemetry before their target observations. That release accepted only the targeted frontend slice. Those failures remain recorded; the later [adaptive-clip release](https://github.com/ezzye/same-end-mark-2/pull/121) supplies new, separately scoped programme-peer evidence rather than changing the earlier result.

![Actual live room: synthetic check 4 above checks 3, 2 and 1, with the unsent draft retained](assets/readme/newest-first-live.jpg)

Public frontend check with synthetic messages, 8 November 2026. Programme-playback qualification remains separate.

### Persistent room composer

A [composer layout update](docs/decisions/044-persistent-room-composer.md) keeps one message editor beside the stream on desktop and above **Your stream** on mobile. It preserves the same input, name and Send controls across resizing. [Source, browser and release evidence](docs/room-composer-release-2026-11-08.md) records current qualification and publication status.


### Adaptive clips and protected sound

PR [#121](https://github.com/ezzye/same-end-mark-2/pull/121), merged on 9 November at `829bbf91c9f3959dbfdc1e3393af76a961a9fe85`, released smaller-copy preparation/selection, bounded verified download progress, shared sender priority and startup delivery settings. The [selection design](docs/decisions/047-automatic-smaller-clip-selection.md) and [policy design](docs/decisions/045-startup-delivery-policy.md) retain their earlier candidate-stage wording; the PR records subsequent qualification and publication. AWS functions were updated and [Pages publication](https://github.com/ezzye/same-end/commit/4d0bfe477ea9a756fd034c51a3927f59f6432f1d) passed its workflow and 27-asset readback.

Seventeen fresh local browser entries passed their recorded scopes. A short two-viewer synthetic trial separately verified smaller-copy peer delivery; the longer matched constrained-path comparison used originals only. The public generated-media trial covered anonymous tab sharing and room creation, listing, invitation request, refusal before approval, host approval and joining, moving peer video, decoded live tone during the sampled video interval, natural clip end and chat. Earlier failed trials remain retained. ASR/AI were disabled and provider requests blocked; the phone-sized video was in view after a recorded scroll. These observations do not establish unattended unscrolled following, human hearing, physical phones, separate networks, real-football quality or a whole match.

PR [#122](https://github.com/ezzye/same-end-mark-2/pull/122), merged on 10 November, subsequently permits generated capture workers in the application security policy. Its [Pages publication](https://github.com/ezzye/same-end/commit/c5e540ac6e63c6ff9e70747350946adf9c07e734) retains the same application and rendition-worker bytes. Public HTML and those executable assets matched the current manifest on 10 November; that static readback is separate from a new capture/playback trial.


### Buffered sound, sounding clips and audio recovery — 11 November

PR [#123](https://github.com/ezzye/same-end-mark-2/pull/123) released retained source audio, sounding highlights with saved-position return, supported automatic AAC quality selection and bounded recovery improvements. PR [#124](https://github.com/ezzye/same-end-mark-2/pull/124) then corrected the sound-state and return-control wording. Source `899c01b5c4aa9ce52fc7afa3c7ad388f28d31719` is published through [Pages commit `7e64a0a`](https://github.com/ezzye/same-end/commit/7e64a0ad62ee8ff742d43dc6dc58388c68f75530); the release records distinguish AWS/package checks, Pages checkout evidence and exact public assets. Public HTML and application bytes matched the manifest on 11 November.

The reviewed current-source same-Mac trial completed two automatic 30-second sounding clips, held/resumed source positions and accumulated delay. Separate paused and listening cases exercised eight-second coordinator interruptions and recovery. An earlier focused trial observed AAC48 → AAC96 → AAC48 handovers; it retains its earlier source scope. Publication separately passed twelve coordinator protocol checks, including public creation, listing, refusal before approval and approved joining. None of these observations establishes physical hearing, a lossless waveform, every-network recovery, physical-family-device support or full-match endurance.

The [retained-audio design](docs/decisions/049-preserved-programme-audio.md), [history-repair design](docs/decisions/050-audio-history-repair.md) and superseding section of the [goal ledger](docs/decisions/041-audio-first-goal-pyramid.md) retain earlier candidate stages and failed experiments. Use the merged PR release records for subsequent publication and qualification scope. The broader director, match-context and continuous-video goals remain open.


### Temporary persistence and usable receiver feed — 11–12 November

PRs [#125](https://github.com/ezzye/same-end-mark-2/pull/125), [#126](https://github.com/ezzye/same-end-mark-2/pull/126), [#127](https://github.com/ezzye/same-end-mark-2/pull/127) and [#128](https://github.com/ezzye/same-end-mark-2/pull/128) added held-download fallback, default-on temporary storage, smaller-clip persistence and saved programme audio. Later repairs separately addressed restore reserve, saved-audio scheduling, native player reconstruction, sound-gesture preparation and refused discovery. Their release records preserve failed runs and each check's scope. The focused full-browser restart/peer-repair component observation is distinct from the later full-app same-context page-reopening journeys.

PR [#139](https://github.com/ezzye/same-end-mark-2/pull/139), merged at `13ebd5cafef9de7477873f4f5daae6c7c4fe1d6b`, changes the receiver presentation: exact-source native readiness before video/audio cards appear, successful image loading before picture reveal, fewer empty waiting decorations and longer grouped transcript passages. Downloads prepare in the background without taking sound ownership. See [ADR-056](docs/decisions/056-received-content-feed.md). Native readiness remains separate from actual moving frames or audible sound.

The controlled local journey passed two automatic sounding clips, saved-position returns, deliberate pause and same-context reopen/rejoin. An intermittent earlier retained-audio failure remains unclassified; its absence in the final run does not explain it. [Frontend publication `3b58731`](https://github.com/ezzye/same-end/commit/3b5873141fb9aad7cbbf81e9087c7c01eef2c6be) serves the updated app; public HTML and executable bytes matched the manifest on 12 November. Public configuration still enables room creation with eight participants, and the directory responded with no listed rooms. These static/control checks are separate from post-publication programme playback, physical listening and real-device/network acceptance.


### Sharing-laptop sound and reconnect evidence — 12–13 November

Released changes include chronological transcript passages ([#142](https://github.com/ezzye/same-end-mark-2/pull/142)), a browser request to quiet original-tab playback ([#143](https://github.com/ezzye/same-end-mark-2/pull/143)), sharing-laptop playback ([#146](https://github.com/ezzye/same-end-mark-2/pull/146)), the read-only transfer panel ([#147](https://github.com/ezzye/same-end-mark-2/pull/147)) and prominent explicit sound choices ([#157](https://github.com/ezzye/same-end-mark-2/pull/157)). Capture hints and synthetic layout checks do not prove physical silence, hearing or physical-phone usability. Earlier host and composer qualification failures remain recorded.

The latest application repair, [#158](https://github.com/ezzye/same-end-mark-2/pull/158), paces archive admission when reconnecting audio arrives before its proofs, without changing authority or storage limits. Source `db6256a8b8de45c8a0ddf44ad990e765e01a46a1` is published through [Pages `49e0c01`](https://github.com/ezzye/same-end/commit/49e0c01b111029c916717ca3c39441355dfdebb4). The later [#160 constrained-profile trial](https://github.com/ezzye/same-end-mark-2/pull/160) used the same application bytes: two complete clips began 20.013 and 15.523 seconds after their offers, with a maximum observed start gap of 55.982 seconds. It adds scoped local evidence, not a new app deployment, a guaranteed cadence or a complete GP-gate pass. The [goal ledger](docs/decisions/041-audio-first-goal-pyramid.md) retains the full conditions, failed baselines and known UI issues.
