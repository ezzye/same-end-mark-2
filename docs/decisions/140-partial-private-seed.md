# ADR-140 · Partial live seeding for private rooms

15 December 2026

[ADR-141](141-public-bunny-test.md) extends eligibility for the owner’s public test and records the new verification control.

The owner requested a private pilot of a short-lived Bunny seed alongside peer delivery. This is a narrow exception to the peer-only live media rule. The browser starts with a 30-second target. The room keeps its normal admission limit. When the coordinator is configured, the helper is on automatically. It can place no fragments at all.

## Eligibility and data

The production coordinator requires an open, unlisted, locked private room, a valid host capability, an active host and two or three authenticated guests. It checks again on each request. A host can continue with peers alone when the helper is absent, denied or unavailable. A grant already issued can last up to 60 seconds.

The helper can receive selected on-air media fragments with muxed programme sound. Initialisation stays on peers. No invitations, chat, membership lists, individual calls, preview feeds or saved clips are sent to Bunny by this path. Browser connections expose network information to the provider. An exact signed descriptor identifies the expected media. Its hash-based pull address acts as a bearer link. Anyone with the address can retrieve a copy while it is available. Expiry does not erase copies a recipient already made.

The coordinator signs the exact length, type and SHA-256. No storage password is sent to a room. The published site's connection policy permits the configured pull host and London upload origin. A scheduled sweep checks the live prefix every minute. Objects become eligible for deletion after three minutes. Cached copies can last longer. An unsuccessful sweep cannot renew the 90-second signing lease. Operators can set WebSourceEnabled to false to stop new grants while retaining storage settings and cleanup.

## Delivery

A forwarding viewer can take the first peer copy. For ordinary work with several suppliers, the receiver weights its choice by estimated transfer time and current load. Urgent holes take priority. The host estimates demand left after reserving one stream for original delivery, allowing ten percent headroom and accounting for peer supply. It can divert at most a quarter of captured media bytes to the store, including unsuccessful reservations. There is one active upload and no repeated placement of a fragment. The cap does not bound aggregate downloads. On failure, stop using the seed for that capture and release the normal peer path. Verify content and the active capture before inserting bytes into the peer cache.

## Pilot limits

The 30-second laboratory comparison had 214 complete pairs out of 216. The revised player improved startup on average. When host upload was severely interrupted, eight of 24 revised rooms froze, compared with none on the reference. The encoder target also fell in that condition. A prolonged shortage of upload remains a problem for receive-only rooms. The pilot accepts these limitations for incremental testing. It carries no claim of statistical equivalence or qualification for larger rooms. Automatic extra delay, the alternate late-join order and the emergency video controller are excluded.

Use generated media to check the actual store, the default path in a private room, rejection and fallback, and cleanup. Keep the existing peer system available independently of the operator's choice of provider.
