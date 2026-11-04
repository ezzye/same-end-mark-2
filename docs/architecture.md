# Architecture

Status: proposed documentation baseline, not an implementation or a claim of achieved performance. [Requirements](requirements.md) are normative; [decisions](decisions/README.md) explain the choices. The design replaces neither evidence nor device qualification. Mark 1's tests showed useful isolated behavior, but its own notes identify gaps in physical devices, relay capacity and make-before-break handover ([E005, E020](evidence/mark1-evidence-ledger.md)).

## System boundaries

```mermaid
flowchart LR
  Source[Source capture and encoders] --> Pack[Immutable media objects and signed head]
  Pack --> SourcePeer[Source BT peer]
  Client[Viewer browser and playout] --> ViewerPeer[Viewer BT peer]
  SourcePeer <-->|BT pieces on encrypted peer link| ViewerPeer
  SourcePeer <-->|BT pieces| Seed[Operator seeder / bridge peer]
  Seed <-->|BT pieces| ViewerPeer
  Control[HTTPS/WSS control: membership, discovery, metadata] -.-> Source
  Control -.-> Client
  Control -.-> Seed
  Traversal[STUN and health-gated TURN] -.-> SourcePeer
  Traversal -.-> ViewerPeer
  Traversal -.-> Seed
```

The control plane authenticates participants, distributes authorisation and a source-key binding, issues or forwards signed heads and facilitates discovery and signalling. It does not fetch, store or serve programme bytes. A control endpoint may distribute small torrent metadata that contains hashes and lengths, but not embedded media; enforce size caps. Its liveness, like a tracker's, is not evidence of playable media. Tracked metadata may reveal timing and participants, so see the security and operations documents for data minimisation.

The media plane uses standard BitTorrent metainfo and BEP 3 wire semantics to transfer immutable objects from peers; the authenticated session, signalling and multiplexing profile are application-specific. Discovery is room/session scoped, and new objects do not reset ICE. End users participate in a browser for both sourcing and viewing; no native end-user app, companion app or external receiver is in scope. Browser peers exchange standard BT wire over the Same End-specific pooled WebRTC session adapter; this is not a claim of interoperability with unmodified WebTorrent. Operator-side native seeder or bridge peers may use an interoperable BT client; these are infrastructure peers, not client workarounds. If an operator deploys a bridge, it is a dual-transport peer, not an HTTP origin: it joins both relevant swarms and exchanges verified pieces. The source and operator-managed seeders are peers too. TURN transports encrypted peer packets if a direct candidate pair cannot work; it is a logical P2P route through infrastructure, not a direct peer-to-peer route. The TURN endpoint does not terminate the peer connection or become a programme server. Thus infrastructure availability and bandwidth still matter.

The traversal plane supplies STUN, health-gated short-lived TURN credentials and ICE candidates; it never decides which content is authentic or whether a frame is displayed. The control and traversal services may be independently redundant. Universal screen coverage is an aspiration, not an established capability: a stock TV browser, other browser or network without the necessary tested capabilities is unsupported. Browser capture/encoding capability and browser viewer decoding/output capability are independently qualified. An endpoint with neither a permitted direct nor a permitted relay route is unsupported on that network. Never repair it with HTTP media.

## Responsibilities and dependencies

| Component | Owns | Must not infer |
|---|---|---|
| Source | Capture, source-side rendition encoding, monotonic media time, object publication, signing and epoch transitions | A viewer's network or decoder readiness from encoder success |
| Membership/control | Identity, roles, source-key binding, scoped capabilities, head discovery, expiring topology hints | A reachable socket means media delivery or playback |
| Traversal | Credential issuance conditioned on fresh health; ICE, path selection and relay reservation | A successful small probe is sustainable programme capacity |
| Swarm/peer manager | BT objects, piece validation, discovery, bounded edges and forwarding | A tracker introduction proves a healthy peer or authorises content |
| Admission controller | Peer and relay budget, leases, rootedness and observed rates | Declared slots or nominal relay quota equal usable throughput |
| Playback controller | Timeline, verified buffers, A/V sync, rendition selection, recovery and user intent | A connected wire or downloaded bytes prove decoded output |
| Operator | Independent seeder/bridge fleet, relay services, certificate and credential lifecycle, alerting and capacity | Seeders guarantee availability after all holders or the source are lost |

Each component exchanges versioned, bounded messages described in [state and interfaces](state-and-interfaces.md). It can be implemented in separate modules or services; a browser viewer combines several locally. No service may hide responsibility by treating “connected” as a global success flag.

## Join and media path

```mermaid
sequenceDiagram
  participant V as Viewer
  participant C as Control / discovery
  participant T as Traversal
  participant P as Source or rooted peer
  V->>C: Authenticate; request role and signed source binding
  C-->>V: Expiring capability, source key, head and peer hints
  V->>V: Validate authority, head signature, epoch and freshness
  V->>T: Request fresh health-gated ICE configuration
  T-->>V: STUN and, if admissible, short-lived TURN credentials
  V->>P: Signal and establish authenticated encrypted peer link
  V->>P: BT metadata and piece requests for signed object
  P-->>V: BT pieces over direct or TURN-assisted link
  V->>V: Verify object and timing; decrypt if profile requires; decode
  V->>V: Measure frame/audio progress and start according to intent
```

The source commits complete media objects; the head commits their identifiers and media timeline. A late viewer obtains current head and bounded recent history, subject to retention and access. It requests near-playhead objects rather than dumping old history. Even with a connected peer, the UI distinguishes waiting for verified data, decoder readiness, first rendered frame, audible audio and an intentional pause. See [media](media-and-bittorrent.md), [connectivity](connectivity-and-recovery.md), and [capacity](capacity-and-quality.md).

## Trust and failure model

