# Persistent room composer — implementation and release record

Status: targeted frontend release qualified and published on 8 November 2026. The ordinary public two-tab chat trial passed its scoped checks; programme, physical-device and listening acceptance remain separate.

## Reviewed baseline and change

At the start of this change, the review checked source main `ddac0d8ce501865b1d23ceb28ee28d4875254cb3` and publishing ref `fdce4c90f145945e3da6290ebd096e24627ed97d`. The live manifest then selected `/app-da683119f19ab831.js`. The photographic redesign and newest-first release are already deployed. The other open PRs are held signal-batching/commentary experiments; they are outside this composer change.

The previous composer followed the entire timeline. This release keeps the same controls mounted above the stream, sticking beside it in a desktop column and above it on mobile. It also separates focused pinned-editor geometry from the passage/player being preserved. See [ADR-044](decisions/044-persistent-room-composer.md).

## Qualification

The final frozen source passed types/build, 314 standard checks, 42 additional checks, eight component browser cases and two actual-peer cases. The component and peer scopes used separate owned browser lifetimes, identical input maps and independent strict resource/native cleanup. The targeted browser gate uses the retained exact Chrome for Testing 157.0.8103.38 ARM64 archive, actual production CSS/components, generated local picture/tone and separate real local-peer chat. CI loopback/mDNS flags qualify only that declared local configuration. Programme capture and paid provider work are not part of this layout gate.

Independent review found a reader-priority issue: a pinned editor initially preferred incidental visible media even after deliberate reading input. The correction retains the existing reader/following gate. The mixed visible-media/reader counterexample and final passing result remain recorded.

| Evidence | State |
| --- | --- |
| Final source and app digest | Qualified source `502aa9a035871e717fdd56f8e3da8229703e4bda`; app SHA-256 `2e25c0419c3bd7b91bf4950f96105b191a5b2d10913b0a3d287fa2a6301545b2` |
| Applicable source/types/build/doc checks | Final run passed types/build, 314 standard and 42 additional checks |
| Native desktop/mobile composer and content anchors | Eight component and two actual-peer cases passed in separate owned scopes; both strict cleanup audits passed |
| Separate source/design/Editor review | Cleared for the reviewed source, simulated-screen reading and sampled watching; listening and physical phones not reviewed |
| PR/merge and static publication | PR #119 merged at `545676a4e8de0dec06d28e755f3c9907303645c7`; publication `3308dbfb2368c363f61461ad992e74de42cc32d8`; Pages succeeded |
| Public assets and ordinary room trial | Root, manifest, 26 public assets and apex redirect verified; settled pinned-reader movement was zero at both public viewport sizes |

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


## Final isolated qualification and review

[Run 42522140051](https://github.com/ezzye/same-end-mark-2/actions/runs/42522140051) succeeded on qualified source `502aa9a035871e717fdd56f8e3da8229703e4bda`, tree `4abc929847ede41b956270717d81683ea4fc6cfc`. It passed 314 standard checks, 42 additional checks and types/build. The components report declared eight cases; the separate peers report declared two cases. Both passed, and their application/source input maps were identical.

Each scope used its own fresh owned browser and unchanged resource/native policy. The components scope retained 15 paired resource observations; the peers scope retained eight. Both audits passed with normal native exit and zero remaining observed processes. Peer launch required the completed components report to prove normal exit, native cleanup success and zero survivors. This is successful evidence for the isolated configuration; it does not retrospectively cure the fifth run or establish which process caused its zombie observation.

Independent source, design and adversarial Editor review cleared their stated final scopes. The final peer review set included seven PNGs, including the empty host-room check at the end of the long controls rail. Reading and sampled watching were reviewed on simulated screens. Listening, physical phones/keyboards, separate networks and programme capture were not reviewed or qualified by this gate.

[PR #119](https://github.com/ezzye/same-end-mark-2/pull/119) merged at `545676a4e8de0dec06d28e755f3c9907303645c7`. Its tree is exactly `4abc929847ede41b956270717d81683ea4fc6cfc`, the same tree as the qualified source.

## Publication and public readback

The frontend was published to `ezzye/same-end` on `mark2-live` at `3308dbfb2368c363f61461ad992e74de42cc32d8`, tree `d3fc89ace4af5bc9cf6743a66fd44bd3788b1299`. [Pages run 42522447905](https://github.com/ezzye/same-end/actions/runs/42522447905) succeeded. The publication retains the PR #120 disclaimer; rollback baseline `051cd34b0af18af1faf1da0862a072868784ecf6` retains it too.

| Published file | Bytes | SHA-256 |
| --- | ---: | --- |
| `/app-2e25c0419c3bd7b9.js` | 2,216,289 | `2e25c0419c3bd7b91bf4950f96105b191a5b2d10913b0a3d287fa2a6301545b2` |
| `/index.html` | 75,495 | `afe850e9175eaf0efc2446a658c55be3236387399e63709baa95d585d295492c` |

At 20:54:51 UTC on 8 November, public readback verified the root, manifest and 26 public assets, together with the apex-domain HTTP 301 redirect to [www.sameend.com](https://www.sameend.com/). This is frontend publication evidence, not a programme-media test.

## Ordinary public room trial

From 20:55 to 20:59 UTC, two agent-created tabs used an ordinary unlisted room on the public website with synthetic chat only. The desktop composer sat left of the stream. At 390 by 844 pixels it appeared above **Your stream** and remained sticky with all fields visible. Drafts and selections survived arrivals; the final settled, pinned passive-reader trials recorded zero vertical movement at both sizes. Those final trials did not navigate a locator to the new arrival after establishing the reader baseline. A reply arrived in the other tab and successful Send cleared the message field.

The private UI receipt, verified at 20:59:30.735 UTC, retains preliminary observations separately: desktop movement of 229.5 pixels after PageDown and locating an offscreen arrival, mobile movement of 405 pixels after locating an offscreen arrival, and an initial in-flow mobile observation of 77.5 pixels while the editor stayed put. The first two are confounded navigation observations, not passive-preservation evidence. The third is not pinned-reading evidence. Their exact causes are not assigned, and none is silently converted into a pass.

Both participants left, the agent-created tabs closed and the viewport was reset. Invitations were not retained. No programme was captured, no external people were contacted, and no listening or physical-phone claim is made. Safe desktop/mobile screenshots are linked from the root README.
