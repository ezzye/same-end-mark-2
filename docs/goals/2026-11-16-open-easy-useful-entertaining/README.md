# Goal: open, easy, useful, entertaining

Set by the owner on 16 November 2026. Same End is a tool for sharing, owned by Unsigned Media Ltd. It is for family
and friends who find a room link on social media. The room does the sharing.

- **Open.** Any link goes straight into the room. Listed rooms are open to anyone. Chrome, Firefox and Safari; Android
  and iPhone. A post can be reposted to public social media with a link back to the room.
- **Easy.** No question is asked of a newcomer. Posting to a social site is one choice. Nothing on a post reads as a
  warning, a badge or an apology.
- **Useful.** The writing is the best part: passages of two or three paragraphs, so the gist survives a wrong word,
  as it does with subtitles. The writing knows what the screen shows and states the score. Not all bytes are the
  same: in football, chances and goals matter most; in boxing, knockdowns and stoppages. Those get the fullest
  writing and their clips go first.
- **Entertaining.** A voice worth staying for and a post worth reposting.

## Owner decisions

1. The text may be wrong the way subtitles may be wrong. It must not invent a decisive event.
2. No notice about how the writing is produced, on posts or anywhere else for readers.
3. Member chat never reaches the model. Text read from the sharer's own screen does, as context.
4. Nothing is posted to a social site for anyone; the person presses send there.
5. Boxing is the next sport.

## Implementation and qualification

This release starts with the eight patches based on `2fdbfb4`, integrated with the capture and room-recovery changes through `0add8c5`. Real-event acceptance remains open.

| Area | What this increment provides | Remaining evidence or work |
|---|---|---|
| Longer writing (ADR-066) | Signed passages up to 1,500 characters. Updated viewers can receive a passage over the bounded peer channel. Older viewers receive a signed short version under the same post ID, including edits and withdrawals. | First-time readers following a full event. |
| Football and boxing (ADR-067) | Per-sport editing and viewer-side preparation of high-priority clips. The primary sharer can now cut around a locally issued key moment when its signed words and recording are still available. [Capture comparison](../../verification/editor-key-moment-capture-20261117.md) | Measure missed moments, false alarms, preparation and playback on a weak link. Completed key clips now get preference on the primary sharing laptop. Real match and boxing cut quality, late decisions outside the recording window and priority across a full host restart remain open. The uploader now gives eligible key-moment objects extra turns under contention. See the [matched transfer and playback trials](../../verification/key-moment-uplink-20261117.md). [Retention check](../../verification/important-clip-retention-20261116.md) |
| Programme graphics (ADR-068) | Confirmed scores, match clocks and standalone round graphics at the top or bottom of a shared picture after two matching readings. An event-aligned scoreboard reading can appear in the signed prose. The sharer's settings describe which text goes to the provider. | Lower-third captions, other graphics, real broadcast score and round accuracy. |
| Room writing (ADR-069) | Room posts and outward text omit repeated AI labels. Signed revisions and quoted source material are retained. | Independent readers judging the result across three events. |
| Sharing (ADR-065, ADR-070) | Own chat and eligible Editor posts prepare share text on opening. Media exports require source permission and a prepared file. Destination buttons hand off the text or offer a copy/download fallback. Link previews are generic. | The real X composer preserved the prepared words and example link and showed a manually attached Same End video. [Unpublished X draft trial](../../verification/x-selected-video-20261117.md). Other destination composers and a person returning from a deliberate public repost remain open. Completed posting requires a person. |
| Mobile conversation (ADR-071) | On the released site, a new post held the visible reading card in place with the keyboard open on the iOS 26.5 and 27.0 simulators. The Mac received both replies. [iPhone Safari keyboard and incoming-post trial](../../verification/iphone-room-composer-20261117.md). | Physical phone keyboards, older phones and first-time use. Some connection status wording remains. |
| Safari | Fresh Safari viewers on iOS 26.5 and 27.0 simulators opened a real post-specific link and deliberately played the selected video. [Timing, phone trial and limits](../../verification/safari-android-post-links-20261117.md). Earlier trials also exercised file handoff. | This release on a physical iPhone through a whole event. |

See the [earlier Safari trial](../../verification/ios-selected-file-20261115.md) for its exact scope. The [production release and physical Pixel results](../../verification/room-passages-20261116.md) record the two deployed changes and the short mobile trial. A later [100-minute Mac-to-Pixel trial on 5G](../../verification/mac-pixel-natural-renewal-20261116.md) passed natural renewal, fresh playable video and correctly scored Editor posts on the public site.

