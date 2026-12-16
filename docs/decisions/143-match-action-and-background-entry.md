# ADR-143 · Finding the play behind a score change and admitting followers from a background room

16 December 2026. This extends [entry by approval](128-entry-by-approval.md), [commentary and the score watch](131-commentary-goal-reading.md), [saves](132-save-and-near-miss-cues.md) and [football recognition](139-football-without-being-told.md).

## Why a goal can go missing

The match can be clear in the host's room title even if nobody names it in chat. The scoreboard may retain the old score during the celebration. A later comment about a goal can arrive after the original play. The Editor can also be unavailable. A text post, a score change and an available video are three different things.

## Select a moment and locate its action separately

An unambiguous football or soccer fixture in the host’s room title enables the football profile on that device. A host declaration takes precedence. A title alone never instructs a provider to look up a programme. Discussion, preview and non-match titles stay out of this shortcut.

The signed source and each capture have their own lifetime. Within it the host can use these signals.

* A new score must settle through repeated reads. Locate the action using a single consistent recent commentary call or, failing that, a transition from sustained wide play to a close view before the change. Reject stale, competing or unrelated evidence. A camera cut alone cannot select a goal. On compatible hosts, sample an existing encoder frame locally at most about once per second. Keep up to 80 pitch-colour fractions and their times. Clear the tiny scratch canvas after use and discard the history on discontinuities.
* If those clocks do not locate the finish, give most of a roughly 38-second continuous recording to the play before the first new score reading. The confirmed vote is a reason to look back. A score can still arrive too late for the retained recording.
* Independently, look for a current call with a sound rise or an earlier move followed by a distinct account of its result. A spoken goal time can support an explicit finish even in a quiet ground. A shot, a quick reaction and a rise in the sound can select a chance. Keep the existing routes for saves, decisions and the whistle. Exclude replays, denied goals, statistics, adverts and hypothetical play where recognised. These extra routes select footage only. A suggestion never writes a score.
* Use the existing local recording, retention, size and live-priority limits. Keep the relevant span in the cut. One well-described play may share the existing reserve after standard places are exhausted. Two of the three default extra places remain exclusive to score votes. The ceiling stays the same. Repeated references to the same incident share a window.

## Finding and playing the video

Keep the signed card in the room’s object stream. Protect host goal suggestions during ordinary eviction even when there is no Editor card. Existing expiry, explicit removal and bounded storage still apply. The room offers up to six shortcuts to recent match clips with local or offered video. Prioritise goals, then show the selected clips in time order. The time is the sharing time. The first frame can show the previous score. The shortcut moves focus without starting playback. Get video requests a peer copy when required and Play video starts playback. Do not manufacture media from a post, a remote score or a still.

## A host watching another tab

A running owner page continues to check for signed follower requests while hidden, and checks on visibility and connectivity changes. It still decrypts and verifies each request and checks the current local follower and block records. Other visitors still need approval. The joining browser must be visible to enter automatically. The directory cannot establish that the host is awake, executing, reachable or sharing a working picture. The waiting message gives a recovery step. This change does not wake a suspended Mac or give a server permission to let anyone in.

The implementation changes the frontend only. See the [separate evidence for discovery, video and joining](../verification/match-action-and-follower-entry-20261216.md).

## When the sharer is watching another tab

Measure when the browser actually fixes the pixels. A hidden tab can wait seconds for successive picture encodings after acquisition. Prepare the bounded crops from the same frame together. Keep their reading order, record all elapsed work for pacing and reject a grab longer than one second or a score-watch result older than 15 seconds. The existing capture identity and opt-out checks still apply.

When the usual reads fail, try one complete small panel at a second scale, first smoothed and then with the individual pixels preserved. Stop at the first usable reading. All attempts on one frame still count as one observation. Where the colour read loses an initial, a stronger cleaned reading may supply it for matching a fixture only after the two totals agree. Neither path changes the primary score report. The watch still requires three agreeing frames out of five at both scores.

A broadcast can cut from the goal to a close-up and then to another reaction. Centre on a group of breaks within 24 seconds, keeping the existing limits on age, competing play and previous goals. One brief transition can only extend an established group. A wide view that starts inside a gap in the score readings may be a replay. Look back before the unchanged score in that case, with a hard stop for sustained play. This timing estimate never selects a new goal by itself.

When a saved movie replaces the live card, the Match clips shortcut focuses the visible row for that same signed post. It cannot transfer focus to a neighbouring post. Choosing a shortcut leaves playback to the viewer.

## Keeping a picture running when recording changes

A room can admit its follower while its video is still unavailable. Test admission, advancing pictures, audible programme sound and deliberate replay separately. In particular, restarting a short recorder every 30 seconds can reset a 30-second receiver buffer before it fills.

The selected source owns the live encoder and its initialisation segment. On hosts supporting two encoders, a change from continuous capture to short drafts reuses the same live encoder. Stopping, changing or suspending the source releases it. A live encoder failure still ends its own stream. When a second encoder cannot start, the nominal recording can provide the picture with the existing limitations on continuity.

Before switching recorders, retry one failed goal export with a smaller subset of the pinned fragments if it still covers the cue. Prefer keeping the lead-up. A single failed window after a verified export can be skipped. Consecutive failures can still select the backup recorder. A short draft must include the estimated play inside its actual recorded duration. An overlapping celebration cannot stand in for lost footage.

## Balancing the approach and the reaction

* Two distinct recognised clubs with a clear full-match replay title can enable local football cues. The title grants no lookup permission.
* Prefer a current, supported description of the scoring play. Look for a specific attack followed by a result. Allow time for the next commentary segment to correct it. A disallowed goal, intervening save or unrelated recap can defeat a weak cue. A suggestion selects video without asserting who scored.
* Without a dependable call, move the window earlier when the score display lags. With a quick change during wide play followed immediately by a close-up, keep room for the finish and reaction. Keep the old-score bound for long gaps. A reliable game clock advancing more than two minutes beyond elapsed recording time can indicate that a replay was wound forward. Require two consistent clocks on either side of that jump and reject contradictory timing before suppressing a vote. Settle the new baseline for the next goal.
* A played ball at a named player needs evidence of a shot, a catch or the keeper to be a save cue. After a published dismissal, a reminder of player numbers alone does not trigger another dismissal for five minutes. A fresh decision remains eligible.
* If ordinary places are full, keep at most one waiting chance in the existing cue list. Hold only its timing. The combined deadline is 60 seconds from receipt. Recheck retained footage, advertising, prior coverage and capacity. Leave priority with goals. Keep the original publication ceilings and the same 6 MiB local media budget.

## Returning to the picture

A viewer who chooses a video post gets a small pinned preview and a Back to picture button. Keep the live video mounted and let a selected post take sound temporarily. Honour the prior mute choice, including a new mute made while a post is playing. An expired, revoked or unverified page cannot release a copy through another path. A transient page check failure can leave live playback available while the existing reader tries again. Clear its notice on a verified update without overwriting later feedback.

The displayed note for a limited match clip explains that it may start late or end early. Preserve the original signed caption and distinguish a video suggestion from a confirmed score.
