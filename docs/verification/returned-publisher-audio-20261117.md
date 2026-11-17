# Saved audio from an additional sharer

## Change and authority

A viewer could retain an additional sharer's verified audio but could not introduce it after reopening, when the original publisher had left. The existing parent and smaller-video commitments did not identify that signed audio asset. The coordinator now keeps an exact signed audio-envelope digest alongside its already committed parent, source identity and grant generation. It stores metadata only; audio still travels peer to peer.

The new `publisherAudioIndex:1` capability negotiates a separately paced audio snapshot. Older clients keep their existing snapshots. New audio commitments require the authenticated current publisher and committed parent; conflicts, expired posts and wrong grants are refused. Snapshots remain below the message-size bound. Restoration checks the signed parent and audio, current source authority, complete bytes and media format. It rechecks authority after asynchronous work. Revocation, room change and storage opt-out cannot resurrect authority. A verified whole audio copy permits parent discovery even without an original or smaller video copy.

Retained audio is announced in `source-retained-audio/1`. Its whole object can be served only under its exact current commitment. This does not authorise a separate fragment manifest. Verified fragments from another independently admitted post still work, including when an object has more than one valid association. A mixed-post regression covers that distinction.

## Browser evidence

The capture-free actual-app check uses four separate Chrome 157 contexts on one Mac. A viewer requests publishing permission and the owner approves through ordinary controls. The test-only fixture supplies generated signed media bytes through the normal publication and commitment paths. The holding viewer saves the AAC audio, then the additional publisher and room owner close. The holder closes too. A newcomer joins with no holders and no audio. The holder then reopens the same room, restores its saved audio with current commitments and supplies the post to the newcomer.

All nine checks passed. The holder had audio but neither the original nor smaller video. The newcomer received exactly 247,887 bytes of AAC, with a matching SHA-256 and one audio track. After a deliberate Play, native audio decoding advanced by 7,850 bytes. No audio began on arrival or recovery, the draft survived, and the post was not duplicated. The browser, contexts, server and temporary resources closed. The resource guard passed; the maximum sampled browser charge was 1,342,461,408 bytes. This is sampled process charge, not a whole-session leak diagnosis.

The first attempt failed in the test's disk receipt lookup: it assumed the publisher's key owned the storage namespace. Additional-publisher audio actually shares the room owner's viewing store. The helper now accepts the owner key explicitly while preserving its old default, with a fake-IndexedDB regression for the distinct publisher and room keys. The second run passed with unchanged production code. Both raw attempts remain in the private operator evidence directory `work/source-audio-n17`.

The full standard suite passed 2,211 tests with no skips. The three focused durable-audio receipt checks, type checking, build and documentation validation passed. The independent critic subsequently reviewed the passing browser and resource receipts and gave narrow release clearance.

## Review and limits

The independent adversarial critic reviewed commitments, current grants, queue/send checks, asynchronous restoration and mixed object associations. No remaining code blocker was identified. Unit inspection stubs do not establish real decoding; the actual browser run above supplies that evidence.

This is generated tone, original parent text and local peer connections. It does not qualify a separate AI-caption recovery path, real capture, separate networks, physical speaker audibility, speech recognition, Editor quality, a whole event or owner acceptance. Capture and physical-phone trials remain paused at the owner's request. The full social-feed acceptance matrix remains open. Release verification is recorded after deployment.

## Published release

[PR #399](https://github.com/ezzye/same-end-mark-2/pull/399) merged as `3ce03b88dd88d4372a7099268fb01a06c40a2efa`. Pages commit `c810837e2e5416745531366ed2ae057425c90899` publishes `app-f9028785dac22ca3.js`. The manifest, all 38 assets and their hashes, the previous fingerprinted app and public service capabilities were verified. Initial reads during distribution saw the previous manifest; the subsequent complete check passed.

The existing AWS stack completed its update. Both Lambda code hashes match package SHA-256 `16513e04c527b070243924004b0c8842ebe8eb958f37c00d987e7cb1e9aa8d6e`. The template and all parameters except the package key were preserved; function and dependent URL/integration physical identities were verified unchanged. The deployment helper initially tried to parse the successful execute command's empty output as JSON. No second execute was attempted: stack events and both package hashes confirmed completion.

Two ordinary Chrome contexts loaded the exact public files, created and directly joined a private room, exchanged messages in both directions, approved an additional publisher through the UI, and checked the conversation layout. The live coordinator advertises `publisherAudioIndex:1` with test mode disabled. Resource checks and cleanup passed. This public check was text and permission only; the four-context generated audio recovery is the pre-release test above. No real capture, phone, speaker-listening or separate-network claim was added.
