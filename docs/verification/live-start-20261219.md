# A live room after the start of a programme

19 December 2026 · [Streaming decision](../decisions/126-streaming-mode.md) · [Regression check](../../apps/family-pilot/checks/live-late-entry-browser.mjs)

## What a visitor should see

Open a private link in a fresh browser. The live player should start as soon as it has enough playable material. Switch on picture sound to listen. A saved video you choose should still work if the live stream is missing its decoder header.

If a room on the previous version stays at zero, try refreshing the viewer. A sharing browser that has already lost the header cannot reconstruct it from later video fragments. When a break is convenient, reload the sharing browser and share again. Refreshing the host interrupts an active share.

## What failed

An earlier report of a zero-second buffer, no sound and a selected video that never started cleared on a same-room refresh before this change. The original cause is unconfirmed. The same symptoms occurred in a controlled test with a working peer connection.

The room shares one cache between live data and other objects. Previously the normal eviction order could remove the very first object of a long-running programme. A late viewer could verify later fragments without being able to decode any of them. While waiting, the player could keep the bandwidth needed for a chosen clip reserved indefinitely.

## Paired checks

We verified the public application against the build at `9cd2fb91485f9cd1f594907c1c8da7424da9ae39`. Its application SHA-256 was `42c92792e9fb6bfd3e9df42cbbd9431e9db0b3c6338d8ac7b9c768ab1165ab8a`. The updated browser bundle tested here was `52edc2a842fe6e11e4aa9507f2e78450a1792a8184755e2975720a8a13397b67`.

- **Forced eviction.** We gave the test host a 2 MiB cache and no viewers for 48 seconds after the first media fragment. The previous viewer received 3.54 MB from the host, showed zero frames, and was still getting its chosen video after 32 seconds of observation. The updated viewer started at 8.56 seconds, produced the test tone and played the selected clip. Both hosts used the same reduced test budget.
- **Missing offer.** We discarded 34 header availability messages without removing the bytes. The viewer recovered on the same visit, started at 7.55 seconds and played a chosen clip.
- **Mixed versions.** The previous host had already evicted the header. The updated viewer could play the chosen video through its end even though live playback could not start.
- **Normal device settings.** The current page with an unmodified 128 MiB laptop cache shared a generated tab without visitors for 48 minutes 20 seconds. Both late viewers received over 5.4 MB and verified 58 objects each. Neither played a frame or decoded audio in the 79 seconds observed. This control had three clip cards and a muted capture source, so it establishes failure to decode, not a listening comparison. The updated browser passed two runs of the 8 MiB automated rollover check. See the release notes for the final full-size run.

### Ordinary and constrained connections

We used generated moving video with a time marker and a 440 Hz tone, a real Chrome file picker, four saved videos and a text post. Two independent Chrome contexts on one Mac opened separate invitations about two seconds apart. The second used a phone layout. We compared both orders. The capped runs included two additional pairs to check the initial variation. The test set the initial player delay to the normal 30 seconds. This is a buffer target. Actual picture age can differ.

The open and interrupted rows each cover four viewer starts per build. The capped row covers eight per build. Start is the median time from the first room opening to the player's first playing event, including the stagger for the second browser. Age is the median of each viewer’s median difference between the host's file position and the time marker in decoded frames. Lower numbers are better.

| Upload condition | Previous start | Updated start | Previous age | Updated age |
|---|---:|---:|---:|---:|
| Open | 6.14 s | 4.95 s | 42.87 s | 42.08 s |
| 1,800 kb/s | 16.38 s | 16.43 s | 53.65 s | 54.53 s |
| 1,800 kb/s with a 15 s interruption | 22.60 s | 22.57 s | 44.91 s | 39.35 s |

The restricted upload used the stream lab's browser traffic shaper. For the interruption we reduced the host to 1 kb/s from seconds 3 through 18, then restored 1,800 kb/s. Both builds started 16 of 16 viewers, recovered the tone on all 16, opened live data before other objects, and had no later waiting events during observation. In eight of eight rooms per build the desktop visitor played a saved clip and live frames continued. Chrome reported 13 dropped frames out of 14,154 on the previous build and 11 dropped frames out of 14,069 on the update. These short local runs show timing variation and do not establish a universal speed gain.

### Simultaneous arrivals

A separate generated-tab check opened two invitations at the same time, in two rooms per build. All four viewers per build played live and ultimately received all four clip cards. Median startup was 5.15 seconds before and 5.45 seconds after. Median picture age was 43.35 and 43.65 seconds. The slowest arrival of the clip cards was about 21 seconds before and 48 seconds after. On the latter connection the first clip description arrived around 48 seconds as live playback continued. One earlier development run had ended before the cards appeared. Live startup and feed arrival must be assessed separately.

An earlier development build also showed substantial delay variation after an upload interruption. Its median picture age was 30.45 seconds against 21.95 seconds in the previous build. In that exploratory sample two browser runners exceeded their shutdown deadline after recording playback. The final comparison used the exact updated application, completed normally in both orders and included the interruption results above.

The video and audio checks used generated material and isolated local peers. Decoded sound was measured after unmuting. Speaker output, a physical phone, real cross-network paths and the original household devices were outside this comparison. The test does not establish a room capacity.

## Repeat locally

In `apps/family-pilot`, use the project's Node version, install the pinned dependencies and build the browser bundle. Use FFmpeg with H.264 and AAC encoding and a Chrome build with file capture support. The dedicated test reduces the in-memory host configuration to 8 MiB, waits for at least 97% occupancy and eight further objects, then opens the invitation. It checks moving frames, the target frequency, four clip cards, text, the selected video and continued live playback. The production configuration and server are untouched.

```sh
npm run check
npm run build
node --test checks/audio-engine-cache.test.mjs checks/edge-stream-room.test.mjs checks/live-control-transport.test.mjs checks/stream-viewer.test.mjs
PILOT_BROWSER="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node checks/live-late-entry-browser.mjs
npm run test:stream:gap
npm run test:peers
npm run test:stream:peers
```

The full site packaging checks also need the [verified transcription model and clean Mac builds](../mac-release-checks.md). Keep room links, raw browser reports and private diagnostic data out of source control.
