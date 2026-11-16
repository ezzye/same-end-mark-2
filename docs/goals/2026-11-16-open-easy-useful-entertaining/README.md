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

## Progress (patch stack on `2fdbfb4`, not released at the time of writing)

| Step | Decision record | State |
|---|---|---|
| Longer writing | ADR-066 | Done: signed passage format, gist standard at the gateway |
| What matters per programme; boxing profile | ADR-067 | Done in prompt, glossary and viewer queue. Sender-side ordering and retention by significance not done |
| Screen as context; score in the writing | ADR-068 | Done for the top band of the picture. Lower-third captions not read |
| The room's writing, without labels | ADR-069 | Done. The sharer's own data notice about DeepSeek is kept |
| Reposting | ADR-065, ADR-070 | Done: sites offered on opening, opening of a passage offered, card tags. Untried on the real sites |
| First minute | ADR-071 | Message box in reach on a phone. Status wording and viewer-facing sharer options remain |
| Safari and iPhone | | Not evaluated. WebKit could not be run in the test machine |
| A boxing card watched together | | Not done |
| Measure an evening | | Not done |

## How we will know

Judged by evenings, not component checks: three real events in a row, one of them boxing, where a friend arrives from
a social post in ten seconds without help, a reader can follow twenty minutes from text and pictures and has the gist
right, and most people who joined in the first half stay to the end.
