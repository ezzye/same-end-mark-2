# Card-stream visibility and long-session checks

The main sharing flow records screen and selected-tab sound locally and publishes short video cards over peer connections. Video, smaller audio, still images, transcripts, commentary and chat stay in one feed. Programme media does not travel through the coordinator or an HTTP media service.

## Reproduced visibility defect

A three-minute native browser diagnostic exercised a host, a desktop viewer with temporary browser copies enabled, and a phone-sized viewer. On the desktop, focus remained on a settings checkbox before the first clip. The trusted Enable sound interaction caused native scrolling with the first video partly outside the viewport. Later videos decoded frames and sound while their cards were below the visible page. The phone-sized context remained visible at corresponding samples. Decoding or receiving bytes alone was insufficient evidence.

The sound control now explicitly reveals the playing video through the existing player-owned scroll path when enabling sound and playback has not been deliberately paused. Muting or enabling sound on an explicitly paused clip does not change the reading position. Deliberate wheel, touch and navigation input still disables following. The native play call remains synchronous inside the sound button handler.

## Current short-trial evidence

The final runtime passed 969 component checks, 74 coordinator/provider-contract checks and the separate real signed 32,000-entry boundary test. A generated-media browser cadence check passed eight cases including three automatic video clips, decoded sound, replay, preserved paused intent, image/chat/supplied-score/editorial cards and cleanup. A separate 180-second transcription-off diagnostic repeated the failing desktop setup: both viewers recorded visible advancing-video counts of 9, 18 and 27 at successive samples, no below-80%-intersection progress, increasing decoded-audio activity and three distinct signed clip IDs. Frozen inputs and owned-browser cleanup passed. These are controlled one-Mac results, not physical speakers or separate family networks.

Resource qualification did not pass. The video-only diagnostic peaked at 3,040,182,272 bytes summed observed RSS, above the 1.5 GiB soft budget and below the 3 GiB sampled stop. An earlier combined transcription diagnostic stopped after 13.456 seconds at 3,375,529,984 bytes; cleanup passed. The failure is retained and no 90-minute qualification was started. A short video trial is a separate release decision; it does not resolve combined long-session memory use or the owner's earlier no-video experience on actual devices.

## Transcript continuity repairs

The recognizer can return up to 64 segments synchronously. Directly starting one signing operation per segment exceeded the room's eight-operation guard; the app then stopped recognition. Separately, a 2,001st unique transcript ID was rejected despite only 200 text cards remaining visible.

One publisher instance now owns a bounded, paced signing queue across source restarts. It groups a synchronous recognition result within the existing 500-character and ten-second limits, preserves order, and attempts at most one publication per 500 ms. One actual in-flight operation remains owned until settlement even if its source is cancelled. Queue age, character and item limits produce visible omissions rather than stopping recognition. A stalled signer reports its state without releasing its lock. Local publication is not an acknowledgement from another participant.

The transcript room keeps at most 32,000 replay IDs and 200 visible text entries. A four-hour room at two new entries per second needs at most 28,801 IDs; the remaining margin is bounded, not permission for an unbounded producer. A signed boundary test actually creates and verifies 32,000 entries, rejects the next one, rejects evicted-ID replays and preserves the bound across detach/attach. It is not a four-hour browser test.

Outgoing transcript frames, including corrections, have a separate 30-accepted-frame rolling ten-second cap per peer, below the receiver's 40-frame cap. Chat and scores may pass a transcript waiting for this quota while order within each category remains intact. Queues still expire after ten seconds and can lose updates under sustained congestion; accepted by the local engine does not prove delivery after network jitter or connection loss.

Stopping or replacing a transcript source invalidates pending signing and removes queued new automatic entries. Within the same room, queued corrections to already published text are preserved. Leaving the room clears the entire queue. Speech-recognition state messages do not erase publication warnings. Commentary's 2,000-entry evidence history rolls forward while retaining current transcript cards and evidence on visible commentary. Missing old evidence is labelled unknown.

## Commands and evidence boundaries

From `apps/family-pilot`:

- `npm run check` and `npm run build`
- `npm test` for coordinator and provider-contract checks
- `npm run test:independent:unit` for the explicit component suite
- `npm run test:transcript:durability` for the real signed 32,000-ID boundary

`checks/full-match-soak-browser.mjs` requires an owned Chrome for Testing executable, version and a fresh absolute report filename in `PILOT_BROWSER`, `PILOT_VERSION` and `PILOT_REPORT`. It defaults to 5,400 real seconds. Set `PILOT_SOAK_SECONDS=180` only for diagnosis. A short diagnostic can exit successfully while `passed` and `resourceQualified` remain false; inspect the receipt. For video isolation only, set `PILOT_SOAK_TRANSCRIPTION=0` with a duration below 5,400 seconds. This keeps the same desktop focus and sound interaction but skips speech/model/AI preparation; it cannot qualify speech or match-length behaviour. `videoDiagnosticPassed` is a separate narrow result requiring visible advancing video, decoded audio, signed clips, source cleanup and unchanged inputs. It does not waive the RSS stop or turn a failed soft budget into a pass. Visible samples require at least 80% of the smaller video or viewport area to intersect the viewport; below-threshold samples remain recorded separately. Use one owned browser at a time and wait for terminal cleanup before launching another.

The harness records sampled same-clip advancing frames with viewport geometry, decoded audio activity, bounded interaction traces, peer transcript arrivals and rendered rows, capture ownership, source-stop cleanup, frozen-input hashes, and an identity-checked browser-process RSS census. Speech is an explicitly replayed fictional corpus; the local text provider is deterministic. This does not measure a real match's editorial quality, a physical speaker, separate home networks, or older-device compatibility.

Predeclared engineering thresholds are 256 MiB host main-page JavaScript heap, 1.5 GiB summed observed browser-process RSS, and a sampled 3 GiB RSS stop. The initial three-minute baseline exceeded the 1.5 GiB soft budget; it did not reach the 3 GiB stop. Summed process RSS may count shared pages more than once, excludes Node and the coordinator, and can miss unobserved descendants. The baseline already exceeded the soft budget before the speech model was prepared. Neither this sum nor the worker's linear-memory size establishes unique physical RAM or an out-of-memory crash. Do not silently raise thresholds or call this match-length qualification.

`checks/muxer-retention-benchmark.mjs` is a separate accelerated Node diagnostic using a generated AVC/AAC fixture and the pinned muxer. It measures retained sample indexing metadata with payload output discarded. Finalized packet payloads were released in the measured runs, while indexing grew with duration. Reused fixture packets, forced garbage collection and Node heap/RSS are not browser acceptance evidence. A 90-minute real-time run, family-device/network testing, real-match quality and owner acceptance remain distinct requirements.
