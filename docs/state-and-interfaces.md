# State and interfaces

This is a semantic contract for R005, R022–R026 and R036. The machine-readable schemas, examples and version rules accompany this document; schema validation is necessary but never replaces signature, authority, replay, capacity or state-transition checks. All timestamps and duration units must be explicit in contracts. Reject unknown major versions and validate size and nesting before allocation. Compatible additions need a defined version policy; do not interpret absent critical fields as permission.

## Ownership and events

| Interface | Producer → consumer | Minimal contract and invariant |
|---|---|---|
| Join authority | Control → participant | Room, participant, role/scope, source key binding, validity and capability. Authorised actor and signature validation are mandatory. |
| Live head | Source → control/peers → participant | Canonically signed version, room, epoch, sequence, validity, previous digest, bounded object entries and source key. Intermediaries may cache but cannot edit. |
| Media object | Source/peer → peer | Standard torrent metainfo/identity and actual BT piece exchange. A head binds whole-object digest, size, rendition and time interval. Verify before use or onward seed. |
| Peer hint | Control/peer → peer manager | Short-lived authenticated identity, role, topology/cache hints and expiry. Untrusted as evidence of available throughput or source authenticity. |
| ICE configuration | Traversal service → peer manager | STUN and, when healthy/admitted, scoped short-lived TURN credentials, expiry and generation. Fetch before connection creation, and again for restart. Secrets never enter general telemetry. |
| Admission lease | Admission controller → peer/relay | Unique reservation ID, resource and directional rate budget, active/pending state, issuance/expiry and idempotent release. Atomically account for concurrency. |
| Peer status | Peer manager → admission/playout | Selected route type, generation, observed goodput, verified object availability and expiry; distinguish unknown from zero. |
| Playout status | Player → UI/telemetry | Intent, visibility, audio mode, verified contiguous buffer, decode/frame/audio evidence, actual lag, chosen quality and failure reason, each timestamped. |

Each asynchronous event carries session and generation identity. A result for a closed session, older network generation, expired lease or superseded negotiation cannot mutate current state. Events may arrive twice or out of order; apply idempotently and enforce monotonic transitions. Protect all external inputs with authentication, rate, size and resource limits; expiry uses measured clock skew and monotonic local durations. A capability is not a bearer of unlimited resource rights; bind it to room, role, operation, expiry and applicable peer context.

## Orthogonal state

Do not collapse these into a single status value:

- **Membership:** unauthenticated, authorised, expired/revoked or left.
- **Source:** awaiting source, live epoch/head, ended, or unavailable; a control socket does not imply a live source.
- **Connectivity:** disconnected, discovering, negotiating, connected, useful or recovering; direct versus TURN-assisted is an attribute of selected path.
- **Media:** no object, fetching, verified, unavailable or corrupt; per rendition/interval with cache coverage.
- **Decoder/output:** unconfigured, initialising, ready, rendering/progressing, stalled, unsupported or failed. Audio readiness and measured audible/output progression are separate from video.
- **Intent:** playing or deliberately paused, independently of browser permission/autoplay block. Muted, audio-only, hidden/background and disconnected are separate attributes.
- **Playout:** initial buffering, playing, rebuffering, paused by intent, at retention boundary, or ended; actual playhead and current target are values, not inferred from state alone.

```mermaid
stateDiagram-v2
  [*] --> Waiting
  Waiting --> Buffering: authorised source and available objects
  Buffering --> Playing: verified decoder-ready media and play intent
  Buffering --> Paused: pause intent
  Playing --> Rebuffering: reserve exhausted
  Rebuffering --> Playing: useful verified data and play intent
  Playing --> Paused: user pause
  Rebuffering --> Paused: user pause
  Paused --> Buffering: user resumes and data needed
  Paused --> Playing: user resumes and ready
  Playing --> Ended: source ended and buffer consumed
  Rebuffering --> Ended: source ended and buffer consumed
```

The diagram is illustrative, not a single master state machine. Network recovery cannot turn a user pause into play; a visible decoder error does not automatically prove network failure. A disconnected player may still consume verified buffer. A hidden tab may have a working wire but no render progress due to browser throttling. Preserve session, epoch, playhead, intent and verified cache across bounded reconnection. A stale event cannot resurrect a left room. At unavailable retention boundary, ask for an explicit seek rather than repeatedly moving the playhead.

## Head and object contract details

The initial `semk2/1` head uses `version`, `domain`, `signatureAlgorithm`, `roomId`, `epochId`, `sequence`, `issuedAtMs`, `expiresAtMs`, `previousHeadHash`, `sourceKeyId`, `earliestAvailableMs`, `liveEdgeMs`, `ended`, `discontinuity`, `objects` and `signature`. Times ending in `Ms` are integer milliseconds: issue/expiry are Unix UTC, and media time is relative to the epoch's programme timeline. Sequence numbers are nonnegative integers. All JSON integers must stay in the interoperable safe-integer range; a null previous hash is permitted only at epoch genesis. The initial room contains one live programme stream. A head-level discontinuity indicates a source-declared timeline or codec discontinuity at that head, not an automatic authorisation to replace the source key or epoch. `ended` declares the source will publish no further programme media in this epoch. The earliest/live-edge values describe the source's claimed advertised window and are not proof that any peer still holds the objects; entries and window must be internally consistent under the contract.

Each descriptor contains `kind` (`init` or `media`), `renditionId`, `track`, `sequence`, `mediaStartMs`, `durationMs`, `lengthBytes`, `infoHash`, `infoHashVersion`, `sha256`, `codecConfigId` and `initObjectSha256`. An init descriptor has zero duration and `initObjectSha256` set to null; a media descriptor has positive duration no greater than 4,000 ms. The media descriptor binds the init object's SHA-256, except a separately qualified self-contained profile may use null. The digest binds actual initialisation bytes to the codec configuration rather than merely trusting a label. Enforce at most 512 descriptors and 256 KiB per head and 16 MiB per object, before allocating or accepting data. These initial constraints are not measurements or scaling claims.

The signed profile uses Ed25519 over RFC 8785 canonical JSON of the envelope excluding `signature`, with `domain` equal to `same-end.live-head.v1`. SHA-256 digests use lowercase hexadecimal; signatures use unpadded base64url. Validate exact field representations and limits against the schema and actual cryptographic implementation. Authentication of the room-to-key binding precedes head validation. Monotonic sequence and previous hash detect inconsistency within an observed chain but do not by themselves solve new-join freshness or source equivocation. Reject invalid signatures, malformed lengths, unsupported codecs/versions, expired authority, and unauthorised epoch changes.

The source declares discontinuities and end-of-stream; the player never synthesises continuity across an unapproved epoch or codec change. Storage, retransmission and head histories are bounded. Peer-manager measurements are hints with timestamps; admission is responsible for checking freshness and reserves, while playout alone decides whether the media is useful for the current playhead. Trace IDs must be random and short-lived, not personal or room secrets. Contracts require test vectors including canonical signed bytes and invalid examples before implementation or external interoperability claims.
