# Architecture decisions

These decisions are proposed for Mark 2. “Accepted baseline” means the documentation chooses a direction; it is not proof of implementation, production readiness, device compatibility or owner acceptance of unresolved product questions. Change a decision with a superseding record, update requirements, contracts and tests together, and preserve historical rationale.

| ID | Decision | Requirements |
|---|---|---|
| [ADR-001](001-peer-media.md) | Immutable microtorrents over actual BitTorrent, qualified peer bridge | R001–R003, R007–R010 |
| [ADR-002](002-signed-head.md) | Source-signed mutable live head and epochs | R008, R011–R014, R016 |
| [ADR-003](003-seeders.md) | Operator seeders as P2P peers | R001–R003, R006, R015 |
| [ADR-004](004-connectivity.md) | Health-gated ICE and capacity-based admission | R017–R023 |
| [ADR-005](005-playout.md) | Low-latency continuous buffer and state-preserving recovery | R022–R028 |
| [ADR-006](006-capability-and-trust.md) | Tested capabilities, separated security profiles | R004, R013–R014, R028–R038 |

- [007 — Isolated muxed family-pilot profile](007-family-pilot.md): a separately versioned implementation slice; not completion of the wider baseline.
- [008 — Explicit picture-only capture](008-picture-only-pilot.md): the pilot can omit initially absent audio while retaining declared codecs, consent ownership and separate A/V qualification.
- [009 — Local audio packaging proof](009-local-audio-packaging-proof.md): an opt-in same-packet timing experiment before separate signed delivery or playback.

- [010 — Independent audio pilot](010-independent-audio-pilot.md): an opt-in signed two-track peer profile, native sound clock, bounded picture recovery and separate qualification.

- [011 — Viewer-session recovery](011-viewer-session-recovery.md): secret-bound place replacement and bounded state-preserving viewer reconnect; physical handover remains manual acceptance.

- [012 — Private room feed](012-private-room-feed.md): optional peer-to-peer text, bounded in-memory state and staged clip-and-chat design; acceptance remains separate.

- [013 — Start a private chat room](013-private-chat-room.md): profile-bound chat without starting a cast; later clips remain separate.

- [014 — Selectable room clips](014-selectable-room-clips.md): candidate signed cards and explicit peer retrieval; temporary disk storage is a later gated stage.

- [015 — Opt-in temporary browser clip copies](015-temporary-clip-storage.md): candidate scoped IndexedDB cache with fenced deletion and memory fallback.

- [016 — Local room timeline](016-room-timeline.md): released unified local-order presentation of bounded chat and selectable clips.

- [017 — Regular clip rounds](017-recurring-clip-rounds.md): released one-picker, bounded recurring capture; PR 39 public gate passed, physical acceptance remains separate.

- [018 — Local shared-audio transcription](018-local-shared-audio-transcription.md): released opt-in local English transcript for regular clips; signed correctable text, bounded local recognition and controlled public gates passed.

- [019 — Grounded AI commentary](019-grounded-ai-commentary.md): released opt-in DeepSeek text updates with signed evidence and isolated quotas; PRs 43–45, final source `2014f31`; local/public controlled gates and scope limits recorded.

- [020 — Content-linked clip descriptions](020-content-linked-clip-descriptions.md): optional local decoded clip-audio sampling, source-bound text proofs and cautious AI descriptions; released in PR 46 after independent source and exact deployed/public gates, including two actual sampled ranges.

- [021 — Sharer match context](021-sharer-match-context.md): released source-supplied score and editorial updates in PR 48; nine public-service gates and independent deployed-artifact review passed.

- [022 — Peer clip pictures](022-peer-clip-pictures.md): released source-created clip pictures, JPEG-only peer retrieval and bounded optional viewer loading; PRs 49–50, repaired eleven-area deployed gate and distinct timeline fixture correction.

- [023 — Automatic room viewing](023-automatic-room-viewing.md): released single-owner automatic/manual clip viewer, bounded automatic video allowance, honest observed transfer rate and explicit browser playback recovery.

- [024 — Progressing clip downloads](024-progressing-clip-downloads.md): released authenticated piece progress, bounded digest work, separate idle/total deadlines and honest retrieval observations; PR 54 and thirteen public gates.

