# Resumable clips: local acceptance contract

Status: local continuation under development. GP-QUEUE remains open: partial transfer resumption alone does not establish a paced useful queue, cadence or end-to-end live-audio priority.

A qualifying implementation must demonstrate all of the following:

- A signed, unexpired card and full descriptors bind staged data to the room and source. An ordinary live-head epoch change does not revoke an otherwise authorised prior highlight. A leave, room or source reset, expiry, explicit deletion, cancellation or integrity failure removes the relevant staging and fences late callbacks.
- An audio-safety hold and ordinary same-room path/engine recovery retain previously authenticated pieces only when independently clean. A generic abort, unrelated close or concurrent integrity failure cannot be treated as a clean hold. A replacement operation cannot race the prior operation's outcome or its still-pending piece digests; an unsettled old owner cannot create an unbounded succession of arenas.
- Fresh authenticated metadata validates every reused piece. New pieces are validated before retention; whole-object integrity and complete clip validation precede playback, local-complete status and serving. Actual wire request indices and byte counts show that verified pieces are skipped and remaining pieces, including a short final piece, are retrieved.
- A previously progressing automatic clip remains the current choice across a live-audio hold and ordinary reconnect, with at most the newest later card deferred. Expired staging or an unavailable prior peer allows an available newer card to proceed. This bounded choice is not evidence of a fully paced queue.
- Reverified retained bytes advance verified progress without being counted as newly delivered remote bytes or capacity evidence. Automatic reservations remain charged and user-selected Play, Get, Stop, Skip and pause remain authoritative.
- Staged and committed room payloads together stay within the 32 MiB retained-payload limit. At reservation, oldest unprotected completed copies may be evicted, only after a peer is available; failed or disk-backed retrieval can therefore still have evicted a copy. Expiry and the five-minute wall/monotonic staging limit cannot be extended by retries or clock rollback. Engine cache and bounded assembly/hash/copy work have separate limits; actual browser and native peak memory require measurement.

The current continuation requires a connected supplier to authenticate metadata on resumption, even when all bytes are staged. If the last supplier disappears before final verification or room commit, those bytes cannot yet complete locally; local completion after canonical full re-verification remains follow-up work.

The source-level checks exercise these boundaries with controlled peers, mocks and delayed cryptographic operations. A controlled component browser trial can test real request indices and transfer behaviour; unless it supplies and observes real live PCM it cannot establish audio-priority continuity or audible playback. Release qualification requires independent review, paced queue/cadence evidence, the applicable release gates, and separate-device/network and owner acceptance where required. No public deployment follows from this local contract.

## Running the operator check

`npm run test:clip-resume` runs the controlled component browser check. It requires an installed, pinned Chrome for Testing binary and the `PILOT_BROWSER`, `PILOT_VERSION` and absolute private `PILOT_REPORT` environment variables. It uses the owned-browser resource guard; do not run it alongside another browser check. For release qualification, use the reviewed runner to bind the clean source, complete input inventory, full-suite result, browser and cleanup evidence.

The generated-video fixture, injected hold, real peer requests and muted playback establish the stated component behaviour. They do not establish live-audio continuity, automatic application policy, physical-device compatibility or a full event.

## Automatic probe continuation

A cold automatic video probe may be interrupted to protect live sound before enough completed delivery is available to estimate spare capacity. Keeping its partial pieces alone does not make the next attempt admissible: the original two-minute probe cooldown still applies.

One continuation can follow an actual automatic audio-safety interruption, or a deliberate move to a different clip. It must keep the original begun charge, wait for the old operation and digest owner to drain, and charge the second attempt its full declared size, including the manifest. Both attempts together must fit the original 3 MiB probe allowance. The continuation belongs to one target and measurement generation and cannot create another continuation. A refund or failed settlement invalidates it. Required live sound must be healthy at admission and begin; the rolling hard limit and overshoot guard remain authoritative.

The continuation must begin within the original initial twenty-second window. Its initial deadline stays anchored to the original begin, and qualifying recent progress may extend it only to that original begin plus sixty seconds. Neither interruption nor focus changes reset the two-minute cooldown or those deadlines. Explicit choices, Stop, source/path resets and expiry retain their normal authority. Passive adoption of the identical queued card preserves its continuation; it does not create a new one or override a deliberate choice.

This admission permission does not make failed or unverified bytes reusable. The room still determines whether retained pieces are safe to resume; an invalidated partial copy fails closed. Fresh metadata, piece checks and complete object and clip validation remain required.

