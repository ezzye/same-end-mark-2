# ADR-032: One automatic feed driven by peer delivery

Status: candidate application integration and scoped native acceptance passed; release qualification recorded separately.

The owner requires the default experience to adapt automatically to available bandwidth. There is one card feed containing video, audio, pictures, transcripts, grounded commentary, supplied scores/editorial and chat. Choosing a quality mode or finding a separate model-preparation control must not be necessary. The person still chooses the shared tab, grants browser permissions and controls sound, reading and pause.

## Delivery signal

Measure successful, unique, hash-verified remote application payload over monotonic transfer time. Cached bytes do not demonstrate network delivery; failed or aborted work cannot promote a successful rate estimate. Observe connection epochs and explicit engine generations so stale callbacks cannot train a new session. This is usable application goodput, including peer, storage and processing delays, not ISP line capacity.

The standard's available outgoing bitrate is defined for RTP congestion control; it is not a reliable capacity contract for this data-channel-only media path. Data-channel counters report payload and bufferedAmount reports queued data. See the [WebRTC statistics definitions](https://www.w3.org/TR/webrtc-stats/#dom-rtcicecandidatepairstats-availableoutgoingbitrate) and [queued application data definition](https://www.w3.org/TR/webrtc/#dom-rtcdatachannel-bufferedamount).

## Admission and recovery

The pure policy separates a refillable adaptive allowance from a conservative 30 MiB whole-object automatic-admission ceiling per policy/room over five minutes. This is not a cap on actual wire traffic, transport headers or retransmissions. Full declared object size is charged before fetching and retained after failure, timeout or cancellation. Only unstarted reservations can be cancelled; a cache-only refund requires affirmative proof of complete local delivery. Reservation IDs remain unique across room resets. Measurement-generation resets preserve admission history and probe cooldowns.

Useful small audio/picture transfers bootstrap unknown connections. Bounded useful-media probes permit recovery without manual intervention; integration must enforce their timeouts and settle every begun reservation in finally paths. Video and audio may take up to three minutes to arrive because clips can be from earlier in the timeline; byte allowances still determine sustainable frequency. Images have a one-minute delivery target. Hard object, queue, memory and publisher bounds remain separate. Local media can play without network admission and cannot inflate the estimate.

An unknown path can probe a video of up to 3 MiB for twenty seconds, no more than once per two minutes. Audio has its own up-to-3-MiB, three-minute probe and one-minute cooldown; a 256-KiB image probe has a ten-second deadline and separate thirty-second cooldown. Audio needs the larger bootstrap path because a valid one-minute audio asset can exceed 256 KiB even when a slow connection can deliver it. These are application admission choices, not guarantees that a particular clip can arrive. Started failures remain charged.

The observer is optional and does no per-fetch work when disabled. Its enabled concurrent observation set is bounded at 128. The policy has separate bounded active/history/reservation sets. Integration uses the default card-peer engine only: V2's independent lanes do not yet supply globally unique observation identities and must not share this observer sink.

## Default user flow

The application must select actual available video/audio/still assets, recover toward video when delivery improves, and preserve explicit pause, sound-off, manual clip choices and reading through asynchronous completion and reconnection. Lower bandwidth must not create overlapping audible video and audio or silently turn off a preference that would prevent recovery. No selected tab means no capture or transcription. No shared sound, an unsupported decoder/model, a failed model download or an unavailable provider must leave the remaining feed usable.

Local English transcription and text-based DeepSeek commentary/captions should prepare after the disclosed selected-tab sharing action, with clear opt-outs and no hidden prepare step. Programme audio/images and private room chat must not be sent to DeepSeek. Browser autoplay restrictions remain real: blocked sound must have a direct accessible user action, including when only an audio card is available.

The candidate enables transcription, commentary, sampled clip descriptions, sound assets and pictures by default. Host controller attachment applies those preferences; reconnecting and leaving preserve chosen opt-outs. Only a selected live tab-audio source starts model preparation, which is single-flight and retries failed preparation after fifteen and sixty seconds before reporting a terminal third failure. Cancellation cannot revive an old source. A late model result may enqueue a clip caption only if that clip was recorded under the same selected source. Clip captions retain sampled-speech provenance; they do not claim visual understanding.

One video owner and one audio owner serialize playback. Automatic audio is considered only while an automatic video is waiting and no manual choice, user pause or owned video is active. It first tries sound from the waiting clip, then an available earlier moment. Sound completion releases the video hold, letting the policy retry richer media. Temporary media failures retry with bounded backoff even when the same peer remains connected. Normal automatic images have a sixty-second retrieval limit, while probes and manual loads retain ten seconds. Pausing sound also preserves the shared viewer pause across audio expiry/removal; a native/explicit playback action restores automatic viewing only when its preference remains enabled. Explicit manual choices still work independently of automatic admission. The common sound control starts both players muted and remains available during audio-only playback.

## Acceptance still required

Unit evidence is not end-to-end acceptance. Verify real peer payload against warm/mixed cache, corrupt/failing/aborted work, path and engine changes, and low/high/recovered delivery. Use bounded shaping of actual peer media rather than assuming HTTP browser throttling affects WebRTC. Inspect decoded visible frames, actual audio waveform with playback intent, readable cards, asynchronous ownership and source cleanup. Source publication limits can also cause gaps and must not be mislabelled as bandwidth measurements. Phone visibility, longer resource growth, physical devices/networks/speakers and owner enjoyment remain open until separately verified. The prepared moment-focused still feature remains separate and unreleased.
