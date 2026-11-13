# Requirements

These are normative design requirements for Mark 2. “Must” states the intended baseline, not evidence of an implementation. The acceptance cases and evidence mapping are maintained separately. Where a numeric value is proposed, release gates must validate it before it is advertised. The pinned Mark 1 snapshot is historical evidence, not a Mark 2 result.

**Current product scope, 13 November 2026:** the owner assigned the [resilient social-feed goal](goals/2026-11-13-resilient-social-feed/agent-goal.txt). Its [contract and acceptance mapping](verification/resilient-social-feed.md) govern this version. R001–R024 and R027–R039 retain their applicable transport, trust, resource and evidence requirements, applied per authorised publisher/session where relevant. R025's synchronisation applies inside a selected finite post; a room-wide continuous timeline is not required. R026's optional audience synchronisation and R035's live-lag targets are not completion gates for this version. Measure finite-post preparation, explicit-play startup, useful received coverage and recovery instead. The later owner implementation/release authorisation in [AGENTS.md](../AGENTS.md) supersedes R040's original documentation-only prohibition. Historical live-profile requirements and results below are preserved, not claimed as feed acceptance.

## Product and boundaries

- **R001** Media bytes must travel only over peer-to-peer links using the BitTorrent peer protocol; no HTTP/HTTPS media origin, CDN, segment fallback, or central media server is permitted.
- **R002** A TURN server may relay encrypted packets between peer endpoints as a logical P2P link. Identify this route as TURN-assisted, never as direct; the operator must not terminate the peer encryption or decode media there.
- **R003** HTTPS/WSS may carry control, authentication, discovery, signed metadata and telemetry, never programme media or a proxy for media objects.
- **R004** End-user source and viewer experiences must run in a browser; native end-user apps, companion apps and external receivers are outside the product scope. Universal screen coverage is an aspiration, not a promise: report unsupported browsers, devices, capture inputs, networks and codec combinations honestly with specific browser-based remediation where known.
- **R005** Control, traversal and media planes must have independent interfaces, health and failure states. A reachable control service does not prove media or playout health.
- **R006** A live session must have bounded retention and an explicit end; no peer may assume content can be recovered indefinitely after all holders disappear.

## Media and trust

- **R007** Encode once per selected source rendition, independently of viewer count; forwarders transfer verified encoded bytes without decode or re-encode.
- **R008** Package each bounded media interval as an immutable, complete BitTorrent object. An authenticated mutable live head maps an epoch and media times to successive immutable object identities; appending to an existing torrent is not assumed.
- **R009** Transfer actual programme bytes using a qualified BitTorrent wire implementation over the mandatory Same End browser WebRTC session adapter. Standard BT metainfo and BEP 3 wire semantics are preserved; session multiplexing and signalling are application-specific. A tracker alone or a custom chunk protocol is not sufficient. Discovery is per room/session, and successive object streams share persistent neighbour sessions and bounded reusable data-channel slots without resetting ICE or creating channels per object; stock WebTorrent multiplexing or interoperability is not assumed.
- **R010** When operator-side native BitTorrent seeders or bridges are used, their interoperability with the browser adapter must be proven through a qualified dual-transport peer that participates in both swarms, verifies pieces and forwards the same object; the tracker does not bridge transports. Native operator components are not end-user clients or a workaround for unsupported browsers.
- **R011** Verify the signed source head against an authorised source public key and bind object identity, timing, rendition and epoch to that signature. A shared viewer HMAC is not source authentication.
- **R012** Verify piece and complete-object integrity before use or onward publication; reject tampered, incomplete, stale, forked or incorrectly bound data under the specified policy.
- **R013** Enforce room membership, scoped roles, short-lived capabilities and revocation at control and peer introduction boundaries; peer secrecy cannot revoke plaintext already received.
- **R014** Define room key distribution, rotation, storage, trust boundaries and retention. E2EE media is a release profile only after key and decoder-path qualification; transport encryption alone is not room E2EE.
- **R015** Independent operator-managed seeders may increase availability as ordinary P2P peers. They must not become HTTP servers, decrypt/re-encode relays, or a sole required source of media.
- **R016** Source failover requires an authenticated epoch transition and explicit authority; loss of source without an authorised successor eventually ends live production.

