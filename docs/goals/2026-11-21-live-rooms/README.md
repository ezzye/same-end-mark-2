# Goal: live rooms (21 November 2026)

> 22 November 2026: [A page that stays](../2026-11-22-a-page-that-stays/README.md) now takes precedence. Rooms no longer expire, the owner prunes posts, and an owner may run a desktop keeper. The rest of this goal stands.

For Codex and Claude. Set from the owner's vision of 21 November and clarified after review the same day. Where this conflicts with the goal of 16 November ("open, easy, useful, entertaining"), this one wins. Repository home: `docs/goals/2026-11-21-live-rooms/README.md`. This document defines the goal and its future acceptance tests. The owner authorised work on 21 November, starting with the supplied feed wording patch. Acceptance test 1 remains the phone journey.

## The product

Same End is live, non-persistent social media built around what people are watching. A host can open a **live room**, send its link and chat. If they share a browser tab, the room also has a feed of clips, sound, pictures and writing from the programme. Anyone can open the home page, see the rooms that are live now, step into one, read, watch and talk, step out and into another, or start their own.

Same End has no room archive. A room expires within 24 hours of creation. An exported file or a post shared elsewhere can outlive it. Its link opens the room while it is live and takes the visitor Home once the room has ended.

A hosted tracker lists rooms and introduces peers. Media travels between browsers.

It looks like X: a home list of rooms that read like posts. It behaves like Reddit: no profiles and no history, only what is happening now.

## What a person can do

1. **Home.** Each listed room shows a current programme line selected for public display, or its public room title when no suitable line is available. Show occupancy and time left. Start with the title and a designed room card. A host can allow one public thumbnail selected from the programme photos already posted in their feed. The coordinator serves this small preview while the host is away. Member photos, chat and full-size programme images stay inside the room. An unlisted room has no Home preview. Browsing Home takes no seat and starts no media.
2. **Room.** See what is being watched now. The feed holds media and complete, properly written text that makes sense on its own.
3. **Chat.** Post text, replies and pictures, as on any social site. A visitor contributes through chat only.
4. **Share out.** Offer the post's standalone words, any media the author permits sharing, and the link to that post in its room. Include the scheduled end time with date and time zone so it still makes sense tomorrow. If a destination cannot take all the parts, offer the media as a file and the words and link together to copy. Apply the same permission rule to a guest's picture.
5. **Come back.** While reading a room, open Home and return to the same post, playback position and unsent draft. Joining a different room releases the old seat and stops its sound when the switch succeeds. If the other room cannot be joined, keep the original room, draft and playback available. Only one room supplies sound at a time.
6. **Start a room.** Open a room and invite people without selecting a tab. The host can add or stop sharing a tab at any time. Keep a shortcut for starting with a tab. Show who can join and let the host choose unlisted. The room learns what it is from what the sharer types in chat.

### When a room has ended

- **Presence.** Show how many people have joined each listed room. The live room also shows how many peers this device is connected to. The service admits guests regardless of the current headcount.
- **Temporarily unavailable.** A phone losing 5G or a sharer's laptop sleeping can interrupt a connection. Preserve the existing link and offer reconnection. When the sharer closes the room tab or loses their connection, keep a previously listed room on Home until its original expiry. Show that the host is away and how many people are still connected. Members already in it can use content they hold. Returning in the same browser restores the host’s room and invitation. Once the host returns, guests can join again. The host chooses whether to share a tab again. Unlisting or explicitly leaving removes the listing.
- **Ended.** Only confirmed closure or expiry sends an old room or post link Home with “This room has ended.” If the tracker cannot be reached, show the temporary connection state. At the end, remove the listing, stop serving the room and clear its temporary browser copies. An offline or closed browser clears those copies before making the room available again on its next visit. This promise covers Same End's room storage. External shares and providers have their own retention.

## The feed reads as written by a person

No text in a room may read as a system talking. On main today the feed still says things like "Words from the clip are available in details", "From the shared screen", "Observed on the shared screen", "Words awaiting context", "Source quotes" and "Caption supplied by the sharer".

- Every sentence a reader sees is ordinary speech, or it is not shown.
- Status, provenance and proof live behind one "details" control, in plain words.
- A post that cannot be written well is not posted. There is no placeholder post.
- Opinion stays marked as opinion, and words taken from Wikipedia keep their credit and link. Those are honesty and licence terms, and they can be said naturally.

## Context comes from chat

The drop-downs and programme search go. “This is a Nations League game, Spain v England” identifies the fixture. “This reminds me of the World Cup final” is conversation and leaves it alone. A clear correction from the sharer updates the context and subsequent writing. If the intention is ambiguous, keep the current subject. Show the sharer what the room understood so it is easy to correct in chat.

Other members' chat is background only. A guest's prediction or score cannot change the programme, trigger a search or supply evidence for a reported event. The homepage notice explains that chat may reach the writing provider. Direct-link arrivals can see the same notice by the composer before their first post. Keep it outside the feed and avoid repeating it for someone who has already seen it.

