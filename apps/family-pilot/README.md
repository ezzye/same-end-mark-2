# Private family live-casting pilot

Browser publishers capture a user-selected tab/screen with optional shared audio, encode one H.264 fragmented-MP4 timeline (with AAC when a sound track is selected), and seed complete immutable BitTorrent objects over persistent WebRTC data channels. Viewers verify source-signed metadata, piece hashes and the whole-object digest before appending or forwarding. There is no HTTP programme-media handler, web seed, CDN or native-client fallback.

This is a limited pilot profile, not the fully qualified Mark 2 baseline. See [the pilot profile decision](../../docs/decisions/007-family-pilot.md). Qualification claims are configuration-specific; failed tests are retained. A public URL or a successful ICE connection alone is not playback evidence.

## Use

The owner uses the separately supplied private hosting shortcut. It contains the host-creation capability and must stay private. Choose a browser **tab**, enable its audio sharing option if sound is wanted, start the cast, and copy the room invitation privately to family. Viewers open their invitation, join, and press **Enable sound and play** if needed. A capture without an audio track is a clearly labelled picture-only cast; a selected audio track that has ended still fails. Protected content is not bypassed.

Keep the publisher open and awake. Browser/device/network compatibility is tested separately. Viewers may opt out of forwarding with the upload checkbox; when opted out, this app refuses peer media requests even from a connected room member. Forwarding consumes the viewer's upload. Pause is preserved. Rejoin live explicitly returns to retained current video after an extended pause or a failed path. Stop ends the capture tracks immediately, then finalizes and declares the stream ended.

If startup does not complete, the page keeps refresh/browser/device instructions visible. Missing viewer prerequisites are explained before joining. A signed cast format that neither media-source implementation accepts leaves the room cleanly while keeping the invitation for retry. Managed and regular implementations are tried separately; these checks do not certify actual audio/video output. See the [device-guidance record](../../docs/device-guidance-2026-10-31.md) for the production-config regression, independent stale-operation checks and remaining device limits.

Room configuration, creation and socket-ticket requests have a 15-second deadline including response-body reading. Cancel pending action aborts startup/join and ends returned capture tracks. A browser's open sharing picker must be closed in the browser UI; a late result is stopped and cannot revive a cancelled cast.

If the shared tab, screen or sound ends during startup, a capture-lifetime guard cancels the pending work and restores the unjoined UI with a normal explanation. Identity creation has a bounded, cancellable wait; any eventual native result is ignored. Invitations appear only once the publisher is ready and are cleared on Leave. Ordinary Stop still delivers final buffered media. See the [capture-lifetime acceptance record](../../docs/capture-lifetime-2026-10-31.md).

Video capability checking, blank-frame H.264 preparation, live-source startup and initial muxed delivery are separately bounded phases, each limited to 15 seconds and cancellable. These are not a single 15-second end-to-end startup promise. Preparation owns and closes its native encoder, uses one small blank frame and requires baseline AVC `avc1.42001e` at 320×180; that additional pilot requirement is distinct from support for the actual capture format. It warms the browser H.264 path without changing the live encoder's hardware preference or uploading media.

Picture-only capture creates no audio encoder or synthetic audio clock. Initial track selection is frozen before startup waits; restarting the cast is required to include newly selected sound. Both source and viewer show a separate sound-profile notice, with the viewer using accepted source-signed initialization metadata rather than guessing audibility. Capture consent is owned separately from the selected encoding tracks; Stop, Cancel, Leave and page exit release the owned tracks. See the [soundless-capture record](../../docs/soundless-capture-2026-11-01.md) for precise ownership limits and generated-browser evidence.

Captured audio keeps its actual native rate and channel count. The encoder validates the first actual audio sample; track settings are not treated as authoritative. Forced stereo/48 kHz conversion activated the dependency's five-second batch resampler and caused live muxing stalls. The [pinned dependency cancellation fix](docs/mediabunny-cancellation.md) also prevents late encoder creation after Cancel and bounds the shared blank-audio priming measurement to ten seconds. The install/build stops for review if the pinned dependency or expected source changes.

The muxer's minimum fragment duration leaves a small frame-phase allowance below the requested keyframe interval. An exactly equal minimum could miss a boundary when a late keyframe was followed by an on-time keyframe, delaying the next object and starving playback. The keyframe target and playback-start reserve stay unchanged. Missing or substantially delayed keyframes can still cause gaps; see the [fragment timing record](../../docs/fragment-timing-2026-10-31.md) for the deterministic reproduction, negative controls and qualification limits.

Default pilot parameters: at most eight room participants, four-hour room validity, candidate 1280×720 at 30 fps and 1.8 Mbit/s video plus 96 kbit/s audio, approximately two-second complete fragments, source metadata for about 100 seconds, and a 64 MiB encoded-object cache per browser. They are bounds/configuration, not measured HD-quality, room-capacity or availability promises. There is one video quality with optional muxed audio, no independently prioritized audio-only adaptation or watch-together clock policy yet. Playback reports actual buffering and resumes when valid data returns; native controls and explicit pause remain authoritative, and source completion is distinct from finishing the viewer's remaining buffer.

