# ADR-035: A football look for the card stream

Ordering update: [ADR-043](043-newest-first-stream.md) supersedes the historical bottom-arrival presentation described below. Its [release record](../newest-first-release-2026-11-08.md) states qualification and publication status. Earlier measured results retain their original scope.

Status: the owner branch is integrated. Final-source checks and the scoped public release checks passed; the application release was deployed. Physical-device, screen-reader, full-match and owner acceptance remain separate and open. See the [6 November release evidence](../card-stream-release-2026-11-06.md).

## Problem

The owner asked for a look that could make the stream popular with football supporters, following the BBC live-reporting pattern of timestamped entries. A review of the current app (sharer laptop and phone viewer, captured in test mode) found:

1. The stream was buried. On a phone the first card sat below the header, privacy notice, room connection, score box, controls and three explanatory paragraphs. On the sharer's laptop it started below the score and note forms and the capture controls.
2. Every entry used the same white box with a yellow rule, so a transcript, an AI comment, a chat line and a score looked alike.
3. One recorded moment appeared as up to three separate cards: video, picture and sound-only audio.
4. Entries had no consistent time, unlike live reporting.
5. The score was a box among controls rather than a scoreboard.

The owner reviewed and approved a design canvas before implementation ("Same End Mark 2 — card stream look").

## Decision

Apply the approved visual layer over the existing stream, preserving signed entries, media targets, controls and source semantics. The separately checked wording and presentation follow-ups below update their relevant tests without merging transfer, decode and playback states.

**Palette and type.** A dark "night match" palette: page `#0c2a1e`, panels `#133d2c`, rules `#2a5a44`, text `#f2f4ea`, AI commentary `#e8eedf` only, delivery and focus `#8fe0b0`, sharer's notes and replays `#e8c97a`, and a home colour `#c8201b` for score bands and the scarf stripe. Barlow Condensed is used for the score, team names, card titles and times; Atkinson Hyperlegible for everything people and the AI write.

**Fonts.** The page's Content-Security-Policy allows fonts only from its own origin, so five Latin WOFF2 files (about 98 KB, SIL OFL 1.1, from Fontsource 5.3.0) are pinned by size and SHA-256 in `font-assets.mjs`. `build.mjs` verifies and copies them to `dist/fonts`; `server.mjs`, the AWS handler (`readFontAsset`) and the deploy package serve only those exact paths. Licences are in `assets/fonts/`.

**Time spine.** Each card shows a time beside a vertical rule. It is the signed sharing time (`issuedAtMs`) for clips, replays, pictures, audio and sharer updates. Chat, transcript and AI entries carry no signed time. Chat uses its local accepted arrival; unsigned transcript and AI entries use their first display on this device. These are marked `data-time-source="arrived"` and drawn in a dimmer colour. The spine is never presented as the match clock; the only match minute shown is one the sharer typed.

**Shapes by entry type.** Score updates are full-width bands in the home colour; sharer's notes use a programme-note rule; transcripts are speech bubbles; AI commentary is the only light card; chat lines are compact rows without a box; replays are outlined; media is rounded. Secondary actions inside cards are outlined, while Play and Listen stay prominent.

**Scoreboard.** The sharer's latest signed score appears under the header and sticks while scrolling on screens at least 1,100 px wide and 700 px tall (`#scoreboard`), labelled "Sharer's score" with their minute, when given, and the time it was sent.

**Layout.** The session panel is split into `#room-main` (stream toolbar, players and stream) and `#room-rail` (room controls, match context, connection and leave). Viewers see the stream first; the sharer sees the controls first on narrow screens. From 1,100 px the two sit side by side, with the sharer's rail on the left. The app now places `#clips-panel` in the rail instead of immediately before the feed. On smaller or shorter screens the scoreboard remains in normal flow. On larger screens scrolling measures the stuck scoreboard dynamically; the controls rail and message box remain in normal flow. The message box stays at the bottom of the stream; on phones its labels are hidden visually but remain accessible names.

**One moment (step 2).** When a clip's own picture or sound-only card directly follows its clip card, `momentRoles()` marks them as `data-moment="part"` and the clip as `head`. They are drawn as compact add-ons under the clip, with no second visible time. Their headings remain available to assistive technology and their sharing times remain in their details. They remain separate signed entries with their existing controls, media targets and director eligibility. Anything in between ends the grouping.

