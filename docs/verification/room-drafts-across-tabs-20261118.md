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

## Production check

[PR #462](https://github.com/ezzye/same-end-mark-2/pull/462) merged at `3b867720b24f4a0e7043671578854ed1f84dc551`. [Pages release 24f94b96](https://github.com/ezzye/same-end/commit/24f94b96176a0d7177f98db8507e420b055f2256) published the frontend. All 39 public assets matched their expected bytes and content types. The previous fingerprinted app still responded and the coordinator capability checks passed. The hosted composer job did not start because of GitHub’s account billing or spending setting. The composer browser checks above ran on the Mac.

On sameend.com, the host created an unlisted room, two viewer tabs in the same browser profile joined, and the host posted a welcome. After writing a main comment in one viewer tab and an inline reply in the other, both tabs closed. The new tab showed the original comment in the composer and the reply under the welcome. Neither draft reached the host and no media started. Each page loaded the released app with SHA-256 `80f02e3a67bb83e80e7adabc596b5a41ef7b96d06db766d25f967af946f37a35`.

The first production browser run closed cleanly and the directory check confirmed the room remained unlisted. For the separate iOS 26.5 draft check, the first simulator launch timed out before admission. A prewarmed simulator then loaded the released app, but a native test tap did not focus the visible homepage invitation field. No draft was typed in either of those attempts. Both trial simulators were shut down and removed.

A third draft attempt used the ordinary private link directly. Native Safari joined the expected room as a viewer. After native text input did not complete, the inspector focused the rendered composer and delivered a standard input event. The observer saw the exact fixture text, zero Post clicks and zero media plays. A double parse of an already decoded diagnostic object stopped the test before it could verify a saved draft or relaunch. This was a test harness error.

After correcting the diagnostic to accept either an object or a JSON string, a fresh iPhone 17 simulator on iOS 26.5 opened the ordinary private room link in Safari. The initial welcome matched the expected viewer role, room and source. With inspector-assisted focus and a standard input event on the rendered composer, the test entered a unique unsent comment. A read-only check confirmed the draft in the room’s IndexedDB record.

The test terminated Safari, relaunched it with a different process ID and reopened the same private link. A fresh document displayed the exact comment in the visible composer without another input. Screen text recognition independently found that comment on the reopened page. The stored draft also matched. The observer saw no Post clicks or media playback and the draft was absent from the feed. The test did not establish persistence of the same network connection or viewer identity, native keyboard entry, or video bookmarks on this simulator. The temporary simulator was removed, the previously booted simulator remained in place, the room remained unlisted and the test browser closed cleanly.
