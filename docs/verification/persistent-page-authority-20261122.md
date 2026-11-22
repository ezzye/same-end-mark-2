# Persistent page identity, admission and pruning checks

22 November 2026. Local development checkout, Node 24.13.0 and headless Google Chrome 156.0.8078.82 on macOS. The cloud adapter used its transactional test store. No AWS stack or live public room was contacted.

## Browser journeys

Both commands below start a disposable loopback coordinator with no external ICE servers. Each run creates separate Chrome profiles for the owner, an existing visitor and a fresh visitor. The browser's Home controls create a named page, close its owner tab, reopen the saved page and verify that the private invitation is identical. The original owner then closes their profile. The fresh visitor sends a new chat message and the remaining participant sees its exact text.

- `node checks/lasting-page-entry-browser.mjs` opens the fresh visitor's private invitation.
- `node checks/lasting-page-entry-browser.mjs --listed` opts in to a public Home card and verifies that its entry grant differs from the owner's private invitation. The fresh visitor opens the ordinary public-room URL while only the existing visitor is still present.

Both passed against the integrated web feed. An earlier integrated run joined successfully but hid the newly received guest message because the offline owner had not added it to the page. The live-row change and both subsequent browser runs confirmed the correction. The browser runs cover admission and text exchange. Keeper archive reconstruction and individual media playback have separate checks.

## Signed authority and recovery

`checks/persistent-page-coordinator.test.mjs` covers byte hashes, key-derived IDs, canonical object hashing, ordered membership, signed Keep and session state, signed asset hashes and creation times. It rejects duplicate IDs and changes to the signed content, wrong public keys, mismatched observed heads, invalid owner proofs, cross-room challenges, used challenges and expired challenges.

Two simultaneous valid but divergent writers have one winning successor. Stale and skipped revisions fail. Retrying the accepted revision is idempotent. An owner with a valid prior registration receipt can restore the signed disk revision to a coordinator that lost its room row. On an existing room, a stale owner cannot replace the accepted head. The DynamoDB command fixture verifies that durable heads omit the TTL attribute while transport records retain it.

The local HTTP test uses authenticated filesystem snapshots. It restarts the coordinator, reads the accepted revision, reopens an admitted viewer WebSocket without a host, lists the page, quits with every socket closed, and checks the cold directory. With no participants it returns an offline card and zero participants, and publishes no entry grant. The fixture then expires its disposable transport, restarts again and renews an existing public grant using the separate durable listing state.

## Adversarial review

The reviewer traced the public directory grant through epoch creation and socket admission. Public grants remain distinct from the private invitation and cannot open another room. Withdrawal removes the card and disables its entry grant. Relisting issues a different grant. A remembered viewer session previously provided a second route to resume an obsolete directory grant at the signaling layer. Persistent-page socket admission now checks current grant validity independently. Ordinary short-lived rooms retain their previous resume policy.

The reviewer traced a kept object from its signed manifest entry through the peer grant, descriptor and chunk sender. The request and grant bind the peer, room, head, logical target and chunk. The peer engine checks permission when sending queued pieces. An existing grant previously stayed usable for a queued transfer after a newer head had been observed. The synchronous check now rejects grants for any head other than the latest observed commitment. `checks/kept-page-replica.test.mjs` verifies that another peer cannot use the grant and that the original peer loses it on the next accepted head. Remote peers observe revisions by announcement or refresh. Retained copies on devices outside the app's control cannot be recalled.

The store validates a received object's hash and checks that the current signed manifest authorizes it before committing it. A sparse replica can keep a signed manifest while some content is still missing. Reads of missing content return an empty result that permits another peer to supply it. A browser may use temporary memory for this visit or persist copies if the viewer opts in. The review identified a missing call to clear a viewer's disk copy on opt-out. The UI now calls the browser purge path, while the replica storage test verifies removal from IndexedDB.

## Reproduction

From `apps/family-pilot`, run `npm run check` and `npm run build`. The combined authority, replica, AWS adapter, local restart, directory, room access, links, owner storage and playback authority command passed 123 tests.

```sh
node --test checks/persistent-page-coordinator.test.mjs checks/aws-control.test.mjs checks/room-directory.test.mjs checks/room-access.test.mjs checks/public-room-link.test.mjs checks/local-room-restart.test.mjs checks/owner-room-store.test.mjs checks/social-playback-authority.test.mjs checks/kept-page-replica.test.mjs
```

Real AWS conditional writes, externally hosted public URLs, TURN, cellular networks and Windows devices were outside these fixtures. Public directory presence indicates connected participants. Content availability still depends on the particular copies each participant holds and chooses to serve.