## Rejected for now

- **Rebuilding clip, picture and audio as one DOM card.** This would change the media targets, director candidates, replay handling and many native checks. The presentational grouping gives fans one moment without that risk.
- **Rewording cards in the original visual commit.** This was deferred to a separate change because it carries source and delivery disclosures. Step 2.1 below now records that checked wording change.
- **Reactions, polls and goal moments.** These are new features, not a look.

## Verification and limits

On commit `bfdc22d`, in a Linux cloud workspace with Node 22 and Chrome for Testing 153:

- TypeScript (`tsc --noEmit`) and `npm run build` passed.
- `npm test` passed 86 of 86, including the new `font-assets.test.mjs` and `moment-roles.test.mjs`.
- All `checks/*.test.mjs` files: 1,224 of 1,226 passed. The two failures, `owned-process-memory` (needs the macOS native helper) and one `transcript-peer-recovery` congestion case, failed identically on unmodified `main` (`1c7898a`) in the same workspace.
- The real app ran in test mode with a sharer and a 390 px viewer. Join, chat, score and note cards, the pinned scoreboard and the controls rail worked with no page errors. No clip was produced: this browser's H.264 encoder rejected preparation ("Video encoder returned an invalid preparation packet"). So clip, picture, sound, transcript and AI cards were checked by rendering the real `createTimelineView` with fictional sample entries in the restyled page, at 390 px and 1,440 px, for both a viewer and the sharer.

At the original Linux handoff these were not run and were required before release. The subsequent Mac checkpoints are recorded below; final-source release qualification must still cover the full list in the task brief:

- The owned native browser gates, which need macOS: at least `viewer-layout-browser`, `card-stream-browser`, `automatic-stream-browser`, `clip-leanback-browser`, `media-anchoring-browser`, `local-transcription-browser` and `football-story-browser`. The original sticky bars and deeper nesting required reader and player checks. The integration now keeps the message box in normal flow and measures the actually stuck wide-screen scoreboard; final-source media following and geometry still need qualification.
- Deployment and `npm run test:release`. The deploy package now includes `fonts/`, and the release comparison should cover the five font paths as well as `/` and `/app.js`.
- Physical phones, screen readers and owner acceptance.

## Caption queue robustness (qualification follow-up)

A 72-second generated football fixture exposed that a cue-focused clip waiting behind an active caption job could be replaced before sampling by later arrivals. The caption controller now keeps the first valid cue-focused pending job until it starts. A focused job can replace a regular pending job; regular pending jobs otherwise retain their latest-wins behaviour. This remains one active and one pending job, so later focused or regular clips may be skipped. A cue is local context for sampling, not proof that a goal occurred. Invalid, expired, removed or superseded signed cards do not retain priority. Speech review, AI request limits, retry rules and original-caption disclosures are unchanged. The earlier failed fixture runs remain evidence; this change requires a fresh run of the unchanged fixture and does not establish caption quality or owner acceptance.

## Plainer card wording follow-up

The Step 2.1 wording changes, before-and-after copy, checks and outstanding acceptance are recorded in [035-card-wording.md](035-card-wording.md).

## Arrival chips (Step 2.2)

Each clip row has keyed Words, Picture, Sound and Video chips. “Copy here” reports a local copy only; “copy reported” reports a participant's availability claim. Neither establishes decoding, rendered frames, audible sound or playback intent. Words means nonempty signed sampled-AI text bound to this clip's room, source, manifest and duration; it does not mean a complete transcript. Pictures combine matching still metadata while keeping local bytes separate from peer reports; sound and video use their own per-clip states. No percentage or per-clip fetching claim is inferred from global busy state.

The focused component checks cover independent clips, arrival/removal, missing or mismatched words, grouping and stable controls/targets. `npm test` passed 144/144 at this checkpoint. `look-chips1-geometry` passed 9/9, retaining the previous eight cases and adding synthetic waiting/reported/local chip layout at 375 px. The design critic found no scoped source blocker; the separate Editor found the screenshot legible with no editorial blocker. This synthetic geometry case scrolls before measuring: it does not establish real peer-state propagation, reader anchoring during arrival, playback, screen-reader use or physical-device acceptance. Those remain separate final-source checks.

