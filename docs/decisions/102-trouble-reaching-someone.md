# ADR-102 · Report sustained room send delays

24 November 2026. Queue overflows and expired updates triggered a room-wide banner that stayed after the queue recovered. A burst or an expired frame can occur while the room is connected and other updates are going through. A chat post can still show its own delivery status and retry.

Keep the queue limits and existing retry behaviour. Record the result of each actual attempt to send a queued frame. Show an inline notice in the room header after 20 seconds of repeated refusals for the same peer, with less than two seconds between attempts. A locally accepted send clears that peer's delay. The notice describes send progress because the local browser does not know whether a peer received a given frame.

Expire the evidence when attempts stop. Clear it when a chat lane changes, a peer leaves, the coordinator connection closes, or the room ends. Individual queue failures stay visible in the connection diagnostics. **Check connections** opens **Connection and transfers** from the room header. The existing reconnect controls and automatic repair are available when the local session loses its connection.

The queue tests cover transient congestion, continuous refusals, recovery, independent peers, and removal. The browser check uses the normal room and composer with the host's test browser refusing writes to one isolated guest. A healthy guest continues receiving chat.
