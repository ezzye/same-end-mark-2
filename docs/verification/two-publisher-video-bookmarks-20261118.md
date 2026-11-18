# Switching between two sharers’ videos

On 18 November, two independent Mac Chrome profiles used the deployed Same End site at source `84675220d4f3`. The room owner captured a generated amber tab. An ordinary member joined the unlisted room, received the owner’s permission to publish, and captured an indigo tab. Each produced a different signed video from its own tab. The first lasted 31.184 seconds (597,721 bytes) and the second lasted 30.035 seconds (710,915 bytes). The second source’s signed card also matched its entry in the coordinator’s index. Media came from peers.

## iPhone Simulator Safari

On iOS 27.0 the viewer joined through the public homepage, prepared both videos using Get and selected each with Play. Joining and preparing the posts produced zero observed play events. Both pictures decoded at 640 × 360. At most one native media element was active in the samples.

The predeclared check required two pause positions at least eight seconds apart. On each return, the selected card’s first playing position had to lie between 0.4 seconds before and two seconds after its own pause. The player also had to show advancing frames.

| Selected post | Earlier pause (seconds) | First playing position on return (seconds) |
| --- | ---: | ---: |
| Owner’s video | 2.917 | 2.917 |
| Second sharer’s video | 12.805 | 12.816 |
| Owner’s video again | 9.604 | 9.610 |

Mute survived switching. After Safari restarted, read-only inspection found both final native pause positions (12.523 and 19.093 seconds), the last selection and mute preference in its local database. The inspector could not attach to the reopened page. Visible restoration, draft restoration and silent rejoin remain open on this device.

On iOS 26.5, the viewer joined and saw both signed posts with zero observed play events. The trial stopped at Get. Its simulator boot overlapped the iOS 27 run. At 02:46:22 UTC the Mac reported system memory pressure and the guard shut down the producer browser. The cause of that pressure was not isolated. The overall guarded journey was incomplete. The owned processes, temporary browser profile and both test simulators were cleaned up. These simulator observations do not measure a physical phone, cellular delivery or audible speaker output.

Two earlier producer attempts stopped during resource sampling. A third produced both signed cards and stopped because the setup unnecessarily checked for two fully downloaded rows on both producers. The final setup required each source’s signed post and let the receiver demonstrate its own transfers.

## Desktop regression check

The expanded durable-viewing check uses a single publisher, two distinct video post IDs and one separate audio post. It now waits for the second video to advance on the intended card. The two video pause positions must be at least eight seconds apart before switching and again before page closure. This keeps their allowed resume windows (−0.4 to +4 seconds) disjoint. Each return is checked before it can become a new saved position.

The 76-second local run with Chromium headless shell 156.0.8078.4 passed. After closing the viewer and rejoining, the two videos advanced from saved positions 4.250 and 13.753 seconds to 4.782 and 14.283 seconds when selected. The separate audio post advanced from 3.193 to 3.758 seconds. The viewer made zero play calls before selection and restored the reading anchor within one CSS pixel. Its draft and mute checks passed. The process guard and cleanup passed, as did the 226 focused playback and position unit checks. This release record changes the regression check and the evidence. The tested production application bundle is unchanged.
