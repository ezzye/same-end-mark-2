# ADR-154 · Reconnecting a keeper and checking visitors

19 December 2026. Amends the device status and receipt timing in [ADR-152](152-keeping-and-pairing.md).

A laptop woke up with a complete copy and an apparently open socket. A new visitor could not connect. We need two separate observations.

* **Online** requires a current, verified copy and a recent response from the room service on this authenticated connection. The owner can see that the other device is Online through a matching receipt on its peer link. The receipt expires after 18 seconds.
* **Ready** on a keeping device also requires a fresh reply from a visitor with the same signed page. The visitor’s peer link must be connected with chat and object channels open. An ordinary reader responds. Owner, paired and actively keeping pages do not. No visitor or an empty room stays at Online. An older reader that does not understand the check cannot establish Ready.

The keeper probes one reader at a time over the existing encrypted peer channel. Each question carries a fresh random ID and the current page hash. Accept a reply only for that peer, ID and page within four seconds. Recheck after four seconds. Evidence expires eight seconds after the question, or earlier on departure, changed copy, interruption or loss of a required channel. A receipt cannot start playback. Ready describes a recent working path to one visitor. It cannot guarantee admission, network traversal or playback for everyone.

While keeping, ping the room service every twelve seconds. A response has six seconds to arrive. After a suspension, a timer gap of ten seconds or a clock reversal, discard old evidence and check again. A silent socket triggers the usual authenticated reconnect. Respect cancellation, expiry, unpairing and access denial. Keep working peer lanes during a recoverable interruption only until their authority ends or the new membership takes over.

No extra service, stored visitor record or media upload is involved. The room keeps its listing choice. [Recovery tests and limitations](../verification/keeper-recovery-20261219.md).
