# ADR-141 · Testing the partial seed in a listed room

15 December 2026

The owner requested a live test of the Bunny helper on sameend.com with a publicly listed room. This extends [ADR-140](140-partial-private-seed.md). Finding a listing conveys no right to join the room, sign an upload or receive the media. Invitations and follower approval work as before. The owner still makes the sharing undertaking. Listing names and any optional public cover remain public.

The coordinator checks the current host capability, the host connection, the undertaking, the listing, active guests and the cleanup lease on each grant. A listed room with one to seven authenticated guests qualifies. Removing the listing from an expanded room stops new grants. An existing signed grant may still work for up to 60 seconds. The original locked private room rules remain in place.

## Checking delivery

The player targets 30 seconds of delay. With two or more guests, automatic placement uses the existing demand estimate. With even one connected guest in a listed room the host can choose **Test Bunny** once per capture. This requests one whole media fragment when the uploader is free and the cumulative one-quarter byte budget permits it. A manual placement counts against the same budget. The peer copy remains available. A failed placement is not retried. The quarter limit applies to attempted uploads by this player. It places no limit on aggregate downloads or cost.

A successful upload increments **sent** on the host. A verified web fragment appended to the viewer's player increments **buffered** there. Either can be zero while peers supply the stream. Neither counter proves that a frame was displayed. During acceptance, check rendered frames independently, cut access to the provider for a test viewer and confirm continued peer playback. Verify removal of the generated listing, storage cleanup and eventual cache expiry. Use generated media only for automated public checks.

A pull address is a temporary bearer link. Anyone who learns it can fetch that fragment while it is available. Provider retention, browser exposure and the limits measured during prolonged upload loss remain as recorded in ADR-140. The operator can disable new grants while keeping cleanup running.
