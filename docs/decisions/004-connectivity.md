# ADR-004: Health-gated traversal and dynamic admission

**Status:** accepted documentation baseline; representative network qualification required. **Requirements:** R017–R023.

Acquire fresh health-gated TURN credentials before creating each connection; a direct route may still be attempted if no relay is admissible. Qualify trickle ICE, serialise negotiation globally per edge pair, deterministically resolve glare, and canonicalise tracker URLs. Both source and rooted forwarders can initiate fallback without discarding healthy edges. Network change uses fresh credentials and ICE restart or a bounded replacement before retiring a working path.

Admission uses current measured peer goodput, rooted cache, CPU, memory and headroom and separately accounts for TURN pending and active allocations, reserved versus actual bandwidth, and capacity health. A tiny probe or allocation quota is not proof of sustained streams. Rejecting stale health can reduce reachability, but prevents issuing unsafe capacity promises. Test forced relay, automatic fallback, certificate renewal, credential expiry, health staleness, overload, cancellation, duplicate attempts and physical handover before scaling. TURN is infrastructure-assisted, never a direct path.