The controlled `probe-continuation` browser check uses the real policy, viewer, clip room and RTC peers, with injected audio health and an autoplay override. It checks the interruption, drain, actual delivery observations, both charges, skipped retained pieces, full output hashes and decoded picture changes. It observes deadline values; separate virtual-timer tests exercise expiration. The independent `late-viewer` application check requires automatic playback and decoded live sound with ordinary browser activation. These checks complement the original audio and resumption gates; they do not establish the cause of a prior public failure, physical listening or full-event acceptance.

Run them separately with `npm run test:probe-continuation` and `npm run test:late-viewer`, using the same pinned browser, version and private report variables described above. The complete source suite includes the policy, viewer, audio-interruption and corruption/drain regression tests.

The invitation fixture serializes its deliberate context disposal with resource sampling: it drains the pending observation, requires a guarded observation before closing, and requires another afterward. Before that final memory observation, a census-only check requires the same complete non-zombie identity set at two observations at least 250 ms apart; running/sleeping status changes remain recorded. Settling is limited to seven observations or 1.5 seconds, inside a two-second aggregate transition limit. The transition is explicitly unmonitored. Census errors, identity changes, timeout and every failed memory observation still stop the run, without retrying or filtering a failed memory sample. This avoids possible fixture overlaps, not later browser churn. Bounded identity, census-difference and native phase/PID diagnostics help explain a new failure without turning an unknown past interval into a pass.

## Internal automatic timeout retention

An internally triggered automatic probe, idle or total deadline may retain authenticated partial pieces for the same signed clip, provided the transport classifies its own cancellation without an independent failure. Explicit cancellation, expiry, changed identity and integrity failure still discard the lease. A timeout cannot renew the original five-minute lease or card expiry, refund a begun request, reset the probe cooldown, create a continuation or waive the full next admission charge. Staged pieces remain unavailable for serving until the complete clip is verified and committed.

A controlled baseline reproduced verified progress followed by a sixty-second timeout, loss of the lease and no automatic retry by 125 seconds, while using generated video, actual RTC data channels and injected healthy-audio state. It did not test audible sound or a physical network. Candidate behaviour and release qualification remain pending; preserving pieces is not sender pacing or proof of sustained repeated delivery.

The proposed repeatable component gate is `npm run test:timeout-resume`, using `PILOT_BROWSER`, `PILOT_VERSION` and an absolute private `PILOT_REPORT`. Before starting a browser it generates and validates a four-second H.264 source, retained as `<report>.source.mp4` with a SHA-256 receipt in `<report>.source.json`. The report records actual signed card and manifest data, observed request generations and indexes, declared charges, generated-source and complete-output hashes, three decoded frame samples, screenshot and cleanup separately. Its sound-health input is synthetic; the shaping controls application bytes rather than an actual network. Human listening, full-application audio, repeated clips, separate networks and release qualification remain independent requirements. The gate is proposed and requires independent code review and a clean qualifying run before being treated as evidence.


### Browser guidance fixture transitions

A previous qualification attempt stopped when newly created renderer processes
were absent from a paired resource reading. That attempt remains failed. The
guidance fixtures now group each fresh context, page setup and navigation, then
each context disposal, between strict paired readings. Both the 26 device cases
and the three startup cases use the same lifecycle contract. A loaded page is
checked around its required readings; the ordinary assertions remain separate.

The scheduling target is 1,500 ms, with actual consecutive native observation
gaps and each transition bounded at 2,000 ms. Deliberate transition windows total
at most 30,000 ms. The 150-reading, 3 GiB owned-memory, normal-pressure and
256 MiB swap-growth limits remain fixed. These are prospective fixture limits,
not continuous peak coverage: transient peaks and unobserved descendants remain
unknown. Failed readings, unfinished work and late results cannot qualify a run;
cleanup drains tracked work and the final report is sealed. Browser qualification
requires the complete case inventory, strict resource evidence and verified owned
process/profile cleanup at the exact source revision. Pure lifecycle tests alone
do not establish application, device, network or full-match acceptance.

## Explicit return-to-live test action

The shared-link check records an explicit return-to-live action separately from its injected paused and manual peer faults. Returning to live may retain a usable connection or replace an expired paused position. The action window starts before the trusted button click and ends only after fresh same-epoch verified audio, advancing native playback and newly sampled generated tone are observed. The exact observed connection mode is recorded; unknown modes, missing evidence or a window longer than 35 seconds fail. All phase boundaries are strictly ordered.

The loss classifier retains every audio closure, dropped queued frame and unconfirmed-native-byte upper bound. A loss event must belong to exactly one bounded interval; an event during an explicit action is a temporal association, not proof that the action caused the event or that any uncertain bytes were delivered. No event is silently excluded. Earlier runs rejected for events outside their declared windows remain failed; the revised scenario qualifies only a new reviewed run. This is controlled local generated-media evidence, not physical hearing or separate-network acceptance.