- [025 — Automatic match moments](025-automatic-match-moments.md): released bounded local draft selection, one capture source, reconnection and shared AI/speech fairness; PR 55 and fourteen public gates.

- [026 — Earlier highlight replays](026-earlier-highlight-replays.md): released signed references to earlier clips, separate replay context and unchanged media limits; PRs 56–58 and fifteen public gates.

- [027 — Goal and score audio cues](027-goal-event-cues.md): explicit fallible goal cues and a separate score-report hint, audible fictional-story acceptance and distinct human/device limits; released in PR 59 with all sixteen public gates and independent review.

- [028 — One card stream and visible first video](028-single-card-stream.md)

- [029 — Frequent clips and bounded rolling copies](029-dense-rolling-clips.md)

- [030 — Peer audio cards](030-peer-audio-cards.md)

- [031 — Continuous local video context](031-continuous-video-context.md): candidate rolling capture and packet-copy context windows; release qualification recorded separately.

- [032 — Automatic delivery defaults](032-automatic-delivery-defaults.md): measured peer payload, bounded media admission/recovery, source-bound automatic local speech preparation and a common sound control; qualification is recorded separately.

- [033 — Longer regular match moments](033-longer-match-moments.md): thirty-second video/audio parents with existing resource limits, explicit partial/refusal states and separate browser evidence.

- [034 — Anchoring while following media](034-followed-media-anchoring.md): shared playback ownership preserves lean-back visibility while restoring normal anchoring for reader intent and playback lifecycle changes.

- [035 — A football look for the card stream](035-card-stream-look.md): night-match palette, self-hosted fonts, a time spine, shapes per entry type, a pinned sharer's score and one-moment grouping; a visual layer that keeps ids, controls and wording. Scoped macOS browser and public release evidence passed; physical-device and owner acceptance remain separate.

- [036 — Static custom-domain frontend](036-static-domain.md): released custom-domain frontend, bounded origins and peer-only programme delivery; provider/public evidence and physical-device limits are recorded separately.

- [037 — Audio and timed words orient the card stream](037-audio-now-timeline.md): released peer-only continuous audio, recording-bound transcript/media positions, exclusive sound ownership and explicit return to now; local/public-service results and remaining family acceptance are recorded separately.

- [039 — A lean-back stream with stable pictures](039-lean-back-media.md): released focused autoplay, Join sound intent, stable video placeholders and bounded persistent pictures; controlled local/public checks passed, with physical-device and owner acceptance still open.
- [042 — Invitations open the room, as a broadcast](042-invite-broadcast-entry.md): automatic invitation entry and broadcast styling; full20 and twelve same-source native gates passed their recorded scopes, with PR #113 merged; AWS, Pages, static readback and scoped public browser run and independent review passed; owner acceptance pending.

- [038 — Transcript-led contextual moments](038-transcript-led-moments.md): candidate source-bound event suggestions, bounded retained-context admission, local evidence and fair text-only AI scheduling; native/provider/editorial qualification pending.

- [041 — Live sound, delayed clips, then enrichment](041-audio-first-goal-pyramid.md): revised owner goal, separate sound and visual playback, the full nine-gate acceptance ledger and explicit limits of the first playback slice.

- [043 — Newest moments first](043-newest-first-stream.md): released prepend presentation, stable media/reader/editor ownership and explicit return to the top; [scoped source/native/public evidence](../newest-first-release-2026-11-08.md) and remaining acceptance are recorded separately.

- [044 — Persistent room composer](044-persistent-room-composer.md): one continuously available message composer beside desktop content and above the mobile stream; focus, reading and media ownership remain separate.

- [057 — DeepSeek live-desk Editor](057-live-desk-editor.md): implementation candidate, not released. Structured, headline-led AI posts written from signed transcript with the room's running order as background, signed as version 2 commentary and linked to the matching clip; provider, Editor and native evidence remain required.

