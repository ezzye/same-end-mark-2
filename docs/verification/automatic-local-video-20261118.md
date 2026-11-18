# Playing a saved highlight on a phone

A viewer may already have the complete original when another peer offers a tiny version of the same highlight. The feed offers Play because a copy is on the device. The Automatic setting used to look at every advertised tiny version on compact screens and slow connections, even after finding compatible complete local copies. The selector regression reproduced this on the released code.

Automatic now chooses among the compatible local files first. If one is tiny, a phone can use it. If all suitable copies are remote, a phone still prefers tiny, subject to the existing comparison of partly saved files. Best available picture can still request a higher quality file. A viewer who already pressed Get keeps that transfer when they press Play on the same post.

This change applies to the first choice of a representation. A saved picture of a clip or partial file does not establish a complete playable local copy. The app still reads and verifies the selected asset through its normal playback path.

## Regression checks

The new tests exercise compact screens, slow-connection and data-saver hints, and low measured throughput. They include a complete local original, a complete local intermediate copy, and an incompatible local file. Existing checks cover the explicit picture preference and a cheaper partly saved file. The candidate passed all 2,444 standard tests and all 75 directory checks.
