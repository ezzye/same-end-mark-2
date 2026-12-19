# ADR-152 · Keeping and pairing devices

18 December 2026. See the [short user guide](../edge-room-keeping.md) and [verification plan and results](../verification/room-devices-20261218.md).

**19 December update.** [ADR-154](154-keeper-recovery.md) replaces the status wording and receipt lifetime below. Use **Online** for the owner’s copy check. **Ready** now needs a live visitor.

## The problem

A saved page can outlast a browser connection. The list of posts is signed, the owner key lives in one local profile and the actual files live on participating devices. A link can be valid and still have nobody to answer it. The old separate keeper setup asked a first-time host to understand that distinction before trying it.

## Decision

Put **Keep room** beside the room name and in Room settings. A local switch and, for owners, a pairing button cover two different needs.

* **Keep on this device** pins a reference in this browser's private storage. Home offers **Resume**. Owners retain their existing storage and signing key. A participating viewer chooses to keep the whole available page with the existing storage and forwarding choices. The app asks before changing a previous refusal. Local removals still apply. A device with an incomplete copy cannot report Ready.
* **Pair another device** shows a one-use code. The other browser must explicitly choose to keep the room. Once the owner's screen reports **Ready** and the right count for that device, the owner can leave. The second device still needs power, network access and a running app or tab. Live capture still needs its source. Pending admission requests still need a person with authority.
* A reference and its private proof stay in the paired profile. A refreshed tab uses a session pointer. A freshly opened browser uses **Resume** on Home. A separate optional [headless client](../../apps/family-pilot/scripts/keep-device.mjs) uses the same production UI, a private local profile and a hidden input prompt. No recurring service, exportable owner key or executable JSON file is introduced.

## Admission and removal

1. Only the authenticated owner can create and list pairings. A new offer replaces the unused offer. Each offer has a random 256-bit secret in a URL fragment, a separate random device identifier and a ten-minute deadline. Render the QR locally. Clear the fragment before acceptance. Never send it to a QR service or put it in a search index.
2. A preview does not claim the offer. On successful authentication the coordinator binds the secret's hash to a separate browser session hash in the same membership transition. A later connection must prove both. At most eight devices can be paired per room. Each connected peer uses normal room capacity.
3. Store the grants with private page admission state, across connection renewal. Public listing and search remain opt-in and receive no device state. A paired reader cannot change ownership, issue direct invitations, approve requests, sign a page, or set its visibility. Existing invitations and follows are separate.
4. Closing the code cancels only an unused offer. The owner's **Remove** and the paired device's **Unpair** revoke a bound grant. Removal disconnects that exact membership. A browser at Home can unpair even after the last connection expires. Failure to reach the service can leave a remote grant active after a local forget. The owner can remove it later. Revocation cannot recall bytes that were already saved.

## A meaningful Ready state

The newest coordinator head, signed page, locally stored page and current display must agree. Check each post and all its referenced parts by hash before counting it. Reuse a verified part only while the current store still holds it. Keep normal storage limits, deletion, forwarding and individual post choices. A watcher cannot use a stale count to certify a new revision.

The paired browser sends a receipt over its peer channel. The owner matches the peer against the private device list, compares page hash and total and discards disconnected or stale receipts after 25 seconds. Clear the previous reading when the page changes. This is a point-in-time report by the participating device. It cannot guarantee uninterrupted future supply or prove a malicious peer is storing files.

Connected keepers back off during outages and keep trying while the choice is active. An online notification expedites a pending retry. Leave, cancellation, deletion and loss of permission take precedence. Ordinary guest retry limits are unchanged.

## Consequences

A host can leave one computer running, keep a tab open on another device, or use the existing native companions where appropriate. A regular browser cannot promise to run through sleep or screen lock. Browser eviction, metered access, a full device, privacy controls and network reachability can affect availability. The coordinator has no media backup. A complete copy on another device preserves access to existing posts, with editing authority remaining on the original device.

The [signed-reference experiment](../edge-room-keeping.md#could-a-small-json-file-work) explains why a portable pointer alone cannot solve availability. The [companion download guidance](../edge-room-keeping.md#two-different-trust-checks) distinguishes operating-system checks from signed-page verification.
