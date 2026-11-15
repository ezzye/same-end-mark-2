# Repeated posts from two sharers and saved clip timing

## Four-minute room

The run used three separate Chromium browser contexts on one Mac. Two independently authorised sharers captured generated, moving browser tabs and published signed posts into one unlisted local room. The declared minimum was four minutes of simultaneous capture, at least two distinct posts per sharer, deliberate playback from both, and one new playable post from the remaining sharer after the host left. The viewer’s draft and selected player had to survive the departure.

Both captures remained active across 240 seconds. The viewer received four distinct posts from each sharer during the overlap. Two deliberate plays occurred. A new post issued after the host left also played on request. It contained a moving picture and 87 decoded AAC frames with the expected 660 Hz tone. The local resource check passed. This run used the prior production client and generated media. It does not establish supporter engagement, physical speaker output, a match-length soak or room capacity.

## Close and reopen

Use a fresh host and viewer. Accept a signed clip, download it and play it. Close the only publisher, close the viewer, cross a wall-clock minute and reopen its private invitation in the same browser profile. Require zero connected peers, the same signed clip and recording interval, the same original local arrival, a verified playable copy and no playback before a fresh Play action. The player and expanded post must agree about the interval.

The final candidate passed this scenario twice. In one run the host shared the clip at 00:30:50 and it arrived at 00:30:51. After the viewer reopened at 00:31:01 the details still read “Shared 00:30:50 · Arrived 00:30:51 · About 0:00–0:30 into the sharer’s recording”. The selected player also showed the recording interval. A legacy saved copy without an observed arrival displays “Original arrival unknown”. A signed recording interval describes the sharer’s capture session. It does not establish the match clock.

Earlier attempts exposed two incorrect test assumptions. One read the optional proof from the legacy post row after it moved to the room-state index. Another compared the entire mutable row even though newly received representations can change it. The corrected test independently checks the signed parent, immutable original arrival, stored proof, rendered details and actual playback after every supplier has left.

From `apps/family-pilot`, run `npm run build` and the native Chromium check `node checks/reopen-timing-local.mjs` with `PILOT_BROWSER` (absolute Chromium executable), `PILOT_VERSION` (exact browser version) and `PILOT_REPORT` (new, private absolute output path) set. Use the standard pilot asset setup. The report and screenshot contain private test-room observations and should be kept local.

## Storage and compatibility

The new client preserves the earliest valid arrival across repeated announcements, concurrent saves and cold restore. Optional source-signed timing stays in a bounded, room-scoped IndexedDB index. The previous production reader accepts the original record schema and preserves this index when it rewrites a post. A damaged proof is discarded while valid content remains available. Legacy media with no recorded arrival can still play. A separate test covers a second publisher’s media-only storage, racing writes and cold restore.

These runs contribute to SF-01, SF-02, SF-05 and SF-07. Each broader acceptance group remains open. Physical iPhone coverage, match-length repeated posting, separate-network multi-sharer departure and independent editorial acceptance require distinct evidence.

## Production check

Source [PR 259](https://github.com/ezzye/same-end-mark-2/pull/259) merged at `14286e5`. The Pages release [e0be377](https://github.com/ezzye/same-end/commit/e0be377cb4b7ef03c0753b29e5c3528f7360ac24) served `/app-a2b0a05d21270660.js`. The public manifest and all 29 assets matched the staged bytes. All 3,943 regression tests passed with zero skips.

On the updated public site, a viewer received and played a generated video. The sole publisher closed. The viewer then closed and reopened at 00:39:01 with no other participant connected. The details still read “Shared 00:38:45 · Arrived 00:38:45 · About 0:00–0:30 into the sharer’s recording”. Playback waited for a fresh tap and the selected player showed the same recording interval.

This public journey used two isolated Chromium contexts on one Mac, the normal public interface, a private unlisted room and generated moving content. The browser verified the candidate digest before room creation. Owned-resource cleanup passed. The older and newer Mobile Safari simulator runs, Android emulator and cellular Pixel tested the preceding release. See the [separate device evidence](https://github.com/ezzye/same-end-mark-2/pull/257).

The public screenshot also revealed a separate live-sound status saying “Programme position unknown” under the known recording interval. The follow-up changes that status to “Time behind the latest shared sound is unknown.” A native reopen check asserts the recording interval and the separate sound-distance label together.
