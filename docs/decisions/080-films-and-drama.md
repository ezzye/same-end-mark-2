# ADR-080 · Films and television drama

20 November 2026. Applies to the Editor, the gateway's check and local clip cues.

## Why

Same End began with family and friends following a live football match together. The owner wants to keep that and add films and television drama: clips of the good bits, with text that tells the story the way a friend watching alongside would type it, as it happens.

A drama differs from a match in what the heard words are. In a match a commentator describes the action. In a drama the words are the characters' own, and the story has to be read from them. The football rules do not fit: the word "penalty" in a script is not a penalty, and the check that guards every passage refused any reading of who is doing what to whom.

## Change

**A fourth programme choice.** The sharer chooses Football, Boxing, **Film or TV drama** or Something else. A football listing still makes the room a football room whatever is chosen.

**The Editor's instructions.** For this choice the Editor is told that the excerpts are characters talking to each other, and to tell the scene in its own words for people who cannot see the screen: who is talking to whom, what they want, what has just happened or been revealed, how the scene turns. It names a character only when the dialogue names them, and otherwise says "a man", "a woman" or "someone". It does not describe what only the picture could show. It does not reproduce the script: at most one line of up to twelve words is repeated. It must not use the listing, the sharer's note or anything it knows about the film to say what happens later. The moments that get the fullest writing are a death, a confession or reveal, a confrontation that changes how things stand, a decision that sends the story a new way, a parting or reunion, and the ending.

**The check.** The second, source-only call uses instructions written for dialogue. A fair reading of the cited lines and the stretches of dialogue they were heard in passes. A passage fails if it states an event, identity, relationship, place, outcome or motive the dialogue does not show, names someone the dialogue does not name, describes something only seen, repeats more than one line, or tells anything from later in the story. Football, boxing and other programmes keep their existing check unchanged.

**Clips.** In a film or drama, sport words in the speech are not clip cues. The sound cue stays, but a film's score swells often, so only a rise of at least 15 dB lasting at least five seconds asks for a clip or hurries the writing. The Editor's key moments still bring a clip, and the pacing and advertising rules of ADR-072 are unchanged.

**Wording.** When a draft cannot be used and a heard line is posted instead, its heading in a drama is "From the scene". The badge on a quoted line now reads "In their words" for every programme, since the words may be a character's.

## What still goes to the provider

Only text: the heard words, the Editor's own earlier posts and notes, the sharer's one-line note, words read from the screen and the public listing the sharer chose. No sound, pictures or member chat. Nothing in this change adds a source.

## Limits

- A post still rests on at most two cited lines, each up to 120 characters, as the room protocol requires. That suits "this just happened" but not a long scene told whole. Raising it is a protocol change for every viewer and is not made here.
- The Editor works from recognised speech. Speech recognition does not say who is speaking, so in a scene where nobody is named the telling stays anonymous. Scenes with no dialogue produce no text; only the sound cue can offer a clip.
- The listing gives actors, not characters, and is used for spelling only.
- The sound thresholds were set on one film, Sintel (Blender Foundation, CC BY 3.0): 17 surges in 14 min 48 s without the rule, 7 with it, each a loud passage of ten seconds or more except one of seven. What was on screen at those times was not checked. Other films will differ. `scripts/measure-sound-cues.mjs <recording>` shows the surges for any recording.
- The model check is a model. Nothing here proves it catches every spoiler or invented motive.
- The gateway must be deployed before or with the web client: an older gateway refuses the new choice, and the room would get no Editor text.

## Verification

`checks/drama-profile.test.mjs` covers the choice, the instructions, which check the gateway sends, that an unsupported passage is not published, the fallback heading, and the clip cue rules. `checks/drama-provider.mjs <subtitles.srt>` is a manual trial with a real provider key on a film's own subtitles; without a key it sends nothing. No provider run and no real capture of a film were possible where this change was built.
