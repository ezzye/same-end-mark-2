# A second supporter opens the same room

## Scenario and targets

One Mac shares a generated moving football diagram and synthetic commentary. The sharer keeps the private room open, stops creating match moments after the original video post appears, and remains available to send it. Two viewers join one at a time with separate, initially empty browser storage. The first closes before the second joins. They must receive the same signed parent post and each choose to play it. No viewer should have to ask the sharer to create another post.

For the measured local comparison, allow 95 seconds after joining for the original to appear and 90 seconds after Get for Play to become available. Record actual times and rendered frames. The declared target is one useful copy of that post per viewer with zero play calls before deliberate Play. Keep the existing 30-minute maximum clip lifetime, 64-card ceiling and 32 MiB clip-room memory limit. Run each local host for at most eight minutes. The two viewer contexts and the publisher share the Mac’s network. These are narrow SF-02 and SF-03 measurements.

## What failed

An earlier iOS 27 simulator joined an existing room and showed a ready chat connection but received no video post within 95 seconds. The room’s post identities at that instant were not captured. A fresh-room retry played. Its specific cause remains open. See the [mobile playback results](iphone-android-selected-video-20261114.md).

Independently, the general clip announcement sweep could lose the parent card when its local outgoing queue refused it or let it expire. Rendition negotiation had a retry but a signed parent could wait for the next 45-second sweep. This can delay the post while the room still looks connected.

