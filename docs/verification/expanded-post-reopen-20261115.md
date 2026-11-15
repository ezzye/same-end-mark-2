# Reopening the post a viewer was reading

This trial covers part of SF-02 and SF-03. A viewer in a small private room can close the receiver page while reading a video post with its details open and its player paused. Upon ordinary rejoin, the same signed post can restore its disclosure and its paused frame from a complete, verified local copy. A new Play is required to hear or advance the post.

The previous release preserved playback bookmarks but failed the reading-position gate. The expanded row shrank from 927 to 245 CSS pixels. The original requested offset then exceeded the document scroll range. The failed trials remain in [the bookmark record](explicit-post-bookmarks-20261115.md).

## Storage and fallback

The existing room-bound IndexedDB viewing record can now include the open disclosure and exact paused video representation on its signed reading anchor. Older records still restore the signed row when available. They contain no evidence of a previously expanded disclosure or frame. A local preview rechecks scope, expiry, signature and representation, and uses the verified local reader. It makes no peer request and acquires no audible playback slot. When the copy is missing, the viewer can still read the post and use its ordinary actions.

A signed row cannot achieve an offset just because the browser accepted a scroll command. Placement checks the resulting geometry. Once the row becomes available, recovery has up to ten seconds to settle its layout. Deliberate user input supersedes automatic restoration. A target from an outward post link gets the existing three-second opening window before the saved reading anchor can take precedence. A later target can still be marked. The critic found two failure modes during review: repeated reads after a native decoder error and indefinite placement attempts on an unreachable offset. Both have explicit regression coverage.

## Trial criteria

One Mac, one locally coordinated publisher and one independent receiver, generated finite media, Chromium headless shell, a real peer path and a new page in the same receiver context. Use the original two-post case and the expanded three-post case. Keep the signed row within 32 CSS pixels of its saved position. Require the open disclosure and a paused native frame at the original dimensions within 0.4 seconds of the saved frame, zero unsolicited playback, the unsent draft and mute choice. Explicitly play each asset and require native progress from its own bookmark within the original −0.4 to +4 seconds observation window. Resource sampling and cleanup remain required.

Two initial Chrome for Testing attempts were inconclusive: the native process census could not establish a process identity during audio resume and second-video publication respectively. Their cleanup succeeded. A first candidate subsequently passed both cases with the canonical resource guard and the official headless shell. The final build adds cancellation of an unfinished disk read at user input or the restoration deadline, and protects an existing anchor during early storage hydration.

## Final local browser results

The two-post and three-post journeys used the release bundle `/app-702b99b190602e6d.js`. Both passed the unchanged resource guard, input checks and cleanup. Each displayed the paused 320 × 180 video frame and the open clip details before a trusted Play. The draft and mute checks passed. The original native frame and row criteria were measured separately.

| Case | Row top before → after | Paused frame before → after | Explicit replay |
|---|---|---|---|
| Two posts | −406.109 → −406.109 px | 3.095 → 3.095 s | Video 3.095 → 3.634 s, audio 3.162 → 3.717 s |
| Three posts | −406.313 → −406.016 px | 4.292 → 4.292 s | First video 4.292 → 4.826 s, second video 7.146 → 7.679 s, audio 3.140 → 3.699 s |

The receiver made zero playback requests on rejoin in both trials. The video control layout differed slightly from the ordinary paused player, and the row heights differed. These tests establish the saved row position and paused frame on the declared viewport. They do not establish identical positioning of every control or text line at every viewport size.

Private two-post receipt SHA-256 `e86b52dac03968186c78c54330578e460ad38c0682f546380f204102e19cbcb1`, resource observations 19.

Private three-post receipt SHA-256 `8304e62174b6e71815fcafb8578c16fcc90012434b4126e54c606092b1c8d73d`, resource observations 32.


## Public release

[PR #295](https://github.com/ezzye/same-end-mark-2/pull/295) merged at `cb76377c`. All 4,060 local component checks passed with zero skips. TypeScript, the production build and offline documentation validation passed. An earlier suite encountered an unsupported DOM test-double method. The final code uses the element dataset, and both the lifecycle suite and complete suite passed. The hosted composer job did not start because of the GitHub account billing limit; the hosted native job was skipped.

[Pages release c68a0e04](https://github.com/ezzye/same-end/commit/c68a0e0415eb8c18280d7b11b0952fa8f9bb28da) served the expected homepage, manifest and all 29 asset digests and MIME types on www.sameend.com. The coordinator code was unchanged.

In a fresh unlisted production room, a generated captured tab supplied picture and sound over the peer path. On the receiver, the signed video was paused at 2.975385 seconds and the disclosure opened. The row returned at precisely 14.9375 CSS pixels from the top, with the disclosure open and the retained 640 × 360 paused frame again at 2.975385 seconds. The new receiver page issued zero playback calls before the viewer pressed Play. The first native playing event was at 2.978664 seconds and progressed to 3.130702 seconds. Resource review passed with 24 samples and browser cleanup. The private production receipt SHA-256 is `20a3497dd336beed10858fbe11ee6e61a7e831208552c30733cea99d375d395e`.

The release evidence covers a Chromium desktop receiver and the declared ordinary close/rejoin journey. Human speaker output, physical phones, a wide-area peer path, and owner acceptance were not measured in this trial.
