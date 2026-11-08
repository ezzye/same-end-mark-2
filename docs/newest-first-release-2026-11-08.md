# Newest-first stream — release and verification record

Status: release explicitly authorised by the owner on 8 November 2026; qualification and publication in progress. This record does not yet establish that the candidate is live.

## Change and source

PR [#118](https://github.com/ezzye/same-end-mark-2/pull/118) starts from `ed4520a167de8dd37b8f9d96209ac30eab281587`, preserving the sitewide design released in PR #117. Its first candidate is `a694bf07ccc5147859f72fbdc1910178c660ecae`.

The chronological source model remains intact. New presentation units appear first; a clip and its adjacent own attachments retain their internal order. Existing card/player subtrees do not move. Separate layout anchors preserve selected video, visible earlier-audio controls, reading and typing. Back to latest targets the first row without adding playback permission. Actual discovery/arrival remains distinct from supplied sharing time and the match clock. See [ADR-043](decisions/043-newest-first-stream.md).

This is a frontend-only change. Coordinator, signalling, provider configuration, quotas, signed media contracts and the separate unpublished audio-priority candidate are outside this release. Programme media remains peer-to-peer. Updating the separately hosted Lambda UI would be a separate parity action; publishing the fingerprinted app at sameend.com does not require changing AWS service code.

## Retained source and review evidence

- Final local independent source suite: 1,449 passed, zero failed, skipped or cancelled, approximately 117 seconds. The focused timeline/application run passed 176 checks as a subset.
- Type checking, build and documentation validation passed. The local built/source Git tree matched the candidate uploaded to GitHub.
- The separate local standard-run attempt was not a complete pass: localhost listeners were prohibited by the environment. Two existing test files also mishandled a workspace path containing spaces; their ten checks passed from an identical source copy at a path without spaces. These earlier failures remain recorded.
- Independent source review found three P2 issues: hidden-audio controls lost their anchor on delivery-note changes; app-owned reveals left stale pending counts; and wrapping Latest's reservation could move a focused composer after compensation. All three were corrected with regressions and independently re-reviewed. A fresh review for this release found no new source-level must-fix issue.
- At the start of release preparation, GitHub had no submitted external review, review thread or discussion comment on the draft. This is distinct from the independent source review above.

## First Actions attempt retained

[Run 42497321628](https://github.com/ezzye/same-end-mark-2/actions/runs/42497321628), source `c4e079808f91b3c336a537eb27272a382ea85b6b`, passed all 291 standard tests. Its independent source run was not a pass: twelve synthetic-remux checks could not find FFmpeg, and the existing two-minute wrapper expired before completion (1,096 passed, twelve failed, 42 cancelled in the observed run). Native stages were not reached. The follow-up explicitly installs FFmpeg and runs the unchanged source-test file list/predicates sequentially with a four-minute CI outer deadline; no application or media deadline is altered. The failed result remains retained.

Independent review also strengthened the new native fixture to require non-zero, actually visible protected anchors before and after mutation, with full containment for a picture that fits. Stable offscreen rectangles are not accepted as visual qualification.

## Second Actions attempt retained

[Run 42498225269](https://github.com/ezzye/same-end-mark-2/actions/runs/42498225269), source `082550d29040e9ab480975f1e21d594565187fbb`, passed all 291 standard and 1,449 independent tests, types, build and documents. Chrome for Testing 157.0.8103.38 passed mixed newest-first ordering and stable initial top presentation. The next native reader case failed its strict two-pixel position check. The remaining native/media gates were not reached. Owned browser/resource cleanup passed with normal exit and zero remaining observed processes.

Inspection found that the sitewide stylesheet enables smooth document scrolling, while numeric scroll compensation and the fixture's initial scroll inherit that behaviour. Synchronous anchor correction must explicitly use instant scrolling; fixture setup must also settle before measuring. This is a concrete compatibility defect, but the original run did not retain its failed geometry, so it does not establish the exact contribution of setup versus compensation to that failure. The correction adds explicit instant geometry writes and better retained failure observations; a new complete native run is still required. The failed run and its artefact remain retained.

## Third Actions attempt retained

[Run 42500111692](https://github.com/ezzye/same-end-mark-2/actions/runs/42500111692), source `b9fc7731d69467a734c8ba22bf3f60b409056723`, passed all 294 standard and 1,451 independent tests. Its application SHA-256 is `168be0f0b78af7ee20c95efa730121238fa27f5073e590219ccd183e03fdf8ce`. Ten of thirteen newest-first native cases passed: mixed ordering/top, reader retention/Latest, playing/paused picture, hidden-audio controls and fullscreen at both desktop and 390-pixel viewports. The reader failure from run two did not recur.

The typing cases correctly failed because the fixture saved an editor thousands of pixels below the viewport before mutation; filling an input did not establish visible typing. Fixture setup now explicitly reveals and clicks the editor, waits for settled geometry, and retains the original visibility/position assertions. The separate local peer-chat case timed out waiting for connections; its exact cause was not captured. The next fixture uses the control server's ordinary STUN configuration, matching the existing peer-media gates, and retains bounded connection-stage/state diagnostics without addresses, SDP or invitations. This is not a retrospective diagnosis or a media fallback. Later media gates were not reached. Owned cleanup passed with normal exit and zero remaining observed processes.

Separate design and stream Editor reviews inspected the actual desktop/390-pixel screenshots and text. Supplied score, minute, transcript, chat, caption and uncertainty labels were readable and faithful to the synthetic inputs. They found a garbled compact arrow: the fixture omitted UTF-8 metadata although production declares it. The fixture now declares/serves UTF-8, and paused-picture evidence is captured before the explicit Latest navigation rather than after it. These corrections require fresh pixel review. The mixed synthetic clocks support discovery ordering only; no coherent match-clock claim is made. Still-frame inspection does not establish temporal watching, listening, recognition/commentary quality or football enjoyment.

## Fourth Actions attempt retained

[Run 42500901684](https://github.com/ezzye/same-end-mark-2/actions/runs/42500901684), source `e3a7df9e75245243291f0feec16dc80e0b3a6b21`, retained ten passing and three failed native cases. Desktop typing now passed with a visible, stable editor. The phone editor's position, draft, focus and selection were stable, but the intended large-label wrap condition was not reached: the button stayed 50 pixels high. The fixture now enlarges the button's actual font, retaining the greater-than-70-pixel wrap assertion.

The phone fullscreen picture retained identical geometry, source and playback, while the background document position changed by 46 pixels. Fullscreen entry now settles before measurement; the native check directly records/rejects application scroll writes and requires stable picture edges. Background document positions remain recorded rather than being used as a proxy for an application write. The earlier exact-position failure remains failed evidence.

Peer chat again timed out: both connections reported new ICE/connection states after gathering completed, stable signalling, connecting host channels and no viewer channels. This does not identify the cause. The next isolated CI run enables Chromium's `--allow-loopback-in-peer-connection`, as used by its [own WebRTC browser tests](https://chromium.googlesource.com/chromium/src/+/lkgr/content/browser/webrtc/webrtc_content_browsertest_base.cc), and records safe description types/candidate counts. The flag only makes loopback candidates eligible in the test browser; production code, authentication, signalling, encryption and P2P delivery assertions are unchanged. A pass with it would qualify that local configuration, not ordinary or separate-home networks, and would not explain the earlier failures. The existing owned resource/process guards are unchanged. Supervising the longer existing peer-media gates permits six/eight minutes without changing their application/media predicates or internal deadlines; the overall job remains bounded at twenty minutes. Later media gates were not reached in run four; owned cleanup passed normally with zero remaining observed processes.

## Fifth Actions attempt retained

[Run 42501802882](https://github.com/ezzye/same-end-mark-2/actions/runs/42501802882), source `3e6ea1060613cc72ce515133f62a7a7ff64d4e25`, again retained ten passing and three failed newest-first cases, with normal owned cleanup. The stronger fullscreen instrumentation exposed a real stage defect: automatic stage reveal treated fullscreen picture coordinates as clipped by the document scoreboard and issued an underlying scroll. `clip-card-stage` now suppresses automatic/explicit document reveals while fullscreen and ignores native fullscreen scroll classification; deliberate input still wins. Four new regressions and all 27 stage tests passed, with independent source re-review.

The phone button's computed 32-pixel font still fit on one line at its measured width, so the wrapping precondition remained failed. The fixture increases that font to 48 pixels and measures actual text-line rectangles as well as height; the preservation assertions remain unchanged. Fullscreen exit also records retained native identity/source/playing intent.

With loopback eligibility enabled, peer ICE reached checking and both sides retained offer/answer descriptions and host/reflexive candidates; no data channel opened before timeout. Server-contact error 701 does not diagnose the peer path. The next explicitly configured CI comparison disables only host-candidate mDNS obfuscation, using `--disable-features=WebRtcHideLocalIpsWithMdns`, as defined by Chromium's [peer-connection factory](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/modules/peerconnection/peer_connection_dependency_factory.cc). It grants no camera/microphone permission, changes no autoplay policy, and preserves all delivery, encryption, integrity, gesture and cleanup assertions. Safe address categories and bounded candidate-pair counters are retained. This qualifies only its stated local transport configuration if it passes; earlier failed configurations remain unexplained. No global Local Network Access bypass is introduced.

## Sixth Actions run: both attempts retained

[Run 42503109390](https://github.com/ezzye/same-end-mark-2/actions/runs/42503109390), source `6a3dfe63b6fbd5653e4fcfc5c4cb75db7ed40541`, built application `da683119f19ab831efad4f0039e21bc9fd8247d4524dd6fc3f2e6ec12bc410e7`. Attempt one passed all six desktop cases, including fullscreen, before the unchanged resource guard stopped on unavailable paired process/memory telemetry during the context transition. Native cleanup exited normally with zero remaining observed processes; resource qualification failed. No guard or threshold was weakened.

The unchanged second attempt passed all twelve desktop/390-pixel component cases and cleanup. Actual peers connected over a private host-candidate path with connected DTLS and open data channels. The first message arrived, but the fixture timed out comparing its original trailing-space input with the sender's deliberately trimmed text. The next fixture uses stable single-space text with no trailing space and keeps the full payload/order assertion. This is not a delivery failure or a pass for the overall attempt; later media gates were not reached.

Independent design and stream Editor review then found that the fixture's direct inline button-font override exposed the compact control's normally hidden full caption over its arrow/count. Font enlargement now applies to the containing slot, preserving production compact CSS while still making the full label inherit 48-pixel text. The gate additionally requires hidden compact caption text and no compact overflow; phone typing still requires actual multiple text lines. The normal UTF-8 arrow, paused picture, supplied text and fullscreen output were clear. Final corrected pixels and complete peer payload checks still require a new run. Temporal watching, listening and physical-device acceptance remain separate.

## Seventh Actions attempt retained

[Run 42504844806](https://github.com/ezzye/same-end-mark-2/actions/runs/42504844806), source `a7adc5b59ef29cb98dc1c51ef5452cf42fc60a77`, passed all thirteen newest-first cases: desktop and phone-sized ordering, reader/Latest, typing/wrapping, playing/paused picture, audio/fullscreen, and actual application peer delivery of ten chat messages with preserved draft, selection and position. The application remained `da683119f19ab831efad4f0039e21bc9fd8247d4524dd6fc3f2e6ec12bc410e7`.

The overall gate still failed because paired resource evidence was incomplete or exceeded its observation bound. Native cleanup exited normally with zero remaining observed processes; the aggregate report does not establish the exact failed memory/process pair. Source inspection found an avoidable lifecycle race: callers closed renderer contexts while the resource sampler remained active, before calling the resource owner's close operation. The correction disposes idle fixture media but retains its contexts until the owner stops/drains sampling and performs its audited owned-context/browser shutdown. The same caller-ordering contract applies to the older gates. No resource guard, sampling requirement, threshold or acceptance predicate is relaxed. Bounded, identifier-free aggregate resource diagnostics are added for any further failure. This failed run remains retained; a complete clean qualification is still required.

The corrected compact arrow and inherited enlarged label passed separate pixel review. The tall peer-feed locator screenshot clipped its right edge, so it cannot establish whole-phone text layout. Subsequent evidence uses ordinary full-viewport editor/top screenshots, records document/feed widths and rejects actual horizontal overflow. Explicit Latest in the real peer app additionally must reveal the first row, clear its pending count and retain the draft.

Independent older gates may now continue after a functional assertion failure only when the previous gate's audited owned cleanup is explicitly successful. A missing report or failed/unknown cleanup prevents the next native browser from starting. No failed step is converted to success and any failure still fails the workflow; this gathers independent evidence without overlapping native owners or repeatedly hiding later gate results.

## Eighth Actions attempt retained

[Run 42505799690](https://github.com/ezzye/same-end-mark-2/actions/runs/42505799690), source `ba8a586aace3d977570b2fae1cd56afd1c49f5be`, completed all four gates with successful audited cleanup and unchanged inputs. Every gate's functional result remained failed. Newest-first passed twelve cases, including the complete real peer exchange, draft/selection/position, explicit Latest and horizontal-width checks. Its desktop video clock advanced while the decoded-frame total stayed flat in the fixed 300-millisecond window. The next test retains those observations but requires two new native frame-presentation callbacks with advancing media timestamps/counts within a bounded window; this checks actual presentation rather than assuming decoded totals change in that short interval. The earlier failure is not relabelled or retrospectively diagnosed.

The older anchoring gate's four typing cases failed because their initial focused controls were offscreen. Its fixture used custom player IDs and omitted the production director/layout integration. The next fixture uses actual media IDs and owned layout, explicitly reveals and settles each initial control, and retains all fifteen preservation/input predicates.

Both full-application capture gates failed before producing their first clip. The programme report retained `Video encoder returned an invalid preparation packet`; it does not identify which strict key/configuration/profile/dimension predicate failed. Encoder preparation, profile, capture and dependency code is byte-identical to the prior source baseline. Earlier project records also distinguish failed Chrome-for-Testing preparation trials from successful regular-Chrome trials; an older CfT version is not presumed qualified for this path. The next runtime comparison uses only the runner's preinstalled regular Google Chrome after strict Google signature/identifier/team verification, recording exact version, binary hash, OS/image provenance and codec-source hashes. All application, codec, gesture, integrity, delivery and resource assertions remain intact; there is no assumed pass or silent fallback.

## Normal public baseline before release

On 8 November around 17:48 GMT, the normal public site still served `/app-ce3e55a898ccae88.js`. A fresh unlisted room and invitation opened through the normal UI, connected two ordinary in-app browser tabs and delivered three synthetic messages oldest-first, confirming the reported production behaviour. At a 390-pixel viewport the document was 390 pixels wide and the feed's client/scroll widths both 358 pixels. Both participants left and the temporary viewport override was reset. This is baseline evidence, not a newest-first release check; no invitation or participant identifier is retained here.

## Ninth Actions attempt retained

[Run 42507050392](https://github.com/ezzye/same-end-mark-2/actions/runs/42507050392), source `c0f52a220c7b958bfbe1c0c148ab674debdf06e8`, passed source checks but stopped before native tests. The signature-verification command omitted the leading `=` required for literal codesign requirements, so the expression was interpreted as a filename. The correction adds that literal prefix; deep/strict Apple-anchored Google identity verification remains unchanged. This setup failure is retained and makes no statement about Chrome's signature or native application behaviour.

## Tenth Actions attempt retained

[Run 42507496882](https://github.com/ezzye/same-end-mark-2/actions/runs/42507496882), source `16e9e48f335c8b471f67b372a5b87db2ba3a7dcc`, passed source checks, then strict bundle verification rejected Finder/resource-fork metadata in the preinstalled Chrome GPU helper. No browser was launched. Apple documents this metadata restriction in [QA1940](https://developer.apple.com/library/archive/qa/qa1940/_index.html).

The next preflight uses a private copy of the existing runner bundle, removing only `com.apple.FinderInfo` and `com.apple.ResourceFork` from that copy. Executable bytes, bundle resources, permissions and the installed source must remain unchanged; the staged copy must still pass deep/strict Apple-anchored Google identity verification before use. A synthetic helper check found that Apple's `ditto --qtn` derives different quarantine timestamps/agent fields and can add flags. Exact source/copy quarantine-value equality was therefore an invalid copy precondition. The replacement requires the same quarantined entry paths, with every original flag retained; absence must remain absence. Source/copy flags and value hashes record any system-derived differences, and metadata cleanup must leave the copied quarantine values byte-for-byte unchanged. The helper never sets, restores or removes quarantine. No re-signing, signature-check reduction or silent fallback is permitted. This helper evidence is not native-browser qualification. Preflight moves before the long unit suite, and native gates also require successful source checks.

## Browser qualification

The local environment cannot host a preview server or run the owned native gates. The qualification workflow therefore uses an isolated macOS GitHub Actions runner and the existing unmodified owned-process/resource guards. Its next declared comparison uses two explicit runtimes: Chrome for Testing 157.0.8103.38 for newest-first/component anchoring, and preinstalled regular Google Chrome for the separate full-application peer-capture gates. The CfT ARM64 archive must match run eight's retained official URL, 196,562,867-byte size and SHA-256 `3406b38b52b7d341d74450eb7b369be038c9fec9894c8b8a9e9e9f97333caf2f`; that observed TLS-download identity is not an independently published signature. Regular Chrome retains the private-copy and strict Google-signature checks above. Both versions, executable/plist hashes and the unchanged application hash are frozen before/after the gates. This is a predetermined comparison, never a silent fallback or universal-runtime pass.

Run eleven's two attempts remain failed resource observations: attempt one stopped on a zombie identity during peer-message three after all twelve component cases passed; attempt two stopped when a new process joined a census despite complete measured rows, normal pressure and zero swap. Both closed normally with zero observed survivors. The active study's missing-metrics stop rule and all memory/pressure limits remain unchanged; there is no third blind retry or runtime-guard retry policy. A separate later gate may start only after confirmed normal native exit, zero observed survivors and drained/closed collectors. Such a handoff does not pass the earlier gate, and any application/resource failure still fails the workflow. Repository permissions remain read-only, no application secret is required, and native gates run sequentially with fresh guard preflights and separate runtime-labelled results.

The new newest-first geometry/media fixture and the existing application media/anchoring gates must retain their separate scopes. Generated MediaRecorder picture/tone in a component fixture is not peer-media evidence. Actual application peer-media checks must establish their own delivery and decoded output. Desktop Chrome resized to a phone viewport is not a physical-phone result. Synthetic native audio observations are not physical listening.

| Evidence | Current state |
| --- | --- |
| Final qualification source and app digest | Pending |
| Full standard/source checks on runner | Pending |
| Newest-first native browser fixture | Pending |
| Existing media anchoring, clip playback and card-stream gates | Pending |
| Independent design and stream Editor review of actual output | Pending; record reading, watching and listening separately |
| Merge/source identity | Pending |
| Static publication and Pages deployment | Pending |
| Exact public assets and actual room behaviour | Pending |

No failed or unknown native run may be replaced by a later pass without retaining its original result and the reason for any source/fixture correction. Physical devices, separate-home networks, full matches, human listening and owner enjoyment remain separate acceptance states.

## Publication and rollback

The publishing repository is `ezzye/same-end`, branch `mark2-live`. The pre-release rollback point is `6f136498d5b2e7d2ba744c56497d6ec583d19c44`, tree `ec1d41130a23331d833237c3081c14401e2507c7`. It serves `/app-ce3e55a898ccae88.js`; its 73,526-byte index has SHA-256 `3490e1183adf37eb56bda9623134fa23c9fbebe18a73ab5c7afe2985d9897f91`.

After qualification, prepare static assets from the clean merged source with the exact current control/AI origins, domain and CSP. Publish the new fingerprinted script, index and manifest in one tree/commit and advance the branch with an expected-head lease. Preserve prior fingerprinted scripts, pinned speech/font/photo assets, CNAME and `.nojekyll`. Retain the Pages result and actual public asset/behaviour checks.

Rollback uses a new non-force commit restoring the prior index and manifest; the prior script remains available. Do not reset branch history or restore stale control settings. This section records a planned rollback route until publication evidence is added.
