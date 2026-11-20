# Saved audio on publisher index updates

The 20 November Mac replay of a saved Spain–England programme found a repeated rise in recorder lag after the coordinator returned its post and representation indexes. Shifting three refresh timers moved the stalls by the same intervals. Each refresh reread approximately 54 MiB of audio, counting repeated reads of the same clips. The largest audio delay in the last 30 minutes of play was 8.57 seconds.

The frontend now checks the keys for the current room before reading saved audio. A verified page copy can be offered to a replacement peer engine from memory. A missing copy goes through the existing signature, object integrity and media validation path. A restore batch that changes the feed renders once. Picture refreshes and ordinary user interactions remain independently observable.

## Recovery checks on the Mac

- 103 focused checks passed across the disk store, migration, audio assets, publisher control, source hub and failed-read recovery. Type checking and the build passed.
- In disposable Chrome profiles, a viewer received signed audio from a peer, persisted mute and position, encountered an injected IndexedDB read failure, retried with the sharer absent, played the recovered AAC on request and deleted its copies on opt-out. All nine checks and cleanup passed. The unchanged application passed the same journey with its earlier disk-read seam.
- An independent storage probe inserted a legacy row and then replaced it with another valid row at the same key from an older writer. The new row survived the old expiry and was removed at its own expiry. A stale row that conflicts with a current signed commitment can be reconsidered after two minutes and a refresh. A new commitment or a successful write on the page clears that wait.

The native recovery checks use generated media on loopback. The real-time full-programme comparison and public deployment require their own run records.
