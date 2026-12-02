# ADR-063 — Listed rooms can be joined from the homepage

Status: proposed implementation, 15 November 2026. Local checks do not establish deployment or owner acceptance.

When a host saves a new listing, the form explains that anyone on the homepage can join, up to the room limit, unless shared links are disabled. The new client explicitly signals that choice. Older approval-only listings, including ones that already have a private shared link, stay approval-only until the host saves the listing using the new form. A cached older client cannot grant this consent merely by saving the old form.

A direct-entry card links to a room-name URL without a capability. A visitor follows it into the listed room as a viewer, without a request or approval. They can post as a participant; sharing their own screen still requires the existing separate publisher permission. Playback remains a deliberate choice. A listed room whose host has disabled shared links keeps the invitation-request and approval flow. Mixed listings describe each route rather than claiming all rooms are open.

The directory returns a listing-specific admission capability, distinct from private shared links. Hiding a listing, disabling links, changing the listing, or the host disconnecting prevents a new visitor from using that listing capability. A copied room-name URL therefore no longer admits a new visitor after hiding. Private links intentionally shared inside the room remain valid after hiding until separately revoked. An already admitted viewer can continue or resume using their own bounded session credentials; an unused or other session cannot. Listing credentials alone cannot create a durable private link before joining. As with any open room, a joined member can deliberately share an in-room link while shared links remain enabled.

Local coverage includes consent with old clients and pre-existing private links, direct entry, publisher-authority separation, opt-out approval, hide and revoke, stale tickets, and session resumption. The isolated Chrome/Firefox journey checks direct entry and chat, the copied room-name URL after hiding, and the approval path when links are off. This does not prove public deployment, physical-device acceptance or remote-network playback.

**Replaced 2 December 2026 by [ADR-128](128-entry-by-approval.md):** a listed room no longer opens directly. Its card offers Ask to follow and the sharer accepts each person.