## Delivery note (Step 2.3)

A stable note above the stream says: “Video is waiting. Words, pictures and sound take priority when available.” It is shown only for the active viewer's existing automatic `delivery-budget` hold, and hidden during manual intent, pause, playback ownership, audio hold, suspension, reconnection or leaving. Rendering does not ask the delivery policy to decide again. The note is not a bandwidth measurement and does not guarantee other assets exist or video will arrive.

Showing or hiding the note captures layout before the height change. Active editing, a specifically playing followed media element and the reader's anchor are handled separately; the usual media-follow guard remains intact. Intervening scroll input and disconnected anchors prevent stale compensation. No permanent spacer is reserved.

The standard suite passed 145/145; focused viewer/anchor/lifecycle checks and a controlled actual-app state-transition case passed. `look-hold1-geometry` passed 10/10, adding synthetic reader/composer/player note insertion and removal without forced scrolling between mutations. The critic reviewed the ownership and wheel-to-typing cases; the Editor reviewed the conditional wording. Actual constrained-link delivery, listening, physical-device and owner experience remain separate final-source/public acceptance work.

## Chat minute grouping (Step 2.4)

Accepted chat entries record a local arrival time once; it is never added to the text/acknowledgement wire format. Consecutive messages in the same absolute and local minute share one visible time. An intervening item, another minute/day/offset or unknown arrival breaks the group. Each message retains its own time in the accessibility tree; receipt updates do not re-time entries or replace controls. Unknown legacy entries keep their first-render Arrived time and are not grouped by an invented common time. Help distinguishes chat acceptance from first display for unsigned transcript/AI entries; neither is the match clock.

The standard suite passed 148/148, with focused wire, stable receipts, keyed rows, interleaving, missing times and day/daylight-saving cases. `look-chat1-geometry` passed 11/11, including real chat time-spine checks and deterministic synthetic grouping/interleaving cases. The separate critic found no source blocker. Retaining text in the DOM is not a completed real screen-reader test; physical-device and owner acceptance remain open.

## New-below control (Step 2.5)

The existing latest button can float while a reader has newly arrived cards below the viewport. The count excludes grouped moment parts and updates inside existing cards, and is pruned when cards are seen, expire, or become grouped. The same button returns to its ordinary position when it no longer needs to float. Placement avoids visible media, the composer and the focused control. If protected content leaves no unobstructed space for the button, it stays in the stream's normal flow; in that limited case the button can be offscreen until the reader reaches it. Browser geometry and accessibility acceptance remain separate from component checks.

The standard suite passed 151/151 and focused observer/layout checks passed. `look-latest2-geometry` passed 13/13, including a real peer-chat arrival after trusted wheel input, stable reader position, trusted Latest activation with retained visible focus, and unchanged player identity/mute/pause. Other placement cases use explicit synthetic state; they are not media-playback evidence. The earlier `look-latest1-geometry` timed out at the 360-second outer limit with no final JSON. Its normal exit/cleanup is unknown; a subsequent native census found all recorded identities absent and no CFT processes, with the private profile retained. A competing test-view/button observer loop was the source hypothesis; the stack diagnostic yielded no frames. The fixture button was isolated and production observers ignore their own button mutations, with a bounded regression and fresh successful run. This supports the fix without proving the original hang's exact cause. Page evaluations now have a bounded wait so a future stalled evaluation can reach test cleanup before the outer deadline.

The first final full component run (`look-final1-components`) passed 1,334 of 1,347 with 13 failures and unchanged inputs. Twelve failures came from two older app fixtures missing the native button `dataset`/style API used when clearing the new control; their forwarding and picture assertions were retained while making the fake elements coherent. A media-anchoring wiring assertion expected the old direct-callback syntax; it now checks both named owner bindings and wrapper forwarding, retaining the independent two-owner behavior test. The three affected files passed 21/21 after test-only corrections; the complete suite still requires a fresh pass. No production code was changed for these fixture corrections.

