# ADR-086 One shared tab per room

The owner is the only person who can supply a programme tab. A guest can watch, post, reply, reconnect and forward verified host media. Sharing a file out of a room still follows the host’s separate export consent. The room keeps its signing identity when the host reconnects or shares a replacement tab.

The coordinator drops support for guest publishing and retires old grants and commits while keeping those sockets available for chat. A current client admits programme posts signed by the owner. An older client can temporarily retain what it had already received. Historical evidence about guest publishing describes the earlier product.

The host reports an accepted tab and an explicit or browser-reported stop on its authenticated control connection. Updates have a per-connection sequence. Renewing the socket reasserts the current state. Cancelling the first chooser leaves a new text room available. A fresh visit after a stop lands on Home. When the last sharing host has disconnected, Home offers a retry. The coordinator can recognise departure once it observes the disconnect. Existing viewers retain chat, verified copies and session recovery.

Update, 21 November 2026. A host can share a room for chat throughout their connected session. Stopping tab capture ends the programme feed and leaves the room open to eligible newcomers. After a room has shared a tab, fresh visitors whose host is away are directed to Home. A room that has only been used for chat keeps its existing invitation semantics. Previously admitted guests retain their own recovery rights.

On the sharing laptop, the programme is audible while the host chats or browses. During an audible video or audio post, the post takes the speakers. Pausing, ending or muting the post restores the programme. The host browser locally monitors the captured sound when it confirms native tab playback suppression. On a browser that cannot confirm suppression, the app keeps the native programme audible to prevent competing outputs. Speaker selection never changes the audio track sent to viewers.
