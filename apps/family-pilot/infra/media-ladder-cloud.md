# Optional private media ladder: integration and deployment contract

New publisher sessions request cloud preparation automatically when the service is configured. A saved off choice is honoured. The private worker stack and authenticated coordinator configuration described below are deployment prerequisites.
An AWS adapter, FIFO worker handler, DynamoDB Streams outbox and opt-in
CloudFormation template are included. Authenticated coordinator routes and browser preparation are implemented;
production deployment and qualification remain separate; these modules are not qualified for production until
the integration and acceptance checks below pass. Publisher uploads a
clip for private processing, retrieves the result itself, validates its hash and
imports it into the normal P2P path. Receivers get no S3 URL or cloud fallback;
TURN-assisted encrypted P2P remains supported. Do not put programme media or
signed URLs in logs, tickets, repository files or browser telemetry.

## Broker

`createMediaLadderBroker({enabled, authorizePublisher, verifySignedParent, store,
cloud, clock, limits})` exports `createTicket`, `completeTicket` and
`pollResult`. The default is disabled; enabling requires all trusted adapters.

- `createTicket({publisherContext,signedParent,manifest,profile,inputSha256,inputBytes,
  idempotencyKey})` returns `{jobId,token,tokenExpiresAtMs,expiresAtMs,status,
  uploadUrl,uploadHeaders}` for a newly created ticket. `inputSha256` is the
  SHA-256 of the complete concatenated MP4 bytes, **not** the manifest hash.
- `completeTicket({publisherContext,jobId,token})` checks the uploaded object's
  size and initiates durable dispatch. It can be repeated safely only if the
  cloud adapter fulfills the idempotency contract below.
- `pollResult({publisherContext,jobId,token})` returns `created`, `processing`,
  `failed`, `not-beneficial`, or `ready` with `{downloadUrl,bytes,sha256,
  profile}`. Only a currently authorized publisher with the bearer may obtain
  a URL. A result is rejected unless its key, size and hash have the expected
  shape. HTTPS URLs are short-lived publisher credentials, not viewer links.

