# ADR-118 · Follow: an owner accepts a person once

28 November 2026. Part one of Slice 3 of [a small, friendly social network](../goals/2026-11-27-small-friendly-network/README.md). This decision is released together with [ADR-119](119-sealed-requests.md).

## Decision

- A listed ask-first room advertises the owner's signed browser identity. Home shows **Ask to follow** and explains that acceptance also covers later ask-first rooms from the same owner. A listed room without that identity continues to offer a room-only request. Rooms with open admission still offer **Join room** directly.
- **Accept** saves a verified requester in **Following you** and approves the room. The owner's browser signs a confirmation bound to that request. The visitor stores **You follow** only after checking the confirmation against the owner and receipt held on their device. First-time visitors choose when to enter the approved room.
- **Ignore** declines the request. **Block** declines it, removes the person as a follower, and records their browser key in **Blocked**. Requests from that key are turned away automatically when the owner's browser next checks them. A new browser identity can ask as a stranger.
- On a later ask-first room, a known follower sees **Join room**. The one press sends a sealed request and enters upon verified approval. The approving owner browser must be present and able to read its list. Browser polling and peer connection setup affect the wait.
- People offers **Remove**, **Unfollow**, and **Unblock**. Remove stops later automatic approvals by the owner. An already admitted session, a pending room approval that was already issued, and a direct invitation have their own admission rules. A removed visitor may still see the shortcut until they unfollow; their next request needs the owner's decision.
- The browser keeps relationship lists in a separate IndexedDB database. It refreshes durable state before automatic decisions so that a removal in another tab takes effect. Failure to read or save the required state prevents automatic approval or a new follow. Handling a previously accepted visitor receipt is atomic and cannot restore a follow the visitor already removed. Each browser profile has its own keys and relationships.

## Scope

Part one covers requests from listed rooms. The follow-from-room flow, Follow back, eviction from an active room, and posting media only after acceptance belong to later work.

## Verification

`checks/follow.test.mjs` covers browser storage, receipt-bound confirmation and the People actions. `checks/follow-browser.mjs` covers request, confirmation, reload, one-press entry to a second room, Block, Remove and Unblock across browser profiles. `checks/join-requests-browser.mjs` covers Ignore and approval after the requester closes their tab. Older requests keep their room-only flow in the coordinator tests.