## Connectivity and admission

- **R017** Obtain fresh, health-gated ICE/TURN credentials before creating a peer connection; renew for ICE restart or replacement. No healthy relay means direct attempts may continue, with transparent failure if they fail.
- **R018** Qualify trickle ICE and enforce one pending negotiation globally per logical edge pair, deterministic glare handling and canonical URLs for any optional tracker. Source and rooted forwarders may initiate fallback without destroying healthy wires. During a stable neighbour session connection and TURN allocation counts must be bounded by neighbours, not by object churn.
- **R019** Admit forwarding based on observed sustained goodput, source-rooted cache coverage, CPU, memory, queue and network headroom; unknown or stale evidence cannot be promoted to proven capacity.
- **R020** TURN admission must account for reserved bandwidth, active and pending allocations, service limits, headroom and freshness independently of actual traffic. A small connectivity probe proves connectivity only; a quota is not guaranteed usable capacity.
- **R021** Public relay and control endpoints need stable hostnames, monitored certificate issuance and automatic renewal, strict TLS validation, redundant operations and no dependency on home UPnP or a single home machine.
- **R022** Reconnect and network handover must preserve session identity and playback intent; use fresh credentials, ICE restart or bounded make-before-break replacement, verify useful media before retiring a working path, and report failure.
- **R023** Protect against stale asynchronous events and retry storms using generation IDs, cancellation, backoff, expiry and bounded retries and resource limits.

## Playout and capability

- **R024** Keep membership, connectivity, integrity, decode readiness, rendered video, audible audio, buffering, hidden state and user playback intent distinct; transport success is not viewing success.
- **R025** Use a continuous transparent bounded buffer and common media timeline with audio/video synchronisation. Normal operation has no mandatory five-minute delay or endless wall-clock chasing.
- **R026** Optional watch-together timing is a separately selected room policy with an explicit delay and late-join rules; it must not silently change ordinary low-latency playback.
- **R027** Support quality adaptation from measured delivery and device capability, with hysteresis, bounded probes and explicit audio-only state. A fallback must not falsely report video as healthy.
- **R028** Treat mobile devices as leaf viewers by default, with browser background, sleep, battery and OS restrictions explicit; hardware acceleration is capability-tested, not presumed.
- **R029** Capture, encoding, transport, decoding and output are separately tested capabilities; Windows browser H.264/AAC producer failure must not be inferred to mean viewers cannot decode the same format.
- **R030** Publish a versioned capability matrix based on real tests by device, OS, browser, codec, container, network and role, not user-agent labels alone.

## Operations and assurance

- **R031** Availability, HD quality, latency, startup, capacity and recovery goals are proposed targets until representative end-to-end release gates pass; publish scope, sample size and failures.
- **R032** Provide privacy-minimised operational telemetry that differentiates control, relay, peer delivery, media integrity, decoder, actual frame/audio progression and user intent; do not log secrets or programme content.
- **R033** Test transport interoperability, authenticity, corruption, stale/replayed heads, expiry, source changes, role enforcement and peer isolation before release.
- **R034** Test physical devices and diverse network paths including TURN-only, blocked TURN, handover, long interruptions, background/resume, source loss and relay saturation; simulated tests alone do not establish compatibility.
- **R035** Measure first useful frame and audible audio, stalls, latency, handover and failure recovery under defined loads before scaling; include adverse results and unknowns.
- **R036** Use versioned contracts with explicit compatibility rules, idempotency, timeouts and resource bounds. Implementations reject unsupported or malformed data without weakening trust.
- **R037** Fail closed for authentication, freshness, integrity and TLS; do not downgrade to unauthenticated media or certificate bypass to restore playback.
- **R038** Provide operators with credential rotation, capacity alarms, failure runbooks, retention and rollback procedures; maintain no secret or private diagnostic in the repository.
- **R039** Preserve media and user state across a brief control outage where current valid authority and peer paths permit; expiry limits and revocation remain enforceable.
- **R040** Do not implement or deploy this design as part of this documentation baseline. The builder must resolve qualification gates and owner decisions before claiming production readiness.