## Build and local checks

Node.js 20.19 or newer, npm and an installed Google Chrome are required for the current browser harnesses:

```sh
npm ci
npm run build
npm run verify
npm run test:stress
npm run test:media
npm run test:startup
```

Viewers verify source signatures with a bundled, pinned portable Ed25519 verifier, so native WebCrypto Ed25519 is required only for hosting. All receivers use the same explicit strict verification policy; source binding, freshness and the app's replay checks remain separate. This removes one capability barrier without establishing support for an older OS or browser. See the [receiver verification record](../../docs/portable-receiver-2026-10-31.md) for the policy, dependency audit limits and device prerequisites. `npm test` includes published signature vectors and independent malformed/edge-case checks; the stability suite includes a receiver with native Ed25519 deliberately denied.

The core and peer checks create their own bounded local test surfaces. `test:media` runs a short continuous synthetic source. For `test:app` and `test:capture`, separately start `PILOT_TEST_MODE=1 PORT=4180 npm start` on loopback. The capture check selects only its named synthetic tab through Chromium testing flags. It never authorizes arbitrary personal screen capture. **Never expose test mode through a public reverse proxy.** Production defaults to test mode off and requires a private create key.

The host can explicitly select **Sound priority (preview)** before starting. Its private invitation negotiates `independent-audio-v2`; standard invitations stay on v1. This sends the same encoded AAC over an independently owned audio connection while picture uses a muted muxed stream. Both connections share the actual broadband uplink. The preview targets delayed picture delivery, not stalled capture or encoding, and requires regular audio MediaSource; ManagedMediaSource-only devices should use the standard cast. It adds no quality adaptation or room-wide playback clock. See the [independent-audio implementation record](../../docs/independent-audio-peer-2026-11-01.md) for timing, recovery, finalization and qualification limits.

The lower-level publisher has an explicit `experimentalAudio` option for a new, single-use `ExperimentalAudioRemux` handle. The default v1 cast supplies no C1 handle. This local experiment copies the same encoded AAC packets into a bounded audio-only MP4 output; objects stay outside the v1 peer/signing path. Completion is observable separately from primary Stop. See [the foundation record](../../docs/audio-remux-foundation-2026-11-01.md) for configuration, finite output limits, exact timing evidence and cleanup limitations. It establishes packaging, not independent live audio playback.

The stability suite includes `experimental-audio-faults.mjs`, `experimental-timeline-browser.mjs`, `experimental-audio-browser.mjs` and `experimental-audio-isolation-browser.mjs`. The latter normally runs every fault in a fresh browser process and requires normal exit for each. Explicit grouped diagnostics remain failed evidence, including a no-auxiliary control; they are not presented as clean repeated-session qualification. Process snapshots cover observed descendants, not every process over its lifetime, and inspection failure is a failed/unknown audit. Never infer native cleanup merely from settled experiment status.

```sh
npm run test:app
npm run test:capture
```

`checks/network-matrix.mjs` orchestrates disposable browser peers from private state supplied by `infra/network-nodes.py`; it does not create resources just by being imported. Read its options and use a separately budgeted, time-bounded run. `PILOT_PUBLIC_UI=1` exercises the production hosting/joining controls. By default the test browser supplies a synthetic media stream; this is test-only and is not injected into the public service. Never put host capabilities, viewer invitations, raw SDP, private addresses, temporary state or service identifiers in tracked evidence.

For a controlled cross-network capture-path check, `PILOT_REAL_CAPTURE=1` makes the local Chrome host capture a named synthetic browser tab through the real `getDisplayMedia` API; it does not select or record a personal screen. Remote viewers remain disposable synthetic test peers.

## Cloud control and operating limits

`infra/aws-control-template.json` creates an isolated Lambda HTTPS endpoint, API Gateway WebSocket endpoint and one DynamoDB state table. HTTPS serves the application and control metadata; WebSocket carries authentication, signed live metadata and bounded SDP/ICE. Browser programme objects travel only over peer data channels. A private S3 object is a deployment artifact, not a runtime media origin. Google STUN is configured only for address discovery; it receives connection metadata, not programme media. No TURN relay is currently configured in this pilot.

After deploying a clean merged revision, `npm run test:release` compares served application bytes with that local build and exercises actual controlled-tab capture and public hosting/joining with two local Chrome contexts. It reads `.local/pilot/deployment.json` and `.local/pilot/host-secret.txt` (or the `PILOT_DEPLOYMENT_FILE` / `PILOT_SECRET_FILE` paths), prints no capabilities, and saves a private report. It is a public-control/local-peer smoke test, not separate-network or physical-device acceptance.

