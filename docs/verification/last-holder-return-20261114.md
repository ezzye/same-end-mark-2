# When the last holder of a video leaves and returns

On 14 November 2026 a receiver in a private Same End room kept a signed post while every member holding its video was offline. The receiver could read the caption, see an earlier chat message and keep its draft. Its post said “Waiting for a peer to offer this video.” The video actions became available again when the remaining laptop with a saved copy reopened the room.

## What the trial required

Four isolated Chrome contexts on one Mac used a local coordinator. An independent publisher captured a moving test picture and generated speech through Chrome’s tab-sharing path. One member saved the video to browser storage. A second receiver learned the same signed post with automatic video preparation switched off. The owner and publisher left and the holder closed its page. There had to be zero connected suppliers throughout an observed absence of at least five seconds. Play had to return within 60 seconds of reopening the holder in the same browser profile. Media retrieval and playback each required their own deliberate click. The driver also checked chat, the receiver draft, matching sender pieces, the original export, the played file, frozen inputs and browser cleanup.

## What happened

The first run stopped when the test tried to read an export from the wrong page origin. Three subsequent attempts stopped in the holder setup after 30 seconds. The nested preparation step had a 60-second allowance, but its caller ended it early. A fifth run completed holder preparation in 41.3 seconds and then inspected membership before the new viewer finished joining. These attempts remain recorded. After the driver waited for the receiver to join, the sixth run passed with the previously released application. The holder was offline for 5.586 seconds. The same clip played 8.115 seconds after the holder reopened its page.

Those attempts also exposed a visible product issue. The receiver could press **Get video** while the same request was already in progress. The updated client immediately shows **Video queued…** or **Preparing video…** for that post. A second request for the same video is disabled during preparation. Other posts and locally available representations remain usable. A failed request can be retried.

On the release candidate, the absence lasted 5.478 seconds. The reopened holder offered the clip after 1.805 seconds. The receiver pressed Get once, saw both preparation states and saw **Play video** become available. Playback started on a separate click, 8.017 seconds after the holder reopened. The receiver displayed 12 frames and advanced 0.473 seconds. Its 416,892-byte file matched both exports. The sender trace matched 36 media pieces totalling 415,750 bytes. Chat still worked afterwards.

The independent critic checked 331 frozen inputs, the receipt, screenshots at four stages, both files and native playback. The Editor found the preparation and ready states legible. The signed transcript omitted the later save in the generated sequence, and the expanded provenance was dense. The Editor examined the picture and words. Audio listening, editorial performance across a match, physical last-holder absence and sustained playback require separate evidence. The caption provider in this fixture was deterministic. The trial made no external model call.

## Reproduction and scope

Use the existing family-pilot additional-publisher browser harness with `PILOT_LAST_HOLDER_RETURN=1`. It uses the generated tab fixture, a real captured video, local ASR and a deterministic editorial response. The private reports are `browser-run-1.json` through `browser-run-6.json` and `browser-integrated-1.json`. Release-candidate app SHA-256 is `3ebe3fc1e32216b7132b14889dad6a1c7a492552fc46de292973beec5cd042aa`.

The room and invitation were current, the copy remained in the returning browser profile, and the holder permitted uploads. This covers one SF-03/SF-04 recovery case. Other networks, longer outages, eviction and expiry have separate acceptance requirements.
