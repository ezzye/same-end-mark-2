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

On 6 December a replay with commentary and scoreboard reading showed that two chances and an earlier goal could exhaust that allowance before the next goal. A newly voted one-goal score advance now uses a standard slot when one is available. If the standard slots are spent, the vote can still select footage. Across both paths the number of score-watch reservations is bounded by the configured clip limit per window (three in fifteen minutes with the shipped settings). A previously covered goal does not need a second clip. Other ordinary and spoken cues retain their existing allowance.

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

`src/voice-room.ts` holds the call and `src/voice-view.ts` the button and the list. `Permissions-Policy` on the local server and the AWS control now allows the microphone for the site itself (`microphone=(self)`); it was refused outright. The camera is still refused. (7 December 2026: [ADR-134](134-sharing-a-camera.md) allows the camera for the site itself, for a host who shares one.)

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

## Corrections after the Pixel retest, 4 December 2026 (evening)

A physical Pixel 10 Pro XL received the same 200-second football programme four times. The sparse page cut data-channel traffic by 55% and sent the phone **no clip of the goal**. Talk passed, directly and through a forced TURN relay. The retest listed seven issues. The owner added the same evening that outside football the Editor must judge the main events itself so the page is not left empty. This section records what changed and supersedes the statements above where they differ. In particular: the sparse page now applies to **every** kind of programme, and a penalty award, a sending-off and the final whistle **do** select a clip and a post.

| # | What the retest found | Cause | Change |
|---|---|---|---|
| 1 | "Goal for Green United" was heard as "Gulfo Green United". No goal clip. | A goal is established by commentary and crowd together. With speech present a confirmed scoreboard change waited for that, then posted a text score and never footage. Routine clips used to cover the gap; the sparse page has none. | On the sparse page a confirmed scoreboard change cuts the clip even with speech present, and is offered before the recording can no longer place it (`src/score-candidate-policy.ts`). If the detector later reports the same goal, it is not cut twice. |
| 2 | Other profiles still had routine clips and 30-second pictures. | The sparse settings were selected by a football test. | The settings apply to every profile: no routine clips or pictures, three clips in fifteen minutes with one slot kept for a goal or scoreboard change, pictures two minutes apart. A sound surge, a goal, a scoreboard change and a published key moment each take a picture. |
| 3 | A penalty award, a sending-off and the final whistle were rejected. Corrections below significance 3 were held. Writing outside football was the fuller policy. | The football cue list held only goals and chances. Corrections were judged on significance alone. | The cue list has all five of the owner's moments (`isFootballDecisionCue`). A correction is sent when it corrects something the room was told, whatever its significance. Outside football the Editor's own key moments are sent, and a notable development at most once in `highlights.notableEveryMinutes` (5). |
| 4 | Forty-five minutes with no announcement produced no summary. A cue with a quiet minute around it expired. The full-time sample repeated the half-time account. | Summaries waited only for an announcement, and needed forty spoken words. The ending was told every moment at full length. | After `highlights.summaryAfterMinutes` (45) with nothing announced, one timed round-up of the posted moments is written as a third summary kind, `so-far`, which never says anything has ended. A break announced within fifteen minutes of it is confirmed, not written again. A summary with moments to retell no longer needs the forty words. For the ending, moments an earlier summary covered are cut to one sentence each (`src/summary-story.ts`). |
| 5 | Eight app tests failed for want of `MutationObserver`; two failed source-text assertions. | The voice view used a browser API the Node fixture lacks. Two tests matched source text that had moved. | The view uses both observers only where they exist. The drama guard is again immediately before the cue is read, which is what that test protects, and the pacing assertion matches the present source. |
| 6 | The floating call bar covered the centres of Room and People. The feed note described football in every room. | The bar was fixed 12 pixels from the bottom, over the navigation. The note was one fixed sentence. | The bar sits above the navigation, is not shown while the chat heading's own Mute and Leave call are on screen, and on a phone shows only its buttons so it clears the open-chat button. The note is written from the settings and the kind of programme (`src/feed-note.ts`). |
| 7 | An earlier three-viewer stress test recorded a 62-second start and one failed end-of-run sound check. | Not established. | **Not changed and still open.** Nothing here was tested against it. |
| 8 | Found while reviewing: on first visit the chat conversation had no height on an 800-pixel desktop, and `checks/chat-panel-browser.mjs` failed at the PR head. | The first-visit privacy notice grew with the Talk paragraph and took all the panel's spare height. | The notice scrolls within at most 200 pixels and the conversation keeps at least 96. |

### Checks added

