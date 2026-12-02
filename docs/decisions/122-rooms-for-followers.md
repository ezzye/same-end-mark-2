# ADR-122 · Rooms kept off Home reach followers by a private code

28 November 2026. Slice 4 of [a small, friendly network](../goals/2026-11-27-small-friendly-network/README.md). This builds on [ADR-118](118-follow.md) and [ADR-119](119-sealed-requests.md).

## Decision

- A room its owner keeps off Home appears on the Home of each person the owner has accepted, marked "For followers". A follower goes in with one press, by the same sealed request the owner's browser already approves for known followers. Nobody else is shown the room.
- An owner and a follower share a private code that nobody sends. Each has a P-256 sealing key (ADR-119). Either of them can combine their own private key with the other's public key and reach the same secret; HKDF-SHA-256, tied to the owner's and follower's person keys, turns it into an HMAC key. This is the code the owner's browser "hands" the follower on Accept: accepting is what makes the owner's side compute it.
- The follower's public sealing key and a signature binding it to the request travel to the owner inside the sealed follow request. The owner's is already in the signed listing. Each browser saves the other's sealing key beside the name in its follow lists. People who followed before this release gain the key the next time the follower asks to enter one of the owner's rooms, or sees one of the owner's listed rooms.
- From the code comes a handle: the first 64 bits of an HMAC over the day number. It changes every day. While hosting, the owner's browser gives the coordinator today's handle for each follower, at most 100 for a room, with the owner's signature over the room. The coordinator checks that signature, keeps the handles on the room record, and indexes up to three recently published room pointers per handle under its digest. Each pointer expires with its publication.
- A follower's browser asks with an unlabelled list of its handles for today and yesterday, for at most sixteen owners at a time, on a manual refresh and on every third background refresh. The coordinator answers only with rooms whose list holds that handle. An unlisted room takes a request to enter only with a handle on its list. The follower's browser checks the owner's signature and that it follows that owner before it shows the card.
- Removing or blocking a follower drops their handle at the owner's next check while the owner is active. The room leaves the follower's Home after refresh. Requests that have yet to be used can no longer open the room. A later publication does not bring back withdrawn approvals.
- Every room an owner starts is shown to their followers, as agreed for Follow. A room for nobody but people with the link would need a separate setting.

## What the coordinator can and cannot tell

- The request contains rotating handles only. The reader checks a returned handle against its local owner key and verifies the room proof. The coordinator can associate a successful handle with the owner’s publication. Handles queried together and network addresses can be correlated.
- It knows how many followers an owner published handles for. It sees that some browser at some network address holds a valid handle for an owner's rooms, as it already sees which address enters which room. It does not learn which person that is.
- The coordinator stops accepting the handle at the end of the following UTC day, even if the owner never publishes again. A handle lets a browser see the card and submit a sealed request. The owner verifies the follower in its local list and signs the admission.

## Checked against misuse

- The original identity proof remains valid for older clients. The owner saves a follower sealing key only when the new signature verifies and the P-256 key is valid. Someone who names another person's sealing key gains nothing without its private key.
- A removed follower can still compute their handle. It no longer matches anything.
- Requests for a page kept off Home are held on the room itself and need the owner present. `infra/page-directory-requests.mjs` now passes such a page to the room instead of refusing it, which also stops the owner of an unlisted page seeing "Could not check people asking to join".
- The body limit of 2,048 bytes on directory requests sets the limits of 100 handles and sixteen owners.

## Rollout and verification

Deploy the coordinator first. The public list carries `followers: 1` when it supports this, and a browser asks only then. An owner's browser stops publishing for the visit if the coordinator does not know the action. `checks/follow.test.mjs` shows that owner and follower reach the same handle and nobody else does. `checks/room-directory.test.mjs` covers the deployed adapter: publishing, lookup, entry by handle and removal. The browser journey confirms that the follower's keys never reach the coordinator and the room is never in the public list.

**Adversarial review requested:** the static key agreement and handle derivation in `src/follower-rooms.ts`, the `followers`, `followed` and `request` paths in `infra/room-directory.mjs`, and the change to `infra/page-directory-requests.mjs`.

**Changed 2 December 2026 by [ADR-128](128-entry-by-approval.md):** while the owner is away from a lasting page that someone is keeping, a request carrying a published handle is approved at once. With the owner present, the owner's browser still decides.
