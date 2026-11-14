# Individual peer-link recovery, 14 November 2026

This increment adds scoped local evidence for SF-03 and SF-04: two current members recover their failed social-feed connection while another member's healthy connection, chat and draft remain usable. It does not close any full [resilient social-feed acceptance group](resilient-social-feed.md). This ledger records a local candidate; it establishes no deployment or production readback.

## Change and safety boundary

The social-feed object engine opts into an application-side repair controller. The initial offer and answer exchange an optional session-level SDP capability marker. Both endpoints must reciprocate it and open the control, object and chat channels before the edge qualifies for repair. Existing clients can ignore the optional attribute. An unmarked initial exchange retains legacy signalling and renegotiation without enabling repair. The coordinator and its signal schema are unchanged.

After terminal closure, only the lexically lower peer ID initiates replacement. Its offer targets the previous healthy edge's nonce with a strictly increasing generation and a fresh attempt nonce. The answer must echo that attempt. The responder accepts a replacement only after its previous edge is terminal. A healthy edge rejects replacement and replayed descriptions. A temporarily disconnected connection is not itself a terminal trigger.

Replacement negotiations gather ICE into SDP, waiting at most four seconds per description. Standalone repair candidates are discarded; initial connections retain ordinary trickle ICE. Exact link tokens fence delayed callbacks. Current membership, active session, unexpired room and current open signalling socket are rechecked before repair traffic. Explicit peer departure and engine teardown discard the state and timers.

Retries are bounded to four attempts per outage and twelve per membership, with capped exponential jitter and a twelve-second expiry for an unready attempt. Expiry retires the exact unready link even at the final cap. Generations and the membership cap survive successful repairs. Initial SDP that would exceed the coordinator's 24,576-character limit after marking falls back to an unmarked legacy exchange. Oversized repair SDP is withheld and expires within the same bounds.

## Frozen local browser comparison

The private evidence set is `r139-release`, using the run names below and their paired `.resources.json` receipts. Raw records remain outside the repository. Each run used three independent contexts in one native Chrome 156.0.8078.73 process on one Mac, a local coordinator and guarded context HTTP/WebSocket routes. The harness uniquely matched the publisher–receiver edge and the separate owner–receiver edge, then closed the publisher's exact control channel. The other endpoint observed the ordinary channel closure. It did not forge terminal state, answers or media.

| Run | Start, UTC | Result | Exact-edge recovery | Total run |
| --- | --- | --- | --- | --- |
| `baseline-final.json` | 11:48:30.821 | Preserved failure | No replacement within the declared 25 seconds | 30.572 s |
| `candidate-final-run-1.json` | 11:50:04.474 | All 11 scoped checks passed | 829 ms | 50.623 s |
| `candidate-final-old-host.json` | 11:51:10.413 | All 11 scoped checks passed | 1,197 ms | 51.160 s |
| `candidate-release-run-1.json` | 11:53:21.034 | All 11 scoped checks passed on the exact release candidate bundle | 1,136 ms | 50.909 s |

The corrected final baseline bundle SHA-256 is `727199aeb02c77cb92879d4706b7db6cf4cdfd4ff83717b92ae666f851cd2d91`. The two `candidate-final` runs used `6aee139587e6ebb622bd6f07d1117cb4d91060b6b020d0a9fcfeb81d966221e5`. The mixed-version run served the baseline application to the healthy room owner while the additional publisher and receiver used the candidate. It establishes that this healthy older owner can coexist with the repaired candidate pair; it does not establish automatic repair of an edge to an older endpoint.

The final receipts identify candidate source digests as follows:

| File | SHA-256 |
| --- | --- |
| `apps/family-pilot/src/app.ts` | `d9c48a5b821f8e6c5b410a7c4e5d7b755e94643dc03a86b02a606847473d363c` |
| `apps/family-pilot/src/peer-engine.ts` | `c460f0d79cfd63e971c12f015e8c49f63fe910a6e62515d09ada683c7dab9938` |
| `apps/family-pilot/src/peer-link-repair.ts` | `5bae35ecc25587ecf7b4b88aa5c53fe3b88199bfb013ab9692a137b31e2480be` |

The working source matched those digests when this ledger was written. A later working-directory build produced bundle `30e9650e12c7eea2700f83d50a2774885c9b600ea57e217477b56954106e7176`. The separate `candidate-release-run-1.json` receipt tested that exact bundle, with the same source digests, and passed. The `candidate-final` receipts apply to the separately identified `6aee1395…` bundle; matching source alone would not establish identical output bytes. Neither local bundle check establishes deployment.

## What passed after repair

In all three candidate runs the owner–receiver edge retained its original connection and ICE identities. Owner chat arrived during repair and after it. The receiver's draft survived, and the number of signalling sockets stayed at three: there was no whole-room rejoin.

The owner approved the additional publisher through the ordinary commitment path. That publisher then captured a generated tab and produced one signed post. The receiver automatically obtained a complete disk copy without Get video or Play, validated the parent binding and matching source descriptors, and deliberately played the verified clip. Wire observations were restricted to the replacement publisher connection.

| Measurement | Candidate | Candidate with older owner | Exact release candidate |
| --- | --- | --- | --- |
| Matching media piece observations on replacement connection | 28 | 28 | 28 |
| Matching media piece bytes | 397,147 | 399,205 | 398,730 |
| Complete played MP4, equal at source and receiver | 398,289 bytes | 400,347 bytes | 399,872 bytes |
| Receiver decoded video frames at observation | 9 | 9 | 7 |
| Receiver playback time at observation | 0.217441 s | 0.207391 s | 0.205821 s |
| Trusted deliberate Play observed | Yes | Yes | Yes |