- `checks/clip-context-moments.test.mjs`: the misheard goal with a confirmed scoreboard change is cut once, and later cues and five quiet minutes add nothing; a penalty, a red card, the final whistle and a clear chance are each cut on the sparse football page, and pressure, a replay and a hypothetical are not; outside football a sound surge is cut once, two cues for one swell are one clip, a third ordinary moment in fifteen minutes is refused, and a quiet programme cuts nothing.
- `checks/score-candidate-policy.test.mjs`: when the scoreboard reading is acted on, that waiting for the detector never outlasts the recording, and that the fuller page and the no-speech case are unchanged.
- `checks/highlights.test.mjs`: the publication rule for every kind and profile; the football desk sending a penalty, the correction that overturns it, a sending-off and the final whistle, and holding an unrelated correction; a general-programme desk sending a notable development, holding the next within the gap, and sending a key moment with no football words; the timed round-up, its confirmation by a late announcement, a reconnection, the recheck when there is nothing to round up, and an ending with news after it.
- `checks/summary-story.test.mjs`: which posts each kind of summary retells; the `so-far` contract and that it states a lead and never a result; the feed note for each profile.
- `checks/voice-room-browser.mjs`: on a 393-pixel phone in a muted call, Home, Room and People are hit at their centres, with the chat heading in view, scrolled away, and in a short viewport as with the keyboard open. With the earlier position restored the same check fails on all three buttons.
- `checks/chat-panel-browser.mjs` passes again.
- The full Node suite in a Linux workspace: 5,839 tests, 5,829 pass. The eight that do not are the ones that fail there on unchanged `main` (they need macOS or the pinned transcription model).

### Still not verified

- **Nothing here ran on the Pixel or the Mac.** The scoreboard path was exercised through the clip module with the phone's actual misheard words, not through a shared tab with screen reading on. Whether screen reading was switched on in the retest is not recorded; without it there is no scoreboard change to act on and a misheard goal in a quiet ground still has no clip.
- **No provider call.** The `so-far` task and the one-sentence rule for the ending are unread against real output.
- **One displayed picture per moment across the two signed picture formats** was not examined.
- **Issue 7** is open, as above.
- The correction rule matches on shared words between the correction and a standing post. It will sometimes hold a correction that uses none of the earlier post's words.

### Editor qualification follow-up, 5 December 2026

The sparse desk now wakes at the timed threshold even without a new transcript, can write a later round-up when new moments have arrived, and gives a break or ending priority over an unfinished timed round-up. When the same period has already been covered, a late announcement with no new moment confirms the round-up. A grounded single sentence can fill a sparse recap. The final account retains the outcome of previously covered moments and enough context for dependent sentences such as a rebound.

Fictional live DeepSeek trials returned a half-time lead, a chronological full-time result, a timed summary that kept play ongoing, and a one-sentence half-time recap. In general programmes, the Editor can select consequential live music or talk from bounded exact quotations. In controlled trials a brief duet milestone and a civic vote produced readable posts, routine equipment adjustment yielded no post, and an exact venue correction matched the standing report. A longer music fixture still produced an excessive number of quotations in a late trial and was held. This evidence exercises the writer, verifier and local desk checks. It does not include programme listening or physical playback.

### Mac and physical Android qualification, 4–5 December 2026

On the original 200-second clockless fixture, the candidate initially missed the misheard goal even with on-device screen reading enabled. The screen reader returned no validated scores. With the repaired corroboration and screen reading switched off, the Pixel received the goal with a 16-second lead-in and played its sound and moving picture after the sharer stopped. The saved clip shows 1–1 and then 2–1. The Pixel received two clips, two accompanying audio cards and one picture, using 1.21 MB of automatic clip transfers and 6.85 MB of total data-channel payload. Earlier production on this fixture used 1.75 MB and 8.34 MB respectively.

The advancing-clock control exposed two recordings of the first of two goals. The recorder’s completion cleanup discarded a committed score transition before later commentary reached the classifier. Score reservations now distinguish completion from abandonment and preserve the frame bracket for a committed change. Clip-derived and standalone pictures also share one reservation per room, including the time spent signing and publishing a picture. For other programmes a published notable update with signed source excerpts can select the footage.

The earlier 62-second receiver had nearly 20 seconds buffered at second 30. Its slow-delivery estimate kept the startup threshold at 40 seconds, and a missing fragment prevented later verified material from extending the contiguous buffer. Other viewers that started earlier stalled in that trial. A separate end check found a paused player during a picture break. These cases require separate startup, stall, sound and end-state measurements on a matched production and candidate.

The subsequent two-goal Pixel run received one replay for each real change, with 13.5 and 5.5 seconds of lead-in respectively. The clip audio decoded after sharing stopped, and the rollback replay produced no additional clip. The Mac checked 5,907 Node cases and 20 Chrome cases on 9a220697.

The music and civic trials found two further timing conditions. A signed Editor post can arrive more than a minute after its first citation. Sparse non-football capture now retains up to 90 seconds under the existing byte and fragment limits. A partial clip must have its own signed source and stands independently of any post it cannot fully cover. Confirmed centred “Now playing” title cards can identify a new track, and a clip selected from transcript evidence identifies that source in its caption.

Physical direct and relay tests found an intermittent silent Pixel microphone after a muted participant used the Android keyboard and returned to the room. The RTP link was connected and its counters advanced. The local capture energy disclosed the silence. Mute now releases the input track. Explicit Unmute reacquires a microphone and attaches it to the existing links. Permission failure leaves the person muted and able to retry.
