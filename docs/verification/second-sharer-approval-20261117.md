# Approval feedback for a second sharer

A viewer in an unlisted room requested permission to share a tab. On the previously published frontend, the host approved the request and the viewer's Share your screen button appeared. The same panel continued to say “The owner must approve before you can share.” The previous wording also remained visible after withdrawal and manual rejoin. The observer inspected the rendered text and controls on two regular browser pages on one Mac. It did not press the screen capture button, publish media, contact DeepSeek or post to a social site.

The test follows a viewer's request through approval, withdrawal, another request, rejoin and entry into a different unlisted room in the same viewer context. Receipt of a request by the host is tested through the host's own approval control. The viewer's message acknowledges that it requested sharing. It does not promise the host has received the request. Permission and actual capture remain separate.

An independent reviewer found two further stale states. Expiry of an idle grant needed to notify the view. Multiple request clicks while the first action was pending could leave an error after that action succeeded. Review also covered a retry immediately after completion, capture errors, a late result after a permission transition and a room change.

The initial deployed baseline and first local candidate did not finish the last room-change step. Leaving returned the host to Live rooms and the test had assumed the Home action would already be visible. Those two runs give evidence only for the observations each recorded. The check was adjusted to take the ordinary Home navigation before creating a second room.

## Final candidate

The second viewer on the Mac saw these status and action pairs. The browser reused the same viewer context for both rooms.

| Transition | Status | Available screen action |
| --- | --- | --- |
| Join | Ask the room owner to approve your screen sharing. | Request |
| Send request | Sharing requested. Waiting for approval. | Request |
| Host approves | You can now share your screen. | Share |
| Host withdraws | Ask the room owner to approve your screen sharing. | Request |
| Request again | Sharing requested. Waiting for approval. | Request |
| Manual rejoin | Ask the room owner to approve your screen sharing. | Request |
| Enter second room | Ask the room owner to approve your screen sharing. | Request |

The two-browser check passed all seven transitions, with no page errors. Its browser, viewer context and local coordinator were cleaned up. The independent reviewer checked all previously raised cases against the final code and results. The focused automated checks exercised the expiry watchdog with an invalidated grant, overlapping clicks, a fast rejected retry followed by approval, external capture errors and late completion after a grant and withdrawal. This is separate from watching a physical phone or waiting through a natural expiry.

An initial full suite run had three packaging failures because the isolated build lacked the pinned speech-model chunks. After restoring the existing verified model and rebuilding, the type check, application build, all 1,999 standard tests and all 76 directory tests passed.

## Public release

[PR #355](https://github.com/ezzye/same-end-mark-2/pull/355) merged as `6af5efb6`. The public Pages release `cfce58bf` serves `/app-e5e69b8a256727f5.js`. The release test fetched all 38 files, the previous cached viewer bundle and the live room and commentary configuration. This frontend change did not require a coordinator deployment.

Both pages loaded the expected published application script. On www.sameend.com a Mac host and a second browser page saw the expected controls and messages through all seven steps in the table. The host could act on the request. The approved viewer saw Share your screen and “You can now share your screen.” Withdrawal restored the request action. The same viewer entered a different unlisted room with fresh permission wording. Browser cleanup passed. No screen capture, provider call or social publication was part of this permission test.

The separate physical Pixel attached over USB had a cellular route but remained locked at preflight. These browser results do not establish a new physical-phone result. The [prior Mac-to-Pixel trial](mac-pixel-natural-renewal-20261116.md) documents a real cellular session through renewal.
