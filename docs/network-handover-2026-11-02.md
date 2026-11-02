# Viewer recovery after a network change

The owner reported working Android, Windows and MacBook playback, then an Android Wi-Fi-to-5G transition stuck at “Finding a usable peer path”. Closing the browser and reopening the same invitation on 5G succeeded. The baseline has no automatic viewer recovery; ready coordinator membership can also remain after silent transport loss. Controlled tests reproduce full-room rejection and repeated ordinary joins consuming stale places.

## Contract

`GET /api/config` advertises optional boolean `viewerResume`. Older clients and coordinators remain compatible; a missing capability retains manual behavior. An updated viewer generates one random 256-bit `viewerSessionKey` before joining and keeps it only in memory for that invitation. A replacement invitation or explicit Leave clears it; manual Rejoin of the same invitation reuses it. Normal invitation authentication is required separately. The secret is not put in a URL, peer list, diagnostic snapshot or persistent storage. It is a reusable logical-viewer identity, not a single-use capability. The server retains its hash. Hosts cannot use it to replace a host.

For cloud control, the optional key is sent in the authenticated same-origin socket-ticket request. The ticket binds the room, source key, profile, viewer role, origin, hash and exact expected old connection/member (or exact absent state). Ticket issuance does not replace membership. The one-use ten-second WebSocket ticket is consumed in the same compare-and-swap transaction that removes the exact old member and connection and creates its successor. A full room may replace that viewer without admitting an additional place. Concurrent or stale tickets cannot replace a later member; an expected old member that has disappeared causes rejection, requiring a fresh ticket. The local ticketless server performs the equivalent secret-bound replacement during authenticated join. Room and invitation expiry remain enforced.

Ready membership changes receive an atomic room revision. A welcome establishes a snapshot floor; the client retains bounded per-peer revisions/tombstones so a delayed old join cannot restore a departed peer while an out-of-order event for a different peer remains usable. At 256 tracked entries it tears down instead of silently continuing an incomplete membership view. Late disconnects from the old connection cannot remove its replacement.

## Client behavior

Recovery is viewer-only. Reported interface changes, unusable peer paths and closed room sockets schedule a fresh authenticated session. Network-quality estimate changes alone do not restart an otherwise usable supplier. Optional browser network hints are supported by peer/socket failure handling. The app coalesces recovery and permits three attempts, delayed two, four and eight seconds. A joined socket without a usable supplier has a fifteen-second path deadline. Failure ends with a manual join option.

Pause and forwarding choices survive recovery. Leave, Cancel, manual Rejoin, another invitation and page exit invalidate stale work; an old completion cannot resurrect the previous viewer. The attempt allowance resets only after a thirty-second stable observation with verified object progress and, when playback is intended, native frame/playhead progress. A browser may still require the viewer to press Play. The source keeps control of capture.

## Evidence

The frozen candidate passed type checking, building, 386 unit checks and 46 control/authority checks, including the actual local-server full-capacity socket test. The independent critic reviewed source, ownership, room replacement, delayed messages and retry/intent cases.

The same-Mac native baseline reproduced a stalled viewer: after injected peer loss its picture plateaued at 110 frames for 1.521 seconds, stayed flat for another 1.8 seconds, created no new socket, and retained the held-open old socket/member.

With the candidate, the Android-hint viewer created one new socket, replaced the exact stranded member and kept the room at three participants. Over a subsequent 2.506 seconds it presented 75 frames and verified two more objects; decoded synthetic tone was observed. The other viewer advanced 182 frames. A desktop context with no Network Information API reconnected while remaining paused (zero playhead movement), then presented a frame after explicit Play. Leave during a pending recovery created no new socket. All recorded source/build/browser/runner hashes stayed unchanged and both owned-browser audits recorded normal exit, profile removal, no signals and no remaining observed processes. The executed private runner and committed copy are byte-identical.

These are generated-media, injected-fault tests on one Mac with Android hints and an autoplay override. The native test has three participants; full-eight replacement is separate coordinator evidence. Physical Android, a real Wi-Fi-to-5G switch, Windows hardware, actual listening and full-event reliability remain manual acceptance. A path that remains reported connected but stops supplying media still lacks a dedicated stall watchdog. No 100-viewer claim, TURN rollout, Mark 1/router change or paid cloud-browser test is part of this slice.

## Release and manual acceptance

PR 25 merged as `58a097438ea84a628ce8aec416f7ce2d0cbca016` and is deployed to the existing metadata-only service. The clean merged build matched all 1,649 reviewed inputs using the frozen installed dependencies (not a fresh dependency installation). The actual downloaded Lambda archive matched all three reviewed runtime files; the served index and app matched, and config advertised `viewerResume: true` with the same eight-participant limit.

The focused public metadata check replaced a still-open viewer twice using the same logical viewer key. Each replacement received a new member identity, saw only the host as its other peer, and the service closed its old socket; all owned sockets then closed. The ordinary public picture/sound check passed all twelve playback intervals and twelve source-health intervals, with zero unexpected HTTP requests and normal owned-browser cleanup. Its ordinary-mode ending establishes source Stop and capture cleanup, not an additional native-drain or physical-audibility claim. No paid browser computers were created.

 Refresh host and viewers, start a new ordinary-mode cast with preview off and use its new invitation. On Android, switch Wi-Fi to 5G without closing the tab; check that picture and sound return. Repeat while paused and try Leave during recovery. The private hosting link stays separate from room invitations.
