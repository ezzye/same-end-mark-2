# ADR-067 — Not all bytes are the same: valuable moments per programme

Status: patch on `2fdbfb4` (PR #325), stacked on ADR-066, 16 November 2026. Not merged, deployed or released. Component checks only.

## Owner decision

Not all bytes are the same. The Editor needs to understand, to some extent, what is happening. For football the video, audio and text around chances and goals are the most valuable; for boxing, knockdowns and knockouts. Boxing is the next programme.

## Decisions

- **Each profile names its valuable moments** (`EDITOR_VALUABLE_MOMENTS` in `editor-glossary.mjs`), and the Editor marks them as key moments, significance 3, with its fullest writing.
  - Football: a goal, **a clear chance to score** (a shot saved, blocked, off the woodwork or just wide, or a player through on goal), a penalty award, a sending-off, the final whistle. A clear chance was previously only a "notable update".
  - Boxing: a knockdown, a knockout, a stoppage, a boxer badly hurt or in real trouble, a point deduction, the announcement of the result.
- **Boxing profile.** A third choice beside Football and Something else. Its own subject line (name the round when known; do not score the fight), kinds, and a vetted glossary of eight entries. The football score rule does not apply to it.
- **Valuable moments are prepared first.** A viewer's device prepares the clip of a key moment ahead of any routine clip, newest first within each group. This is in addition to the existing option to prepare video for key moments only.

## Not done

What the sharer's laptop cuts, keeps and sends first is unchanged: clips are still made on the existing rules and offered in the existing order; only the viewer's own queue is reordered. Retention is unchanged. The boxing glossary was written from general knowledge and has not been checked against any commission's rules. No boxing commentary has been run through the Editor.

## Checks

`checks/live-text.test.mjs` (profiles, prompts, valuable moments); `checks/editor-desk.test.mjs` (boxing glossary entries within limits); `checks/clip-viewer.test.mjs` (key-moment clip first; fallback when the priority check fails).

## Follow-up on 16 November 2026

The primary sharer now gives completed clips that match a source-backed key moment preference when making space. The controlled comparison covers card churn, reopening storage and peer playback. Capture timing and the order of outgoing clips remain open. [Retention comparison](../verification/important-clip-retention-20261116.md)

## Source cuts for editorial key moments, 17 November 2026

The primary host can use the signed Editor decision and its observed speech intervals to select a cut from its retained recording. This connects the sport-specific editorial choice to capture. Ongoing playback, the recording budget and explicit viewer Play are preserved. [Capture comparison and remaining limits](../verification/editor-key-moment-capture-20261117.md)

## Sending competing clip objects, 17 November 2026

A sharer or eligible forwarding peer can give an immutable clip object an extra sending turn when a current, unedited signed key-moment post supports every locally servable clip using those bytes. Use the signed source, recording position and card identity. Ambiguous shared headers, ordinary clips and unavailable or withdrawn evidence fall back to ordinary scheduling. The peer determines priority locally when it accepts the transfer.

Keep essential traffic first. Alternate a preferred optional turn with a fair turn across all eligible peers. Retain channel order, buffer caps and existing transfer permissions. Receiver intent stays local. The protocol adds no field and does not change when viewers can play. The disk-read queue and an already started transfer keep their existing ordering. See the [matched comparison](../verification/key-moment-uplink-20261117.md).

## Boxing replays, 17 November 2026

A replay of a knockdown should be readable as a replay from its headline. A fresh knockdown and count supported by the adjacent source words can receive highlight priority. Preserve any slip decision, negation or uncertainty that qualifies the action. [Source cases and qualification](../verification/boxing-replay-20261117.md)
