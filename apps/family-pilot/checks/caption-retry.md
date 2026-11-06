# Clip-caption recovery

A completed clip's description can make one additional request after a complete, bounded HTTP 503 JSON response containing only `COMMENTARY_FAILED`. Other HTTP failures, malformed replies, ambiguous transport failures, cancellation, invalid successful replies and valid empty results do not trigger this retry.

The retry reuses the signed text proofs with a fresh request ID. It does not decode or transcribe the clip again. Both requests use the existing shared allowance and can incur an AI charge; the gateway still reserves each request before its one provider call. Programme audio, video and pictures remain peer-to-peer.

The retry opportunity lasts at most 90 seconds, bounded further by clip expiry, and covers queueing, the request and asynchronous publication. Consent, room/source generation and signed-card identity must remain current. Late signing cannot publish, and a stalled retry must release the newest pending clip. Already stored valid captions use their normal room/card relay lifetime.

Story sharing normally spaces AI requests 60 seconds apart. One recovery may take the next slot after a regular caption; waiting commentary takes the following slot. Repeated recovery flags cannot keep overtaking commentary. The cooldown and request budget are unchanged, including across reconnects to the same budget scope.

Run the focused, local tests from this app directory:

```sh
node --test checks/ai-request-queue.test.mjs checks/clip-caption-controller.test.mjs
```

The optional native case uses `PILOT_CAPTION_RETRY_QA=1` together with `PILOT_DIRECTOR=1`, `PILOT_REQUIRE_GESTURE=1` and `PILOT_CAPTION_QA=1` when running `checks/automatic-stream-browser.mjs`. Supply the pinned `PILOT_BROWSER`, exact `PILOT_VERSION` and a fresh private `PILOT_REPORT` path after the operator's normal-memory and single-owned-browser preflight. This mode rejects public-provider testing.

The local gateway deliberately fails its first clip generation. The case requires a new request ID, identical signed proofs, a peer-validated caption, visible uncertainty/original metadata and advancing video between failure and success. Existing strict director dwell and playback gates remain. Observation settlement and the final attempt count are audited after cleanup.

An injected local failure proves that controlled path only. The separate public archived-football check records real gateway status, clip identity and proof hashes without injecting an error. Neither case establishes physical speaker audibility, family networks, live-broadcast transcription accuracy, a full-match experience or owner acceptance.
