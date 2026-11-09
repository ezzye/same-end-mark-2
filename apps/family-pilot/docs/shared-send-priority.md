# Shared sender scheduling

A chat-room session shares one sender arbiter between its audio and object engines. Audio, control and chat channels use the essential class; object-slot data uses the optional class. Optional frames are at most 1 KiB including framing and may enter a native channel only while the aggregate registered native buffered amount stays at or below 2 KiB. Essential traffic has separately bounded headroom. No fixed network rate or claimed physical bandwidth is inferred.

The arbiter bounds registered peers, channels, pending entries, pending bytes and native handoff. It checks current ownership before handoff, preserves each channel's order and rejects overload, stale work or timeout. Chat's synchronous result is true only after native send. Room message budgeting and its separate retry limits continue to apply. WebSocket coordination is outside this scheduler.

This is scheduling before native handoff: bytes already passed to SCTP, the operating system or network cannot be preempted, and native buffered accounting does not prove physical delivery or available capacity. Audio may still fail if the path cannot carry it. This change does not establish continuous playback, network or device acceptance, full-match operation, adaptive renditions or director behavior.

When a channel is retired, its last known native buffered upper bound remains
charged as historical, unconfirmed handoff for the rest of the session. It is
not treated as delivered or reset when a channel is replaced. At 256 KiB of
retired debt, new channel registration stops. Existing channels can still add
debt when they close, so this threshold is not a hard cap on the final debt.
Below the threshold, new channels can recover against their active native
limit; this does not establish that the old transport or physical path drained.
An unreadable backlog blocks new admission. The combined 576 KiB admission
limit covers pending, active-native and retired bytes observed by the arbiter.
It does not bound external changes to native backlog or physical network queues.
The accounting ends with the session and is not a durable delivery confirmation.

A transfer cancellation drains already wire-owned queued frames before its FIN
barrier; it does not discard them and reuse the generation. If that drain cannot
finish within the existing bounded cancellation deadline, the engine closes the
link instead of claiming a clean cancellation. Unsent jobs are rejected when
that link or the session closes. Actual handoff and remote FIN acknowledgment
remain distinct from physical delivery.
