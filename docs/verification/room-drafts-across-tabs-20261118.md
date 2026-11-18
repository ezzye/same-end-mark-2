# Keeping drafts and playback positions when the room is open twice

## What happened in two room tabs

On the released frontend beginning `9c49ace72971e850`, two viewer tabs in one Chrome profile joined a room on the local coordinator. A separate host posted a welcome. The first viewer tab typed an unsent room comment. The second tab typed an unsent reply to that welcome. After both tabs closed, a fresh tab reopened the room. The reply was there, but the room comment was gone. The host received neither draft. The first attempt at this check tried to select the sound control in an empty text-only room. That control was hidden, so that attempt gave no verdict.

Both tabs had read the same device record when they joined. Saving the reply also wrote the second tab’s stale copy of the main composer, which was empty. The same whole-record write could also revert a mute setting or another post’s saved position.

The change saves only the fields the page edited. Inside its IndexedDB transaction the app reads the latest value and applies those edits. It saves or removes each audio or video position against its post and asset. Two changes to the same field follow transaction order. Drafts and positions are private to the device, within the room’s lifetime.

On the candidate, the same real-browser steps restored both drafts in a fresh tab. Neither was posted, and the room made no automatic play. Separate storage tests use two hydrated page controllers and separate connections to the same IndexedDB implementation to check stale writes, deleted positions, cleared drafts, failed transactions and the existing limit of 64 saved positions.

## Safari 26.5 and the two-sharer trial

Two attempts used the published frontend, an unlisted room, independently authorised publishers and distinctive generated tabs. Both sharers obtained native tab capture and the owner produced a signed clip. Each attempt stopped before the second sharer produced its first signed clip. The first resource check reported an incomplete process census for an owned browser updater. The second detected macOS memory pressure at warning level. Both producer browsers and their resource samplers closed. The trial-owned iOS 26.5 simulator was removed and the already-running iOS 27 simulator was left alone.

Safari opened the homepage and its data preferences. Those observations establish neither playback nor restoration. The two-position acceptance check on Safari 26.5 remains open. [Earlier desktop and iOS 27 observations](two-publisher-video-bookmarks-20261118.md) give the previously measured pause and resume times.

The final candidate passed type checking, all 2,443 standard tests, 75 directory checks, 53 storage checks, 47 composer and media-layout checks, and all 11 cases of the guarded browser composer check. Three focused application lifecycle cases passed. The separate, broader lifecycle fixture file reported the same 14 failures on the candidate and its unmodified base. Those cases are outside the green standard suite.

The writer coalesces repeated edits to one position and bounds its pending position queue at 128 distinct edits. An overflow asks the viewer to retry and repeat the playback action. Existing version-one room records remain readable. This fixes independent field writes by updated tabs in one browser profile. Two people on different devices retain their own local drafts.