`look-final1-card-stream` passed the first six checks then failed an unlabelled strict comparison before the second capture, in `later-unmuted-video`; source inputs were unchanged and owned cleanup passed. The captured state had one ended capture and no second capture. This is consistent with the immediate scheduled oscillator-value assertion but does not prove which comparison failed. The generated fixture now records context/time/frequency state and waits for an actual running source analyser signal at 660 Hz before capture two. The peer-side 55-second bound, distinct old-ID exclusion, same player/source identity, decoded 660 Hz/RMS/frame progression and cleanup remain required. Primitive assertion values are retained for future diagnosis. This is a test-source precondition change, not a product or audio-quality fix; a fresh native pass is required.

## Final source and public release (6 November 2026)

PR 93 merged as `2eac4fa`; application bundle hash prefix `74445ae` passed 1,347/1,347 component checks, 151 standard checks, type checking, build and documentation checks. All twelve scoped browser gates (the eleven owner-requested gates named in the dated release ledger plus geometry), the strict caption cases (18), and the new-below readability cases (6) passed against final source `b240ad3`. The downloaded deployment archive contained 22 payload entries; 20 served assets, including all five pinned fonts, matched the expected source. Deployment at 12:32 UTC was followed by passing public A/V checks at Lambda.

The earlier component failures, geometry timeout and first `later-unmuted-video` failure above remain part of the evidence. They were not deleted or rewritten as passes. The later final-source results include the described test-fixture and harness corrections. The 22 archive entries and 20 served assets are different scopes; the counts do not imply that every archive entry is served.

These results cover the recorded source, gate and public A/V checks. Programme media remains peer-to-peer. They do not establish broad transfer, decode or playback reliability, separate-network operation, physical-device or speaker acceptance, screen-reader use, full-match continuity, or owner enjoyment.


### Replay disclosure found in actual editorial review

Actual public card-stream capture and the independent Editor found that a replay's AI caption was visible while its source/uncertainty text was only inside closed details. PR 97 (`e2e5e0d`) moves that existing disclosure directly after the caption, keeping timing/original text in details and preserving media ownership and controls. Its source checks passed 1,360/1,360 components and 160 standard checks, plus types/build/docs; affected native replay (8) and layout (13) checks passed on the frozen source. The fresh public 14-check run and separate full-card Editor review confirmed the disclosure with details closed; caption text matched its gateway response and did not claim a second goal. Details are in the dated release ledger. This UI correction does not improve speech recognition or establish the overall football experience; actual transcript name/score errors remain an editorial finding.

