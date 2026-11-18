# Native in-flight coordinator outage regression

Run from `apps/family-pilot` with the existing dependencies and current built assets. Requires `ffmpeg`, `ffprobe`, the supported Chrome for Testing binary, and the existing owned-browser resource guard. Set `PILOT_BROWSER` to its absolute executable path, `PILOT_VERSION` to its exact four-part version, and `PILOT_REPORT` to a fresh absolute private JSON path. Example:

```sh
PILOT_BROWSER="$BROWSER_EXECUTABLE" PILOT_VERSION="$BROWSER_VERSION" \
PILOT_REPORT="$PRIVATE_DIRECTORY/outage-result.json" \
node checks/inflight-tracker-native-browser.mjs
```

The script generates a four-second H.264 video and records its independent SHA-256 before launching the browser. It uses a separate loopback-only local coordinator, real signed post and peer transfer, and a 30,000-byte/s test-only shared egress shaper. Two contexts remain open; no new member or page reload is used. The coordinator is killed only after at least two verified durable media pieces and less than 75% of the post are present. It remains down for 20–40 seconds, with a 25-second observation window. Candidate qualification requires at least 16,384 newly verified durable media bytes and open base control, slots and chat channels during the outage. It then restarts from the same state, checks viewer identity, requests for previously accepted pieces, completed media and init SHA-256, a separate viewer IndexedDB readback SHA-256 against the source, no autoplay and one explicit Play with decoded frames. Input hashes, timeouts, early failures and resource cleanup are recorded.

`PILOT_OUTAGE_BASELINE=1` records a separately labelled recovery measurement without requiring outage continuity; it does not qualify a candidate for continuous transfer. All other recovery and integrity checks still apply. A pass concerns this generated local setup and sampled observations only; it does not establish physical-device, WAN, provider, deployment, or human acceptance. The report and generated fixture may contain private identifiers and should remain private.

## Replacement socket with a delayed welcome

Set `PILOT_WELCOME_HOLD=1` with the same command and a fresh private report file. Use the same hold checks for both the reference and candidate builds. Run one guarded browser at a time and wait for its cleanup before starting another. Build each checkout before the run and keep its inputs fixed through cleanup.

The test kills and restarts the private coordinator with its existing state after the viewer stores at least two verified media pieces. The host's replacement signalling route waits before connecting. The viewer's replacement socket connects to the real coordinator, and the test route holds the first actual welcome and queues following frames in delivery order. It samples the open viewer socket and durable media twice while the welcome is held, at least six seconds apart, then releases the welcome and lets the host regain signalling. The receipt includes the original channel states and counts before interruption, after upgrade, before welcome and after welcome.

A held-welcome pass requires the original control, slot and chat channels to remain open through both samples. At least one new durable 16 KiB media piece must match both a viewer request and an actual supplier send on the original peer path. After the welcome, the same room, source, host/viewer roles and viewer session must persist, with fresh coordinator membership IDs. The test checks retained pieces and duplicate requests, compares the completed file's independent IndexedDB SHA-256 to the generated source, and requires an explicit Play before any video playback.