The piece-byte totals and complete MP4 lengths measure different objects and must not be treated as interchangeable. These checks establish matching transferred media and video-frame advancement, not physical audibility or a separately assessed audio decode result.

The final baseline and all three candidate runs recorded unchanged execution inputs, passing native browser cleanup and passing resource receipts. Cleanup confirmed observed process exit and profile removal, with no remaining owned process in the receipt. Context HTTP and WebSocket guards passed in the candidate runs. No candidate recorded a harness error, although each retained two console entries categorised only as `other`; these receipts do not establish a clean console. The guards are not an audit of browser-process or DNS traffic.

## Retained failures and remaining qualification

The earlier `baseline-run-1`, `baseline-run-5` and `baseline-run-6` receipts also reached the declared 25-second failure. `baseline-run-2` through `baseline-run-4` stopped while identifying the intended connected pair or pairs and are harness failures, not further proof of failed recovery. `candidate-run-1.json` passed an earlier candidate with different engine/controller and harness inputs; its bundle `67e48310…` is not the final candidate result above. These records remain private alongside the final comparison.

Focused controller coverage includes legacy endpoints in both lexical positions and later legacy renegotiation; marked replay and stale candidates; a healthy responder refusing replacement; lost-answer retry and exact-token expiry; outage and membership caps; teardown; authorization changes; malformed markers; and initial/repair SDP size limits. The local TypeScript check and fourteen focused tests passed during implementation. Broader regression and release evidence must be recorded separately for the final source and bundle.

The browser trials qualify a controlled ordinary channel close with both repaired endpoints on the candidate, in one three-member loopback room. They do not qualify packet loss, a persistently one-sided network failure, suspended mobile tabs, WAN/TURN recovery, repeated browser flapping, all retry-cap paths in a real browser, simultaneous multi-edge failure, tracker loss, old-to-new edge repair, or larger rooms. A refused repair may wait for the responder's old edge to become terminal; the controller does not evict its healthy connection to satisfy the trial deadline. Media remains peer-to-peer, including optional encrypted TURN traversal in the product design; these runs do not qualify a TURN route. Physical devices, separate networks, public admission, editorial quality, human hearing and owner acceptance remain open for this increment.

## Physical Pixel and public release

[PR #207](https://github.com/ezzye/same-end-mark-2/pull/207) merged the reviewed source as `ed3233c`. Its exact browser bundle, `30e9650e12c7eea2700f83d50a2774885c9b600ea57e217477b56954106e7176`, passed a further trial on a physical Pixel using mobile data and two independent Mac contexts on Wi-Fi. The first phone attempt stopped at setup when USB disconnected. It opened no browser or test tab. After the phone reconnected, its regular Chrome opened one new test tab. The Mac used a generated picture and sound.

The trial closed the established publisher–Pixel control channel. The same two endpoints reconnected in 1.625 seconds. The other member's connection and the room's signalling sockets stayed open, chat arrived before and after repair, and the Pixel retained its message draft. The publisher then captured and published a new post. Across the replacement connection, the test matched 29 sender media pieces totalling 399,490 bytes. The Pixel presented seven frames and advanced to 0.221 seconds after a deliberate Play. Its 400,632-byte playable file matched the source byte for byte. These timings describe link replacement and a playback observation; they do not measure total viewer wait or sustained playback.

USB carried browser controls and local coordinator signalling. Matching DTLS certificates identified the repaired peer connection on both devices. The selected candidates matched the Mac Wi-Fi and Pixel cellular interfaces, and their byte counters increased. Wi-Fi was disabled on the Pixel before and after. The trial closed its phone tab, retained the existing tabs, restored the prior ADB forwarding rules, and checked that the owned Mac browser exited. It used the exact public client bytes with local coordination. Automated frames do not establish human hearing, NOW capture, general mobile-network reliability or end-to-end public admission. Private reports are recorded as `pixel-repair-1.json` and `pixel-repair-2.json`.

The local release build and type checks passed. The standard suite passed 1,301 tests and the complete component run passed 3,776 tests across 415 files. The suites overlap. Document validation and the inventory of 4,835 files passed. The source repository's hosted composer check was never started because of GitHub's account billing or spending limit. [The separate Pages deployment](https://github.com/ezzye/same-end/actions/runs/43592788960) succeeded on hosting commit `10f02a1`. Readback verified the exact bytes and MIME of all 27 manifest assets plus the manifest at www.sameend.com. Cold desktop and mobile-width browser checks verified the public entry and ordinary refusal handling. The coordinator required no deployment for this change.

### Public Share and direct invitation attempt

At 12:10 UTC on 14 November, a fresh production homepage on the Mac opened the ordinary Share flow for generated tab content. The coordinator returned HTTP 429 on room creation. The corresponding admission event reported the daily address limit, with a retry time of 00:00 UTC on 15 November. No room was created, no invitation became available and no signalling socket opened. The separate public Pixel join, transfer and playback journey therefore remains unverified. This observation applies to this attempt only; it does not diagnose an earlier user's sharing failure. The prior physical trial used the release build with local coordination.

The test closed its owned browser and Pixel tab, preserved existing phone tabs and restored the original USB forwarding rules. It did not observe the capture tracks individually before teardown. Production settings and the admission limit were left in place.