The 7 November [lean-back release result](039-lean-back-media.md#recorded-release-result) records the later permanent video picture areas, automatic focus behavior and light-control palette corrections. Actual phone-sized Editor samples resolved the observed overlay and contrast defects, and the subsequent public check includes all five font assets. The earlier release record remains unchanged; physical listening, devices and full-match acceptance remain separate.


The [automatic viewing release result](039-lean-back-media.md#automatic-viewing-release-result-7-november-2026) records shorter complete transcript cards, shared layout ownership and Latest's text-protecting full/compact placement. The source and public checks retain the five-font asset scope. Simulated larger text and browser touch remain separate from physical-device and screen-reader acceptance.

### Local obstruction follow-up candidate

A subsequent generated-capture run exposed an interrupted possible-moment video. An independently reproduced geometry defect treated Latest's safe middle-gap placement as the bottom of the entire readable surface. The private correction keeps the real viewport/scoreboard/scroller edges and subtracts only the control's actual overlap with a picture. Focus and automatic-start checks share that area calculation; the director cannot claim a still-covered target was presented, and explicit reveal does not move a picture merely because it is below the button. Reader anchoring also excludes the floating button as content. The existing collision-aware full/compact placement remains.

The original focus counterexample and a centre-hit reader regression failed before their corrections. Targeted geometry, focus, director and reading checks pass, but a fresh frozen native run must establish continued playback. These source counterexamples do not prove the exact callback that interrupted the earlier browser run. Its metadata declared a 26.048-second clip, while the observed video reset after about 2.34 seconds; natural completion, the longer-duration target and physical listening remain unqualified.

## Possible-moment reference follow-up candidate

The transcript-directed producer adds an audio-suggestion suffix that the earlier caption presenter did not recognise. Its raw approximate ISO timestamp and suffix consequently filled several heading lines in the delivered generated-media viewport. A strict presentation-only parser now recognises that exact producer-shaped format and displays `Possible moment · first shared …` consistently across video, sound, picture and replay references. This is a format match, not proof of who wrote the caption. Invalid dates, unknown, reordered or truncated suffixes remain literal; manual captions and the signed original are preserved. The displayed time is the sharing time, never an inferred capture time or match clock.

`Partial context` remains visible in the video's header and in standalone audio/replay provenance, including after a sampled-audio AI description arrives. The original caption stays in details; sampled-audio uncertainty remains. Keyed media/card targets and controls are reused. Three before-fix presentation checks failed; the author's 75 focused presentation, actual-view and timeline checks plus type checking passed. The critic independently passed the same 75 checks and inspected grouping/uncertainty rules. Actual native geometry, screen-reader, physical-device and owner presentation acceptance remain separate.

## Site-wide extension — 8 November 2026

PR #117 extends the released design to the public homepage and host controls. The current common shell uses page `#080e12`, panels `#121d24`, rules `#33444e`, muted text `#afbec6`, secondary text `#d9e2e7` and signal/focus `#9befbe`, retaining the original type families and semantic card colours. The homepage uses a large photographic hero, explicit sharing/creation actions, a three-step guide, private-room listings and an invitation panel. The host sound monitor explicitly resets its local palette and colour scheme to dark. Atmosphere photography is labelled and does not imply current programme imagery. This supersedes the earlier shell colours without rewriting the earlier release evidence.

Controls and their IDs, invitation credentials, consent, media targets, sound ownership and generated-card content/order are preserved. Decorative photographs have empty alternative text or are CSS backgrounds. Responsive grids collapse for phone widths; reduced-motion preference is respected. Fragment-navigation links were removed during critic review because app fragments can contain private hosting authorisation. See [the dated release record](../sitewide-design-release-2026-11-08.md) for checks and deployment scope.


## Stream-control access follow-up — 12 November 2026

The existing Start/Resume, Pause and Sound controls form one compact fixed group
at the lower right while the story-room controls are available. Help, data
preferences and jump controls stay in normal flow. The actual control rectangle
is an obstruction for media visibility and Latest placement; it does not shorten
the whole viewport merely because it occupies one corner. When its default
position would intersect the visible composer, the same controls use their
original normal-flow row above help and chat. Placement uses visible viewport
bounds and conservatively includes the row's own height and margins in the
collision check, so inserting it does not immediately switch it back to fixed.
The group also uses normal flow when there is insufficient visible room or at
viewport heights of 320 pixels or less.

While a room-composer editor has focus the group is hidden, preserving the draft,
focus and programme intent; it returns on blur. This trades temporary access to
the floating group for unobstructed typing. Existing in-card controls and their
meaning remain. No source-audio ownership, pause, mute or cursor policy changes.

The preceding R41 targeted run stopped before any mute click because neither
sound candidate passed its visible hit test. Its screenshot shows a playing
generated clip, but individual sound-control rectangles were not retained, so
the exact cause remains unknown. Source rectangle tests are not browser layout
proof. Qualification must inspect the new group at desktop and narrow viewport
widths, composer focus/draft retention, actual mute/unmute and early clip return,
with the ordinary two-clip/rejoin journey recorded separately. Physical devices,
listening and owner acceptance remain separate.

A subsequent 320-pixel browser diagnostic retained a screenshot and hit targets:
the visible composer covered both fixed buttons. This establishes the obstruction
in that run, without changing the earlier unknown-cause record. The first collision
repair made the controls clickable but its raised column covered help text.
That result is preserved. The simplified placement returns the same controls to
their original row when needed, protecting chat and help without another floating
layer. Normal-flow controls may be outside the viewport in some reading states;
visible access in the declared viewing journey must still pass the browser hit
test. Narrow layout, visual-viewport resizing and the mute/stop journey require
browser qualification of the repaired build.

## Transcript passages: presentation candidate — 12 November 2026

The candidate presents the completed part of a transcript passage as one
chronological paragraph. Related signed excerpts can join across intervening
stream events, while the passage enters the newest-first stream when it first
becomes readable. A collapsed Transcript details section retains individual
excerpt timing, gap notices and correction controls. Source offsets do not
identify capture epochs, so those details explicitly describe continuity as
uncertain. Punctuation is an automatic transcription cue, not proof of a
complete or accurate sentence.

Unfinished or boundary-uncertain text remains available in one optional
non-card disclosure, with the original excerpt available for correction. A
short gap within the existing timing bounds is shown in the passage details;
a larger gap or timing reset does not silently join fragments. Passage
assembly has explicit member and time bounds. These are presentation limits,
not expanded network, audio or retention quotas. The stream retains the
existing keyed reading and media controls. Repetitive-speech concern remains
visible next to the prose, with its review disclosure initially open; the
stream director excludes the flagged excerpt from its word count.

The candidate's focused source checks cover interleaving, six-part sentences,
gaps and subsequent recovery, bounded pending text, corrections including a
partly pending signed excerpt, review warnings, ordering and existing scroll
and media-anchor behavior. These checks do not establish native browser layout,
perceptual quality, production deployment or owner acceptance. Browser and
Editor review of actual rendered passages remain pending; do not treat this
candidate as released or as a change to programme-audio behavior.

An adversarial correction case also reproduced a stale passage reference after
reconciliation split a group. The assembler now follows the last discovered
signed excerpt through the updated group mapping. Its regression verifies that
an intervening chat cannot separate the pending beginning from its continuation.


### 12 November 2026: readable passages and source-tab sound releases

PR #142 (source `7ee67f1`) shipped the readable-passage presentation. The full
source check passed 3,136 component tests plus build, types, standard tests and
document validation. A controlled Chrome comparison of the actual old/new view
and styles at desktop and 390-pixel width passed independent technical and
Editor reading review. Sentences spanning chat, six fragments, corrections,
reader position and drafts were exercised. The fixture used synthetic text;
it did not qualify ASR accuracy or late out-of-order reconstruction.

PR #143 (source `3eaacbf`) added the visible possible-gap label and requested
local tab-audio suppression through one shared capture-options helper on all
five capture paths. Build, types, standard checks, 3,141 component tests and
documents passed. One generated-tab Chrome capture kept enabled audio for
20 seconds, produced a nonzero encoded signal and played an unmuted test
monitor. The browser reported the suppression setting; this establishes a
requested setting, not physical speaker silence. The separate Editor passed
the gap wording in actual desktop and phone-width stills. Host guidance had
source-copy review only. A repeated composer paint in the component phone
capture remains unexplained; production DOM duplication was not established.

Both releases updated the existing AWS packages and Pages frontend. Public
readback matched all 27 assets, including five fonts. The current released
app hash is `fd6547ddd4e79c50819be0c8b7dc05410e361fbffad48c58563fd20d4ec54eed`;
Pages commit is `5a93dedec00977e2fe38d1ec01364d52d424b66a`. The saved offline
guide opened in the controlled browser and its Save control downloaded valid
HTML. OS-native file sharing was not tested.

These are scoped presentation/capture releases. Human listening, physical
silence, actual public-room delivery on family devices, complete-event
endurance, engagement and owner acceptance remain open.

### 13 November 2026: make the shared-sound choice easy to find

The owner reported that choosing **Follow current shared sound** restored
audio on a phone, but the control was difficult to see. That report does not
pin the browser or release and does not establish automatic startup recovery.
The existing released panel already has solid, contrasting colours.

The choice now has a labelled **Shared sound options** heading and a distinct,
full-width primary action. The skip warning stays immediately above that
action and remains in its accessible description. The existing attention
button reveals the warning and action together, then focuses the action;
revealing the choice does not confirm it. Offering a choice does not move
focus. Confirmation, paused intent, the global sound preference and all media
transport policies are unchanged.

`checks/sound-choice-layout-browser.mjs` exercises the shipped markup, styles
and actual reveal handler at phone, short landscape and desktop sizes. Its
synthetic offered state checks contrast, target size, keyboard activation,
visible warning and action, toolbar overlap and disabled-state behaviour.
It is a presentation check, separate from actual source recovery, screen-reader
testing, physical-device listening and full-event acceptance.
