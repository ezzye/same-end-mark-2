# ADR-048: Isolated lower-rate audio source experiment

Status: experimental source, output and opt-in transport; no app activation or deployment.

## Decision

Keep the existing AAC 96 kbit/s capture and live-audio protocol intact. Prepare one optional AAC 48 kbit/s mono encoder from clones of the same timestamped PCM samples, without recapture. The intended integration is per viewer in one mixed-capacity room; a global downgrade to the weakest viewer does not meet the goal in [ADR 041](041-audio-first-goal-pyramid.md).

The isolated source preserves the actual sample rate when supported and checks the native encoder and decoder configurations. Its synchronous tap cannot throw into or await the primary publisher. Serialized backpressure, a 64-sample/two-MiB estimated clone-payload ceiling and a five-second age ceiling bound optional work. These limits do not establish total native memory or CPU usage. Each clone remains owned until its actual encoder operation settles. Failure disables the optional source and does not establish that the primary is healthy.

The existing streaming remuxer exposes a separate `whenCleanup` result. Its earlier `whenSettled` still describes the media state. Actual startup, writes, finalization, cancellation and consumer promises are tracked; a deadline alone cannot make them settled. The optional source joins those operations, handles late startup after cancellation, and reports cleanup as unverified if work or output state remains unknown. Source lifecycle tests cover held work, late startup, rejected cancellation, held consumers and observer isolation.

## Qualification sequence

1. Use finite, shared timestamped non-silent PCM to encode both profiles in a real supported browser. Retain actual configurations, init/media bytes, packet counts, source mappings and independently decoded PCM. Measure savings rather than inferring them from the target rate.
2. Prove a source-clock-aligned native transition in both directions, including priming and edit-list offsets, while retaining useful current audio until the target is ready. Matching fragment sequence numbers or independently rebasing outputs to zero is insufficient.
3. Add negotiated signed per-profile metadata and viewer selection only after those foundations pass independent review. Account for metadata and competing traffic; unused heads must not erase the payload saving.
4. Qualify mixed-capacity peers, failure/recovery, pause/mute intent, bounded source/receiver resource use, exact release identity and public behavior. Keep actual listening, physical devices, separate networks, a whole event and owner acceptance separate.

The current experiment does not pass GP-RENDITION, GP-AUDIO, GP-EXTRAS or the full event goal. The native proof, safe handover, room integration and deployment remain pending. Programme media must stay peer-to-peer; this introduces no HTTP media path.

## Encoding investigation, 9 November 2026

A finite shared-PCM browser experiment produced smaller AAC output but subsequent PCM validation rejected its quality. An independent decoder reproduced the abnormal amplitude. A controlled comparison retained bit-for-bit identical mono input to the same requested 32 kbit/s AAC configuration: the library channel transform delivered three chunks of five, five and two seconds, while an explicit per-sample control delivered 600 chunks of 20 milliseconds. The first path decoded with a peak above seven; the control stayed below 0.363, with no samples above one. This is diagnostic association, not proof of a single underlying library or platform defect.

The candidate now copies mono or stereo input into owned mono chunks of at most 1,024 frames. It preserves the actual sample rate and timestamp plus frame offset, performs the stereo mean without clamping or fitted gain, and does not use the buffered channel transform. Cancellation is checked between awaited adds and each owned chunk is closed afterward. The subsequent 32 kbit/s production-source timing analysis found burst centroids roughly 12–19 ms early. Four impulse peak windows were tentatively roughly 21 ms early, but carrier ambiguity limits that interpretation; FFmpeg raw-index source zero also depends on an unverified edit convention. The FFmpeg evidence review addresses capture and cleanup, not timing interpretation. The cause remains unresolved, no latency cause is claimed, and no fitted offset is accepted. Private evidence is retained under `.local/improvements/long-session-20261105/r20-audio-fixed3-source-timing-independent-review-v1.json` and `r20-audio-path-impulse5-ffmpeg1-independent-evidence-review-v1.json`. The 32 kbit/s source remains unqualified. The only next candidate requests 48 kbit/s mono using the same source and must independently meet the ±10 ms timing, amplitude and measured-byte criteria; stop this experiment if it fails. A fresh native run of the actual production factory, clock/quality analysis, handover and room integration remain required. The experiment remains unwired and undeployed; earlier shape/count passes do not qualify the rejected audio.


