# Native in-flight coordinator outage regression

Run from `apps/family-pilot` with the existing dependencies and current built assets. Requires `ffmpeg`, `ffprobe`, the supported Chrome for Testing binary, and the existing owned-browser resource guard. Set `PILOT_BROWSER` to its absolute executable path, `PILOT_VERSION` to its exact four-part version, and `PILOT_REPORT` to a fresh absolute private JSON path. Example:

```sh
PILOT_BROWSER="$BROWSER_EXECUTABLE" PILOT_VERSION="$BROWSER_VERSION" \
PILOT_REPORT="$PRIVATE_DIRECTORY/outage-result.json" \
node checks/inflight-tracker-native-browser.mjs
```

The script generates a four-second H.264 video and records its independent SHA-256 before launching the browser. It uses a separate loopback-only local coordinator, real signed post and peer transfer, and a 30,000-byte/s test-only shared egress shaper. Two contexts remain open; no new member or page reload is used. The coordinator is killed only after at least two verified durable media pieces and less than 75% of the post are present. It remains down for 20–40 seconds, with a 25-second observation window. Candidate qualification requires at least 16,384 newly verified durable media bytes and open base control, slots and chat channels during the outage. It then restarts from the same state, checks viewer identity, requests for previously accepted pieces, completed media and init SHA-256, a separate viewer IndexedDB readback SHA-256 against the source, no autoplay and one explicit Play with decoded frames. Input hashes, timeouts, early failures and resource cleanup are recorded.

`PILOT_OUTAGE_BASELINE=1` records a separately labelled recovery measurement without requiring outage continuity; it does not qualify a candidate for continuous transfer. All other recovery and integrity checks still apply. A pass concerns this generated local setup and sampled observations only; it does not establish physical-device, WAN, provider, deployment, or human acceptance. The report and generated fixture may contain private identifiers and should remain private.
