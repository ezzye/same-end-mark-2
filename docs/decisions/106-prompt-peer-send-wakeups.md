# ADR-106 · Wake the peer sender when native buffers drain

24 November 2026. A reader waited 27.7 seconds to start a 1,302,278-byte saved video on the public site. In the reproduced three-browser path, the released build spent 26.5 seconds getting the verified bytes ready for the player. The player began 177 ms after the Blob was created. The author was serving the same new post to two peers, and small bursts of frames were separated by the shared sender's 20 ms polling interval.

Every registered channel can release space in the session-wide byte budget. Use its native `bufferedamountlow` event to run the same scheduler when work is waiting. Keep the polling fallback for partial drains, missed notifications and deadlines. Remove listeners when a channel or its session closes.

Both wake paths apply the existing queue limits, aggregate native byte caps, essential-audio priority, optional peer rotation and current authorization checks. The saved player still waits for the verified signed assets before it mounts, and a user's choice still controls playback.

The same local WebRTC fixture reached decoded picture and sound in 1.9 seconds with the change. The original MP4 hashes matched in both runs. The scheduler tests cover immediate wakeup, essential priority, revoked work and listener removal.
