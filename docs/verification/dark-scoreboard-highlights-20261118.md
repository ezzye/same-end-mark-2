# A native tab with a light-on-dark scoreboard

On 18 November 2026 the released Mac app captured a generated football scoreboard, first HAL 0–0 MAR and then HAL 1–0 MAR. The viewer received no score clip. A second run with the same released bundle and ordinary tab capture recorded the decisions for 23 frames. OCR split the lettering on a single dark scoreboard into several lines. Both a late 0–0 observation and the first 1–0 observation were rejected. The recorder had a time origin, but the detector never asked it for a clip.

The change inverts the colours of a complete dark panel with light lettering in the local OCR image. The broad reader still sees the entire band. The programme pixels sent to viewers keep their original colours. The patch adds no OCR pass and keeps the previous timing, advertising and clip admission rules. When the locator finds two competing dark plates, it marks the band ambiguous.

The production recogniser was checked against 19 generated pictures in Chrome. It read all seven positive cases and suppressed all twelve negative cases, including adjacent replay and statistics labels and two identical scores. A verified local native clip contained both score states. The independent editor read the scoreboard sentence against the decoded frames and found it attributed the change correctly.

The fixture contains generated picture and tone. Real-broadcast recognition, recognition of previously unseen replays, meaningful football action in a clip and human speaker audibility require separate evidence.

The final local app SHA-256 was `14260f5620aa06f08ac074a9643bcad3ff288a71dd1a3dcbc379f9cc2cdb71e4`. A new loopback viewer received a signed 336,331-byte clip covering 16.019 seconds. Get and Play were deliberate. The player decoded 256 video frames and 112,782 audio bytes. OCR on two saved decoded viewer frames independently found HAL 0–0 MAR at 34:25 and HAL 1–0 MAR at 34:36. All 10 peer objects passed integrity checks, and the native browser and its resource sampler were cleaned up. This local check had no publisher injection or debugger logpoints.