## Prepared output primitive

An isolated, unwired two-input Web Audio graph is being prepared for evaluation. It owns the source and gain nodes, while its caller owns the audio context, renderers, source clocks, user gesture and playback lifecycle. A scheduled gain change does not establish decoder readiness, source-clock alignment, audible output, a safe handover or rollback. Playback, room integration, native bus evidence and listener acceptance remain open. The 48 kbit/s finite fixture passed its recorded native source checks and the independent unfitted centroid review found offsets within 5 ms for that fixture; that evidence does not qualify a full event or a viewer handover.


## Compact rendition head

An isolated, unwired version 2 rendition-head contract carries a parent recording identity, a separate rendition epoch, exact source timing and compact signed object tuples. Main-profile descriptors retain the legacy configuration identity; mono uses a distinct configuration identity. Profile labels describe requested encoder targets, not measured bandwidth or verified channel content. The contract snapshots bounded own data properties without invoking accessors; JavaScript cannot universally detect proxies. Timing is rejected when the exact existing millisecond formula cannot distinguish adjacent ticks or exceeds the safe numeric range; there is no fitted correction. Shared bytes across separate profiles do not establish profile identity. Structural validation does not authenticate a head: a future room must verify its source signature before acting, enforce replay and cross-head object identity, and negotiate support. This contract does not itself publish, select, deliver or play a rendition.


## Rendition head book

An isolated, unwired head book verifies signed metadata and keeps separate bounded profile and recording replay state. Duplicate or stale sequence echoes are ignored; every valid local clock observation latches expiry for both profiles, even when an incoming update is rejected, so a later wall-clock regression cannot revive an expired head. Conflicting hash reuse is checked against the previous bounded window within each profile and epoch, not an unlimited history; cross-profile byte sharing remains permitted. Its hash union is only an authorization hint and does not prove that bytes are present, transferred or playable. Room negotiation, cache ownership, per-viewer decisions and actual playback remain separate work.


## Subscription preparation

The opt-in transport records which profiles each peer requests after the legacy hello. Interest does not establish profile availability. It reuses one audio object engine, its eight-MiB cache and two shared fetch leases across legacy and modern profiles; identical initialization bytes can share their cache entry. Source-signed compact heads carry distinct profile epochs under one parent recording. Authorization and retention use the union of valid heads, while a newer recording revokes the previous recording across both wire versions. An authorized in-flight fetch may survive a sliding head window, but not a recording or profile-epoch replacement.

The source metadata publisher consumes descriptors already stored by the engine, with at most one signing operation per profile across capture replacement. It coalesces ordinary heads to one per second and tracks actual signing and callback settlement. First and terminal heads bypass the ordinary timer. Optional metadata failures are isolated from primary publication. Peer requests coalesce to one latest response timer per peer; negotiation does not create another connection or renderer. Legacy clients retain version 1 behavior. The app does not enable this path yet; receiver selection, policy integration and actual P2P playback remain unqualified.


## Local evidence and limits, 10 November 2026

The prepared two-input output graph passed a finite local browser render-bus experiment with both transition directions. Its retained post-master PCM was contiguous and finite, remained below full scale, and preserved the fixture marker intervals within the recorded twenty-ms limit. That experiment does not establish physical hearing, hardware latency, P2P transitions or full-event behavior.

The opt-in room integration passed 53 focused unit checks, including legacy compatibility, independent profile interest, shared leases, signed metadata rejection, recording revocation, held-sign capture replacement, callback reentrancy and request churn. An independent source critic found and prompted fixes to stale finish ownership, repeated request amplification and callback ownership fencing. Whole-source validation and a follow-up critic review are required before this becomes a qualified integration. No automatic per-viewer quality change is available on the public app from this work yet.


