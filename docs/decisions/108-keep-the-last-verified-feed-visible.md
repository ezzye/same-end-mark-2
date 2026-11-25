# ADR-108 · Keep the last verified feed visible during updates

25 November 2026. Amends ADR-096. A changed saved post could disappear while the reader fetched its new words. The four-second replacement deadline could take down the entire saved feed on a weak link. Reopening the peer connection also recreated the view. Finally, a saved transcript could replace a live row that contained a newer sentence.

Use one display record for verified lists, an unavailable list and a confirmed loss of the page. Keep the last verified display on the same room, source and role through a reconnect. Replace changed cards only when their verified words are ready. Retain a live text row while the saved copy catches up. Swap to an alternate clip poster only when the replacement image has decoded. Expire an unavailable list or unreplaced row after two minutes from the first observation. Apply a verified deletion immediately. A refused, missing or conflicting page clears immediately.

The retained view is for reading. A replacement, failed authority check or disconnected browser revokes media actions and transfers. A current post is checked against its signed entry and content hash before a returned read is used. If the same file is verified again, its paused player can resume the viewer’s existing choice at the same position. The last verified revision remains a lower bound across reconnects. Parts continue to use the peer transfer path in ADR-107.

The browser matrix uses unique generated words and a synthetic picture and clip in a lasting page. It tests a real peer reconnection and a signed removal separately from simulated bandwidth and CPU constraints. See the device matrix for coverage beyond that run.
