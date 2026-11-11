# R31 ready-first browser qualification candidate

Status: authored for independent source review. No browser or native operator has run this candidate. It exercises one generated-tab source and one viewer in separate contexts of one owned browser. It verifies selection continuity and at least 1024 bytes on the same peer connection, slot and generation belonging to an object authenticated as part of the played clip; hidden unready video presentation with a visible selected poster and caption; viewport-visible specific still and text; later media arrivals; a verified MP4 AAC track; visible advancing unmuted normal-rate native video; a passive default-following phase after another card and chat arrive while the chosen clip remains in flight, automatic in-view playback with no selected-row scrolling, and manual pause across a further card. Physical hearing, remote networks, full matches and owner acceptance remain unverified.

The sound control is inspected before interaction: an already-enabled control is left alone; a disabled control receives one trusted click and must report enabled. The report records only primitive control state and setup phase. The failed first trial did not record its pre-click state, so its exact failure cause remains unproven.

The root operator must first freeze the final built R31 app and candidate, obtain independent source review, check fresh OS process/profile/temp state, make a private empty run directory and reserve the established global cleanup sentinel. The sentinel must be private mode 0600 with `state: "inspection-locked"`, a `runId` identifier matching the approval and sentinel, and `output` equal to the run directory. Preserve the sentinel after every outcome pending separate RAW review and fresh exact cleanup proof. Existing resource wrapper handles the one browser, profile, sampler and resource sidecar. A startup or reporting failure remains unknown until reviewed; absence of a report is never a pass.

For the final app, have the root operator generate the complete input inventory, directing output into a new private mode-0600 file in the run directory. `CFT_APP` is the actual canonical .app root, `PILOT_BROWSER` its real executable, and `PILOT_VERSION` the pinned version:

```
umask 077
node "$CANDIDATE/inputs.mjs" "$R31_APP_ROOT" "$PILOT_BROWSER" "$CFT_APP" "$PILOT_VERSION" > "$RUN/inputs.json"
```

An independent reviewer checks that inventory and issues a private `r31-ready-first-clearance/1` JSON with `approved: true`, `independent: true`, reviewer, integer `issuedAtMs` and `expiresAtMs` (at most 30 minutes), `runId`, `appRoot`, `browser`, `browserVersion`, `report`, exact `lockPath`, `lockSha256`, `inputsPath`, `inputsSha256`, and policy `{ "ledgerMaxBytes": 3221225472, "swapGrowthMaxBytes": 268435456, "intervalMs": 2000, "maxGapMs": 5000, "pressure": "normal" }`. Paths must be canonical absolute paths. Report, inputs and approval are direct children of the private run directory, report must not exist. The reviewer additionally binds current source qualification, input/operator hashes and fresh resource/OS evidence in the clearance; the live driver independently recomputes the frozen input inventory and exact sentinel hash before launch and after cleanup.

Root alone runs, immediately after fresh preflight, with the existing approved browser executable and no paid service:

```
R31_APP_ROOT="$R31_APP_ROOT" PILOT_BROWSER="$PILOT_BROWSER" PILOT_VERSION="$PILOT_VERSION" PILOT_REPORT="$RUN/stage1.json" R31_APPROVAL="$RUN/resource-clearance.json" R31_APPROVAL_SHA256="$CLEARANCE_SHA256" PILOT_LOCAL_LOOPBACK=1 node "$CANDIDATE/ready-first-browser.mjs"
```

Collect `stage1.json`, `stage1.json.resources.json`, owned browser and sampler audit references, exact process births and run status. Stop for independent RAW inspection; root then makes fresh OS identity and profile/temp checks and disposes of the exact sentinel only under the established cleanup workflow. Quality interpretation follows that barrier. A successful program exit or local JSON alone does not establish cleanup or acceptance.

Pure checks, no browser or native launch: `node --test "$CANDIDATE/evidence.test.mjs" "$CANDIDATE/inputs.test.mjs" "$CANDIDATE/visibility.test.mjs" "$CANDIDATE/timing.test.mjs" "$CANDIDATE/sound-activation.test.mjs"` and `node --check "$CANDIDATE/ready-first-browser.mjs"`.
