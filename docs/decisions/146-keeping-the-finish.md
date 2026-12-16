# ADR-146 · Keeping the finish when a clip fails its timing checks

16 December 2026. This extends [the action before the score change](143-match-action-and-background-entry.md) and [the small scoreboard](144-background-host-and-score-panels.md).

## What the viewer missed

A goal was visible in the main picture. The host reported a clip that could not be checked. The receiver got no video of that goal until a second showing. We have no packet trace tying the message to the missing play. A separate experiment showed that even a small change in one fragment's timestamp can prevent a clip from appearing. A long run with good timestamps passed.

## Keep the play in the recording

Start with the normal recording and the full selected window. The scoring cue can cover a period of uncertainty, especially when the score appears late. Protect that whole interval and up to four seconds of available action on each side. Keep the original local memory, publication and download limits.

A goal can get at most two more attempts under its existing reservation. Prefer trimming the affected edge. If the location is unknown, keep the build-up where possible. A shorter window still has to pass the normal checks. Skip a retry once 15 seconds have elapsed, on cancellation, on a change of passage, or where a break or protected interval rules it out. Recheck the event before publishing.

Only a sound timing failure tied to those exact inputs allows a picture-only attempt. Try to keep sound on a shorter cut first when one is available. A second failure of a different kind rules out dropping the sound. Check the original picture, timing, fragment boundaries and decoding afresh. A break in the picture across the shot must still stop publication. Other uses of the video exporter, including smaller copies, keep their strict checks.

After one rejected window, a recorder that has already produced a verified clip keeps its history for the next cue. A second consecutive rejection can retire it. This gives a later score reading a chance to recover play that would otherwise have been discarded.

## What the viewer sees

Sign a clear no-sound label with a picture-only post. Preserve the picture and replay controls, including the end state. Skip sound extraction, speech captions from the missing track and the post's mute control. The main programme keeps its own sound state.

A goal call that mentions two names together can establish the event while leaving the scorer uncertain. Check the full cited passage. If the draft assigns the finish without a supported individual call, ask for one correction. Hold an unsupported repeat even if the desk marks it important. A separate explicit call can still support the scorer. This covers a limited set of English constructions.

See the [comparison and review](../verification/goal-window-recovery-20261216.md) for failures, repeatable checks and remaining limits.
