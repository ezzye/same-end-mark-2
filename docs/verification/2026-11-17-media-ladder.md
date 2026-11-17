# Media ladder evidence and release boundary — 17 November 2026

The implementation adds negotiated signed video alternatives to one original
post, publisher-only optional private cloud preparation, browser retention and
onward peer forwarding. Cloud processing is off by default. Viewer media still
comes from peers, directly or over encrypted TURN relay. No production service
or public frontend has been deployed for this change.

## Recorded evidence

Private source media, AWS identifiers, signed URLs, raw diagnostics and device
information are outside this repository. The operator's private report and
receipts are in the `semk2-media-ladder-n17` work directory.

A real 20.118-second programme sample was passed through the production
`startPublisher` encoder with the manual/round preset: 640×360, 30 fps,
700 kbps target and AAC 96 kbps. This is an encoder-path capture, not a claim
that the normal screen-picker journey was exercised. Original bytes: 1,961,382.
The prepared tiny rendition was 709,632 bytes, 320×180/15 fps; small was
1,280,700 bytes, 640×360/25 fps. Both retain AAC audio packets.

On the connected physical Android over cellular, application-paced RTC payload
transfer at 0.8 Mbps gave the original a 3.525-second first frame and 29.130-second
verified completion, with approximately 9.2 seconds of post-start waiting.
The corrected signed tiny trial started in 1.643 seconds, completed in 12.813,
and played without post-start waiting. These are individual observed trials,
not capacity guarantees or packet-level network emulation. Initial fixtures
omitted inventory ticks and their failures were excluded after correction.

The phone subsequently supplied the signed tiny child to a new peer after the
publisher left: matching full hash, advancing video, decoded audio and playback
to end were observed. A separate forced relay/relay TURN trial also passed.
Full playback, first rendered frame, verified bytes and nonzero decoded audio
are separate checks; no human listening or owner visual acceptance is claimed.

Real AWS testing included private S3, FIFO SQS, a bounded Lambda FFmpeg worker,
DynamoDB conditional result ownership, and verified publisher retrieval. A
real-AWS application smoke exercised opt-in, source signing, two cloud jobs,
ordinary viewer admission, peer Get/Play, and host-only cloud requests. It did
not measure a single upload-to-physical-phone first-frame stopwatch. A final
local-adapter check established immediate tiny publication before completion
of the second conversion; its simulated timings are not AWS latency.

A short match-action source and training source were also encoded in Lambda,
but the completed native-capture/physical-phone comparison above is an
interview. Further moving-ball/text quality evaluation and iOS qualification
remain release work. Still-frame inspection shows visibly softer detail and
small text at the tiny rung. No perceptual-equivalence claim is made.

## Verification and rollout

The first full unit run passed 2,292 of 2,296 checks. Three failures came from
missing pinned model assets in the isolated clone; one came from inserting new
listeners inside a test's lifecycle extraction boundary. Assets and listener
placement were corrected, and all affected checks passed. The final full-suite
result was **2,298 passed, zero failures**. It is recorded in the private report. Protocol tests cover signature and
manifest tampering, exact MIME binding, mixed-version negotiation, independent
rung commitments, disk restore, missing proof and source-departure forwarding.
The old-client fixture uses current code with v1-only negotiation, not an
archived old browser release.

See [ADR 047](../decisions/047-peer-video-ladder.md) and the
[cloud integration contract](../../apps/family-pilot/infra/media-ladder-cloud.md).
The generic selection function supports video, audio and image candidates;
this release wires **video** publication/transport. Existing audio and image
contracts stay separate. New adaptive audio/image production needs its own
signed contract adapter and acceptance evidence.

The source-controlled private processing stack is opt-in and syntax-validated.
Deploy coordinator capability first; configure matching static CSP and bucket
CORS; enable cloud processing only after private acceptance. All temporary
benchmark AWS resources were deleted with an absence check. Production rollout,
a real persisted-phone reopening journey, and owner quality acceptance remain
separate from the evidence above.

## Follow-up: complete upload-to-phone first-picture measurement

A later private physical-Android follow-up completed the previously missing
stopwatch. Eighteen accepted trials compared original, on-demand cloud tiny,
and publisher-prepared tiny, with three repeats at each of 0.8 and 2 Mbps
application-layer RTC payload pacing. The same phone monotonic clock started
in its touch handler before cloud preparation and stopped at its first rendered
video frame. This included browser S3 upload, the actual queued Lambda worker,
return download, import/signing and P2P startup. Capture and room joining were
excluded. Test control used a USB CDP bridge; media used direct WebRTC on cellular.

At 0.8 Mbps, median first picture was 3.51 s original, 3.99 s new cloud conversion,
and 1.72 s prepared tiny. The original had median 9.26 s of post-start waiting;
both tiny paths had none. Median playback end from tap was 32.99 s original,
24.13 s new cloud conversion and 21.85 s prepared tiny. At 2 Mbps, first-picture
medians were 2.33 s, 3.19 s and 1.31 s respectively, with no observed buffering.
Cloud preparation delayed first picture in all six matched pairs.

All trials checked full media hashes, rendered frames, nonzero decoded audio and
playback completion. Fresh phone pages received prepared tiny over P2P, so this
was not local replay. No phone S3 requests occurred. All six Lambda invocations
and cleanup were accounted for; all temporary resources were verified absent.
Private evidence is in the sibling `first-view/evidence` directory. The standalone
HTML follow-up includes all trials, stage timings, limitations and cost. This
closes the narrow end-to-end timing gap, not full production/device qualification.
