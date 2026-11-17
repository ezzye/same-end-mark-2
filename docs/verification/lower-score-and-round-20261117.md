# Reading scores and rounds at either edge

17 November 2026. The host shared a generated tab on macOS. Programme media stayed between room peers.

| Check | Observed |
| --- | --- |
| Generated 1280 × 720 football and boxing graphics | Seven expected readings and seven expected abstentions passed in the owned Chrome browser. These included a lower score and clock, two lower rounds, upper and lower ticker/subtitle cases, disagreeing scores and a mixed score/round frame. |
| Prior release comparison | Applying the b825766 top reader to the same upper OCR text produced 6 of 14 expected outcomes. This comparison reuses the upper-strip OCR output. It does not measure the earlier release’s total capture time. |
| Resource sample | Across 14 pictures, cropping and both recognition passes took 1.93 seconds in total. The browser process snapshot observed 0.193 CPU seconds per picture. It omits processes absent from either snapshot. Production waits at least ten seconds after a completed sample before the next. |
| Native tab and local viewer | The host selected the generated tab through the homepage. The track’s browser-surface flag and capture handle identified that tab. Two samples produced “On screen: Round 4.” The host appended the reading to “I saw the footwork.” The viewer saw the complete message only after the host pressed Post. Replacing the graphic with an upper ticker cleared the preview. Browser cleanup passed. |
| Independent editorial review | The reviewer found a score inside an upper ticker was accepted. The corrected reader passed that exact case and the expanded generated corpus. The reviewer inspected the captured picture and the received draft text. The score sentence now attributes the clock to the picture. This was a reading and visual review. No audible-content judgment was made. |
| Regression checks | The type check and build passed. All 1,976 local tests and 76 room directory checks passed. |

The first two corpus attempts stalled loading the test module. The first needed an external close of its owned browser and failed its cleanup audit, with zero remaining observed owned processes. The second reached its deadline and cleaned up. Fixing the test response body type allowed the 11-case run, followed by the expanded 14-case run. The first full-suite attempt found that the updated control label had lost its explicit link to Editor posts. That disclosure was restored on both host controls.

The first native attempt stopped when its resource sampler returned an incomplete process observation. A second native capture of a flat, generated background with the label in CSS produced no confirmed round before the deadline, despite a live capture. The third used the full, generated lower graphic and passed. Real broadcasters’ graphics, very small type, persistent lookalike tickers and replays remain qualification work. This check did not exercise a provider, a real match, hearing from the device speaker or the 90-minute renewal.

## Production readback

[PR 347](https://github.com/ezzye/same-end-mark-2/pull/347) merged as `fd3a0c19419388b853665a0952c45f5406da701e`. The Pages commit was `89e11c4554ff2a0034e7845097f14d8ecbc47675`. At 01:50 UTC the public checker verified all 38 manifest assets, the previously cached app fingerprint, and both control endpoints. The homepage served `app-944c442d48cd1ad6.js`. The release changed the frontend only.

On the public site, two browser pages loaded the verified app bytes. The Mac shared only the generated tab, identified by a unique capture handle. The lower round appeared after two readings. The host appended it to an existing draft and the second page received “I saw the footwork. The shared picture showed Round 4.” after Post. Replacing the graphic with an upper ticker cleared the preview. Both pages left and owned-browser cleanup passed.

The physical Pixel was visible to the Mac over USB with a cellular route, then required its owner to unlock it. This cannot establish receipt or playback on the physical phone for this release.