## Reusable capture and receiver foundation

An optional source-sample observer receives a temporary clone immediately before the primary AAC encoder. It must clone synchronously to retain PCM; the temporary clone is closed in a finally block, observer errors are isolated, and capture retirement fences later samples. A separate optional-encoder slot keeps at most one source across capture and room replacement; an unknown cleanup result retains the lease instead of allowing another encoder. Source and rendition finish operations recheck their capture and profile epoch after awaiting work.

The receiver uses a typed internal view of an already authenticated head, preserving the parent recording separately from the rendition epoch. The legacy six-object and modern twelve-object windows remain distinct. Presentation-to-source mapping uses the signed MP4 timing and edit metadata, with native verification still required. Temporary availability errors retain the useful player and buffered sound while bounded retry continues. A reception hold preserves playback intent while finishing the existing request. Settlement joins actual playback and native promises; close may remain responsive while work is still outstanding. The source groundwork passed 104 focused checks and independent review. The suite also retained a failing capture-replacement regression, then added the diagnosed parent/epoch watermark and interleaving fixes. No automatic profile switch has been activated or deployed.


## Unactivated programme controller and selection policy

The programme controller prepares a second verified receiver lane behind the existing shared output graph. Its initial preference is the optional mono profile, with a bounded wait and legacy fallback. A normal switch requires aligned, progressing source positions before scheduling a short fade; the old lane remains available through a verified grace interval. Reception can be held independently of playback, and source replacement reconciles the output graph before reusing slots. Explicit pause and borrowed-clip intent remain separate from connection and receiving state. These are source-tested mechanisms, not evidence of a real network or decoded output handover.

The coordinator supplies a separate immutable versioned live-audio selection snapshot. This leaves the existing optional-object delivery policy schema intact. Unknown audio policy versions disable the optional path. Each receiver uses its own verified remote transfer history, buffer and sustained headroom; the room does not inherit the weakest receiver’s profile. Source encoder and cache limits remain fixed in code.

A bounded ledger measures received audio-control application payload, including duplicate heads. After enough verified timing-checked and MSE-appended media, its actual byte rate and fresh control estimate can replace the legacy reserve. The requested bitrate supplies only a conservative floor; an independently higher measured payload rate always raises the reserve. A 1.5-times allowance covers unmeasured transport costs and is not a wire measurement. Missing, stale or overflow evidence retains the legacy reserve. Preparation and grace hold optional-media admission. Actual bandwidth-change playback, rendered continuity, aggregate source loading, listening and release qualification remain open.


## App integration prepared for qualification

The app now selects the modern audio path when the validated startup policy and local graph preparation permit it. The owner creates two fresh empty elements before assigning media, remembers initial interest until the room is bound, and gates any replacement graph on verified cleanup of the previous one. Unsupported preparation retains the legacy path. The graph’s master mute and active element supply controls and playback evidence; suspended or unknown output is not reported as playing. The programme keeps the parent recording identity during quality changes. A later trusted sound gesture may still be necessary under browser autoplay rules and requires actual browser checks.

Source retirement starts primary termination independently of optional encoder draining and signing. An existing low epoch may finish its last objects after primary termination, while new epochs and post-terminal low media are refused. Optional work retains its own lease until actual cleanup. A separate switching flag holds every shared optional admission during preparation or grace even when bitrate or control evidence is missing.

The app integration passed 176 focused checks and independent source review after retained failing test runs and corrections. Fast verified remote completions now establish a conservative lower-bound rate using a minimum observation interval instead of remaining unknown forever. These checks do not establish real peer playback, a physical line rate, rendered continuity, listening quality or a deployed release.

## First integrated render check and recovery corrections