The foreground sampled release smoke requires simultaneous advancing picture/time and instantaneous decoded tone in at least 10 of 12 two-second intervals, plus healthy captured source at that minimum count, continued objects and no viewer errors. Every interval is retained. It permits up to two intervals that do not meet the media criteria and therefore does not establish uninterrupted playback. The initial `2451e9e` release evidence included a buffer-empty picture/audio interruption followed by recovery; the first two instantaneous smoke attempts failed. See the comparison document for those historical limits.

`PILOT_RELEASE_PROFILE=av npm run test:release` runs that A/V profile (also the default). `PILOT_RELEASE_PROFILE=video-only npm run test:release` separately tests actual picture-only tab capture with host audio APIs denied, source and verified-viewer profile notices, native video progress, final drain and capture cleanup. It is not an A/V pass. Run both when releasing changes that affect both paths. Each profile verifies deployed assets, public control, absence of unexpected HTTP requests and a real startup timeout. Use distinct `PILOT_RELEASE_REPORT` paths to retain all attempts. Set `PILOT_RELEASE_BROWSER` to the explicitly selected absolute desktop Chrome executable and `PILOT_RELEASE_VERSION` to its exact version; all profiles require the owned-browser cleanup audit. `PILOT_RELEASE_PROFILE=independent-audio-v2 npm run test:release` additionally selects and verifies the preview and requires both native picture and sound endings. This remains a public-control/local-peer check, not separate-network or physical-device evidence.

The local stability gate requires an explicitly selected operator test browser and a frozen app-relative SHA-256 manifest. Run `node scripts/create-stability-manifest.mjs` from this directory to create a private manifest and print its path and digest. Set `C2_BROWSER` to its absolute executable path, `C2_VERSION` to the exact reported version, `C2_MANIFEST` to the absolute path of the flat JSON file mapping app-relative filenames to SHA-256 hashes, and `C2_DIGEST` to that file's SHA-256. Then run:

```sh
npm run test:stability -- --browser "$C2_BROWSER" --version "$C2_VERSION" --label "Chrome for Testing" --manifest "$C2_MANIFEST" --digest "$C2_DIGEST"
```

The gate includes 31 explicit C3 unit files ahead of the 34 existing entries. Run `npm run test:independent:unit` for those unit files alone; missing files fail before execution. C3 peer, actual-capture and rolling-resource browser proofs remain separate gates. The original browser checks use their usual installed browser; the explicitly selected browser is used only for the experimental C2 local proof. The C2 wrapper checks the frozen inputs before and after every case, requires all three cases and a normal owned-process audit, and retains the private reports. Chrome for Testing is an operator test tool, not an end-user requirement. The isolated audio renderer and generated test bridge are off in the normal app, do not use peer transfer, and do not establish physical-device or full-event acceptance.

The stability gate runs the stricter local playback regression suite sequentially, including held native operations, cleanup and retry, native audio formats, real generated-tab capture, three 30-second healthy windows with no waiting, injected metadata/object delays, pause during starvation and final source drain. It never creates paid resources or captures a personal screen. Every run writes a new private evidence directory under `.local/improvements`; previous failed attempts are retained. Run `npm run verify` as well for control, integrity and forwarding regressions. The [dated stability record](../../docs/playback-stability-2026-10-31.md) distinguishes these local checks from release and cross-network acceptance.

Each suite check has a six-minute supervisor limit. If that limit kills a hung check, it does not prove descendant browser cleanup; audit the failed check's owned processes before another run. Passing and ordinary failure paths use the harnesses' explicit browser/server cleanup. Keep test mode on loopback and never expose it through a public proxy.

The public control path uses a private host-creation key, scoped room capabilities and single-use short-lived socket tickets in a WebSocket subprotocol. Room state uses compare-and-swap transactions, expiration checks and participant limits. Signaling parsers restrict normal protocol data but cannot cryptographically eliminate covert data within valid-looking fields. In-memory local control is an operator/test alternative with the same media boundary, not shared production state.

Build an artifact without changing AWS using `bash infra/aws-control-deploy.sh --prepare`. Deployment requires an explicitly selected private artifact bucket, region, isolated stack and mode-0600 secret file. Public deployment is metered. HTTP reserved concurrency and WebSocket throttles reduce exposure; they are not a hard spending cap or a production DDoS service. Keep host-key files private and rotate the CloudFormation NoEcho parameter if it leaks. Do not change Mark 1 resources or routers as part of this pilot.

## Evidence limits

Chrome synthetic source/decoder tests, a real controlled-tab `getDisplayMedia` check, and direct cross-IP Mac/Linux runs have passed in their documented scopes. Separate physical iPhone and Windows device-grid runs initially failed before verified media; a serving-slot race was later reproduced and fixed. Later retests must be recorded as new evidence rather than rewriting those failures. ManagedMediaSource constructor selection tests are not proof of iPhone playback. Full T033 (three video renditions plus separate audio, long churn, forced TURN and deadlines) and a full-event physical family trial remain separate gates.
