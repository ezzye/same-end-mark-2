# Which goal clips still contain the finish?

16 December 2026. [ADR-146](../decisions/146-keeping-the-finish.md) covers the cut and the scorer. The reference build was `ce3d59a5976125836e42a0197db533ecfcca016b` with app SHA-256 `eecd9f3c02c65187bed896139dd5bb81e6661258ed68c68284de34ca83d86e5f`. The final local source was `bb5ca5a76f29ba78020d6b8458d9d096e8e77b1c` with app SHA-256 `915a51fbc16316fe893b3fb119f18a203a5c1a0b1e1e577f253ef664134ded7f`. Browser checks below used Chrome for Testing 156.0.8078.4 on one Mac, isolated profiles and local connections. Times are UTC.

## Separating recognition from export

An earlier two-laptop run on the reference release missed a late goal on the first pass. Playback of the second showing included the finish before the score changed. The host had reported a rejected clip. We do not know which cue or packet caused the omission. These experiments test two independent risks.

### Can the exporter keep play around a known cue?

Use the second recording from the [delayed scoreboard fixture](match-action-and-follower-entry-20261216.md), with a successful cut first. Change the media clock to start the next passage at 4,070 seconds. Supply the same scoring call in both controllers. Keep a clean control. Move the decode timestamp of one fragment forward 50 milliseconds in each of eleven further cases. Indices are one-based media fragments, excluding the initialisation object. Re-run with the same inputs. At 22:22 the final comparison gave these results.

| Condition | Prior release | Revised cut |
| --- | --- | --- |
| Unchanged recording | 1 of 1 | 1 of 1 with sound |
| Sound at fragments 4, 5, 6, 18 or 19 | 1 of 5 | 5 of 5 with sound |
| Sound at fragment 12 or 13 | 0 of 2 | 2 of 2 with a no-sound label |
| Picture at fragment 4, 5 or 19 | 1 of 3 | 3 of 3 with sound |
| Picture across the finish at fragment 13 | 0 of 1 | 0 of 1 |
| Total | 3 of 12 | 11 of 12 |

Each emitted clip used one publication allowance. A rejection used none. All 14 outputs across the two runs decoded to the end. Compare seven greyscale samples at one-second intervals centred on the known finish. Search at 25 frames per second. Require a median correlation above 0.96, the centre at least 0.92 and five of seven above 0.92. All emitted clips matched. The eleven revised cuts retained at least 11.72 seconds before the finish and 8.30 seconds after. Their media payloads also matched the earlier run used in the browser. These are deliberately chosen faults on one sequence. They cannot estimate success across different goals.

A smaller reproducible check uses generated moving test patterns and sound. In `apps/family-pilot`, run `node --test --test-name-pattern="the goal selector" checks/clip-window-source.test.mjs`. The other checks in that file exercise track identity, clock changes and invalid inputs. The context tests cover cancellation, a break during a failed cut and consecutive failures. An earlier version allowed the failure during a break to retire the recorder. That regression now has a check.

### Can a late panel still select the right action?

The host tab stayed hidden through the run ending at 22:38:27. Play the recorded sequence three times with the scoreboard change delayed by 3, 12 and 25 seconds. Leave the first reader request unanswered. The scoreboard reader restarted once. With transcription and the hosted writer disabled the follower received 11,279 frames and chose Play separately on three signed videos. The checks used the same reference frames and complete offline decode as above.

| Panel delay | Duration | Finish in clip | Frames at last sample | Dropped frames |
| --- | --- | --- | --- | --- |
| 3 s | 38.07 s | 29.68 s | 938 | 0 |
| 12 s | 38.09 s | 21.84 s | 940 | 1 |
| 25 s | 38.07 s | 7.92 s | 935 | 1 |

## What arrived on the post

The signed fixture used the recovered fragments and the regular host signer. At a 390-pixel viewport each post required a separate play action. The 32-second silent clip ran from 22:14:40 to 22:15:14 with 777 frames at the last sample and no decoded sound bytes. The second ran from 22:15:16 to 22:15:47. It was 28.08 seconds long with 677 frames and 267,240 decoded audio bytes at the last sample. The finish was at 17.72 and 13.76 seconds respectively. These posts exercised delivery independently of cue selection.

The smaller-video worker had SHA-256 `f02d63acd6b46a2f0cc79162f5808983b0267f3c720821cbbeaa6060ea17f9e3`. At 22:19 it rejected both deliberately altered manifests. With the valid inputs it produced 320 by 180 video. The silent copy went from 1,590,636 to 729,528 bytes, and the other from 1,673,841 to 917,965. Both advanced in Chrome, retained the expected sound track count, matched the finish and decoded to the end offline. This tested conversion directly. It cannot establish which copy a phone would fetch.

## Separate Editor and usability checks

* **Read.** In a scripted passage a goal mattered to two named players. No scorer or personal statistic was established. At 22:06:33 the released viewer wrongly credited Liv Ward and described a scoring drought. At 22:14:34 the revised viewer described the cross from the left after one rewrite. A direct scorer is still allowed in the automated cases. A repeated unsupported draft is held. For the separate [ending comparison](football-closing-call-20261216.md), the revised viewer had no premature summary at 22:13:17, a half-time report at 22:13:52 and the 2–1 win at 22:14:28. Responses came from a scripted desk. Provider quality and arbitrary names remain untested.
* **Watch.** The Editor and usability critic read the posts and sampled the playback and end states. The critic found a misleading reference to muting an ended silent post. After correction the silent post said “no sound in this clip” and offered replay. The voiced post retained its own sound controls. Both reviewers found the headline and supporting text legible. Chat can cover some lower peripheral actions in the phone layout. Neither reviewer watched continuously or tested touch or assistive technology.
* **Listen.** The sound checks establish the presence or absence of a track and decoder activity. The reviewers did not assess intelligibility, continuity by ear or the balance between commentary and crowd.

The private record retains the failed cases, exact clips and screenshots. No programme bytes, signed objects, private links or room identifiers are included here. The release and a new two-device trial require separate verification.