The [17 November cellular trial](../../verification/editor-key-moment-capture-20261117.md#gateway-repair-and-physical-recheck) verified that a Pixel could follow the Editor post to the specific 38-second clip and play it over 5G. The Mac captured a fictional chance. Whole-event acceptance remains open.

A [three-member connection trial](../../verification/three-member-connection-updates-20261117.md) covers signalled join bursts, current playback and two-way conversation during a newcomer’s arrival. Mobile-network and real-event qualification remain separate.

## First impressions: highlights follow the words (ADR-072, 17 November)

The owner's reading of the released room: too much shared too early, text posts too short, clips routine rather than eventful, advertising clipped, and Get video sometimes ending in nothing. [ADR-072](../../decisions/072-highlights-follow-the-words.md) changes the sharer's pacing: clips are cut on events (a spoken cue, the Editor's key moment, or a rise in the crowd or the commentator's voice, closed by the whistle), a routine clip only after ten quiet minutes and never in the first two, at most four in ten minutes, none from an advertising break; the Editor gathers about 110 words or 75 seconds before writing unless something decisive is said; a chosen video shows its progress and says when it has not arrived. Checked with generated sound, scripted transcripts and unit tests only. Open: a real match and advert break; the cause of transfers that stop; the owner's picture cues (the goal in shot, players celebrating), which need a local vision model and a longer rolling recording.

## How we will know

Judged by evenings, not component checks: three real events in a row, one of them boxing, where a friend arrives from
a social post in ten seconds without help, a reader can follow twenty minutes from text and pictures and has the gist
right, and most people who joined in the first half stay to the end.

[Reading scores and rounds at either edge](../../verification/lower-score-and-round-20261117.md) covers local football and boxing graphic recognition, an adversarial ticker correction and a native captured tab passing a sharer-approved observation to a viewing peer. Accuracy on a real boxing card and an evening with returning friends remain open.

The [boxing replay trial](../../verification/boxing-replay-20261117.md) compares actual gateway output and signed room cards for a replay and a fresh knockdown. A boxing evening with friends remains an open acceptance check.

The [second-sharer approval trial](../../verification/second-sharer-approval-20261117.md) follows the viewer’s permission message through approval, withdrawal and room changes. Joining a room and choosing to contribute another screen remain separate actions. A [viewer and sharer control trial](../../verification/viewer-sharing-controls-20261117.md) covers the settings exposed to guests, approved contributors and the host.

[Following a correction in Catch up](../../verification/recap-corrections-20261117.md) records a received penalty cancellation that survives six later notes. The public Editor post omitted the reason and restart; these arrived in a separate transcript beginning mid-sentence. Keeping an explanation together when its source evidence supports it remains an editorial qualification gap.

[Following a complete ruling](../../verification/decision-passage-20261117.md) compares the previously split decision and restart with one source-grounded correction.

[When an additional sharer leaves](../../verification/retained-source-words-20261117.md) records whether a viewer can keep reading and play a saved clip from a phone-width feed while a chat draft is open. It also records a comparison of genuine “Clay” and “Play” in the local recognizer.

[A returning holder serves a saved clip](../../verification/returned-holder-catalogue-20261117.md) records whether a newcomer could play the saved video and which words reached the room with it.

[When only the smaller video remains](../../verification/returned-small-holder-20261117.md) follows a newcomer who joins while the last saved copy is offline and a viewer who returns with only the lower-bandwidth movie.

[Football scoreboard qualification](../../verification/football-score-ribbons-20261117.md) covers 19 correct readings across 21 readable positions in a new saved-match trial, two misses and the signed score received by a second browser. Stacked and half-time-only graphics still need qualification.

[Screen-score highlights](../../verification/score-change-highlights-20261118.md) links the football scoreboard and the retained-clip director, including saved-match, generated-room and release evidence.

On 18 November the owner asked for regular quiet-period pictures, sound and video alongside longer reporting. [ADR-076](../../decisions/076-narrative-and-affordable-moments.md) supersedes the ten-minute routine interval recorded above. A publishing-controller trial with a synthetic clock selected quiet moments at two, seven and twelve minutes. A phone-width browser received a still and played the associated audio after a click with the host's application sends limited to 16 KiB/s and automatic video disabled.