The complete prepared app passed 2,296 checks before a finite retained-source controller experiment. That experiment failed: only the first fragment became playable, neither quality change occurred, and the bounded worklet stopped before its finish handshake. Independent inspection verified operating-system process and temporary-directory cleanup; this does not qualify the failed audio experiment. The original output and failure are retained.

Follow-up source review found an authorization bug reproducible without a browser: equivalent legacy and modern signed descriptors insert fields in a different order. Exact JSON-text equality rejected these aliases despite identical fields and values. The regression failed before correction. Fetch authorization now compares exact own data fields without depending on insertion order, rejects changed or additional fields, and does not evaluate accessors. Signature, recording, epoch, expiry and shared fetch-lease checks remain required.

The controller also forwards periodic recovery ticks to its active and staged receiver lanes, with a recursion guard and session, control and slot checks after callbacks. Alias adoption establishes the proposed verified view before synchronous media fetches, restoring the previous view if adoption is refused. These source corrections do not establish the cause of every native symptom. A separately reviewed follow-up must retain head and fetch diagnostics, mirror the app's periodic tick, preserve the original output criteria, and qualify actual rendered transitions before release.

## Keep inactive quality metadata available

Pre-run source review identified a circular dependency in the prepared app: after a switch the receiver subscribed only to the active profile, while its policy required a currently available inactive head before requesting that profile. The inactive head could expire before the thirty-second upgrade hold, preventing both later upgrades and downgrades. The app adapter now requests both bounded compact head streams continuously; the active/preparing lanes alone request programme bytes. Their combined received control cost remains part of the measured reserve. Neither a four-kilobyte estimate nor the planned constrained delivery rate is assumed to fit without actual evidence.

When modern main metadata is unavailable but modern low metadata works, a receiver requesting both also receives the healthy legacy main head. The authenticated outgoing chat gate permits that exact fallback. The controller can prepare a fresh legacy main view if modern main metadata is missing or expired; it still requires source alignment and a useful old reserve, and retains current sound when preparation cannot succeed. A separate wall clock checks signed-head expiry, while transition deadlines remain monotonic.

The new regressions failed before correction and then passed with the existing focused tests. The first planned mixed-viewer protocol was reviewed but never executed; it was superseded before launch. Current whole-source, native controller and actual mixed-peer qualification are required after these changes. Earlier passing experiments remain bound to their original source identities.

An additional expiry regression covers the initial fallback wait and deferred source replacement: only fresh candidates may be installed. An expired modern head cannot mask a usable legacy head. If every candidate expires, the initial timer ends and later fresh metadata can start the receiver. The two new initial-wait regressions failed before correction and passed afterward with 44 focused checks; this does not replace actual browser qualification.

## Mixed-peer observations and browser policy correction

The first two local mixed-viewer attempts stopped before capture. A subsequent attempt using ordinary browser HTTP and native signalling joined the host and two receivers and delivered verified mono AAC objects to both: the retained receiver snapshots showed advancing playheads and roughly 6.4 KB/s of appended media. That run still failed qualification because its passive output observer assumed a 48 kHz device context and rejected the device's different rate; it did not prove rendered output or any quality transition. Earlier failures remain recorded with unproven causes.

The same attempt recorded a blocked blob worker. Pinned Mediabunny capture paths create workers from owned blob source, including the timer used for fixed frame-rate video capture. The local server, AWS app handler and generated Pages policy now permit `blob:` only in `worker-src`. Script sources and connection origins retain their existing boundaries. The console event alone does not identify which of the library's worker paths was blocked. Three actual policy-surface regressions failed before this correction and pass afterward.

The retained steady buffer varied between about 3.39 and 3.91 seconds. An upgrade hold that reset below the 3.5-second entry reserve could repeatedly restart during that normal head cadence. Upgrade confirmation now enters at the upper reserve and can continue while above the protective lower reserve; missing capacity, stalls, pause, transitions or crossing that lower reserve still reset it. A wave-shaped buffer regression failed before correction. Read-only test diagnostics expose the last quality decision and optional low-frequency metadata costs; these controls do not appear in normal product flows.

