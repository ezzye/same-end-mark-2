# ADR-119 · Seal the requester's browser identity

28 November 2026. This accompanies [ADR-118](118-follow.md) in the first Follow release.

## Decision

- The person store adds a P-256 ECDH key pair beside its Ed25519 signing key. The private keys are non-exportable. Existing saved people gain a sealing key in place in the version 1 database. Both tabs and releases can still read the same person store.
- An owner signs their listed room ID and public sealing key. Visitors obtain the advertised owner identity from the authenticated Same End directory on first contact. They check its signature and, for later automatic admission, match its signing key against their saved follow. The directory is trusted to give the genuine listing and the coordinator still controls room admission.
- For each follow request, the requester generates a fresh one-time key pair and a high-entropy room receipt. Their browser derives an AES-256-GCM key with P-256 ECDH and HKDF-SHA-256, binding it to the room. It encrypts the requester's signing key and a proof over the room, the receipt's SHA-256 commitment, and the submitted nickname and note.
- The coordinator stores the ciphertext, the ephemeral public key, and the hash of the receipt. The receipt is presented as a bearer credential over HTTPS. The owner receives its hash in authenticated review, opens the envelope and verifies the requester's proof before offering a follow decision. A repeat of an outstanding receipt commitment is refused. The owner signs a separate confirmation over the same room and receipt commitment, which the coordinator returns to the requester through authenticated status.
- The coordinator sees the listing's owner keys, public room details, the nickname and note on the request, and its timing and status. It receives no stable requester signing key in the follow protocol and keeps no following lists. Nicknames, notes and other metadata can still identify or link requests. A changed listing on first contact depends on the same directory trust as any other room listing.
- An old or unsupported browser can still use room-only requests with a listing that has no verified owner identity. If a known owner's request cannot be sealed or verified, it cannot confer a follow. An old owner client can approve the room alone; a current requester needs a valid owner confirmation to save the follow.

## Rollout and verification

Deploy the coordinator before the web client so it preserves the sealed fields and receipt commitments. Existing room-only approvals and receipts remain valid. `checks/follow.test.mjs`, `checks/person.test.mjs`, and `checks/room-directory.test.mjs` cover key persistence, proof binding and receipt-scoped responses. The browser journey checks the directory messages for encrypted envelopes and the absence of stable requester identities.
