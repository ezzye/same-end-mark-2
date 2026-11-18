# Optional cloud preparation and peer video ladder

Release qualification, 18 November 2026. The owner authorised release if materially better, followed by production phone testing; temporary AWS tests are capped at $5.

The earlier 18 physical Android trials used the same 20.118-second native Same End clip. At 0.8 Mbps application-payload pacing, median first picture was 3.507 seconds for the original, 3.994 including new cloud preparation, and 1.717 for a prepared copy. The original had median 9.259 seconds of later waiting; smaller routes had none. At 2 Mbps medians were 2.332, 3.191 and 1.311 seconds, without stalls. Original: 1,961,382 bytes; tiny: 709,430 bytes. Fresh cloud processing lost every matched first-picture comparison. Cloud work is therefore optional background preparation; the original remains immediately available. These are paced peer component trials on physical cellular Android, not production full-app acceptance.

The tested release required the publisher to enable preparation. The subsequent new-room default enables preparation on a configured service and remembers an explicit off choice. One tiny copy is requested per original, with AVC/AAC validation before upload. The publisher verifies the result and signs the parent-linked representation. Viewers fetch media only from peers, including TURN when needed. Browser storage can retain and forward either copy. A failed child retries the current signed original once, preserving playback intent and expiry authority.

Cloud admission uses a dedicated CAS state table, filtered durable outbox, FIFO queue, global limits of 100 jobs and 512 MiB input/day, publisher/room limits and queue-depth backpressure at 10. Worker concurrency is one. S3 lifecycle schedules deletion after two days; physical expiry is asynchronous. Broker serving respects room/clip authority; already-issued URLs expire independently. Alarms have no subscribed notifications.

The local full-app test uses real Lambda, S3, SQS and DynamoDB with direct dispatch deliberately disabled: the stream outbox alone starts conversion. Ordinary room creation, opted-in preparation, signed announcement, selected tiny download/retention and decoded playback passed. Viewer made no cloud-media requests. This is one-Mac browser evidence. An earlier test pressed Get after metadata but before the holder claim; the original was correctly chosen. The corrected test waits for actual peer availability, without adding an application wait.

Integrated main through 27aeb25, preserving saved preparation choices, two-supplier recovery, score highlights and selected-post sharing. TypeScript and build passed. Full suite: 2,402 tests, with one stale fallback assertion corrected for the deliberate-request option introduced on main; all 30 focused fallback tests subsequently passed. Private raw evidence stays outside source control. Public rollout and physical post-release acceptance must be recorded after they occur.

## Final public Android acceptance, 18 November

PR #439 corrected the physical phone's Chrome Data Saver hint overriding an explicit Best available picture choice. The final source suite passed all 2,406 tests. All 39 public assets matched app-11d0b2395e9b26a5.js; the initial backend hashes and resource identities were previously verified.

One matched ordinary-app Get/Play pair used the same 22.23-second captured football clip on the physical Android phone, with validated cellular, Wi-Fi off and no reverse USB route before and after. The original was 2,167,128 bytes at 640x360; Get-to-first-picture was 32.849 seconds and Play-to-first-picture 0.261 seconds. Tiny was 783,987 bytes at 320x180/15 fps; respective times were 14.151 and 0.147 seconds. Both ended with advancing frames and decoded audio, no later waiting, and independently verified stored part hashes. This is one pair, including driver interaction time, not a stable timing average or the earlier progressive-playback experiment.

The tiny file survived actual phone tab closure/reopening and its hash was rechecked. After the publisher left, a new Mac viewer downloaded that same file from the phone and played to the end: 14.298 seconds Get-to-first-picture, no later waiting. No phone cloud-media request was observed. Phone preferences, the USB forward and the temporary awake setting were restored. The driver had previously mistaken Leave room (which deliberately deletes room copies) for tab closure; those failed attempts are preserved separately.

The standalone private HTML report opened successfully; Save HTML and forced Share-file download fallback both produced usable HTML. Native share-sheet completion, human visual/listening preference, iOS and broad network reliability remain unqualified. Detailed private receipts remain outside the repository.

## Owner feedback

On 18 November the owner tried **Play tiny** and reported that it was good. The report did not specify the device, network, or whether sound was heard in that trial.
