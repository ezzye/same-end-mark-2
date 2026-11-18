# ADR-072: Highlights follow the words

Date: 2026-11-17
Status: Accepted (owner decision after using the released room)

## Context

The owner's first impression of the released room: it shares too much, too early. A routine 30-second clip was cut
as soon as capture began and then every minute, up to six in five minutes, each offered to every viewer. Text posts
were written as each few seconds of speech arrived, so they were short. A viewer who pressed Get video could be left
on "Preparing video…" with nothing to play. Advertising was clipped like the programme.

The owner's model is live text reporting: the words are the service and are minutes ahead; video and audio clips are
highlights, the best bits, fewer and better.

## Decision

1. **Clips are highlights.** On the sharer's laptop a clip is cut when something signals a moment: a spoken cue, the
   Editor's key moment, or the sound of the programme (below). A routine clip is cut only after ten minutes with no
   clip at all, and never in the first two minutes of a capture. At most four clips in any ten minutes
   (`HIGHLIGHT_PACING`). Routine and sound-only clips can use at most the first two reservations in that rolling window;
   the remaining slots are reserved for spoken or signed decisions. A decision can use any free slot. The allowance is
   shared by the continuous and fallback recorders and survives a recorder restart. Fewer clips also means each one stays within the room's retained storage far longer and the
   sharer's uplink is free to serve the ones people ask for.
2. **The sound of the programme is a cue.** `src/audio-excitement.ts` listens, on the sharer's laptop, to the same
   16 kHz samples the local transcriber already receives: the level against a slow baseline (the crowd), the pitch of
   the voice against its own median (the commentator), and a narrow tone between 2.5 and 4.8 kHz (the referee's
   whistle). A rise of 6 dB, or 2 dB together with a 22 per cent rise in pitch, held for 1.2 seconds opens a surge.
   Quiet, a whistle or twenty seconds closes it. One surge asks for one clip covering it and tells the Editor to
   write up what it has now. A whistle in ordinary play is not a cue. No audio is kept or sent; only the times.
3. **The desk gathers before it writes.** The Editor waits for about 110 fresh words or 75 seconds, whichever comes
   first, so that there is material for a passage. A decisive spoken cue (goal, penalty, red card, knockdown,
   stoppage, final whistle and the like), a correction or a surge is written at once.
4. **No clips from advertising.** `src/ad-break.ts` scores each transcript segment for phrases advertising uses and
   commentary rarely does. Enough of them inside a minute starts a break, which lasts until 45 seconds pass without
   another. Detected ad-like speech and inferred break intervals are also marked against the local source clock. Automatic clips exclude overlapping retained fragments, recheck the exported range, and skip an overlapping sequential draft; a late transcript can still mark the earlier source time. The Editor's prompt tells it not to report advertising, sponsorship messages or trailers.
5. **A chosen video arrives or says that it has not.** A deliberate Get or Play had no time limit. It now gives up
   after 40 seconds without verified progress, the post's button reads "Video did not arrive · Try again", and while
   a video is arriving the button shows how far it has got ("Preparing video… 42%").

### Football goal clip boundaries

The editor places the scoring call and its corroborating crowd response on the recorder’s time axis. It places a core of up to twelve seconds on either side of the decisive call inside the clip and adds build-up and reaction around it, subject to the existing media, duration and publication limits. This keeps a sustained late crowd surge from pushing the run-up out of the forty-second cut. A preceding chance or penalty clip can satisfy the goal request if it covers that context. If it ends during the scoring action, the confirmed goal has priority for a follow-up clip. The recorder measures its start when capture actually begins, so time spent choosing a tab does not count as uncertainty in the recording clock.

## Consequences

- In the first two minutes, genuine highlight cues may produce video; routine clips wait until ten minutes without a clip.
- The sound cue can be wrong: music, a replay with crowd sound and a loud advert also rise. The ten-minute limit
  bounds the cost. Sound-only and routine choices stop when the reserved decision slots are reached. It runs only while local transcription is on, because that is where the samples come from.
- The advertising judgement uses local English transcription. It can miss ads, detect them after an earlier clip was already shared, or mistake programme speech for an ad. Source-time exclusion covers only material detected before publication; it is not a guarantee of ad-free clips. It is unavailable when local transcription is off or lacks shared audio.
- A slow but moving transfer is never given up on; only one that has stopped.

## Not done

- **What the picture shows.** The owner's two further cues, the goal in shot (a chance) and players gathering to
  celebrate (a goal in the last minute), need the picture to be understood. Nothing here looks at the picture beyond
  reading its text. A local vision model would be a trial of its own, like the on-screen text trial (ADR-062), and a
  cue that arrives a minute after the event needs a longer rolling recording than the present sixty seconds.
- The cause of a transfer that stops has not been found; this record makes the stop visible and bounded.
- Measured with generated programme audio and real browser tab capture. Separate browser peers exercised a shaped transfer failure and retry, and an ordinary viewer fetched an earlier clip during a generated break. Real broadcast and household measurements remain outstanding. [Release evidence](../verification/highlight-pacing-20261117.md).

A sharer-side Editor check also withholds signed speech segments containing recognised promotion from generated posts and quotations. A segment that combines a sponsor message and match action is withheld as a whole from Editor copy; its original transcript remains unchanged, and separate sporting excerpts remain eligible. A suspect generated response is retried once, then any omission is shown in the Editor status. The deployed gateway's existing advertising thresholds are unchanged by this client check.

When a commentator describes the outcome after the finish, the editor gives more of the available clip to the preceding play. In a steadily loud stadium a through ball, a scoring call and an immediate spoken reaction can also earn a clip. The published caption identifies that selection as a commentary cue. Reporting a goal to the room still requires independent evidence.