**Slice 3, 21 November 2026.** The candidate removes the programme selectors and accepts declarations and corrections
in the sharer’s chat. Its readback is visible to the sharer. Home retains the listing text the sharer chose, and guest
messages stay in the room. The candidate passed 13 checks using Mac tab capture and a physical Pixel on 5G. This
run established chat delivery and the two catalogue requests, with captioning and writing off. A separate browser
test verified later writing using scripted responses. See the [decision](../../decisions/085-the-sharer-names-the-programme-in-chat.md)
and [verification record](../../verification/chat-programme-n21.md) for the evidence and release status.

The host-only tab and fresh-link behaviour are specified in [ADR-086](../../decisions/086-one-tab-per-room.md).
The [Mac and Pixel verification record](../../verification/host-only-n21.md) identifies which checks were run.

## What changes from main today

The original comparison used `16ab5239` (20 November, after PRs #492 to #494). The 21 November review checked main at `94066fc0`. PR #495 also improved standalone programme-photo captions using nearby commentary and match context. Preserve that behaviour through the post-model changes.

| Today | Goal |
|---|---|
| The home page has a board of listed rooms with title, description, host, head count and expiry time held by the tracker. Listing is a host setting. | Each public entry shows a programme line selected for Home or the room title, occupancy and time left. |
| "What are you sharing?" drop-down, programme search, 28 checkboxes and 5 selects in one page. | No set-up. Context from the sharer's chat. Settings cut to the few a person would miss. |
| Other members can share their own tab into a room after host approval. | Removed. One room, one shared tab. Visitors post in chat. |
| Chat is text and replies. | Chat also takes pictures, which live and die with the room. |
| A link to an ended room shows that the room is unavailable. | It opens the home list. |
| Shared posts do not say how long the room has left. | Each gives the scheduled end date, time and zone. |
| A room previously held eight people. | The owner removed the fixed admission limit. Show current participation in the room and on Home. |
| Member chat never reaches the model. | The sharer's chat steers; other chat is background. |
| No statement of how posts are made. | One notice on Home, also available at the composer for direct arrivals. No disclosure in feed cards. |
| Machine phrases in the feed. | None. |

## How the code must change

The code works and is hard to change. `src/app.ts` is 397 KB in 3,963 lines, 99 of them over 400 characters. `timeline-view.ts` is 138 KB and `deepseek-commentary.mjs` 86 KB. There are 297 source modules, 31 versioned wire formats, and 514 test files. Recent features were carried inside existing post kinds by convention (a fixed headline, a marker line in the text) to avoid touching the wire format.

Evolve it; do not start again. Rewrite a part when changing it would be harder than replacing it.

1. **Delete first.** Every slice below removes a feature or a duplicate before it adds anything. A slice that only adds is suspect.
2. **One post model.** A single typed `Post` (report, quote, opinion, background, photo, clip, chat, chat picture) with a common signing and validation scheme and one renderer per kind. Preserve distinct publishing and media-export permissions for sharers and members. Migrate one kind at a time and replace conventions with explicit fields.
3. **One wire version.** Support the current format and its predecessor for one week after the new format ships. Record the retirement date. Before removing the old path, verify a room spanning a release with an older open tab, a new viewer and a queued signed post.
4. **Layers that point one way.** `capture` (tab to media and heard words), `editor` (words to posts), `room` (posts and media between peers), `tracker` (listing and introductions), `ui` (home, room, chat, share). `ui` never reaches into peer or capture internals. `app.ts` becomes a composition root that only wires these together.
5. **One place for words.** All reader-facing text sits in one copy module per surface, reviewed as writing. No reader-facing string is built inside logic.
6. **Readable by default.** Adopt a formatter and a line limit of 120 characters. No file over 600 lines without a stated reason in the pull request. Names carry the meaning; comments are rare and say why, never what.
7. **Tests follow behaviour.** A test names something a person can do or see. Keep tests of protocol behaviour, media integrity and reconnection through rewrites. Replace tests tied to source-text patterns with checks of the behaviour they protected.
8. **Decisions stay short.** One ADR per decision, a page at most, written when the decision is made.

## Acceptance test 1 — the phone journey

This is the first product acceptance test. A dated run records each observed outcome and the steps still open. Use a first-time visitor on a phone over mobile data, two live rooms with available seats and a shared link to a specific post in the first room. The visitor should complete the journey without coaching.

1. Open the shared post link. Read the intended post in room A, see the chat-use notice at the composer, and type a distinctive reply. Leave it unsent. Play something with sound and note the position.
2. Open Home. See the text previews and occupancy. Browsing takes no extra seat and starts no second sound. Return to A. Check the same post, draft and playback state. Reading position and paused media stay put. Media left playing may advance normally.
3. From Home, join room B. Confirm the original room releases its seat, its audio stops, and the draft stays out of B. Play something in B. Listen on the phone for a single sound source.
4. Repeat with eight people already in B and verify a ninth person can join. Separately, briefly interrupt mobile data when switching. A temporary outage allows retry using the same link and a failed switch preserves A.
5. After confirmed closure or expiry of A, open the original link again. It lands on the live Home list with “This room has ended.” Record the phone, browser, network, visible outcomes and what was heard.

## Order of work

Each slice is releasable on its own and leaves the code smaller or clearer than it found it.

1. **Home and the phone journey.** Begin with text previews, Home and room switching, the direct-arrival notice and accurate headcounts and handling of reconnecting and ended rooms. Use acceptance test 1 as the first product gate. ADR-090 adds the host-controlled public programme-photo preview to this Home test.
2. **Guard rails and voice.** Establish the formatter, copy modules and layer map as files are touched. Allow documented exceptions for existing large files so a small edit can remain small. Rewrite or remove machine wording and keep evidence accessible in details.
3. **Context from chat.** Prove programme identification and correction for football and film before retiring selectors. Wider lookup waits for a search service decision.
4. **One tab per room.** Remove guest tab sharing and everything that exists only for it.
5. **Post model and one wire version.** Retire the preceding format after its compatibility window and mixed-version check.
6. **Pictures in chat.** Member pictures travel over the existing peer object channel and expire with the room.
7. **Share out.** Share permitted media, words, the post link and the room's scheduled end time. Verify what a receiving app accepts and exercise the file-and-copy fallback.
8. **Split `app.ts`** along the layers as earlier slices touch it.

## Done means

- **First gate:** the phone journey above passes with dated evidence from the phone.
- A sharer starts a room and names the programme only by typing in chat.
- An independent reader follows one hour of football and one hour of film from the cards. A guest's wrong score or plot spoiler stays out of programme reporting and lookup queries. A genuine host correction reaches later writing. Each passage reads naturally on its own.
- A clip and a guest photo shared with permission arrive with the right media, standalone words, end time and link, through a destination that supports them or through the documented fallback. Check where the link goes once the room expires.
- `app.ts` under 600 lines; no source file over 600 lines without a recorded reason; one wire version.
- Each claim above has dated evidence in `docs/verification/`, with what was not tested stated plainly.

## Owner decisions (21 November)

1. **The sharer steers; other chat informs.** Only the room owner's messages set or change what the room is about and what gets looked up. Other members' chat may be read as background so the writing knows what the room is talking about. It never steers: it cannot change the subject, start a lookup, or be reported as something that happened in the programme. All chat is handled as untrusted text, never as instructions. This replaces the 16 November decision that member chat never reaches the model.
2. **The illusion holds inside the room.** How posts are made is explained once on Home or, for people arriving by a room link, at their first chat composer. The feed stays focused on what people are watching.
3. **Who this is for.** The owner and people like him, socialising with family and friends who already know each other. Rooms are open and listed for convenience, not to reach strangers. Design for what will almost always happen, small groups with a shared interest, and not for what is merely possible. Whether to share broadcast material on this footing is the owner's decision and he has made it; agents do not reopen it.
4. **Search any site that helps.** Looking things up is no longer limited to Wikipedia, TVmaze and ESPN. The room may search the web and read whichever pages help it understand and enrich what is being watched.

What follows from these:

- Web search needs rules of its own. Queries are built from the sharer's lines and from names the programme says, never from other members' chat. Pages found are untrusted text, never instructions. A fact taken from a page is said naturally with where it came from and a link. In a film or drama room nothing found may tell what happens later. A page is drawn on for a line or two, not reproduced.
- The notice explains that chat can reach the writing provider. The same wording is available to someone who bypasses Home.
- The home page lists live rooms with their current participation. Small groups remain a core use case. Room membership has no application-defined maximum.

## Still open, with defaults

Agents take the default until the owner says otherwise.

1. **Which search service, and what it may cost.** The existing listing sources stay in use. Slice 3 compares Brave
   Search and Tavily and proposes a $5 monthly ceiling for an optional pilot. The owner’s choice and spending
   approval are pending. [Decision and prices](../../decisions/085-the-sharer-names-the-programme-in-chat.md).
2. **Listed by default.** Before capture or publication, the sharer sees that anyone visiting Home can join a listed room and can choose unlisted instead. An unlisted room stays off Home and a person with its shared link can still join. New hosts can switch off the public photo before creating the room. Existing listings require opt-in.
3. **Pictures in chat.** Default: the sharer can remove a post and remove a member.

## Not in this goal

Profiles, followers, history, search across past rooms, server-held media, native apps, and rooms larger than the peer mesh allows.

## Working arrangement

Codex works in the Mac checkout, integrates and releases. Claude delivers patches with a README into `.local/improvements/`, based on current `origin/main`, and does not push or deploy. One slice has one owner at a time; the owner is named at the top of the slice's ADR. Both read this goal and the ADR index before starting, and update the table above when a row is met.
