# ADR-130 · The page keeps the moments, and the room can talk

4 December 2026. Owner request, in three parts:

1. Reduce what the page carries to video and sound clips and pictures of goals and near goals: moments of extreme excitement, when the emotion and the volume rise. Most games have two or three goals and half a dozen other notable moments. The reduction must be substantial, to save bandwidth. Sharing a tab as a stream becomes the main function, and the page stays useful once the stream has finished.
2. Reduce the AI's writing to the goals and near chances, and a summary of the first half and of the game. Little bandwidth, a lot of AI and transcription.
3. Add a button to talk and mute on a separate real-time WebRTC channel. Keep typed chat. Improve the look and feel.

This changes [ADR-113](113-reporting-not-transcripts-in-the-room.md), which gave the room more video and pictures, and [ADR-114](114-reports-written-behind-a-held-place.md), which files a report every few minutes. It builds on [ADR-126](126-streaming-mode.md) and [ADR-127](127-private-by-default.md), which put the stream first, and on [ADR-129](129-chat-panel.md).

## Decision

### 1. Nothing routine is cut

`streaming-config.json` has a new `highlights` block. With `enabled` true:

| What | Before (ADR-113) | Now |
|---|---|---|
| Routine clip | One after 45 seconds, then after every two quiet minutes | None. `routineClips: false` |
| Clip for a moment | Goal, scoreboard change, an Editor post, a surge in the sound | Unchanged, and now the only clips |
| Clip allowance | 8 in 10 minutes, 3 of them kept for moments that matter | 3 in 15 minutes, 1 of them kept for a goal or a scoreboard change |
| Routine picture | One every 30 seconds | None. `routinePictures: false` |
| Picture for a moment | A surge in the sound brings the next picture forward | A surge in the sound, a goal, or a key moment the Editor publishes takes one. At least two minutes between pictures |
| Sound | The sound version of each clip | Unchanged: it follows the clips |

With the Editor on, a clip is offered for each post the Editor publishes (`src/editor-clip-source.ts`). Part 2 below means it publishes only key moments, so the clips follow them without a separate rule.

The football Editor's definition of a key moment is already the owner's list: a goal, a clear chance to score (a shot saved, blocked, off the woodwork or just wide, or a player through on goal), a penalty award, a sending-off or the final whistle. It is unchanged.

Every number is in the config so it can follow what real matches show. `enabled: false`, or a config without the block, gives the fuller page of ADR-113 exactly as before.

### 2. The Editor reads everything and sends the moments

The live desk still receives every excerpt and keeps its notebook, so it knows the names and the open threads. With `highlights.writing` set to `moments` it publishes a post only when it is:

- a key moment,
- a correction that overturns a key moment, or
- the round-up at a break or at the end.

An update, an atmosphere post, a scene-setter and a glossary card are read, noted and not sent. A passage that will not be sent is not sent back for a second attempt.

**Summaries.** The report desk no longer files a report every few minutes. It listens for the speakers announcing a break or the end (`src/break-cue.ts`), waits 35 seconds for the summing-up, and asks for one summary. The request carries the moments the room has already reported, oldest first (up to ten), and the closing minutes of speech (up to seven minutes, the existing limit). The writer is told to open with how things stand, retell those moments in order and add what the closing minutes say. One summary at a break and one at the end, each asked for at most once per shared source.

The summary is a new optional `summary: 'half' | 'full'` in the report context (`report-contract.mjs`, `report-writer.mjs`). Without it the report prompt is byte for byte what it was. The coordinator says it accepts the key with `commentary.summaries: 1`.

| Coordinator | What the room gets |
|---|---|
| Says `summaries: 1` | The report desk writes the summary. The Editor's own short round-up is held back so there are not two. |
| Older, without it | No reports. The Editor's own round-up, written from its latest posts and its notebook, is sent as the summary. The older coordinator is never sent the new key. |

So the site can be released before or after the coordinator. The fuller summary needs the coordinator released as well.

### 3. Talk

A **Talk** button in the chat panel's heading. Pressing it asks for the microphone and joins the room's call. The same button then reads **Mute** and **Unmute**, and **Leave call** sits beside it. Under the heading the panel shows who is in the call, who is muted and who is still connecting. Someone not in the call sees how many are: "Talk · 2 in".

| | |
|---|---|
| Who hears | Only people who chose Talk. Nobody is put in a call, and nobody who has not pressed Talk sends or receives sound. |
| Channel | One audio connection per pair of people in the call, apart from the stream and from the links that carry posts. The room's existing STUN and TURN servers are used; a TURN route is a relayed route, as elsewhere. |
| Setting up | The room's existing chat channel carries the few messages that set a link up: two or three each way per pair. The person with the lower id asks, the other answers, so two people never ask each other at once. |
| Sessions | Each time someone joins they get a fresh random session. Messages from an earlier visit cannot set up or end a link in this one. |
| Kept | Nothing. The call is not recorded, kept, transcribed, sent to the site or given to the AI. Leaving stops the microphone. |
| Size | Eight people, as a room. |
| Sound | The browser's echo cancellation, noise suppression and automatic gain are asked for. |
| Typed chat | Unchanged. It does not depend on the call. |

`src/voice-room.ts` holds the call and `src/voice-view.ts` the button and the list. `Permissions-Policy` on the local server and the AWS control now allows the microphone for the site itself (`microphone=(self)`); it was refused outright. The camera is still refused.

