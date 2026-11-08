# Persistent room composer — implementation and release record

Status: implementation and targeted qualification in progress. This record does not yet claim publication.

## Current baseline and change

The review checked source main `ddac0d8ce501865b1d23ceb28ee28d4875254cb3` and publishing ref `fdce4c90f145945e3da6290ebd096e24627ed97d`. The live manifest still selected `/app-da683119f19ab831.js`. The photographic redesign and newest-first release are already deployed. The other open PRs are held signal-batching/commentary experiments; they are outside this composer change.

The previous composer followed the entire timeline. This candidate keeps the same controls mounted above the stream, sticking beside it in a desktop column and above it on mobile. It also separates focused pinned-editor geometry from the passage/player being preserved. See [ADR-044](decisions/044-persistent-room-composer.md).

## Qualification

Focused source/type/build checks pass; exact final counts and native results follow the frozen candidate. The targeted browser gate uses the retained exact Chrome for Testing 157.0.8103.38 ARM64 archive, actual production CSS/components, generated local picture/tone and separate real local-peer chat. CI loopback/mDNS flags qualify only that declared local configuration. Programme capture and paid provider work are not part of this layout gate.

Independent review found a reader-priority issue: a pinned editor initially preferred incidental visible media even after deliberate reading input. The correction retains the existing reader/following gate. The counterexample and final result must remain recorded.

| Evidence | State |
| --- | --- |
| Final source and app digest | Pending |
| Applicable source/types/build/doc checks | Pending final run |
| Native desktop/mobile composer and content anchors | Pending |
| Separate source/design/Editor review | In progress |
| PR/merge and static publication | Pending |
| Public assets and ordinary room trial | Pending |

## Release and rollback

Publish only the frontend after the scoped checks and review. Keep exact current origins, CSP, pinned fonts/photos/speech assets and previous fingerprinted scripts. Use expected-head leases for source and static publishing refs; no AWS/service/provider changes are needed. Retain exact published hashes, Pages result and a normal public private-room frontend trial. Restore the prior index/manifest with a new non-force commit if rollback is required.

The broader capture qualification limits from the [newest-first release](newest-first-release-2026-11-08.md) remain open. Physical phones/keyboards, separate networks, human listening and full-event acceptance are separate claims.

## First CI attempt retained

[Run 42518678067](https://github.com/ezzye/same-end-mark-2/actions/runs/42518678067), source `3e530a9e04892e7cea1f8055ef57f1e13aa1eeee`, passed type/build and 306 standard checks; three static-packaging checks failed because the test runner had not prepared the pinned speech-model parts. The native stage was not reached. The workflow now runs the existing checksum-pinned model preparation before building. No test predicate, application limit or browser/resource guard changed; the failed result remains retained.

## Second CI attempt retained

[Run 42518888598](https://github.com/ezzye/same-end-mark-2/actions/runs/42518888598), source `dac7f26674a32b139bec2ebd3dd9bfdeefa210f4`, passed 309 standard and 42 additional stage/media/Latest checks, types and build. Six of ten native cases passed, including both widths’ reader/video cases, phone audio and phone peer chat. Resource/native cleanup passed normally with zero observed survivors.

The desktop peer’s responsive resize exposed a real issue: preceding host controls could move the still-focused composer offscreen. A resize-only owned nearest reveal now preserves the same focused field, draft and cursor, and cancels on intervening user navigation, focus or scroll. Arrivals and ordinary reading still never trigger that reveal. Enlarged Send text now wraps rather than shrinking the mobile message input to a few characters.

The two large-text reader checks began with the passage already underneath the sticky composer and preserved that incorrect setup position. The fixture now settles enlarged geometry and explicitly reveals the complete passage inside production readable bounds before measuring; the strict post-arrival overlap/position checks remain. Desktop tone sampling did not meet its original three matching PCM observations; its exact earlier cause is not established. The next bounded sampling window retains RMS/frequency/count thresholds and additionally requires advancing native/context clocks and stable playing/source identity, with failure diagnostics. No application audio or resource predicate changed. The failed attempt remains failed.

## Third CI attempt retained

[Run 42519565306](https://github.com/ezzye/same-end-mark-2/actions/runs/42519565306), source `53a6681115f0e49efd687fc9ba933b8ead372f72`, passed 313 standard and 42 additional source checks, types and build. Nine of ten native cases passed, including both actual peer-chat layouts, responsive resizing, large-text/short-viewport reading, desktop sound and both widths’ playing/paused picture. Resource/native cleanup passed normally with zero observed survivors.

The phone sound case retained its source, playback, wrapper size and composer bounds but moved seven pixels after two owned compensation writes and a later unowned scroll. The report does not establish the exact origin of that movement. The next fixture requires and records a bounded quiet native geometry/scroll baseline before saving, including scroll-write arguments; the post-arrival two-pixel check remains unchanged.

The desktop main/feed now stretches to the taller existing controls row, extending the composer’s sticky lifetime through empty or short streams. An actual empty host-room check scrolls to the end of its long controls rail before any messages, while retaining the existing long-stream and viewer checks. No fixed height or independent scrolling panel was introduced.

## Fourth CI attempt retained and clamp correction

[Run 42520355421](https://github.com/ezzye/same-end-mark-2/actions/runs/42520355421), source `c559f671bc2bcc40023179c9961e5ef6276ee097`, passed source/type/build checks. Six of ten native cases passed. Desktop picture did not produce the required two advancing frame callbacks in its bounded observation; later peer setup hit the unchanged resource guard, so those peer results are incomplete. Normal native exit left zero observed survivors. These failures remain failures.

The phone sound case repeated the seven-pixel shift despite its quiet baseline. Scroll diagnostics establish the cause: hiding the 49-pixel delivery note clamped document scroll from 3861 to the new maximum 3819 before the existing anchor guard ran. The desired restored position was 3812. The guard correctly rejected that unexplained movement. The correction temporarily reserves the existing stream height during the synchronous hide-and-restore write, then restores the exact previous inline minimum height and priority. It leaves no permanent spacer and does not relax the intervening-scroll guard. A clamp-aware regression also injects real user scrolling and verifies compensation is still rejected.


## Fifth CI attempt retained and isolated qualification phases

[Run 42521487913](https://github.com/ezzye/same-end-mark-2/actions/runs/42521487913), source `37a64a01a7846053d68a3b8a6c410cb8915d97b7`, passed 314 standard checks, 42 additional checks, types/build and all eight component browser cases, including the corrected phone sound/note collapse. The two actual peer cases were interrupted by the unchanged resource guard. Its before-checkpoint identity census encountered an owned zombie identity before paired memory reads. The two preceding samples were complete with normal pressure, zero swap and approximately 608/647 MiB ledger charge. This does not establish which process role or context produced the zombie. Native shutdown exited normally with zero remaining processes.

The next qualification isolates the eight component cases and two actual-peer cases in two sequential fresh owned browser lifetimes. Both must independently pass their existing resource/native guards, and both results must be retained on the same frozen source/app. This is a bounded isolation experiment, not a claimed cure or a relaxation of the failed guard. Current-head actual-peer and empty-host rail evidence remains required. The design critic reviewed all fourteen fifth-run component PNGs and found no visual blocker; older successful peer pixels are historical only.

Concurrent PR #120 merged the owner's supplied disclaimer at `2ca61debe98916a524a93c88f556c123e10559d8` and published it at `051cd34b0af18af1faf1da0862a072868784ecf6`. This candidate incorporates that exact footer. The latter publication is the new rollback baseline; no concurrent work is overwritten.