[PR 240](https://github.com/ezzye/same-end-mark-2/pull/240) schedules an eligible signed parent again after three seconds, with up to three such attempts in a 45-second window. Each tick selects at most one repair per peer. The room checks the current peer, post identity, source authority and expiry. Queue admission can still precede delivery. Playback continues to require the viewer’s action. No programme media crosses the coordinator.

## Verification

The independent critic ran the three new tests on the prior source. All three failed, including the missing original at the simulated 3.1-second observation. All three and the 32 source-hub checks passed on the repair. The tests cover refusal, queue expiry after admission, the retry allowance, departure, expiry and withdrawal of the retained source proof. They do not identify the iOS failure.

In the matched ordinary Chrome baseline on application `0ef970f3d9b45a4d4835a973f0e8857ddb2aea29afd9b713254c844d918b6343`, each viewer received the exact same signed parent. The identifier, source key, manifest and signature matched. The first saw the post at 2.01 seconds and was playing at 24.77 seconds from entry. The second saw it at 2.01 seconds and was playing at 24.79 seconds. Both players remained silent before the tap and rendered 14 frames at the playback observation. The original was already present before either joined. This is a healthy-path comparison.

Initial diagnostic attempts stopped when the paired process census was incomplete, or used a selector that failed to recognise the remote post. The later owned-browser runs verified their own process cleanup. They did not qualify paired process memory under the earlier monitor.

The repaired local application was `fb1d14fe97eb11215ebe1128b73254395746e706025f521b13efa253a12e61a9`. The two clean viewers saw the existing post at 2.01 and 2.06 seconds from entry and were playing at 24.84 and 24.86 seconds respectively. The parent identifier, source key, manifest and signature matched across the two viewers. Both had zero play calls before their click. Both rendered 15 frames of 640 × 360 video at observation. The underlying original was 30.046 seconds long. These healthy-room results were similar before and after the repair; they do not estimate the impact of a missed announcement.

A separate iPhone 18 Pro simulator on iOS 27.0 joined after an ordinary Chrome viewer got the original clip and left. The sharer had stopped recording new moments and remained available. In this run Safari received the same original clip ID, stayed silent on arrival and responded to deliberate Get and Play. The 640 × 360 picture advanced from 23 to 54 frames and from 0.875 to 2.179 seconds. The controlled Safari run took 36.9 seconds in total. Its player reported an audio track. No listener assessed speaker output. The temporary simulator and host were closed. This repeats the previously unsuccessful sequence once on the updated application.

## Matched browser interruption

A local browser harness wrapped only the sharer's native data-channel send of the identified original parent on the second viewer's connection. It raised a temporary backpressure error within an 11.5-second interval; no card or application bytes were changed. This was a controlled fault on the Mac, with one run per build. No faults were injected into the public site.

| Second viewer after the first left | Previous build | Repaired build |
| --- | ---: | ---: |
| Time from room entry until the original post appeared | 47.17 s | 15.07 s |
| Time from first refused send until the original post appeared | 45.45 s | 13.91 s |
| Time from room entry until deliberate playback was observed | 68.35 s | 37.32 s |
| Play calls before the viewer's tap | 0 | 0 |

The first accepted parent send followed the first refusal by 44.45 seconds on the previous build and 13.04 seconds after the repair. On both builds the queue reported an expiry; its aggregate counter does not identify which frame expired. In each room both viewers received the same parent identity, source key, manifest and signature. The component test met its 15-second target for a single refused announcement. The browser trial used repeated refusals and recorded 13.91 seconds from the first refusal to the visible card on the repaired build. The original 95-second post-appearance and 90-second preparation targets passed on both. These results do not establish a universal network wait or identify the cause of the earlier iOS incident.

## What the supporter could learn

The independent stream Editor read the received sharer’s note and inspected the phone simulator’s rendered image. The note clearly disclosed that the diagram and commentary were generated. It did not name teams, identify a particular play or describe an outcome. The displayed clip showed a schematic pitch and an unknown programme position. The player reported an unmuted audio track; the Editor did not listen to it. This fixture exercised the transfer of a real post, with AI disabled. It did not qualify a standalone account of a match, transcript accuracy or DeepSeek editing.

The next editorial qualification needs a recognisable play in authorised commentary, its build-up and outcome, and a receiver’s matching clip and caption. A supporter should be able to explain what happened from that one post. SF-01, SF-06 and owner acceptance remain open.

## Release

[PR 240](https://github.com/ezzye/same-end-mark-2/pull/240) merged as `4f2a0520f0bc264cdd09ac9a53299b898c32b6be` with the same tree as the tested code. The build, TypeScript and document checks passed. The standard suite passed 1,346 checks and the full component suite passed 3,861 checks with no failures or skips. GitHub did not start the separate macOS composer check, reporting account billing or a spending limit. [GitHub Pages run 43638211857](https://github.com/ezzye/same-end/actions/runs/43638211857) deployed hosting commit `bf765a8109480b551293795377ba0fe854356fda`. The canonical HTML, manifest and all 29 listed assets matched their staged hashes, as did the previous two app URLs and the prior worker. The current AWS coordinator still selects its previously deployed rendition worker.

A separate release, [PR 241](https://github.com/ezzye/same-end-mark-2/pull/241), merged on top of the repair and added automatic verified fragment sharing. Its Pages commit `fc4743a6153ae674ed4395f0ff4f4b62584d47d6` is a descendant of the repair’s hosting commit. Its canonical manifest selected app `a1f90075d483e5b0ad7ea2fca47f4434ea638058b00930a4a6ca855aee7ce86f`. The earlier matched comparisons used the two exact builds specified above.

During the rollout an ordinary unlisted room on www.sameend.com admitted the sharer. Both clean viewers received the same signed original after recording stopped, with the first leaving before the second joined. The first saw the post at 2.01 seconds and could play at 23.47 seconds. The second saw it at 3.01 seconds and could play at 24.53 seconds. Both had zero earlier play calls and rendered 15 frames after their own tap. STUN was configured and the selected ICE candidates were host-to-host on the Mac. The public preflight read the repair hash, but the run did not record the app response bytes in each viewer during the concurrent rollout. The run demonstrates public-room behaviour during that interval.

On the integrated source tree `dc0c3f937fbb1698a58aa3298ea7bd3bc652aaf0`, all 40 focused parent-repair, source-hub and fragment-room checks passed. [Pages run 43638572247](https://github.com/ezzye/same-end/actions/runs/43638572247) reported success for the integrated release.

For the final public test, the host and both fresh viewers independently loaded the current application response with SHA-256 `a1f90075d483e5b0ad7ea2fca47f4434ea638058b00930a4a6ca855aee7ce86f`. The room returned HTTP 201. Both received the same 30.046-second original, with matching clip ID and digests of the source key, manifest and signature. The first saw the post at 3.017 seconds, could play at 25.553 seconds and showed frames at 26.266 seconds after room entry. The second saw it at 3.018 seconds, could play at 24.511 seconds and showed frames at 25.223 seconds. Both clicked Get, made zero play calls before deliberate Play and then rendered 13 frames at 640 × 360 at observation. The first viewer had closed. The selected ICE route between each viewer and the sharer used host candidates on one Mac. The sharer left, and the browser cleanup check passed. No physical-device speaker or separate network was exercised in this increment.
