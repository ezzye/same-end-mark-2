# Smaller video from a second room member

When the host approves another member to share a tab, that member's browser can prepare a smaller version of its own captured video. The room offers both sizes under one post. The viewer chooses Play, and either version carries the captured audio. Encoding is optional and uses the existing bounded worker. The original remains available if the worker is unavailable or the smaller copy takes too long.

The viewer checks the publisher's signature, the original post and its manifest before choosing a smaller copy. A new description must come directly from the authorised publisher. A viewer that already accepted that description can finish retrieving the bytes from a connected holder after the publisher leaves. A later arrival can still acquire a retained original if a peer holds it and the room has its publication record.

The receiver also checks saved media. On a page reopen, a stored smaller copy of an additional publisher's video needs a matching, independently admitted description before the app can use it again. A fresh offer can unlock those local bytes. Without one, the original has its own recovery path. Room media stays on the participants' devices.

The regression tests exercise three peers, a grant ending during encoding, queued descriptions after revocation, conflicting transfer identifiers, and saved copies. The three-peer component test deliberately removes the original publisher before the receiver requests the smaller copy from a holder.
