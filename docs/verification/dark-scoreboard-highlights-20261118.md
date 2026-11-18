# A native tab with a light-on-dark scoreboard

On 18 November 2026 the released Mac app captured a generated football scoreboard, first HAL 0–0 MAR and then HAL 1–0 MAR. The viewer received no score clip. A second run with the same released bundle and ordinary tab capture recorded the decisions for 23 frames. OCR split the lettering on a single dark scoreboard into several lines. Both a late 0–0 observation and the first 1–0 observation were rejected. The recorder had a time origin, but the detector never asked it for a clip.

The change inverts the colours of a complete dark panel with light lettering in the local OCR image. The broad reader still sees the entire band. The programme pixels sent to viewers keep their original colours. The patch adds no OCR pass and keeps the previous timing, advertising and clip admission rules. When the locator finds two competing dark plates, it marks the band ambiguous.

The production recogniser was checked against 19 generated pictures in Chrome. It read all seven positive cases and suppressed all twelve negative cases, including adjacent replay and statistics labels and two identical scores. A verified local native clip contained both score states. The independent editor read the scoreboard sentence against the decoded frames and found it attributed the change correctly.

The fixture contains generated picture and tone. Real-broadcast recognition, recognition of previously unseen replays, meaningful football action in a clip and human speaker audibility require separate evidence.

The final local app SHA-256 was `14260f5620aa06f08ac074a9643bcad3ff288a71dd1a3dcbc379f9cc2cdb71e4`. A new loopback viewer received a signed 336,331-byte clip covering 16.019 seconds. Get and Play were deliberate. The player decoded 256 video frames and 112,782 audio bytes. OCR on two saved decoded viewer frames independently found HAL 0–0 MAR at 34:25 and HAL 1–0 MAR at 34:36. All 10 peer objects passed integrity checks, and the native browser and its resource sampler were cleaned up. This local check had no publisher injection or debugger logpoints.

## Production and physical Android

Source PR #444 merged as `8fca6ddf6c9f`. Pages commit `b25b39f17b6e` served the pinned app. All 39 listed assets, the previous app and the coordinator configuration passed public readback. The local release checks passed 2,409 unit and integration tests and 75 directory tests.

The Mac hosted a private room on the production site and shared a real Chrome tab playing a generated changing graphic and tone. The Pixel opened the homepage and joined with its private invitation. The programme remained unlisted. Cellular 5G was validated with Wi-Fi off and no USB reverse route before and after playback.

The phone received the automatically published score clip (335,236 bytes, 16.036 seconds). The signed caption said HAL moved ahead on the shared scoreboard, from HAL 0–0 MAR to HAL 1–0 MAR. An altered caption failed signature validation. Get and Play were deliberate, with zero playback before Play. The player decoded 253 frames and 113,290 audio bytes unmuted. Independent OCR of the actual decoded phone frames read HAL 0–0 MAR at 34:26 and HAL 1–0 MAR at 34:36. The receiver verified ten peer objects with zero rejected. Speaker audibility was unassessed. The viewer left the room, the test tab closed and the owned Mac browser and USB settings were cleaned up.

This run qualifies the generated score-change path for this Mac and Pixel. The source graphic and tone do not measure real-match highlight selection, editorial quality over an evening, or performance on iPhone.
