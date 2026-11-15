# Firefox and missed Editor posts, 15 November 2026

Installed Mac Chrome 156 shared a private test room with Firefox 146.0.1. The original failure in the [Editor checks](editor-desk-mac-release-20261115.md) was reproduced. Firefox sent a final ICE message with an empty candidate. The coordinator rejected it and closed the socket (1008). Passing that message through the existing routing validation kept the same two clients connected. This narrow test did not publish an Editor post.

## Receiving a post missed during an outage

Run `checks/editor-reconnect-browser.mjs` from the family pilot, with an absolute private `EDITOR_REPORT` path. Set `PILOT_BROWSER` to an installed Chrome executable if desired. The local control server and its scripted Editor use fictional words. The Firefox page and its peer connection are real.

The test joined Firefox, interrupted its network and existing connections, and published a signed save post while a second Chrome peer remained in the room. Firefox had zero copies during the outage. With the network restored, the same Firefox tab displayed the missed post once. A newly joined Firefox viewer received the same signature. The recovered viewer also received the subsequent final-whistle post. No coordinator rejection occurred. The first setup attempt omitted the witness and the host correctly declined the test fixture. The run with the witness passed all six checks.

Protocol checks cover a lost acknowledgement, signed correction proofs, a viewer missing intermediate revisions and a late join after withdrawal. Recovery transfers the current signed version. The sharer must still hold the post in its current room. The in-memory Editor history retains up to 200 posts. The trials do not establish recovery after the sharer leaves or a capacity for hundreds of viewers.

An independent critic reviewed queue admission and acknowledgement, replacement of queued revisions, teardown and the same-tab evidence. Tests used no member chat as AI input and no public room data.

The original scripted Editor desk check also passed all eleven checks with Mac Chrome and a Firefox viewer: first post, development in place, separate correction, summary and navigation. The combined release passed 4,163 discovered tests, TypeScript, the build and the documentation verifier.

## Companion attribution repair

Production PR #305 deployed only the commentary gateway. A fresh private room captured a fictional football recording on the Mac. The physical Pixel on Wi-Fi displayed “Green United are attacking, a pass into the box, the goalkeeper makes a save.” Its signed source and the gateway response matched. An independent reader inspected the screenshot and recognised excerpts. The wording leaves the passer unnamed, although the recogniser's commas leave the relationship ambiguous. The test did not measure speaker output.
