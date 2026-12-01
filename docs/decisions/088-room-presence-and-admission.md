# ADR-088 — Room presence and admission

The owner wants to see how many people are in each listed room and how many connections their device has made. The earlier eight-person room limit is superseded for Live Rooms.

A person counts once their browser has joined the room, including the host. A second browser joining separately counts as another participant. Opening Home or a listing alone adds nobody. The directory shows this headcount beside the room. Inside a room the heading also shows the number of peer connections established from this device. Peers can still be connecting after the server has admitted them. An unknown count is labelled unavailable. Polls preserve invitation drafts.

Room admission, participant discovery and one-to-many delivery must include members beyond the original group of eight. Large memberships and identity histories travel in pages. Limits on a wire frame, queued work and simultaneous repairs remain in place to protect chat and media delivery. Real capacity depends on each browser, the sharer's uplink and the room's peer connections.

The browser regression is `apps/family-pilot/checks/live-room-presence-browser.mjs`. It starts with a host alone, joins nine guests, checks every header and the directory, exchanges chat in both directions across the group, then checks departure and removal of the listing. Hosted coordinator fixtures separately cover paginated membership and reconnects.

**Changed 1 December 2026 by [ADR-127](127-private-by-default.md):** a room has four device slots until its owner gives the undertaking and eight after it. The headcount, the peer-connection count and membership paging stay as described here. The browser regression now joins seven guests in an unlocked room.