The verifier `verifySignedParent({publisherContext,signedParent,manifest,
inputSha256,inputBytes})` MUST validate the card's signature, publisher, room,
manifest structure and ordered objects. Return `{roomId,publisherId,parentId,
manifestDigest,inputSha256,inputBytes,inputObjects,expiresAtMs}` only after that
check; `inputObjects` is an ordered array of `{lengthBytes,sha256}` from the
validated manifest. The broker independently hashes the exact UTF-8 manifest,
checks the digest against the verified card, and stores the bounded object list.
The worker verifies the whole uploaded MP4 hash and each consecutive object
slice against that list before encoding. Together those checks bind the uploaded
bytes to the signed parent's manifest; a browser assertion is not proof. `authorizePublisher({publisherContext,roomId,
publisherId})` must independently check the active publisher and current room on
**every** operation. The global cap reserves at most 100 new jobs and 512 MiB of original bytes per UTC day across all rooms. These are atomic hard admission caps; retries of the same ticket do not reserve twice. An approximate SQS depth of ten pauses new admission/dispatch; it is a pressure threshold, not an exact concurrency cap.

A shared room code or self-declared publisher ID is not
authorization.

`store` must implement the existing state-store `get(key)` and atomic,
conditional `transact(ops)` contract with consistent reads and TTL. It must
atomically create the idempotency record, job and per-publisher and per-room
counters; do not replace it with per-instance memory in production. Defaults:
3 new jobs/publisher/minute, 10/room/minute, 30/publisher/day, 100/room/day;
custom limits must be positive integers. Repeating the same idempotency key
with changed metadata fails; repeating the same request renews and rotates the
bearer, invalidating the previous one. The bearer is 256 random bits; only its
SHA-256 is stored. It lasts at most 10 minutes and can be renewed only by
re-presenting the authorized signed parent; the job expires no later than its signed parent or two days, whichever is earlier.
Presigned URL life is capped by bearer/job expiry and five minutes. Rate windows
are fixed UTC windows, not sliding windows.

The supplied `createAwsMediaLadderCloud({region,bucket,queueUrl,resultTable})`
uses S3, FIFO SQS and a DynamoDB result table. Bundle pinned compatible AWS SDK
clients and the S3 presigner. The trusted `cloud` interface implements:

- `signUpload({key,bytes,sha256,expiresSeconds}) -> {url,headers}`: for the
  configured private bucket only; bind size and checksum to the request and
  enforce create-only/no overwrite (`If-None-Match: *`). Validate browser/S3
  enforcement in a real integration test. No arbitrary client URL or bucket.
- `headInput({key}) -> {bytes}`: accurate object byte count. Worker verifies
  actual bytes and digest independently after bounded streaming.
- `startJob(job)`: **durable and idempotent by job.id**, including after a
  crash between the broker CAS and dispatch. Repeating `completeTicket` in
  `processing` calls this again. A DynamoDB Streams outbox dispatches the committed processing state even if the
  coordinator crashes before its direct send; FIFO deduplication and the worker
  ledger guard duplicates. Plain asynchronous Lambda invoke alone is not enough.
  The dedicated BrokerState table has a NEW_IMAGE stream; configure, the outbox mapping and
  alarms/recovery for both dead-letter queues; replay failed records before
  stream retention or ticket expiry. The worker ledger uses a 110-second lease
  with a 90-second maximum function timeout and reserved concurrency one.
- `getJobResult(job) -> {status:'pending'} | {status:'complete',key,sha256,
  bytes} | {status:'failed',code}`. `code:'not_smaller'` maps to
  `not-beneficial`; other internal errors map to `failed` without leaking
  details. Only worker-authenticated results can enter this store.
- `signDownload({key,expiresSeconds}) -> URL` for the configured private
  bucket, short-lived and returned only to the authorized publisher.

The adapter must never log tokens, authorization headers or signed URLs. Treat
an overwrite conflict as a reconciliation event: repeated encodes may produce
different bytes, so verify the already stored object and its trusted result;
never report an unverified or unrelated object as success.

## Worker

`createMediaLadderWorker({storage,ffmpeg,ffprobe,execute,clock})` returns a
function `(job, lambdaContext) -> result`. The trusted job must supply a random
32-hex ID, exact `inputs/<id>.mp4` and `outputs/<id>.mp4` keys, whole-source
SHA-256 and byte count, the verified ordered inputObjects list, and an allowed profile. Storage binds a single private
bucket and implements `head({key}) -> {bytes}`, `download({key,path,maxBytes})`
with enforced streaming size limits, and `putIfAbsent({key,path,bytes,sha256})`
with checksum validation and conditional create. Worker results must be stored
through the trusted durable dispatcher, never accepted from a browser.

Worker accepts <=32 MiB, <=180 seconds of H.264/AVC plus AAC, dimensions <=4096,
verifies the whole input digest and every consecutive manifest object hash, rejects extra bytes, and runs FFmpeg as an argument array with `file,pipe`
protocols only. It uses two-second GOPs, H.264 and source AAC packet copy:

| profile | maximum size | fps | video target |
| --- | --- | --- | --- |
| tiny | 320 x 180 | 15 | 180 kbps |
| small | 640 x 360 | 25 | 400 kbps |
| medium | 960 x 540 | 30 | 900 kbps |

Resolution never exceeds the source. A result must be smaller than the input,
have a valid output video duration, and retain all AAC packets, hashes and
packet PTS/DTS/durations (the final packet duration may differ by at most 1 ms
due to MP4 time-base rounding). A container's reported duration may differ slightly
from the source even when AAC packet timing is preserved. Worker fails closed
on mismatch or on timeout; 180 seconds is an input cap, not a guarantee that any
such input can be encoded within the Lambda time limit. It removes temporary
files in `finally`. The packaged static FFmpeg and ffprobe must be separately
obtained and verified by the deployer; verify their licence and provenance.

## Manual opt-in deployment and cleanup

1. First implement and test the trusted adapters, manifest/signature verifier and
   routes above; connect to the existing atomic state store. Require an explicit
   disabled-by-default environment flag. Do not deploy if any are missing.
2. Package and audit all modules, ffmpeg/ffprobe and pinned AWS SDK dependencies;
   validate the supplied `media-ladder-template.yaml`. In a new opt-in stack,
   attach its output CoordinatorPolicyArn to the intended control role and use
   its private, encrypted bucket with public
   access blocked, least-privilege role policies for its exact input/output
   prefixes and an object lifecycle of at most two days. Configure restrictive
   browser CORS for the publisher's trusted origin and only required methods and
   signed headers. Do not configure an S3 website, CDN, public ACL or function
   URL. Use a dedicated durable idempotent dispatch/result mechanism with an
   explicit budget and queue-depth cap; observe and alarm on failures.
3. Package this worker with Node runtime and audited Linux x86-64 FFmpeg and
   ffprobe binaries, and an adapter which streams S3 objects. Set memory to at
   most 4096 MiB, timeout at most 90 seconds and reserved concurrency to 1.
   Grant only the private bucket prefixes and logging needed by the function.
   Use no NAT gateway, provisioned concurrency or always-on media server.
4. Before enabling for any room, exercise real scoped authorization, revoked
   publisher, upload checksum/size/no-overwrite enforcement, retries/crashes,
   expiration, quota, real clips, timing, audio, output integrity and phone
   playback; validate cleanup and costs. Local tests are not that qualification.
5. To remove the stack, disable new tickets, wait for or explicitly cancel
   owned jobs, delete objects and incomplete uploads from its exact private
   bucket, remove its function/dispatcher, IAM policies/roles and log group,
   then delete its bucket and state records. Verify absence of the resources.
   Never delete resources belonging to another stack. Expiring objects alone
   does not delete the function, role or logs.


## Application integration and release configuration

`media-ladder-service.mjs` wires the broker to current authenticated room members.
`media-ladder-authority.mjs` checks the exact source signature, parent manifest,
ordered object hashes and (for additional publishers) the committed post/grant.
The WebSocket `media-ladder-request` is metadata only and is capped at 30 KiB.
A larger manifest is rejected and optional preparation falls back to the existing
local small-video worker; the original remains published. The browser verifies
original bytes before upload and returned bytes/codec/timing/decode before signing.
The exact signed codec MIME lets receivers skip unsupported candidates.

Enable the coordinator only after deploying the reviewed private stack and
attaching its CoordinatorPolicyArn to the coordinator role. Set
`MEDIA_LADDER_ENABLED=true`, `MEDIA_LADDER_REGION`, `MEDIA_LADDER_BUCKET`,
`MEDIA_LADDER_QUEUE_URL`, `MEDIA_LADDER_RESULT_TABLE` and `MEDIA_LADDER_STATE_TABLE`. The separate processing-state table must use its deployed filtered outbox mapping; in-memory stores are test only. Set MEDIA_LADDER_STATE_TABLE to that table. Existing room state remains separate.
The client exposes an explicit publisher checkbox inside the joined room and remembers that device choice. The default cloud policy creates tiny only; the signed protocol accepts small/medium from capable sources.
Processing is off by default, never enabled for a viewer request.

For the static frontend, pass the exact storage origin as the optional sixth
argument to `scripts/prepare-pages.mjs` (after OUTPUT, CONTROL_ORIGIN, AI_ORIGIN,
DOMAIN). Both its CSP and bucket CORS must name the intended application origin;
never use a wildcard. Viewers do not receive presigned URLs. The processing
hostname being in CSP does not grant credentials or provide a viewer fallback.

Jobs/URLs expire at the earlier of parent expiry and 48 hours. S3 lifecycle
ExpirationInDays=2 is a cleanup backstop: AWS rounds lifecycle eligibility to UTC
days and physical deletion is asynchronous. It is not an exact 48-hour erasure
promise. Edge expiry and serving authorization are exact logical deadlines;
browser eviction and background deletion depend on the browser.

Roll out the coordinator metadata capability before enabling publisher cloud
preparation. New pages negotiate v2; old pages still use original/v1 assets.
Rollback: unset MEDIA_LADDER_ENABLED, return clients to automatic/local preparation;
allow already issued jobs/URLs to expire, then drain/delete only the owned stack.
The release qualification and provider receipts are recorded separately.

The deployment template includes queue-age and dead-letter alarms. They expose state in CloudWatch; no external notification subscription is installed. Logical job serving expiry is exact, while S3 physical deletion is asynchronous.
