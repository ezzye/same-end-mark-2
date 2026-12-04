# ADR-130 · The page keeps the moments, and the room can talk

4 December 2026. The owner requested three changes.

1. Reduce what the page carries to video and sound clips and pictures of goals and near goals: moments of extreme excitement, when the emotion and the volume rise. Most games have two or three goals and half a dozen other notable moments. The reduction must be substantial, to save bandwidth. Sharing a tab as a stream becomes the main function, and the page stays useful once the stream has finished.
2. Reduce the AI's writing to the goals and near chances, and a summary of the first half and of the game. Little bandwidth, a lot of AI and transcription.
3. Add a button to talk and mute on a separate real-time WebRTC channel. Keep typed chat. Improve the look and feel.

This changes [ADR-113](113-reporting-not-transcripts-in-the-room.md), which gave the room more video and pictures, and [ADR-114](114-reports-written-behind-a-held-place.md), which files a report every few minutes. It builds on [ADR-126](126-streaming-mode.md) and [ADR-127](127-private-by-default.md), which put the stream first, and on [ADR-129](129-chat-panel.md).

## Decision

### 1. Live picture first, with fewer football highlights

The host sets the football context through the existing programme message in room chat, for example “We’re watching Spain v England”. Other programme profiles keep their existing capture and writing cadence.

| Football room | Previous settings | New settings |
|---|---|---|
| Routine clips | Opening clip after 45 seconds and a clip after two quiet minutes | Disabled |
| Automatic highlight clips | Goals, score changes and other selected moments | Fused goal or score-change cues and supported major chances |
| Clip allowance | 8 per 10 minutes | At most 3 per 15 minutes, with one slot reserved for a goal |
| Routine programme photos | Up to one every 30 seconds | Disabled |
| Standalone programme photos | Scheduled and brought forward by crowd cues | Goal or score-change cue, at least two minutes apart |
| Highlight images and sound | Produced from clips | Produced from the selected clips |

Crowd sound can speed up the Editor and support the fused goal detector. The Editor needs supporting words to select an automatic football clip. A penalty award, sending-off or final whistle alone does not select one.

While the picture is starting or refilling, the viewer defers new background downloads of football or other feed media. Cached media and deliberate requests remain available. Verified live and feed media still travel over peer links. The existing room retention and keeper options apply to the smaller set of posts.

The controls are in `streaming-config.json`. Disabling `highlights.enabled` restores the fuller media cadence. `highlights.writing` controls the writing separately.

### 2. Goals, major chances and two summaries

The Editor keeps its notebook and publishes supported goals, clear chances and consequential corrections. The app still shares signed local transcript evidence for the posts it publishes. Rich background and opinion posts are suppressed in the reduced football profile.

The separate report desk recognises supported English half-time and full-time phrases, including cues split over adjacent excerpts. It waits 35 seconds for closing remarks and can finish after capture stops. It excludes the previous programme’s evidence, retries a recoverable failure within the cue window, and aims for one published summary for each break. Its input is the bounded list of up to ten prior moment posts and the nearby signed speech. With prior moments available, the writer selects complete sentences from those posts in source order and derives the opening score from the cited speech. An unrecognised cue, limited speech or provider failure can leave a summary unavailable.

The gateway advertises `commentary.summaries: 1` before the app sends the optional `summary: 'half' | 'full'` report context. An older gateway can still produce the live Editor’s ordinary short recap. The site and coordinator both need the new version for the full feature.

### 3. Talk

A **Talk** button in the chat panel's heading. Pressing it asks for the microphone and joins the room's call. The same button then reads **Mute** and **Unmute**, and **Leave call** sits beside it. Under the heading the panel shows who is in the call, who is muted and who is still connecting. Someone not in the call sees how many are: "Talk · 2 in".

| | |
|---|---|
| Who hears | Only people who chose Talk. Nobody is put in a call, and nobody who has not pressed Talk sends or receives sound. |
| Channel | One audio connection per pair of people in the call, apart from the stream and from the links that carry posts. The room's existing STUN and TURN servers are used; a TURN route is a relayed route, as elsewhere. |
| Setting up | The room's existing chat channel carries the few messages that set a link up: two or three each way per pair. The person with the lower id asks, the other answers, so two people never ask each other at once. |
| Sessions | Each time someone joins they get a fresh random session. Messages from an earlier visit cannot set up or end a link in this one. |
| Privacy | Voice is encrypted in transit, direct or relayed. Same End does not record or transcribe calls or send them to the writing service. Other participants can record. Leaving stops the microphone. |
| Capacity | Each participant sends one audio stream per other caller. Larger calls may consume more of the host’s uplink. |
| Sound | The browser's echo cancellation, noise suppression and automatic gain are asked for. |
| Typed chat | Unchanged. It does not depend on the call. |

`src/voice-room.ts` holds the call and `src/voice-view.ts` the button and the list. `Permissions-Policy` on the local server and the AWS control now allows the microphone for the site itself (`microphone=(self)`); it was refused outright. The camera is still refused.

### Look and feel

- The Talk button is a pill in the chat heading with a microphone mark: outlined when off, filled with a small pulsing dot when the microphone is live, amber with a struck-through microphone when muted. It is 44 pixels tall on touch screens.
- The people in the call are shown as chips with an initial, in the colours of the panel.
- The microphone controls stay visible while the call is active, including while browsing Home. If the browser blocks incoming playback, **Enable call sound** retries it.
- Call setup sends the session description first and then sends network candidates as they become available, including relays. It surfaces a retry message if the connection cannot be set up within the attempt window.

## Operating limits

The new clip ceiling is three per 15 minutes of football, compared with eight per ten minutes. Routine standalone photos go from a 30-second cadence to a goal or score-change trigger. Measure actual published asset bytes and transfers separately from those settings. The signed transcript and the live stream keep their own network traffic.

Talk arrives immediately. Viewers’ live pictures can be delayed by different amounts, so an early reaction can reveal a goal before another viewer sees it. Programme audio and Talk each have their own controls. A room reconnection ends the participant’s call. They can choose Talk again. The ordinary browser mic permission applies.

## Checks

- `checks/highlights.test.mjs`: the settings and what is refused; what counts as a moment post; the desk reading and holding back with a real signed room; the report desk waiting for the break and the end, once each; an older coordinator never sent the new key; the contract; the ordinary report prompt unchanged; the phrases heard and not heard.
- `checks/clip-context-moments.test.mjs`: five quiet minutes cut nothing, a goal is cut, nothing routine follows; the allowance keeps a slot for a goal. The fuller cadence still cuts routine clips.
- `checks/programme-still-capture.test.mjs`: ten quiet minutes sample nothing and leave no timer; a moment is pictured; repeats within the gap are ignored.
- `checks/voice-room.test.mjs`: two, four and nine people on a pretend network: one link per pair, mute, leave and return, a refused microphone, stale and wrong-side messages, a long description in parts, a failed link retried, a room torn down.
- `checks/voice-room-browser.mjs`: Chrome, three pages on local loopback through the ordinary controls. Chrome's pretend microphone supplies a tone. Sound was measured arriving both ways, stopping on mute and returning on unmute; the third person who never pressed Talk had no audio element and no microphone request; typed chat worked before, during and after.
- `checks/chat-panel-browser.mjs` passed unchanged.

## Release evidence

Check the exact branch and merged source on the Mac. Measure the normal room journey, simultaneous programme playback and Talk, microphone mute and release, and current network routes. Compare moving playback and delivered feed bytes against the verified live bundle. The summary provider fixture sends two author-created examples to DeepSeek for separate editorial review. The control and app packages need their own release verification.
