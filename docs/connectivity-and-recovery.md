# Connectivity and recovery

R017–R023 govern peer connectivity. Each participant owns a peer manager; the admission controller decides whether to reserve resources, while the playback controller decides what verified media is useful. ICE connectivity, BT wire establishment, verified media, decoder output and audible/rendered playback are separate checkpoints. Mark 1's controlled helper tests and small TURN probes do not demonstrate public-device or sustained relay capacity ([E009, E010–E013](evidence/mark1-evidence-ledger.md)).

## Before a connection

1. Authenticate room capability and source binding, get candidate peer hints and check a fresh, independently measured relay health report. Reserve any necessary relay budget before issuing short-lived TURN credentials; reject stale/unknown health and expired reservations. Direct STUN candidates remain available when policy permits even if TURN is unavailable.
2. Obtain the current ICE configuration **before creating the peer connection**, including credentials that will remain valid through gathering and connection. Never create a connection with an empty configuration and assume a later change affects initial gathering. If credentials expire or the network changes, get fresh credentials for restart or create a replacement connection. Treat credential issuance as admission, not proof of success.
3. If an optional tracker is deployed, canonicalise its URLs before deduplication (scheme and host case, default ports, path and explicitly defined query policy); preserve security-relevant differences and do not strip credentials into logs. Use versioned peer and session IDs. Room-scoped peer hints and signalling are not proof of media delivery; verify peer authorisation and the encrypted peer channel independently.
4. For a given logical edge pair across all discovery paths, maintain one shared negotiation lock and one pending generation, not one per tracker or object. Successive microtorrents share a bounded persistent neighbour connection through the qualified adapter described in [media](media-and-bittorrent.md); creating a new peer connection or TURN allocation for every torrent is not an acceptable assumed implementation. Deterministic initiator selection from stable authenticated peer IDs resolves glare; cancel/ignore stale offers using generation and tie-break rules. Release lock on completion, explicit cancellation or deadline. Trickle ICE must be supported by both signalling and deployed BT library, tested for early/late/end-of-candidate events; otherwise use a bounded fully gathered fallback, not silent candidate loss.
5. Establish encrypted WebRTC or other qualified BT transport; distinguish direct selected candidate pair from TURN-assisted route. Check BT wire and object integrity before treating the peer as useful. A connected data channel without useful content stays in a probing state.

Source **and source-rooted forwarders** may initiate fallback after failure or inability to establish a useful link. Existing good wires stay open while fallback negotiation proceeds. Rootedness means a fresh verified chain of availability toward the source or a peer holding the required signed objects, not merely a claimed topology; expire hints and prevent cycles. Route choices must avoid depending on a single helper. Cap attempts, parallel paths, connection count, retry rate, queue size and tracker traffic; randomised exponential backoff and cancellation prevent reconnect storms. A control outage does not instantly close a valid established media path, but new credentials and heads cannot be assumed indefinitely.

## Handover and failure

```mermaid
stateDiagram-v2
  [*] --> Disconnected
  Disconnected --> Discovering: authorised join
  Discovering --> Negotiating: candidate and fresh ICE config
  Negotiating --> Connected: encrypted path + BT wire
  Connected --> Useful: verified relevant media
  Useful --> Recovering: path degradation or network change
  Recovering --> Useful: replacement verified and promoted
  Recovering --> Interrupted: no viable path / buffer exhausted
  Interrupted --> Discovering: bounded retry
  Connected --> Disconnected: close / expire
  Useful --> Disconnected: leave / expire
```

On network change, retain current programme identity, epoch, signed head, verified cache, actual playhead and user intent. Obtain fresh credentials and try ICE restart where the selected stack supports it. If unsuitable or unsuccessful, negotiate a replacement in parallel subject to one pending negotiation per logical pair and strict connection/byte/time budgets. Prefer a different supplier or route where possible. Keep an old useful connection until the replacement supplies fresh, verified, relevant pieces; then switch and close the old path. During overlap deduplicate by object/piece identity and bound duplicate traffic. If the old link is dead, report interruption while attempting recovery; make-before-break is a best effort, not zero-loss guarantee.

Playback recovery follows network recovery, rather than a network callback force-seeking the player. Refill a decoder-ready buffer, preserve a deliberate pause or hidden state, and resume only under the user's previous intent and autoplay policy. If the playhead lies outside retained content, offer an explicit jump to the earliest available or live boundary. Small bounded drift correction can use a tested playback-rate adjustment; avoid repeated jumps toward wall-clock live edge. Actual lag may grow during an outage and is reported honestly. Rejoin, user seek, visibility change, audio-only state and absence of connection are separate events.

## Traversal operations

Use stable operator-controlled public relay hostnames, strict certificate verification and automated issuance/renewal with expiry alerting and replacement tests. Run independent relay instances/failure domains and monitor UDP/TCP/TLS paths, authentication, allocation pressure, bandwidth and health-report freshness. A home Mac, router UPnP mapping or a manually renewed certificate is not a production availability dependency. TURN can carry encrypted packets but does not render or authenticate media. Issue scoped, short-lived credentials and revoke issuance when telemetry is stale, capacity is exhausted, certificate checks fail or abuse is detected. Do not log credentials, candidates with private addresses or room secrets. An encrypted 4 KiB bidirectional probe confirms only a route at that moment, not concurrent stream throughput or reserve. Test expiry during negotiation, certificate rotation, relay outages, saturated links and direct-only networks before scaling.

For viewer network recovery, a successful coordinator join is followed by a bounded 15-second peer-path check when the room has members but no usable peer. A healthy empty chat remains connected without a rejoin loop. One recovery episode makes at most six network attempts, with delays of 2, 4, 8, 8, 8 and 8 seconds; verified remote audio transfer renews the retry budget. Picture recovery remains separately limited to three episodes. This is a bounded reconnection policy, not a guarantee of uninterrupted playback.
