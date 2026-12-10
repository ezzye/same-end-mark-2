# ADR-139: A room finds out it is football without being told

8 December 2026. Status: implemented in a release candidate. The played-file comparisons and Mac release qualification are pending.

## What happened

Aston Villa v PSG, 8 December, hosted from 19:42 to about 22:00. Villa scored at about 20:35. The room wrote "Goretzka puts Villa ahead" at 20:36 and posted a photo. It cut no video of the goal. Ten clips were cut that evening and every one is captioned "Audio suggests a possible moment": the loudness cue. None says "Possible goal detected" or that the score changed.

The host's first chat line was `AVFC vsPSG`. The room reads the programme from the host's chat, and that line was not read as a match: it has no "We're watching", and no space after "vs". The room header still read "What's on? Try "We're watching Spain v England" in chat." at 23:00. With no programme the room is on the general profile, and on that profile these are all off:

- the score watch (ADR-131), which found 8 of 8 score changes on the two test recordings;
- the spoken goal cues and the fused goal;
- the save and near-miss cues (ADR-132).

What is left is the loudness cue and the Editor's own choice of a key moment, which can only cut footage still held when its post is issued (the recorder holds 90 seconds). The Editor also had no team names, and wrote "Villarreal lead PSG at the interval".

## Decision

1. **A bare fixture can name the match.** Before any programme is declared, the host's `Aston Villa v PSG`, `AVFC vs PSG` or `Champions League: Aston Villa v PSG` is a declaration. Each side must be written as a name (capitals), as before. Once a programme is known, the same words are ordinary chat and a change still needs "Correction:".
2. **"vs" may run into the next name** when a capital follows it: `AVFC vsPSG`.
3. **The commentary can show it is football.** While nothing is declared, the host's device counts football terms in the programme speech it already transcribes (`src/football-speech.ts`). Within five minutes: at least three separate transcription windows, at least two terms that are rare outside football (goalkeeper, offside, free kick, midfield and so on) and at least five distinct terms in all. Two windows with another sport's words (scrum, wicket, touchdown) rule it out. When it concludes, the profile becomes football through the same path as a declaration. The classifier accepts hosted transcripts timed to their audio window. Recognising the sport keeps the existing capture, the Editor history and the scoreboard evidence. The deciding words are evaluated immediately under the football profile. Clip cues keep their existing timing checks. Inferred football is reset when the capture changes. No title, team or player is invented; the header asks the host to say who is playing.
4. **What the host declared always wins.** A declared film, drama or programme is never overridden by what is heard.

## Refinement after the Arsenal room, 10 December

The host wrote **Arsenal vs Real Madrid**. A four-minute control on the released application, using a different match, separated recognition from recording. With **Chelsea vs Liverpool**, neither of two sound-triggered clips included the labelled goal. With **We’re watching Chelsea v Liverpool**, the single 38-second clip showed the corner, Caicedo’s finish 16 seconds into the clip, and his celebration. These were local file-sharing rooms with on-device transcription.

Bare pairings also occur in films and other sports. The first candidate treated **Ford v Ferrari**, **Sinner v Alcaraz** and **Rugby World Cup: England v Wales** as football. The revised parser accepts familiar football club pairings, a named football competition such as the UEFA Women’s Champions League, or an explicitly football room paired with its host’s fixture. A bare **Real Madrid v Barcelona** stays undecided in an unnamed room. **Champions League** and **Nations League** without a governing body each need separate football context. A room named for another sport or a film blocks automatic recognition while still accepting an explicit host declaration. The short club list includes the observed host fixtures; it is intentionally incomplete.

In an unnamed room, an otherwise plausible pairing stays on the host for up to five minutes. A football-specific competition can corroborate the pairing in either order. Live commentary may corroborate the names without changing the source or resetting the recorder. Switching source clears the inferred names. A hockey penalty corner vetoes the shared football vocabulary in that window. A speaker’s explicit recollection of their own past match does not add evidence. These distinctions still depend on the words the recogniser heard.

## Measured

| Material | Result |
|---|---|
| Original classifier: 92 halves of English commentary (SoccerNet-Echoes, Premier League 2016-17, Whisper large) | all concluded; half within 2 min 16 s, nine in ten within 4 min 47 s, slowest 12 min 4 s |
| 6 halves with Russian commentary | none concluded |
| Original classifier: 236 episodes of a sitcom, one line every 4 s | none concluded |
| Rugby, cricket and other sports | made-up lines only |

## Not known

- Whether the 20:35 goal would have been clipped with football on. The score watch has not yet cut a clip in the app against a live capture, and this broadcaster's scoreboard has not been read.
- How the terms fare on the app's own recognisers. The fit used large-Whisper transcripts.
- A goal in the minutes before the commentary settles it still depends on the loudness cue.
- Commentary in other languages.
