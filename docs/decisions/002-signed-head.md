# ADR-002: Signed head and epoch mapping

**Status:** accepted documentation baseline; cryptographic profile and vectors required. **Requirements:** R008, R011–R014, R016.

The authorised source signs a canonical, domain-separated head containing room/epoch, monotonic sequence, expiry, prior digest and bounded object descriptors including BT identity, strong whole-object digest, time, rendition and length. Room authority binds the public key; receivers validate signature, freshness, monotonicity and content, and detect observed forks. An explicitly authorised transition creates a new epoch/key. Metadata may flow through control or peer gossip, not media over HTTP.

A shared HMAC held by all viewers would allow them to forge source messages. Bare BT hashes establish content identity, not source authority. A hash chain alone does not provide consensus, fresh bootstrapping or prevent an authorised source equivocating. Precise canonicalisation, clock skew, key rotation/revocation, ciphertext profile and known-good/bad signature vectors are release gates. Keys and a trusted checkpoint must reach a joiner by an authenticated authority; compromise of that authority remains in the threat model.
