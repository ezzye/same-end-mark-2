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
