# Audio head queue recovery experiment

A deterministic test uses the production room-message budget and live-audio room with signed source heads and a stubbed object peer. With the engine send blocked, the queue accepted a current head, then expired it after ten seconds. Before this change, reopening the send path and ticking the room did not produce another head. The same test now covers a current legacy head and a terminal rendition head. This demonstrates a possible metadata loss, not the cause of a particular live incident.

The queue reports valid expired frames to the room. Immediate admission failures and valid late expiry schedule a bounded, paced retry of the exact current signed audio head. A peer has at most one retry per legacy or rendition profile. Superseded, expired, unsubscribed, removed or inactive-session heads cannot be resent. Admission remains local and does not prove receipt. No media is fabricated, no retention window or playback cursor is changed, and an actually missing source object remains missing.

This evidence uses a stubbed peer transport and does not establish recipient playback, exact return after a clip, real-network reliability, device acceptance or recovery from a genuine gap in captured media. Browser and network qualification remain separate.
