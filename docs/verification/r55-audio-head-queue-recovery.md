# Audio head queue recovery experiment

A deterministic test uses the production room-message budget and live-audio room with signed source heads and a stubbed object peer. With the engine send blocked, the queue accepted a current head, then expired it after ten seconds. Before this change, reopening the send path and ticking the room did not produce another head. The same test now covers a current legacy head and a terminal rendition head. This demonstrates a possible metadata loss, not the cause of a particular live incident.

The queue reports valid expired frames to the room. Immediate admission failures and valid late expiry schedule a bounded, paced retry of the exact current signed audio head. A peer has at most one retry per legacy or rendition profile. Superseded, expired, unsubscribed, removed or inactive-session heads cannot be resent. Admission remains local and does not prove receipt. No media is fabricated, no retention window or playback cursor is changed, and an actually missing source object remains missing.

This evidence uses a stubbed peer transport and does not establish recipient playback, exact return after a clip, real-network reliability, device acceptance or recovery from a genuine gap in captured media. Browser and network qualification remain separate.

## Negotiation follow-up

Four additional before/after tests use the production room queue and both actual receiving room modules. Separately holding an audio hello, audio rendition subscription, clip rendition hello, or clip rendition acknowledgement until queue expiry prevented the receiving room from accepting the modern audio head or the signed small-clip rendition. Each test passed after the bounded retries were added. The peer transport remains a stub. A recovered clip acknowledgement is followed by a current inventory because an earlier child card can arrive before the receiver has negotiated it.

Pending negotiation retries are paced and scoped to the active peer and session; an unchanged audio subscription is retried only after rejection or queue expiry. Separate focused tests cover subscription replacement, peer removal, and an invalid clock. Existing head tests cover current legacy and terminal rendition expiry, admission rejection, pacing, and source replacement. These tests do not establish recovery of missing captured bytes, exact return after a sounding clip, or recipient playback on real devices.

## Chat interruption and re-ready

Two production-queue tests discard the queued clip-rendition hello or acknowledgement as chat readiness is lost, then re-ready both existing room peers. Before this follow-up the receiver did not select the signed small rendition; afterward both cases pass. Re-ready and duplicate hellos are coalesced and paced per peer, with pending work removed on peer removal. A parent-bound signed child may arrive before its acknowledgement; after both capability hellos it is validated with the existing signature, identity and expiry checks rather than discarded. These are simulated peer tests and do not establish the cause of the phone incident or playback on a device.

## Current baseline: audio re-ready

A production-queue test also discards an admitted, still-valid terminal rendition head on chat loss, before queue expiry. On the previous implementation the viewer did not receive that head after both peers became ready again. On re-ready the current peer now permits the current rendition to be offered again under its existing per-profile pacing and validity checks. The receiving room accepts the same signed terminal head in the test; repeated ready calls remain paced. Separate receiver tests cover an invalid then recovered clock, expired modern metadata, and a replaced capture. These use a stubbed object peer and do not prove playback or the cause of a phone incident.
