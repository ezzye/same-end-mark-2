# ADR-039 — A lean-back stream with stable pictures

Status: isolated implementation candidate. The released app remains unchanged until qualification and publication. The first full component run passed 1,551 checks with types, style and documents; subsequent critic-led corrections still require a fresh full run and native qualification. Owner acceptance is pending.

## Experience

The viewer joins once and follows the room. Live programme sound carries the timeline between videos. A video that receives sustained attention in the readable scroll area plays automatically when verified media and bandwidth permit. Prominent Play video and Listen to clip buttons are no longer required on every card; optional manual choices remain in secondary details. Explicit pause and mute remain authoritative.

Every video or replay card has a permanent picture area. It shows a validated associated thumbnail when available and a local neutral placeholder otherwise. The single actual player occupies that same reserved area; starting, stopping, switching or waiting for a peer must not collapse it or create a second stacked picture. The fallback does not pretend to be a frame from the programme.

Loaded pictures remain attached to valid retained cards. New arrivals, scrolling, an unrelated feed render and same-room reconnection do not remove them. A picture can still be unavailable before it arrives, and expired/replaced metadata or a genuine room exit releases it.

## Sound and attention

Joining establishes viewer sound intent and uses that actual interaction to request native playback where supported. The sharer's local delayed monitor stays muted by default, because the source programme already has sound. A viewer can mute or pause without later arrivals or reconnection silently undoing that choice.

Browser sound permission remains a separate state from data availability or decoder readiness. [Chrome's autoplay guidance](https://developer.chrome.com/blog/autoplay) allows audible autoplay after interaction with the origin; [WebKit's policies](https://webkit.org/blog/6784/) also document gesture and visibility restrictions. Neither source establishes behavior on every current device. A blocked start has one active recovery action, rather than a repeated prompt on every card. A rejected automatic video start restores live sound under the original live intent, while preserving pause, mute and token ownership.

The focus selector must have one deterministic winner, dwell/hysteresis and a stable card identity. It cannot scroll the page to satisfy its own observation. A late fetch or play promise cannot start an obsolete/offscreen selection. Reading, typing, controls, hidden pages, fullscreen and manual playback intent require explicit treatment. A finished clip must not restart merely because a new render observes the same card. Deliberately leaving a card and returning may replay it, while remaining on the same card must not create a loop. These policies are checked separately from native visibility and actual media rendering.

Live, video and optional audio-clip sound continue through the existing exclusive playback coordinator. Earlier sound-only highlights do not automatically interrupt usable live sound. A failed or unavailable transfer is labelled; focus does not create network capacity or bypass the critical-audio delivery gate. Programme times stay estimated and distinct from a supplied match minute.

## Picture lifetime and resource bounds

The picture viewer uses the existing sixty-four-still room bound, validated JPEG dimensions up to 640 by 360 and encoded size up to 48 KiB. The maximum encoded-image payload is approximately 3 MiB. Fully decoded RGBA pixels can reach approximately 56.25 MiB before Blob, decoder, native surface and other browser overhead; encoded-byte counts alone are not RAM qualification.

Automatic admission considers all valid retained pictures within the existing adaptive policy. It does not evict a shown picture merely because four newer targets exist. At capacity it stops admitting new pictures rather than repeatedly discarding and downloading them. Cache identity includes the accepted signed card; replacement and expiry revoke the corresponding object URL. A displayed local Blob does not by itself advertise a seedable peer object.

Display validity is separate from connection readiness. `suspend()` cancels pending work and retries with generation fencing while retaining valid URLs and the user's automatic-picture preference. A successful same-room reconnect explicitly restores that preference. A different room, full leave or page teardown uses `clear()` and revokes the URLs. Late downloads or bitmap decoders cannot install pictures after invalidation, and an unresolved operation retains its work slot until it actually settles.

## Qualification

The first picture-module patch passed twenty focused checks. Independent actual-module checks verified delayed replacement and detached access/clear behavior. App lifecycle wiring is still required: merely adding `suspend()` cannot repair an application that continues to call `clear()` on reconnect. The focus author initially inspected the pre-application picture version; the applied module already separates retained metadata from connection readiness, so no blanket pruning waiver was added.

Required evidence includes full component/type/style/document checks; actual Join-only native sound under a gesture-restricted browser; two genuine signed P2P clips and pictures; trusted scrolling without per-card Play/Listen clicks; stable media-area geometry before/after loading and player movement; native finite completion and return to live; no unwanted loop; pause/mute authority; and same-room reconnection retaining usable pictures. Evidence must identify the actual card, source, object hashes and current-run moving media, rather than a boolean standing in for delivery. Layout and content screenshots are reviewed independently. Physical listening, separate-home devices/networks, full-match stability and owner enjoyment remain separate.

The earlier transcript-led event-selector implementation remains isolated and unreleased while this user-prioritised usability feature is completed. Its module/provider results are not qualification of this branch or of a superb football experience.

The independent critic reproduced an unfinished automatic clip becoming permanently consumed after focus moved away. The corrected module permits deliberate re-entry; the test that previously expected refusal was replaced. The picture fallback is now an embedded neutral SVG image in the permanent slot, labelled as an unavailable preview until an associated verified still arrives. These module observations do not establish browser visibility or audible playback. A first private native-driver draft was rejected before execution because several predicates could accept weak evidence, and its injected audio routing altered the sound-permission path being tested. That draft remains unrun; a separate corrected driver and independently reviewed local operator are required.
