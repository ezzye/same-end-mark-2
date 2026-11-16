# Same End Mark 2 — alpha

![Same End: a private peer-to-peer feed with automatic posts and explicit playback](assets/readme/alpha-overview.svg)

**Bring your people into a private room: share moments, follow the conversation and choose what to play.**

[Open Same End](https://www.sameend.com/) · [Report an issue](https://github.com/ezzye/same-end-mark-2/issues/new) · [Implementation guide](apps/family-pilot/README.md)

Same End is a browser-based alpha for private supporter groups, friends and family. A sharing laptop turns a selected tab into finite video, audio and picture posts with source-related words. Members add their own posts and replies; approved additional sharers can contribute independent captures. Football is the first focus. The **DeepSeek Editor** turns permitted source words into signed, source-linked reports and can develop a post marked **Updated** as the story unfolds.

**Preparation is automatic; playback is your choice.** Joining, scrolling, new posts, upgrades, reopening and another post ending do not start sound or video. Press **Play** on the post you want. A richer representation upgrades the same moment, rather than creating another card or taking over your listening. **Catch up** offers a source-linked selection from posts your device has received, with corrections and gaps kept visible; opening it does not start playback or invent missing play.

> This is an early alpha, not a qualified whole-match service. Start with a small, short trial. Direct shared-post links admit ordinary participants without host approval; they do not grant publishing, administration or permission to export another person's media. Share links deliberately with the people you intend to admit. Saving a listing with the new public-entry notice also lets homepage visitors join; keep a room unlisted if you want entry through deliberately shared links.

## Why try it?

- **Stay involved without a full live-video stream.** Useful words, audio or a picture can arrive while a richer clip prepares.
- **Follow the story as well as the pictures.** Editor reports, inspectable source words and a received key-moment list offer another way into the action. Recognition and editorial mistakes remain possible.
- **Keep the moment and the conversation together.** Member posts, replies, source captions and media share one newest-received feed.
- **Let more than one person contribute.** The owner can approve additional sharers; their source identities and permissions remain separate.
- **Return to what you chose.** Supported saved posts, drafts and per-post positions can survive a page reopen. Restoration stays paused until you press Play.
- **Help shape the alpha.** Real devices, connections and reactions reveal what controlled tests cannot: whether the feed is useful, understandable and enjoyable.

## Prepare, choose, play

![Automatic preparation of words, picture, audio and video in one post, followed by explicit playback](assets/readme/delivery-priorities.svg)

The current assigned direction is a resilient feed of useful finite posts: prefer affordable video with relevant text, then audio with text, a picture with text, or worthwhile text alone. Available lighter content need not wait indefinitely for video. The app prepares supported representations in the background and offers **Get video**, **Play video**, audio playback or **Open image** as appropriate.

One audible player owns the output. Choosing a different post pauses the previous one and preserves its position where supported. A completed post does not automatically start another post or a background source soundtrack. Newest-received ordering is implemented; source/event timing is kept distinct from arrival order and the match clock.

Earlier goals prioritised sustainable continuous video where possible, otherwise continuous audio with delayed clips, then pictures, transcripts and commentary from spare capacity, trying lower-definition assets before withholding sound or clips. Those goals and earlier automatic-playback results are retained in the [historical goal ledger](docs/decisions/041-audio-first-goal-pyramid.md). The owner's [assigned social-feed contract](docs/verification/resilient-social-feed.md) supersedes those completion rules. Its seven full acceptance groups remain open; the current increments do not establish perfect quality adaptation, editorial judgement or resilience.

## Try the alpha

![Actual homepage sharing options showing transcript, AI and scoreboard defaults before capture](assets/readme/sharing-options-20261116.jpg)

*Actual public homepage, 16 November 2026, with **Sharing options** expanded before capture. No room was joined and no source was captured. The directory separately showed no listed rooms. The landing artwork is illustrative, not a private programme preview.*

1. **Create a room or open a shared post.** At [www.sameend.com](https://www.sameend.com/), choose **Share a tab** on a current desktop Chrome or Edge, or **Start without a tab**. Public creation is enabled. There is no daily per-address lockout: the limits are three successful starts per address in a rolling ten minutes, 100 service-wide per UTC day and a shared 32-room pool. Follow a refusal's retry time; it is not a reservation.
2. **Choose your capture and context.** Select the programme tab and enable its sound-sharing option. Expand **Sharing options** before capture. Local English transcription, DeepSeek commentary/clip descriptions and local scoreboard reading start selected; turn off any you do not want. Scoreboard reading permits an automatically read score to appear in room posts. You can change these choices in the room; leaving stops recognition and keeps the choices for the next room in that open page. Review outside-sharing permission separately. A short source note can identify a historical replay or other context; that note stays distinct from recognised speech and edited captions. Notes are limited to 71 characters (some emoji count as two); an overlong draft is preserved for editing rather than silently cut. Keep the sharing laptop awake and the page open. Protected content may prevent capture.
3. **Bring your people.** Share a room/post link using the host or post sharing controls. A current direct shared-post link joins the unlisted room without a listing, access request or extra sign-in. A selected-post link identifies its intended publisher and signed post. On **Live rooms**, a host who saves a listing with the new public-entry notice allows **Join room** without a request or approval. Older listings stay approval-only until the host explicitly saves that notice; disabling shared links retains the request/approval route. Hiding a listing withdraws fresh entry through its copied room-name URL, but does not revoke separately shared private links or existing admitted sessions. Screen-sharing permission stays separate. See [listed-room entry and release evidence](https://github.com/ezzye/same-end-mark-2/pull/318).
4. **Post, reply and choose Play.** Text can be posted before the first viewer joins. Preparing media, opening a post or arriving through its link stays silent. Press the selected post's Play control, pause when wanted, and choose another representation explicitly. On narrow screens, extra settings sit under **Room**. Use **Catch up** to revisit received source updates and return to their original posts.
5. **Approve additional sharers separately.** A member uses **Request permission** to ask to share a screen. The owner controls that grant. Approval to view is not approval to publish. An authorised sharer can continue after owner departure while its room/grant remains valid; reload does not restart capture. Select a tab again after reopening. During an eligible short connection retry, the app can retain the original capture for up to 120 seconds, bounded by its authority deadline, and resume recording only after fresh permission checks. This is not a promise of recovery from every outage.
6. **Share a selected excerpt deliberately.** Open its Share preview, review the attributed caption and selected video, audio or image, and obtain the source's outside-sharing permission. Use the supported file handoff, or download the file and copy the caption/link to attach it yourself. A composer link alone does not attach peer media. Permission can expire or be withdrawn. No social post is sent automatically.
7. **Return or clear copies deliberately.** Temporary browser copies are attempted by default unless disabled. Reopen the same room to attempt restoration and eligible peer repair; press Play to resume. Leave, storage off and deletion clear scoped local copies, with failures reported. They cannot recall another participant's copies.
8. **Tell us what happened.** Try 10–15 minutes with a small group and report successful experiences as well as problems.

The current room limit is eight participants, normally within a four-hour room lifetime. New clips and smaller copies are signed to expire when that room closes; older clips keep their original signed deadlines. Storage limits or a missing holder can make a clip unavailable sooner. Hosts can disable new shared-link admissions and explicitly enable a new link generation; already admitted participants can retain their own sessions. Full, expired, revoked and unavailable states are not guarantees of an available supplier. Browser storage, access expiry and remaining holders determine what can still be recovered.

Share only content you are entitled to share. Browser capture and a source's export checkbox do not bypass protected content or grant underlying redistribution rights.

## What works, and its limits

| Capability | Current alpha behaviour and boundary |
| --- | --- |
| Automatic source posts | Finite peer video, audio and pictures, with available text; ordinary playback always requires explicit Play. |
| Multiple authorised sharers | Independent capture, signed source identity and owner grants. Reload/grant recovery depends on valid stored identity and current authority. Additional sharers have source-bound clip captions; their free-standing live transcripts and commentary remain planned. |
| Member posts and replies | Authenticated peer messages with typed parent references; supported history and drafts are retained locally. Missing parents and unknown delivery remain explicit. |
| Editor reports and source words | Transcript-based reports, developing posts, separate corrections, vetted glossary explainers and received key moments. Fully cited transcript groups fold behind **Read the source words**; uncited source stays visible. Source notes and editorial notes guide context, not factual proof. |
| Screen score | Local scoreboard/clock recognition can add a separately labelled automatic reading to a suitably timed report. It may be wrong or from a replay; this is not a verified match score. |
| Smaller video copies | Eligible ordinary captures and approved additional sharers can prepare a 320×180, 15 fps variant, including clips with sound. Copies stay bound to one signed parent. A held original can switch at a safe retry boundary when a verified smaller copy is cheaper than its remaining payload. This is not a universal bandwidth guarantee. |
| Deliberate selected sharing | Source-consented video/audio/image files, a member's own text or a selected Editor post, with attribution and a direct room/post link. Download/copy is a fallback, not completed external publication. Bare audio and mobile destination support vary. |
| Temporary recovery | Eligible saved metadata, complete media and bounded verified pieces can survive reopening. A saved additional-source video can retain its optional signed caption after fresh authority checks. A willing remaining holder can serve bytes after an author leaves; no holder means no reconstruction. |
| Save data | Optional **Save data: prepare video only for key moments** restricts automatic video using signed overlap with Editor key-moment evidence. It leaves manual Get/Play, pictures, audio and text available; it does not change host publication. |
| Catch up and corrections | A bounded source-linked recap of received posts, including correction/withdrawal handling. Signed source readings, original speech and member-edited outward captions stay distinct. It cannot reconstruct an unseen match or verify a score. |
| Connection and transfers | Read-only local connection, recent content-channel traffic, queue and storage observations. Sent bytes and saved indexes are not playback receipts or a bandwidth test. |

## Meet the Editor

The Editor aims for useful, complete reports rather than a wall of recognition fragments. Open a report's source words to inspect its exact cited passages. A developing story can update in place; a correction remains a separate post. **Key moments so far** covers what your device has received, not the whole match. A clip can show the report whose signed evidence falls within it; an unrelated report must not describe that clip.

Football is the first profile, with **Something else** available for other screens. The Editor does not browse for outside factoids. Explainers use a profile's vetted glossary; they are not a substitute for checked rules or real-match editorial review. It cannot see the programme, and neither a source quotation nor a signature proves that its interpretation follows.

Same End no longer imposes daily, per-room or per-publisher AI request allowances or fixed request spacing. Active-room/source authorisation, bounded inputs, duplicate rejection, provider availability and AWS capacity still apply. Refresh older tabs for the current scheduler. This is separate from the public room-creation limits above. See the [Editor handover](docs/goals/2026-11-15-ai-editor/README.md), [current reporting contract](docs/decisions/064-live-text-is-the-feed.md) and [AI release evidence](https://github.com/ezzye/same-end-mark-2/pull/316).

## How it works

![Metadata coordination and independently authorised peers exchanging verified media](assets/readme/peer-architecture.svg)

**Capture and prepare on participating devices.** The selected browser tab supplies H.264/AAC fragmented-MP4 clips, sound-only versions and stills. Local speech recognition can produce source-bound sampled text; its model download is about 31 MB and uses processing/memory. When enabled and available, DeepSeek receives permitted signed transcript excerpts, the sharer's source note, recent AI posts and transcript-derived editorial notebook/sub-editing context. Programme audio, video, pictures and member chat are not sent. The Editor accepts no member questions or chat input, even though its own reports may ask the room a question. Useful transcript and clip preparation continues when AI is unavailable, but content quality is still an acceptance question. Local scoreboard recognition loads about 7 MB of same-origin OCR assets when enabled and keeps the sampled frames on the sharing laptop. Two agreeing readings and capture/event-time checks constrain publication; they cannot establish that a displayed score is current or correct.

**Coordinate metadata centrally; move media between peers.** The hosted AWS coordinator uses HTTPS, API Gateway WebSockets, Lambda and DynamoDB for room access, membership, bounded source grants/keys and post commitments, signalling and discovery. It does not store or serve programme media, chat bodies or clip captions. Static app, worker, font, photograph and speech-model files use HTTPS.

Programme objects travel over persistent WebRTC data channels using the existing immutable BitTorrent-object transport. Receivers check source authority, signed identity, piece hashes and whole-object integrity before use or forwarding. Supplier selection and bounded retries use locally observed verified delivery; the tracker cannot regenerate absent bytes. No HTTP programme-media origin, CDN fallback or web seed is introduced. The deployed coordinator now issues expiring, authenticated AWS Kinesis TURN credentials. WebRTC can use an encrypted relay when direct connection fails; relay paths remain distinct from direct paths. Relay failure leaves direct routes available but does not guarantee connection on every network. P2P transport is not anonymity.

**Share verified progress, not unverified promises.** Joining enables forwarding on desktop and mobile data; change the sharing preference if you do not want to contribute upload. Peers can supply verified video objects and larger audio-post fragments while still downloading. Eligible progressive video can offer Play after its opening verified objects become decodable, while the rest arrives; unsupported browsers use the complete-copy path. A partial inventory is not a complete clip, and missing bytes still require a reachable holder. See [verified fragments](apps/family-pilot/docs/verified-post-fragments.md).

**Keep preparation separate from playback.** Admission budgets, optional download preferences, source/asset binding and fair bounded preparation remain distinct from the user's Play permission. Expiry, pause, mute, current source and later manual choices fence stale callbacks. Received bytes, native readiness, rendered frames and physical audibility are different facts.

**Retain bounded copies, not an unlimited archive.** Supported original/smaller videos, audio posts, signed post context, member observations and viewing state have separate quotas, expiry and verification rules. Eligible partial-video recovery is bounded to 16 MiB / 1,024 candidate pieces per room and five-minute reuse within original expiry. Complete audio-post storage is bounded to 32 MiB / 256 records across room namespaces. Other clip and legacy audio stores have separate limits; these are additive logical budgets, not total RAM or guaranteed browser capacity. Browser denial, eviction, quota, stale authority, corruption and missing suppliers can prevent restoration. Additional-source restoration needs fresh source/post admission. See [recovery](docs/verification/social-feed-recovery-20261113.md), [viewing state](docs/verification/durable-viewing-state-20261113.md) and [tracker interruption evidence](docs/verification/local-coordinator-restart-20261114.md).

## Alpha evidence and open questions

The social feed is implemented and published, not merely the earlier proposed brief. Its [acceptance contract](docs/verification/resilient-social-feed.md) and [matrix](docs/social-feed-acceptance-matrix.csv) keep the full goals open.

- **Published and checked:** the current frontend publication is [`c005238`](https://github.com/ezzye/same-end/commit/c005238c4fdb69fcdcf11ce5a845f2d9c665dc6f), from application source `6e6c22a62ce04042b93c6a88388c9a0da60a83f5`. Public HTML and application bytes matched its 37-asset manifest on 16 November. Later documentation commits are separate from app releases. Creation controls and the empty directory were also checked directly.
- **Editor release evidence:** Mac native tab capture, local English transcription, local scoreboard OCR and real DeepSeek produced a signed scored report in a separate viewer. The material was generated; the latest phone-width viewer was not a physical phone. An earlier physical Pixel on Wi-Fi received an Editor report in a separate release trial. An independent reader assessed actual source and output; invented actions, misattribution and recognition leftovers in earlier samples remain recorded. See [the live-reporting release](https://github.com/ezzye/same-end-mark-2/pull/322) and [the earlier Editor trial](docs/verification/editor-desk-mac-release-20261115.md).
- **Devices have different evidence:** public generated-media trials cover native Safari simulators on iOS 26.5 and 27.0, Android emulators and a physical Pixel on cellular. Simulator clocks/pictures, Android decoder counters and an actual listening report are different observations. Physical iPhones, iOS 18 and earlier, iPads and Windows are not qualified by these trials. Some early taps missed moving controls or needed retries; later fixes and passes do not erase those failures. See [mobile receiver evidence](docs/verification/mobile-post-preview-20261115.md) and [the device matrix](docs/verification/public-mobile-viewer-matrix-20261114.md).
- **Recovery is scoped:** trials cover a last holder returning, partial-download supplier changes, local coordinator restart and saved content. A public same-Mac test also recovered a second sharer's original capture after four seconds of refused client reconnection, then played a newly captured post. This is not an AWS tracker restart or physical network handover. Desktop close/rejoin restored an expanded post, reading position and paused frame with zero automatic playback. The host now also retains its selected tab through temporary coordinator outages, with further retries; a controlled 150-second socket interruption kept the original tracks and produced a playable new clip after restoration. That is a local matched test, not a production outage. When the source tab ends, **Choose tab again** can recover sharing in the existing room; a separate public same-Mac trial verified the old invitation and a fresh playable post. Intentional Stop stays stopped. See [host retry evidence](https://github.com/ezzye/same-end-mark-2/pull/321), [source reselection](https://github.com/ezzye/same-end-mark-2/pull/317), [second-sharer recovery](docs/verification/second-sharer-tracker-restart-20261115.md), [reopened reading](docs/verification/expanded-post-reopen-20261115.md) and [partial recovery](docs/verification/available-during-repair-20261114.md).
- **Sharing means the measured action:** native Safari simulator checks saved an exact selected MP4 to Files, and fresh viewers followed its post link. Android chooser/handoff and X draft checks have their own limits; none establishes a completed social publication or every destination's support. See [selected-file evidence](docs/verification/ios-selected-file-20261115.md).
- **Audio-to-video continuity:** a physical cellular Pixel played selected recorded audio while video prepared on the same card, then deliberately switched to video with the separate audio quiet. Player progress, verified media and decoding were measured; nobody assessed speaker output. See [the scoped production trial](docs/verification/selected-audio-upgrade-20261115.md). This is finite-post evidence, not continuous whole-match audio qualification.
- **Editorial quality remains open:** real DeepSeek calls, signed corrections and local sampled-speech fallback have been exercised. Recognition still makes decisive goal, team and score errors; a larger model comparison did not justify replacing the shipped recogniser. Source signatures prove provenance, not that the words are true. Some caption-recovery trials use deterministic fixtures, not an external model. See [caption and model evidence](docs/verification/primary-caption-context-20261114.md).
- **A whole match remains unqualified:** a four-minute two-sharer room is separate from the attempted 90-minute gate. Longer trial attempts stopped at the browser resource guard before completing the first ten-minute interval; these measurements do not establish either a product memory leak or match-length reliability. See [duration and resource evidence](docs/verification/sustained-room-and-reopened-post-time-20261115.md). All seven full acceptance groups remain open.
- **Failed checks remain visible:** GitHub-hosted source jobs have been blocked by account billing/spending restrictions. Successful local checks, public byte readback and Pages publication do not turn those jobs into passing tests or establish owner acceptance.


## Feedback

If you have repository access, [open a GitHub issue](https://github.com/ezzye/same-end-mark-2/issues/new) with a title beginning `Alpha feedback:`, `Bug:` or `Suggestion:`. Otherwise, send feedback privately to the person who brought you into the room and ask them to pass it to the organiser.

Include what you tried, what you expected, what happened, your device/browser/version, whether you were viewing or sharing, approximate time and duration, and whether participants used the same or different networks. Say whether text, picture, sound, clips, replies and recovery worked, what you pressed, and the one change most likely to make you return.

Redacted screenshots and repeatable steps help. **Do not post room/post links or invitations, publisher grants, credentials, raw diagnostics, private addresses, personal conversations or programme recordings.** Describe failures first; the organiser can arrange a safe follow-up.

### Screenshots from earlier alpha trials

![Two actual alpha screenshots: a football replay card and clip playback controls](assets/readme/alpha-screenshots.jpg)

*Actual app screenshots from recorded trials: an archived football fixture in the 6 November replay UI (left), and generated test media in the 7 November playback UI (right). These are not a live room, a new match or a device-compatibility claim. Magenta areas in the test image conceal run-specific text. Both images predate the 11 November buffered-sound controls and saved-position return, and the 12 November receiver feed that hides media until native readiness. They illustrate earlier trials, not today's placeholder or progress-card behaviour.*

### Comment beside the action

![Live desktop room: the message composer remains beside the scrolling stream](assets/readme/persistent-chat-desktop.jpg)

![Live narrow layout: the message composer is above Your stream](assets/readme/persistent-chat-mobile.jpg)

*Public-site verification on 8 November 2026 with synthetic messages in an unlisted two-tab room. The desktop editor sticks to the left of the stream; narrower layouts put it above **Your stream**. The same fields retain the draft, name and cursor across arrivals and resizing. The mobile image shows the initial in-flow position; pinned reading was checked separately. These are historical browser viewport checks, not physical-phone or programme-playback acceptance; their sound controls predate the 11 November update. See [ADR-044](docs/decisions/044-persistent-room-composer.md) and the [release record](docs/room-composer-release-2026-11-08.md).*



*These genuine app screenshots are historical evidence only. They precede today's explicit-play supporter feed, replies, direct links and sharing controls. The diagrams above describe the current architecture and playback contract.*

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


<details>
<summary>Historical alpha release evidence — 6–13 November 2026</summary>

The records below describe earlier builds, including the superseded automatic buffered-audio experience. They are retained for provenance, not instructions or acceptance claims for the current explicit-play social feed.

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


</details>