### Look and feel

- The Talk button is a pill in the chat heading with a microphone mark: outlined when off, filled with a small pulsing dot when the microphone is live, amber with a struck-through microphone when muted. It is 44 pixels tall on touch screens.
- The people in the call are shown as chips with an initial, in the colours of the panel.
- Under the feed's heading one line says what the page now is: "The live picture is the main thing. This page keeps the moments: the goals, the near things, and a summary at the break and at the end."

## What this is expected to do to bandwidth

These are sums from the settings, not measurements.

| Per 45 minutes of football | Fuller page | Moments only |
|---|---|---|
| Clips, at most | 36 (8 in every 10 minutes) | 9 (3 in every 15 minutes) |
| Clips in a quiet half with one goal and three chances | About 20, most of them routine | 4 |
| Pictures | Up to 90 | One per moment, at most 22 |
| Editor posts | Every passage of play | The key moments and one summary |
| Reports | About 11 | 1 summary |

Clips are cut from a 60-second, 6 MiB recording ring, so each is megabytes where a post is a few kilobytes. The routine clips were most of what the page carried.

## Limits and what was not done

- **A moment the Editor does not call a key moment gets no post and no Editor clip.** A surge in the sound still cuts a clip in programmes that are not football. In football a surge alone does not, as before: it hurries the Editor and takes a picture.
- **Every kind of programme is treated the same.** A film or a talk has few key moments by the Editor's rules, so its page will be sparse: scene clips where the picture changes, the rare key moment, and a summary only if the speakers announce a break or the end. Set `highlights.writing` to `all` to keep the fuller writing with the smaller media allowance.
- **The call is immediate and the stream is not.** People watch the stream from ten seconds to several minutes behind the sharer, each at their own delay. Someone who shouts at a goal tells the people behind them before they see it. Typed chat has the same property; a voice makes it sharper.
- **The break and the end are heard from speech.** A commentator who never says half-time or full-time gets no summary. Talk about half-time ("since half-time", "until full-time") is not taken for it. The phrases are English.
- **The summary retells the room's own earlier posts.** They are unsigned background to the writer, as `story` always was. If an earlier post was wrong the summary can repeat it.
- **The signed transcript still travels to every viewer**, about 1 MB a match. Posts cite it and viewers check posts against it.
- **Live sound and the saved sound of a room are untouched** by this decision.
- **Pictures need trust** (small, friendly network, slice 3) is not yet enforced for pictures, and so not for voice either: anyone in a room can press Talk. The call has an `allowed` hook for that rule when it is built.
- **A reconnection ends the call** for the person who reconnected, with a line saying so. They press Talk again.
- **The keeper apps** do not grant the microphone, so Talk there reports it blocked. Taking part is a browser matter, as before.
- **No speaking indicator, no volume control per person and no push-to-talk.**
- More than a few people talking over a programme may be hard to follow. That is a matter of use, not of the link.

## Checks

- `checks/highlights.test.mjs`: the settings and what is refused; what counts as a moment post; the desk reading and holding back with a real signed room; the report desk waiting for the break and the end, once each; an older coordinator never sent the new key; the contract; the ordinary report prompt unchanged; the phrases heard and not heard.
- `checks/clip-context-moments.test.mjs`: five quiet minutes cut nothing, a goal is cut, nothing routine follows; the allowance keeps a slot for a goal. The fuller cadence still cuts routine clips.
- `checks/programme-still-capture.test.mjs`: ten quiet minutes sample nothing and leave no timer; a moment is pictured; repeats within the gap are ignored.
- `checks/voice-room.test.mjs`: two, four and nine people on a pretend network: one link per pair, mute, leave and return, a refused microphone, stale and wrong-side messages, a long description in parts, a failed link retried, a room torn down.
- `checks/voice-room-browser.mjs`: Chrome, three pages on local loopback through the ordinary controls. Chrome's pretend microphone supplies a tone. Sound was measured arriving both ways, stopping on mute and returning on unmute; the third person who never pressed Talk had no audio element and no microphone request; typed chat worked before, during and after.
- `checks/chat-panel-browser.mjs` passed unchanged.

## Not verified

- **No real provider was called.** The summary prompt is new and has not been read against DeepSeek's output. `DEEPSEEK_API_KEY=<key> node checks/summary-provider-fixture.mjs`, run from `apps/family-pilot`, makes two calls on fictional text (`checks/fixtures/editorial/summary-author-created.json`) and prints both summaries with the points an Editor should check. The adversarial Editor review that [the stream Editor review contract](../verification/card-stream-editor.md) requires for a change to generated content has not been done: reading, watching and listening are all **not reviewed**.
- **No real match.** How many clips, pictures and posts a real half produces, and whether the break and the end are heard, are unmeasured.
- **No physical device, no second network, no TURN route** for the call. One Chrome on one machine only. iPhone Safari, Android Chrome and echo with a programme playing from the same device's speaker are untested.
- **The Mac qualification has not run** on this change, and nothing has been deployed.
- In the Linux workspace where this was built, eight Node checks that need macOS or the pinned transcription model fail on unchanged `main` as well (`app-welcome-membership`, `audio-adversarial`, `clip-app-lifecycle`, `transcript-durability`, `transcript-peer-recovery`, `public-app-assets` twice, `domain-support` once). They are not caused by this change and say nothing about it.
