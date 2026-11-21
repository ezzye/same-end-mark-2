# ADR-083 · The feed speaks plainly

21 November 2026. First slice of the [live rooms goal](../goals/2026-11-21-live-rooms/README.md). Proposed patch.

## Decision

Nothing a reader sees in a room's feed may sound like a system reporting on itself. Where there is nothing natural to say, the feed says nothing.

## What changed

- **A clip with no words carries no caption.** "From the shared screen", "Audio suggests a possible moment", "Shared moment", "Partial context" and "Words from the clip are available in details." are gone from the feed.
- **A clip's words stand as words.** The prefixes "From the clip's sound:" and "Caption:" are dropped. One complete sentence heard in the clip is enough to show beside it; a fragment is not shown.
- **A score change is said as a person would say it:** "The scoreboard showed ESP 0–1 ENG." The same sentence is offered when the clip is shared outside the room.
- **A scene clip says a title it read** ("The title comes up: “The Long Field”.") and nothing for a cut or a fade.
- **The sharer's note is shown as the note**, in the room and in shared text, without "Sharer's note ·" in front.
- **A post that is out of date or not fit to read is not shown to the room.** The sharer, who can correct it, still sees it, marked "Not shown to the room" or "Out of date". A one-sentence correction now counts as fit to read.
- **Disclosures have short names:** "More", "Delivery", "What was said". A replay no longer carries "Caption supplied by the sharer."
- **The revised feed labels live in** `src/feed-copy.ts`.

The time label identifies when a clip was shared. Score copy describes what the scoreboard showed when the clip was made. A guest sees no empty automatic clip card while the clip has no usable words, media or available action. An author can correct held writing, but a share link is offered only for writing a guest could actually open. Hidden reporting cannot fold the underlying readable transcript.

Signed captions on the wire are unchanged. What a cut-short clip is, and what was heard, remain in the card's details.

## Not done here

- Many reader-facing strings remain inside `timeline-view.ts`, mostly behind details. They move to `feed-copy.ts` as each is touched.
- The current room uses the social layout. Retirement of the older layout is a separate change.
- "Room sharer", "Replay", the kind badges, and the "Screen:" score line were left as they are.
- The transfer patch changed browser selectors without running them in its VM. Release qualification and public checks are recorded separately.

## Verification

`checks/room-timeline.test.mjs` renders a feed with every kind of automatic clip, a clip with heard words, a fragment and an unfit post, and asserts that no visible text matches the old system phrases and that the natural lines are present. `checks/clip-presentation.test.mjs` was rewritten around what a clip says. The feed was also drawn in Chromium from the app's own code before and after; the text of both is with the patch.