Follow-up observation supports native 44.1 and 48 kHz render clocks without forcing the app's device rate. Continuity remains tied to actual worklet frame indices and a 30 ms signal window. Transition captures include fixed-grid source markers before and after the switch, with the same twenty-ms timing tolerance. This instrumentation change needs independent review and a new actual run; it does not turn the failed mixed-peer run into a pass.

## Diagnose delayed upgrades before changing thresholds

A later local app run reached both receivers' verified smaller audio and an automatically playing muted video card. One receiver upgraded to the main profile; the other continued confirming headroom until the finite trial ended. The sampled transfer capacity was sufficient for the configured upgrade threshold, but one-second snapshots cannot show which callback-level predicate restarted the hold. No constrained-rate phase ran, and the incomplete capture and monitor boundaries remain failed qualification. Startup sound continuity, listening and physical-device behavior remain unqualified.

An optional diagnostic ring is now enabled only for the test-mode policy instance. It records bounded policy start, reset and decision evidence at the actual calls, with copied snapshots and explicit overwritten-event and evaluation-gap counts. It contains no peer identifiers or media. Normal instances retain no diagnostic history. This adds observation without changing the selected profile, resource policy or upgrade thresholds. A fresh whole-source check and separately reviewed finite experiment must identify the reset cause before a further policy change is accepted.

The diagnostic follow-up stopped when the resource guard could not complete a paired process census. Its final pressure observation was unavailable, so it is not evidence of a high-pressure warning. Independent inspection verified the observed operating-system processes and temporary directories were gone; the guard failure and incomplete in-page cleanup remain recorded as failures.

Before that stop, complete bounded policy traces on both receivers recorded upgrade holds restarting with only the reserve predicate failing: useful buffer briefly reached roughly 2.93–2.99 seconds while measured effective capacity remained above the configured upgrade threshold. Refilled buffers immediately started new holds. This identifies a local timer-reset mechanism, without qualifying a remedy or a sustained bandwidth limit.

Upgrade confirmation now has separate entry, continuation and request checks. It enters at the configured upper reserve, can continue through a half-second allowance below the configured downgrade reserve (never below one second), and requests the main profile only after the full hold and a current upper reserve. A below-floor, stale-capacity, intent, stall or path change still clears confirmation. Invalid health and an evaluation gap longer than the transfer-history window also clear it. The controller's independent source alignment, old-reserve and bounded preparation checks are retained. The new regressions failed before correction; fresh source and actual mixed-peer qualification remain required.

## Bounded metadata priority checkpoint

Compact rendition heads now retain up to sixteen descriptors, with the same 4,096-byte UTF-8, three-MiB aggregate and thirty-second duration limits. Object count is not a promised duration. The optional compact protocol uses opaque ASCII room identifiers of one to 128 characters, matching the coordinator's generated namespace; the legacy head is unchanged. A real signed sixteen-fragment regression covers maximum sequence and aggregate byte budgets. Replacing every numeric token with a signed maximum-width safe integer gives a conservative 3,921-byte shape bound; that replaced shape is deliberately not a valid timing or signature fixture.

Authenticated receivers can distinguish interested profiles from priority profiles. The room coalesces newest priority metadata at at most one head per second and inactive metadata at at most one per three seconds, while preserving bounded first and new-terminal delivery. Old subscriptions without priority retain their earlier semantics. Reconnects retain rate timestamps, and an unchanged terminal cannot use reset churn to bypass the cadence. Owned timers, peer state and callbacks remain fenced and bounded. This does not fetch an inactive audio stream.

The first new regressions failed before implementation. A deterministic cadence check then exposed mismatched simulated and real monotonic clocks; the fixture and publisher now use the same injected clock and wait for actual signing settlement. A separate adversarial terminal-reset regression failed before its correction. All 68 scoped checks and type checking pass, and the independent source critic approved this checkpoint. Actual byte savings, target-only staging priority, retained-source coverage, audio continuity and deployment remain unqualified.
