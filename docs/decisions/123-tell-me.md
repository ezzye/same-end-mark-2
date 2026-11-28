# ADR-123 · Tell me: a notification when someone you follow starts a room

28 November 2026. Slice 5 of [a small, friendly network](../goals/2026-11-27-small-friendly-network/README.md). This builds on [ADR-118](118-follow.md), [ADR-119](119-sealed-requests.md) and [ADR-122](122-rooms-for-followers.md).

## The check that came first

The question was whether a browser's notification address can pass through the coordinator without being stored.

- A browser cannot send to another browser's push service itself. On 28 November 2026 the push services of Chrome, Safari and Edge refused a request from a web page (no cross-origin permission); only Firefox's allowed it. A server has to forward the message.
- A server can forward without storing. The address and an already encrypted message arrive in one request, go out in one request, and nothing is written.
- The message can be encrypted in the owner's browser. `checks/tell-me.test.mjs` reproduces the worked example in RFC 8291 byte for byte with the browser's own cryptography.

So the answer is yes, with one cost the owner of the site accepted: the coordinator sees each address in passing, every time an owner starts a room, and can see which owner it came from.

## Decision

- **Who holds the address.** A follower's browser subscribes to its push service and gives the address to each owner it follows, sealed to that owner's sealing key and signed with the follower's person key. The owner's browser keeps it beside the follower in its follow lists. The coordinator has no list of addresses.
- **How the address reaches the owner.** When the follower's browser sees a live room from an owner it follows, and that owner does not have its current address, it leaves a sealed note on the room (`tell`). The owner's browser is told a note is waiting at its next check, collects it (`tells`), and the coordinator deletes it in the same step. A note waits about ten seconds; at most 24 wait on a room. A room kept off Home takes a note only with one of its followers' handles.
- **Telling followers.** When an owner starts a room, their browser signs a short message (owner key, room, title, time), encrypts it to each follower's address under RFC 8291, and hands each one to the coordinator (`notify`). The coordinator checks the caller is the room's host, that the address belongs to a known push service, signs the request for the push service (RFC 8292) and forwards the bytes. It records only a count, at most 150 for a room.
- **Once.** A room is announced once, and again only after twelve hours for a lasting room its owner comes back to. The room a follower was looking at when their note arrived is not announced to them.
- **What the follower sees.** The notification worker checks the owner's signature and that this browser follows them, then shows "Ada started a room" with the room's title, using the nickname saved in this browser. Anything that fails those checks shows "Same End: A room has started." Every push shows something, because browsers withdraw permission from a site that receives a push and shows nothing.
- **Stopping.** Turning Tell me off ends the subscription; the push service then tells each owner's browser the address is finished and it is forgotten. Unfollowing or blocking an owner replaces the subscription, so the address that owner holds stops working, and the owners still followed are given the new one. An owner who removes or blocks a follower forgets their address with them.
- **A service worker returns, for notifications only.** `/notify/sw.js` has scope `/notify/`, which holds no pages. It has no fetch handler, no cache, and does not claim clients. The worker at `/sw.js` that retires the old one is unchanged.
- **Installable.** The page gains a web manifest and icons so it can be added to a Home Screen. On iPhone and iPad this is required before notifications can be asked for; the switch says so there.
- **Off by default, twice.** Notifications exist only when the coordinator has a signing secret (`PUSH_VAPID_PRIVATE_KEY`, with `PUSH_CONTACT`). It then publishes the matching public key in `/api/config`, and only then does the page show the switch. Each person turns it on themselves, from one press, under People.

## What the coordinator can and cannot tell

- It sees a follower's address only inside an owner's `notify` request, for the length of that request. It can therefore tell that the browser at that address follows that owner. It does not store or log the address, and it never sends one to anybody.
- It cannot read a notification, or a sealed note. It never receives the keys that open either.
- It holds one long-lived secret, the signing key. Someone who took it could sign requests to push services, but could notify nobody without an address and that address's keys, which live only in owners' browsers.
- The push services (Google, Apple, Mozilla, Microsoft) see that the site sent a browser a message, and when. They cannot read it.

## Checked against misuse

- The relay accepts only `https` addresses on the known push services' hosts, with no port, credentials or redirect, so it cannot be pointed at another address.
- Only the host of a live room can send, and a room can send 150. An owner can only reach followers who gave them an address.
- A note for one owner cannot be opened by another, or replayed to one: the owner's key is in the signed words and in the encryption. An older note never replaces a newer one, so a replayed "stop" or old address is ignored.
- A stranger can leave notes on a listed room. They are dropped when opened, because only a follower's address is kept; 24 can wait and the owner's browser clears them at each check.

## What was not possible to verify here

A headless browser cannot subscribe to a real push service. `checks/tell-me-browser.mjs` stands in for the push service with a local server and gives the decrypted message to the real worker through the browser's developer protocol. Delivery through Google's, Apple's and Mozilla's services to a real phone and desktop must be checked after the secret is set.

## Rollout

Deploy the coordinator first, without the secret: nothing changes. Then the site. Then set the secret and contact; the switch appears. Removing the secret hides it again and stops all sending. Changing the secret ends every existing subscription: each browser subscribes again the next time it is opened with Tell me on.

**Adversarial review requested:** `infra/push-relay.mjs` (the host allowlist and signing), the `tell`, `tells` and `notify` paths in `infra/room-directory.mjs`, `src/tell-note.ts`, and `assets/notify/sw.js`.