A control operator can control admission and source-key binding; a compromised control operator can misdirect new members unless the binding is independently verified by a stronger room invitation or pinned authority. Peers, trackers, TURN and networks are untrusted for content authenticity. A source key signs each head; verified metadata binds the immutable torrent identity and timing. BT hashes identify and check objects but do not by themselves identify the source. Per-link encryption protects packets in transit and TURN sees routing and traffic metadata. It does not stop an authorised peer or seed from seeing plaintext media; confidentiality from forwarding peers requires the separate room E2EE profile and qualified decrypt-before-decode client path. A seeder in the E2EE profile stores ciphertext only. Membership revocation stops future capability/key renewal, not copies already delivered.

A brief control outage need not tear down working edges while existing credentials and signed head validity permit operation. Expired authority, lack of new authenticated heads, loss of source, loss of all current holders, or inability to establish any peer route eventually stops live playback. Caches cover only their declared verified time range. Never invent future media or hide an outage behind a permanently advancing wall clock.

Ordinary viewing proposes an initial target of roughly 3–10 seconds capture-to-render under qualified conditions, not an achieved service level. Object completion, GOP boundaries, encryption, network and buffer policy make this a hypothesis to benchmark. The player reports actual lag and buffer and can trade latency for stability. Optional group synchronisation is a distinct policy. No device coverage or scaling claim is made until representative evidence supports it.

## Implemented family-pilot viewer recovery

The isolated pilot’s [viewer recovery contract](network-handover-2026-11-02.md) adds authenticated exact-member replacement and bounded reconnect after a reported network/path failure. It remains limited to eight participants, bounded live caches and the existing peer media plane. This does not complete the wider traversal, disk-retention, large-swarm or seamless handover design.

The optional [private room feed](decisions/012-private-room-feed.md) uses a separate bounded channel on existing peer connections, with capability metadata only in control. It is released in the family pilot; this is not evidence of physical-device or separate-network acceptance.

The released [private chat room profile](decisions/013-private-chat-room.md) starts the existing peer chat without capture or playout. Its identity and profile are bound through the metadata control path; no media head is permitted. This does not extend a room into a cast or implement clips.

The released [selectable room clip feature](decisions/014-selectable-room-clips.md) adds bounded source-signed cards and explicitly selected peer retrieval to the chat-room profile. Its initial release introduced neither cloud media nor disk persistence.

The deployed [temporary clip-storage feature](decisions/015-temporary-clip-storage.md) adds explicit opt-in browser-managed copies scoped to a room and source. Verified on-demand peer serving remains P2P; the coordinator does not become a media origin. Browser eviction and cross-tab handle closure remain visible limitations.

The released [room timeline](decisions/016-room-timeline.md) presents accepted chat and clip cards in local discovery order while retaining the existing separate source stores and explicit clip actions. It adds no global ordering protocol or chat persistence.

The released [regular clip rounds feature](decisions/017-recurring-clip-rounds.md) reuses the existing signed clip and peer retrieval path. Capture remains visibly active between rounds until stopped; recipients still explicitly select clips.


The implemented [optional shared-audio transcript](decisions/018-local-shared-audio-transcription.md) applies only to regular clip rounds in the private chat-room profile, not ordinary live casts. Explicit host preparation downloads a pinned same-origin public English model; an independently owned audio clone is processed locally. No microphone, cloud speech service, programme-media origin or transcript persistence is added. Final bounded, source-signed text and host corrections use the existing private peer channel and the local-order timeline. Source-key verification authenticates the issuer, not the truth of recognition. A room has at most eight participants; displayed text is limited to 200 entries with a 2,000-ID session replay limit. The exact merged deployment and all seven controlled public gates passed; this does not establish physical-device, separate-network or full-match acceptance.


The released [optional AI commentary](decisions/019-grounded-ai-commentary.md) sends only explicitly opted-in transcript text to an isolated, room-authenticated server-side DeepSeek proxy. Media remains local/peer-to-peer. Signed exact quotes establish provenance, not factual truth. The [content-linked clip descriptions](decisions/020-content-linked-clip-descriptions.md) uses locally decoded completed clip audio and a separate proof domain; it does not infer clip containment from live transcript offsets.


The [sharer match context](decisions/021-sharer-match-context.md) adds source-only score/editorial metadata and a bounded shared application message queue. It distinguishes locally queued messages from peer acknowledgement and labels retained claims as potentially out of date. Capture and peer media transfer remain separate.


The [optional clip-picture feature](decisions/022-peer-clip-pictures.md) extracts one local frame from a completed verified clip and distributes a small signed JPEG companion over the existing peer object transport. It extends neither the live-media descriptor validator nor the cloud media path. Viewer consent, browser decode, retained copies, local URLs and source/expiry authorization are separate bounded states.

The [automatic room-viewing feature](decisions/023-automatic-room-viewing.md) arbitrates manual and optional automatic clips through a single retrieval/player owner. Complete verified clips precede playback; a rolling automatic video allowance and explicit gesture recovery preserve pictures and text when video is too costly. It changes neither peer transport nor the ordinary cast pipeline.

The [progress-aware clips](decisions/024-progressing-clip-downloads.md) exposes local authenticated piece progress without changing the wire format. Idle and total deadlines stay separate, and full SHA-256 verification and complete clip retention still precede playback.

[Automatic match moments](decisions/025-automatic-match-moments.md) keep a bounded private draft ring separate from published clips, source capture separate from coordinator transport, and audio-cue selection separate from content-grounded descriptions.

[Earlier-highlight replays](decisions/026-earlier-highlight-replays.md) bind a bounded authenticated presentation event to an existing signed clip. Presentation identity is separate from clip identity and from automatic retrieval deadlines; original timing and current score remain separate.
