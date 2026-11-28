# ADR-123 · Tell me: a notification when someone you follow starts a room

28 November 2026. Slice 5 of [a small, friendly network](../goals/2026-11-27-small-friendly-network/README.md). This builds on [ADR-118](118-follow.md), [ADR-119](119-sealed-requests.md) and [ADR-122](122-rooms-for-followers.md).

## The check that came first

The question was whether a browser's notification address can pass through the coordinator without being stored.

- A browser cannot send to another browser's push service itself. On 28 November 2026 the push services of Chrome, Safari and Edge refused a request from a web page (no cross-origin permission); only Firefox's allowed it. A server has to forward the message.
- A server can forward without storing. The address and an already encrypted message arrive in one request, go out in one request, and only the room’s bounded send counter is written.
- The message can be encrypted in the owner's browser. `checks/tell-me.test.mjs` reproduces the worked example in RFC 8291 byte for byte with the browser's own cryptography.

So the answer is yes, with one cost the owner of the site accepted: the coordinator sees each address in passing, every time an owner starts a room, and can see which owner it came from.

## Decision

- **Who holds the address.** A follower's browser subscribes to its push service and gives the address to each owner it follows, sealed to that owner's sealing key and signed with the follower's person key. The owner's browser keeps it beside the follower in its follow lists. The coordinator has no list of addresses.
- **How the address reaches the owner.** When the follower's browser sees a live room from an owner it follows, and that owner does not have its current address, it leaves a sealed note on the room (`tell`). The owner's browser is told a note is waiting at its next check, collects it (`tells`), and the coordinator deletes it in the same step. The owner normally polls every ten seconds. Up to 24 sealed notes wait in a separate room-session queue. Each expires logically after five minutes. Collection deletes the queue in the same transaction. If the host never returns, DynamoDB physically deletes the expired item asynchronously. The local server holds its queue in memory. A visitor who still sees the room refreshes the handover after two minutes. A room kept off Home takes a note only with one of its followers' handles.
- **Telling followers.** When an owner starts a room, their browser signs a short message (owner key, room, title, time), encrypts it to each follower's address under RFC 8291, and hands each one to the coordinator (`notify`). The coordinator checks the caller is the room's host, that the address belongs to a known push service, signs the request for the push service (RFC 8292) and forwards the bytes. It records only a count, at most 150 for a room.
- **Once.** A new host session can announce a room again after twelve hours. Continuous hosting does not open a second announcement window. Within a ten-minute window the browser retries transient failures at most once a minute and tracks delivery per recipient, up to 100 recipients. If the provider accepted a send and the response was lost, a retry can reach the device again. Notifications for the same room use one tag. The room a follower was looking at when their note arrived is not announced to them.
- **What the follower sees.** The notification worker checks the owner's signature and that this browser follows them, then shows "Ada started a room" with the room's title, using the nickname saved in this browser. Anything that fails those checks shows "Same End: A room has started." Every push shows something, because browsers withdraw permission from a site that receives a push and shows nothing.
- **Stopping.** Turning Tell me off ends the subscription; the push service then tells each owner's browser the address is finished and it is forgotten. Unfollowing or blocking an owner replaces the subscription, so the address that owner holds stops working, and the owners still followed are given the new one. An owner who removes or blocks a follower forgets their address with them.
- **A service worker returns, for notifications only.** `/notify/sw.js` has scope `/notify/`, which holds no pages. It has no fetch handler, no cache, and does not claim clients. The worker at `/sw.js` that retires the old one is unchanged.
- **Installable.** The page gains a web manifest and icons so it can be added to a Home Screen. On iPhone and iPad this is required before notifications can be asked for; the switch says so there.
- **Off by default, twice.** Notifications exist only when the coordinator has a signing secret (`PUSH_VAPID_PRIVATE_KEY`, with `PUSH_CONTACT`). It then publishes the matching public key in `/api/config`, and only then does the page show the switch. Each person turns it on themselves, from one press, under People.

## What the coordinator can and cannot tell

- It sees a follower's address only inside an owner's `notify` request, for the length of that request. It can therefore tell that the browser at that address follows that owner. It keeps the clear address in memory while making the request to the push service. The application writes neither clear endpoints nor message payloads to its database or logs.
- It cannot read a notification, or a sealed note. It never receives the keys that open either.
- It holds one long-lived secret, the signing key. Someone who took it could sign requests to push services, but could notify nobody without an address and that address's keys, which live only in owners' browsers.
- The push services (Google, Apple, Mozilla, Microsoft) see that the site sent a browser a message, and when. They cannot read it.

## Checked against misuse

- The relay accepts only `https` addresses on the known push services' hosts, with no port, credentials or redirect, so it cannot be pointed at another address.
- Only the host of a live room can send, and a room can send 150. The normal client sends only to accepted followers with an address on file. The coordinator authenticates the host and bounds the sends. The receiver checks the signature against its own follow list. The coordinator cannot independently match an encrypted payload to a follow relationship.
- A note for one owner cannot be opened by another, or replayed to one: the owner's key is in the signed words and in the encryption. A saved revocation timestamp prevents an old note replacing a newer decision for a current follow. After removal and reacceptance, checks against the new follow time have a five-minute clock-skew allowance.
- Visitors with access to a listed room can leave sealed notes. They are dropped when opened, because only a follower's address is kept; 24 can wait and the owner's browser clears them at each check.

## What was not possible to verify here

A headless browser cannot subscribe to a real push service. `checks/tell-me-browser.mjs` stands in for the push service with a local server and gives the decrypted message to the real worker through the browser's developer protocol. Delivery through Google's, Apple's and Mozilla's services to a real phone and desktop must be checked after the secret is set.

## Rollout

Deploy the coordinator first, without the secret: nothing changes. Then the site. Then set the secret and contact; the switch appears. Removing the secret hides it again and stops all sending. Changing the secret ends every existing subscription: each browser subscribes again the next time it is opened with Tell me on.

**Adversarial review requested:** `infra/push-relay.mjs` (the host allowlist and signing), the `tell`, `tells` and `notify` paths in `infra/room-directory.mjs`, `src/tell-note.ts`, and `assets/notify/sw.js`.
