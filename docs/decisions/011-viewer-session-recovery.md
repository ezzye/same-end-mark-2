# ADR-011: secret-bound viewer-session recovery

Status: implemented pilot decision; physical network acceptance remains separate. Extends ADR-004/005 within the isolated family pilot. See the [wire contract, tests and limits](../network-handover-2026-11-02.md).

A viewer changing networks must establish a new usable peer session and reclaim its previous room place. Reusing the shared invitation plus a public peer identity is insufficient authority to evict another member. A new random secret generated before initial join provides a private logical-viewer identity; ordinary invitation authentication remains required. Keeping it stable in that tab avoids stranding the viewer when a welcome is lost. Single-use and exact-member ownership apply to short-lived WebSocket tickets, not to the reusable identity itself.

Cloud replacement consumes the ticket and conditionally replaces the exact prior member/connection in one transaction. The local server offers equivalent authenticated replacement. Atomic membership revisions and bounded per-peer tracking suppress stale membership events. Client retries are bounded, cancellable and preserve playback intent. This restores a viewer session rather than promising seamless make-before-break or universal ICE reachability. No media origin, CDN, disk archive or larger room is introduced.
