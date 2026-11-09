# Audio fetch rollover decision

An audio fetch may finish after its exact source-signed descriptor leaves the
current head during a normal rollover. Permit that already-authorized fetch to
complete within the original head's expiry and a 12-second deadline, provided
the room, epoch and generation are still current. The peer engine continues to
verify object bytes and enforce its transfer cancellation rules. A newly
started fetch still requires membership in the current signed head.

At most two in-flight fetches may reserve at most 1 MiB in total. Deadline,
caller cancellation, epoch replacement, room close and observed head expiry
abort the engine's signal. A reservation remains charged until the engine
actually settles, including its cancellation cleanup. If an engine fails to
settle, capacity remains held rather than being reused without a bound.
Only a confirmed clean peer-engine cancellation at the internal deadline is
reported as a retryable availability failure. Caller cancellation remains a
cancellation, and independent or uncertain failures are not reclassified.

The signed descriptor and room establish authority; a supplier provides
availability. A supplier leaving after bytes have been verified does not make
those bytes untrusted. An unfinished transfer still follows the engine's peer
closure behavior. The lease neither extends a sender's serving authorization
nor retains an old object for a new request.

This addresses the observed post-fetch rollover race only. It does not explain
the earlier waiting period, prioritize audio over clips, prove sound continuity
or qualify a device, network or full-match experience.
