# Same End Mark 2 — alpha

![Same End alpha: continuous sound, delayed video moments and a private group](assets/readme/alpha-overview.svg)

**Share the experience of a live browser tab with people you want beside you, even when a full video stream is too much for the connection.**

Same End is moving from controlled testing into an **invitation-based alpha** at **[www.sameend.com](https://www.sameend.com/)**. It brings shared live sound, short video moments, pictures, transcripts, optional AI commentary and group chat into one private browser room.

Football is the first focus. The wider aim is to help friends, family, colleagues and people with shared interests experience live content together across different devices and connections.

**[Open the alpha](https://www.sameend.com/) · [Report an issue](https://github.com/ezzye/same-end-mark-2/issues/new) · [Read the implementation guide](apps/family-pilot/README.md)**

> Alpha means ready for early users to try and help improve. It does not mean every browser, network or full-length event has been qualified. You need a private room invitation to join. The public homepage currently lets you share a tab and create an unlisted private room, or create the room before sharing. Hosts may list their room and approve invitation requests; a listing does not make its programme public.

## Why try Same End?

A live event is more enjoyable when you can react to it together. A conventional shared video stream can be demanding on the sharer's upload and each viewer's connection. Same End explores a different experience: **keep the shared sound going, deliver video clips next, and add pictures and words when capacity remains.**

- **Stay involved on a constrained connection.** Continuous audio provides the thread of the event, with lighter pictures and words alongside it.
- **See the moments that matter.** Automatically generated clips bring earlier action into the stream without asking the sharer to edit each one.
- **Share the reaction.** Chat sits beside the programme moments, rather than in a separate conversation.
- **Join through a browser.** Viewers use a private invitation on a phone or computer; there is no companion app to install.
- **Help shape the product.** Real household networks, devices and reactions will tell us what laboratory checks cannot: whether this is easy, reliable and enjoyable.

It is especially worth trying with a small group whose connections differ. The alpha is intended for a short, informal trial before relying on it for a whole match.

## See the alpha

![Two actual alpha screenshots: a football replay card and clip playback controls](assets/readme/alpha-screenshots.jpg)

*Actual app screenshots from recorded trials: an archived football fixture in the 6 November replay UI (left), and generated test media in the 7 November playback UI (right). These are not a live room, a new match or a device-compatibility claim. Magenta areas in the test image conceal run-specific text. The replay image predates the latest live-audio controls.*

### Comment beside the action

![Live desktop room: the message composer remains beside the scrolling stream](assets/readme/persistent-chat-desktop.jpg)

![Live narrow layout: the message composer is above Your stream](assets/readme/persistent-chat-mobile.jpg)

*Public-site verification on 8 November 2026 with synthetic messages in an unlisted two-tab room. The desktop editor sticks to the left of the stream; narrower layouts put it above **Your stream**. The same fields retain the draft, name and cursor across arrivals and resizing. The mobile image shows the initial in-flow position; pinned reading was checked separately. These are browser viewport checks, not physical-phone or programme-playback acceptance. See [ADR-044](docs/decisions/044-persistent-room-composer.md) and the [release record](docs/room-composer-release-2026-11-08.md).*

## Audio first, video clips next

![Priority diagram: continuous audio, then delayed video clips, then additional context; continuous video is the higher-bandwidth goal](assets/readme/delivery-priorities.svg)

**Continuous audio is the foundation. Delayed VIDEO CLIPS are the next priority alongside that audio.** Pictures, transcripts and commentary add context after those priorities. Earlier video clips play muted alongside available live audio. Explicitly choosing a sound-only clip changes what you hear; **Back to live** returns to current received sound. With enough capacity, the product goal is continuous video instead of audio-only delivery. The diagram describes that priority and goal; the alpha's current delivery heuristics do not yet enforce the complete hierarchy.

**Smaller media before stopping is also a goal.** Automatically reducing audio bitrate and clip definition before withholding useful sound or video is not yet implemented as a set of selectable renditions. Current whole-object admission and audio-health holds do not establish that behaviour. The [goal and acceptance ledger](docs/decisions/041-audio-first-goal-pyramid.md) separates this work from the released playback and newest-first presentation.

## What the alpha does

| Feature | How it helps |
| --- | --- |
| Continuous peer-to-peer live audio | Keeps a shared account of what is happening while optional video transfers wait. |
| Automatic short video clips | Adds moving pictures without requiring continuous full-video delivery to every viewer. |
| Pictures and sound-only versions of clips | Offers lighter ways to follow a moment when video is slow or unwanted. |
| Automatic English transcription on the sharer's laptop | Gives viewers a readable account; programme audio is not uploaded to a speech service. Recognition can mishear names, scores and context. |
| Optional DeepSeek commentary and clip descriptions | Turns supplied transcript text into labelled context. These are fallible text-based summaries, not independently verified observations of the game. |
| A single automatically following room stream | Brings words, media and chat together; reading, typing and explicit pause retain control. |
| Exclusive sound ownership and **Back to live** | Earlier video remains muted beside live sound; choosing a sound-only clip temporarily changes the soundtrack. Manual selections and pause remain explicit. |
| Photographic homepage and private-room directory | A shared broadcast design makes sharing, creating an unlisted room and sending its link the primary flow. Listed rooms require host approval; atmosphere photos are not programme previews. |
| Peer forwarding and bounded recovery | Willing viewers can help supply media; reconnect attempts can recover some interrupted paths. Forwarding uses their upload. |
| Optional temporary browser clip copies | Can keep retained clips available locally for longer, within expiry and storage limits. This is not a permanent archive. |

The default experience creates moments automatically; nobody needs to act as a central editor. Optional score and note controls are available, but scores are not automatically verified.

**The direction is audio first, with richer media as capacity allows.** The released alpha combines live audio with automatically delivered clips, pictures and text. Seamless automatic switching to continuous full video, perfect event selection and a fully autonomous football director are not completed features. The separate live screen/audio pilot remains documented in the [implementation guide](apps/family-pilot/README.md).

## Try the alpha with a friend

1. **Open [Same End](https://www.sameend.com/).** To watch, open a private invitation or request one from a listed room using your display name and an optional message. Keep the requesting page open; after approval, choose **Join room**. Approval does not reserve a seat. If no rooms are listed, you can still create your own or use a private invitation.
2. **Sharers: use a laptop.** Choose **Share a tab and create private room** in desktop Chrome or Edge, review the transcription/AI choices and enable the tab’s sound-sharing option. Or choose **Create a room without sharing yet**. These public-site controls do not require a private hosting shortcut; operator setup for restricted deployments is covered separately in the [implementation guide](apps/family-pilot/README.md). Keep the sharing laptop awake and this page open.
3. **Invite a small group privately.** Use **Copy private room link** in the host controls. The room starts unlisted. Optionally list it and approve individual requests. The current pilot limit is eight participants including the sharer; anyone holding a valid invitation can join until it expires.
4. **Viewers: open the invitation.** A complete invitation goes straight into the room’s shared feed, with a tuning-in screen while connecting. Use the sound/play control when the browser requires it. Give capture, transcription and peer transfers time to prepare.
5. **Let the stream run.** Watch available clips, read the words and try chat. Scroll to read earlier moments, pause when wanted, and use **Latest** or **Back to live** for their respective navigation and playback actions.
6. **Tell us what happened.** A useful first trial is 10–15 minutes, ideally with one person on another household connection. Please report successful experiences too.

Share only content you are entitled to share. Browser capture does not bypass protected content or grant redistribution rights.

## How it works technically

The working application lives in [`apps/family-pilot`](apps/family-pilot/README.md). The repository also contains the wider Mark 2 architecture and qualification programme; those targets are distinct from released alpha behaviour.

![Architecture diagram separating hosted control metadata from peer-to-peer audio, video clips and pictures](assets/readme/peer-architecture.svg)

*Solid arrows show peer media; dashed lines show hosted control. Willing viewers can also forward verified media to other participants. The diagram is a simplified explanation of the current alpha, not a capacity guarantee.*

### Capture and prepare at the edge

The sharer's browser captures a user-selected tab/screen through browser permission controls. It encodes H.264 video and AAC audio into fragmented MP4. A bounded local recording supplies selected clips, derived pictures and sound-only clips; a separate audio lane carries continuous shared sound.

English speech recognition runs locally on the sharer's laptop. Its model download is approximately 31 MB and uses additional processing and memory. Transcription and optional AI features are enabled by default with disclosure and opt-outs before sharing. When enabled, the DeepSeek gateway receives transcript text for commentary and sampled clip descriptions; it does not receive programme audio, video, pictures or chat.

### Coordinate centrally, distribute between peers

A hosted AWS control plane uses HTTPS, API Gateway WebSockets, Lambda and DynamoDB for room creation, authentication, participant coordination and bounded signalling/metadata. Static application files, fonts and transcription assets are served over HTTPS.

**Programme media travels between participating peers over persistent WebRTC data channels**, using immutable BitTorrent objects. Viewers check source signatures, piece hashes and whole-object integrity before playback or forwarding. This allows viewers holding a useful copy to help distribute it, reducing dependence on the sharer sending every copy alone.

There is no HTTP programme-media origin, CDN media fallback or web seed. TURN-assisted encrypted peer links are permitted by the architecture and would be labelled separately from direct connections, but **no TURN relay is currently configured in this pilot**. Networks that block the available direct peer routes may therefore fail to connect. Peer-to-peer transport is not a promise of anonymity: participants can learn connection information.

### Choose delivery and playback separately

Automatic optional-media delivery uses recent verified peer transfers and a shared allowance. Audio-health checks can hold new automatic video/picture requests to protect the sound path. These are conservative heuristics, not a broadband speed test or a guarantee that audio will never stall. All peer lanes still share the actual connection.

The player separately manages live sound, video clips and sound-only clips. Downloading a clip does not take over the sound. Reading, typing, manual choices and pause are preserved across new arrivals; bounded recovery tries to restore useful paths. A connected coordinator or received metadata is not treated as proof of decoded pictures or audible sound.

## Alpha limits worth knowing

- **Small rooms and bounded retention.** Rooms normally last four hours. Up to 64 signed clip cards are retained for at most thirty minutes; their media can disappear sooner if no peer retains a copy. Closing the sharer's browser stops its capture.
- **Browser and network support varies.** Start with a current desktop Chrome on the sharing laptop. Phones are viewer/chat clients; this is not a claim that every phone or browser works. See [device support](docs/device-support.md).
- **AI and transcription make mistakes.** A misheard score or name can propagate into commentary. Automatic selection can miss an event or choose an unhelpful moment. AI is labelled and optional.
- **This is not exact watch-together synchronisation.** Received sound, an earlier clip, broadcast delay, sharing time and the match clock are different things.
- **Data and battery still matter.** Audio, media downloads, retries, model preparation and optional forwarding consume resources. Delivery allowances are not a mobile-data cap.
- **Persistence is limited.** Automatic operation while the room is active does not imply an always-on service or permanent match history.
- **Real-world acceptance is still open.** The 7 November automatic-viewing release passed scoped component, native-browser and public-service checks with generated media on one Mac. Separate-home networks, physical-device breadth, physical listening, screen readers, full-match stability and large audiences remain unqualified.

See the [released audio foundation](docs/decisions/037-audio-now-timeline.md), [automatic-viewing release record](docs/decisions/039-lean-back-media.md) and [card-stream release evidence](docs/card-stream-release-2026-11-06.md) for what was actually checked. [Transcript-led event selection](docs/decisions/038-transcript-led-moments.md) is separate candidate work, not a released capability.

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

The overall qualification workflow remains failed: the broader peer lean-back and programme-capture gates stopped on resource telemetry before their target observations. The release decision accepts only the targeted frontend alpha slice; programme-peer regression risk remains unqualified, with earlier failed receipts and the numbered acceptance contract retained.

![Actual live room: synthetic check 4 above checks 3, 2 and 1, with the unsent draft retained](assets/readme/newest-first-live.jpg)

Public frontend check with synthetic messages, 8 November 2026. Programme-playback qualification remains separate.

### Persistent room composer

A [composer layout update](docs/decisions/044-persistent-room-composer.md) keeps one message editor beside the stream on desktop and above **Your stream** on mobile. It preserves the same input, name and Send controls across resizing. [Source, browser and release evidence](docs/room-composer-release-2026-11-08.md) records current qualification and publication status.