- [058 — The Editor as a live desk](058-editor-desk.md): implementation candidate, not released. Longer read, notebook, sub-editing with one retry, posts that develop in place, pacing, glossary explainers beside the news, scene, quote and recap posts, key moments so far, and football and general profiles; capture, storage and delivery work is not implemented.
- [059 — Clip captions in the Editor's voice](059-editor-voice-clip-captions.md): editor clip captions retain the people, roles and qualifications of a complete cited utterance.
- [060 — Sharing, source words and Save data around Editor posts](060-editor-posts-in-the-room.md): patches, not released. One section per patch.
- [061 — Bounding the capture origin by observation](061-capture-origin-bounds.md): patch, not released, not run on a real capture. Capture provenance and the first encoded packet conservatively bound media origin; slow or unknown capture falls back.
- [062 — On-screen text: an optional trial on the sharer's laptop](062-on-screen-text-trial.md): patch, not released, off by default. Scoreboard and clock read locally; shown to the sharer as an unconfirmed screen reading.
- [064 — The Editor's live text is the text of the feed](064-live-text-is-the-feed.md): patch, not released. Posts are rewritten from the transcript as complete live text; read transcript folds to source words; clips carry the Editor's copy; the app adds the score from the sharer's screen.
- [063 — Listed rooms can be joined from the homepage](063-listed-rooms-open-directly.md): proposed; explicit listing consent, separate revocable listing admission, and an approval path when shared links are off.
- [067 — Not all bytes are the same](067-what-matters-decides.md): patch, not released. Valuable moments per programme, a boxing profile, and key-moment clips prepared first.
- [066 — Full passages, held to the standard of subtitles](066-passages-and-the-gist-standard.md): patch, not released. A longer signed post format, a prompt for two or three paragraphs, and a gateway standard that refuses only invented decisive events.
- [072 — Highlights follow the words](072-highlights-follow-the-words.md): patch, not released. Clips cut on events, not every minute; the sound of the programme as a cue; the desk gathers before writing; no clips from advertising; a chosen video arrives or says it has not.
- [071 — The message box stays in reach on a phone](071-message-box-in-reach-on-a-phone.md): patch, not released. Sticky compact composer below 920 px.
- [070 — One choice to post](070-one-choice-to-post.md): patch, not released. Share text and sites are ready on opening; a passage is offered as its opening; card tags for pasted links.
- [069 — The room's writing, without labels](069-the-rooms-writing-without-labels.md): patch, not released. No AI badges, caveats or provider lines on posts, captions, transcripts or shared text.
- [068 — The screen is context for the writing](068-the-screen-is-context-for-the-writing.md): patch, not released. Words read from the shared picture reach the Editor; only the scoreboard's score may be written.
- [065 — Post to social sites from any device](065-post-to-social-sites.md): patch, not released. Share dialogs offer X, WhatsApp, Threads, Bluesky, Telegram, Facebook, Instagram and TikTok as ordinary links carrying the room link.

- [073 — Cited detail without padding](073-cited-detail-without-padding.md): local patch; proportionate standalone writing and quotation-based live-text verification.

- [ADR-074: Capped OpenAI and prepaid DeepSeek](074-capped-ai-providers.md).

- [ADR-075: Saved pictures can return with a peer](075-retained-still-images.md).

- [083 — The feed speaks plainly](083-the-feed-speaks-plainly.md): proposed patch. No system phrases in a room's feed; a clip with nothing natural to say carries no caption; unfit posts are not shown.
- [082 — Captioned photos between clips](082-standalone-programme-photos.md) describes selection on the shared tab, the viewer’s image allowance and sharing the verified JPEG.
- [081 — A richer feed: “Worth knowing” cards with pictures, and the Editor’s “Hot take”](081-worth-knowing.md): Wikipedia’s words and picture for names the programme says and for the sharer’s chosen programme and cast; the Editor’s opinion as a separate, checked post.
- [080 — Films and television drama](080-films-and-drama.md): proposed patch. A fourth programme choice; the Editor tells the story from the dialogue as it happens, with a dialogue check and film-aware clip cues.
- [ADR-079 · Preserve clip sound while the sharing tab is busy](079-sound-survives-a-busy-page.md) records the local capture queue, lag measurements, Mac trial and remaining long-match evidence.
- [078 — Two presses to share a highlight](078-two-presses-to-share-a-highlight.md): proposed patch. Words, media and room link prepared on opening; choosing a site hands the media over in the same press.
- [077 — A room lasts a day, and its owner can return to it](077-a-room-lasts-a-day-and-its-owner-can-return.md): proposed patch. 24-hour rooms; the owner's way back is kept in the owner's browser.
- [076 — Reporting a shared programme on different connections](076-narrative-and-affordable-moments.md) records quiet-period video, source-backed prose and per-viewer media preparation.

- [084 — Browse Home while in a room](084-browse-home-while-in-a-room.md) covers reading, drafts, single-room sound and admission.
- [085 — The sharer names the programme in chat](085-the-sharer-names-the-programme-in-chat.md) records declaration and correction, guest privacy and the proposed cap for future web search.
- [086 — One shared tab per room](086-one-tab-per-room.md) records host-only capture, local sound and room link behaviour.
- [087 — Share one post to several sites](087-post-to-each-site-in-turn.md) records destination progress, attaching selected files and turning sound into a shareable video.
- [088 — Room presence and admission](088-room-presence-and-admission.md) records how Same End counts people and connects larger rooms.

- [ADR-089 · Return to a listed room after closing the browser tab](089-return-to-a-listed-room.md)

- [090 — A programme photo for a listed room](090-live-room-directory-covers.md) records the host’s choice and the lifetime of the public thumbnail.
- [ADR-095 · Send to people first; video leaves privately](095-send-to-people-first.md)
- [ADR-091 · Short posts, and links that open](091-short-posts-and-links.md)
- [ADR-092 · A closer feed](092-a-closer-feed.md)
- [ADR-093 · The owner signs the page's current contents](093-signed-page-manifest.md)
- [ADR-094 · A persistent page owns short-lived transport epochs](094-page-identity-and-transport.md)
- [ADR-096 · A reader keeps the page while it updates](096-a-reader-keeps-the-page-while-it-updates.md)
- [ADR-097 · Everything on the page reaches a reader](097-everything-on-the-page-reaches-a-reader.md)
- [ADR-098 · Short post links, and the owner’s Send video](098-short-post-links-and-the-owners-send-video.md)
- [ADR-099 · Deleting a page, and offering the desktop app](099-deleting-a-page-and-offering-the-app.md)
- [ADR-100 · The owner sees who is asking to join](100-the-owner-sees-who-is-asking.md)

- [ADR-101 · Remember join requests in the requester’s browser](101-remember-room-join-requests.md)
- [ADR-102 · Report sustained room send delays](102-trouble-reaching-someone.md)
- [ADR-103 · Share a picture, sound or video from a page in one press](103-share-media-from-a-page-in-one-press.md)
- [ADR-104 · Posts with a picture, sound or video from anyone on a lasting page](104-posts-with-a-file-from-anyone-on-a-page.md)
- [ADR-105 · Desktop installers are hosted on S3](105-desktop-installers-on-s3.md)
- [ADR-106 · Wake the peer sender when native buffers drain](106-prompt-peer-send-wakeups.md)
- [ADR-107 · Fetch kept-page files from several peers](107-parallel-parts-for-kept-pages.md)
- [ADR-108 · Keep the last verified feed visible during updates](108-keep-the-last-verified-feed-visible.md)
- [ADR-109 · Steady pages: every post has a fixed place](109-steady-pages.md)
- [ADR-110 · The feed is pages, set in one config file](110-the-feed-is-pages.md)
- [ADR-111 · A room is named when it is made, and shows what it is for](111-rooms-are-named.md)
- [ADR-112: Programme names for misheard names](112-programme-names-for-misheard-names.md)
- [ADR-113: Reporting, not transcripts, in the room](113-reporting-not-transcripts-in-the-room.md)
- [ADR-114 · Reports are written behind a held place, and the room asks its viewers](114-reports-written-behind-a-held-place.md)
- [ADR-115 · Long reports: a signed format for the Editor's long form](115-long-reports.md)
- [ADR-116: Three screens: Home, Room and People](116-three-screens.md)
- [ADR-117: A person: one nickname and one key per browser](117-a-person.md)
- [ADR-118: Follow: an owner accepts a person once](118-follow.md)
- [ADR-119: Who is asking is sealed to the owner](119-sealed-requests.md)
- [ADR-120: Home for you: the people row, follow-first order and plain card states](120-home-for-you.md)
- [ADR-121: Planned rooms, in the reader's own time](121-planned-rooms.md)
- [ADR-122: Rooms kept off Home reach followers by a private code](122-rooms-for-followers.md)
- [ADR-123: Tell me: a notification when someone you follow starts a room](123-tell-me.md)
- [ADR-124: Report, the site owner's switch, About and House rules](124-report-and-the-owners-switch.md)
- [ADR-125: Keeping for longer: Keep and Remove for everyone, the limit, and the apps](125-keeping-for-longer.md)
- [ADR-126: A stream at the top of the room, shared between viewers](126-streaming-mode.md)
- [ADR-127: Private by default, unlocked by an undertaking, and the stream first](127-private-by-default.md)
- [ADR-128: Entry by approval: one-use links from the sharer, and a follow for everyone else](128-entry-by-approval.md)
- [ADR-129: A chat panel in the room: the conversation and the message box together](129-chat-panel.md)
- [ADR-130: The page keeps the moments, and the room can talk: no routine clips or pictures, writing for key moments and summaries, and a voice call](130-the-moments-and-a-call.md)
- [ADR-131: A goal is heard in the shape of the commentary, measured on real matches: a provisional and a confirmed reading of the transcript, switched off](131-commentary-goal-reading.md)
- [ADR-132: Saves and near misses are clipped from the commentary, with the rules MOTD developed](132-save-and-near-miss-cues.md)
- [ADR-133: Programme sound may go to OpenAI for transcription, with the device's recogniser as the fallback: owner decision recorded, not built](133-openai-transcription.md)
- [ADR-134: A host shares a camera or a video file, on a phone or a computer: decided by what the browser can do; a camera's sound is never transcribed, a file is treated as a programme and transcribed as a shared tab is](134-sharing-a-camera.md)
- [ADR-135: The host changes what is shared without leaving the room, flips between cameras, and a phone's sharing controls fit its screen: one menu and one button in place of three](135-changing-the-source.md)
- [ADR-136: The host's desk, first step: while something is shared, each source the host's browser can share is a tile in the sharing bar, the one on air is marked, and a press on another puts it on air](136-the-hosts-desk.md)
- [ADR-137: Guests on the host's desk: someone in the room asks once to stream their camera, tab or file; it reaches the host alone over one direct link; the host looks, puts it on air and takes it off; the host's device shares what arrives as its own](137-guests-on-the-desk.md)
- [ADR-138: A host invites people to a planned room: each guest gets a calendar entry and a link of their own that takes their reply and lets them in once; a plan can be kept off Home for the people invited](138-invitations-to-a-planned-room.md)
- [ADR-139: Recognise football from the host’s fixture or the programme commentary](139-football-without-being-told.md)
- [ADR-140 · Partial live seeding for private rooms](140-partial-private-seed.md)
- [ADR-141 · Testing the partial seed in a listed room](141-public-bunny-test.md)
- [ADR-142 · Personal invitations, private labels and follow questions](142-personal-invitations.md)
- [ADR-143 · Finding the play behind a score change and admitting followers from a background room](143-match-action-and-background-entry.md)
- [ADR-144 · A quiet host and a small scoreboard](144-background-host-and-score-panels.md)
- [ADR-145 · When a football match ends](145-when-a-match-ends.md)
- [ADR-146 · Keeping the finish when a clip fails its timing checks](146-keeping-the-finish.md)
- [ADR-147 · Another recording of the play](147-another-recording-of-the-play.md)
- [ADR-148 · Keeping the play when the scoreboard flickers](148-keeping-the-play-when-the-scoreboard-flickers.md)
- [ADR-149 · Reporting the current play](149-reporting-the-current-play.md)
- [ADR-150 · A sample room before anyone arrives](150-first-visit.md)
- [ADR-151 · Search for listed rooms](151-listed-room-search.md)
- [ADR-152 · Keeping and pairing devices](152-keeping-and-pairing.md)
- [ADR-153 · The last kick at Wattens](153-last-kick-at-wattens.md)
- [ADR-154 · Reconnecting a keeper and checking visitors](154-keeper-recovery.md)
- [ADR-155 · Football on TV on Home](155-football-guide.md)
- [ADR-156 · An unofficial worldwide football feed](156-world-football.md)
