# Returning to a selected post on 15 November 2026

SF-02 and SF-03 require explicit playback and recovery of per-post intent. Preparing an asset must not change where a viewer stopped watching it.

## Candidate and regression

Both players previously wrote their initial zero playhead when an interrupted selection was released before media metadata arrived. Separate audio and video regression tests started with an eight-second bookmark and reproduced the replacement with zero. The candidate records actual viewing or seeking, restores only the matching representation and separates fetching a video from choosing Play. An explicit Play can wait up to 1,500 ms for a known room-storage opening or read. A stalled or failed read permits playback. Once the viewer has moved, later storage recovery cannot jump the playing post.

A disposable Chromium component trial used a generated twelve-second H.264/AAC clip, native video and audio elements, and a real IndexedDB reload. It observed silence on reload, a pending read before a deliberate Play, video at 5.30 s after restoring 5 s and audio at 7.28 s after restoring 7 s. A second reload was silent and the next deliberate video Play reached 5.47 s. This trial exercised the shared bookmark and durable-state code with a simulated post selector. The initial harness lacked HTTP range support and was corrected before the reported local-fixture trial. This component fixture does not describe how room media is distributed.

## Two-peer trial on one Mac

The integrated case uses the ordinary receiver, three source-signed prepared posts, two distinct video positions, an audio position, and a real receiver page close/rejoin. Its existing playback tolerance is saved position −0.4 to +4 seconds after observing native progression. The saved signed reading anchor must return within 32 CSS px. Rejoin must issue zero playback commands before a deliberate Play. A document opening and resource observations cannot establish human hearing or separate-network reception.

Two earlier browser attempts stopped when the native resource census could not pair process identities. The official Chromium headless shell using the same limits subsequently completed resource sampling. In the expanded-post case the initial video switches passed. Before rejoin the saved row started at −406.31 px and was 927.20 px tall. After rejoin it was 245.09 px tall. The desired document scroll position was 1428.30 px and the maximum was 929 px. The original 32-pixel requirement failed. Keep this case open separately from checking the audio and video positions.

## Explicit playback after rejoin

With the original expanded-post setup and the same 32-pixel assertion, move the assertion after collecting the independent playback result. The trial observes geometry before any new Play. The signed posts were restored through the ordinary room rejoin. First video advanced from a 4.271 s bookmark to 4.797 s, second video from 7.167 s to 7.698 s, and audio from 3.164 s to 3.728 s. The browser recorded zero play requests before the new trusted actions. The expanded reading offset still failed the predeclared requirement. Its timeline had no inner scrolling, and the required document offset still exceeded the maximum. The browser resource sidecar passed with 32 samples.

Three additional stable-height fixture attempts did not qualify. The first failed during options setup, and the next two could not establish the predeclared audio reading anchor before reopening. Their results do not establish that restoration succeeds for that layout.

The original two-post default also failed at its existing 32-pixel assertion on the candidate. A matched control used the clean released tree at `28eb096`, its original unmodified two-post harness, a separately rebuilt bundle, the same Chromium headless shell and unchanged resource guard. The control reproduced the same assertion failure after 38.1 seconds. Its source/bundle match, silent join, real peer link and resource cleanup passed. This establishes an existing reading-position problem and does not certify expanded layout restoration. The deliberate three-post playback evidence applies to bookmarks independently.

## Release and public room

[PR #293](https://github.com/ezzye/same-end-mark-2/pull/293) merged at `a0cec783`. All 4,048 local component checks passed, with no skips. TypeScript, the production build and offline document validation passed. GitHub reported an account billing/spending limitation on its hosted composer job before the job started. The native hosted job was skipped. The release changed the frontend only. [Pages release f2dc164](https://github.com/ezzye/same-end/commit/f2dc16496151e4b52a20d36c01e26735b2634f55) served the expected index, manifest and all 29 asset digests. The public bundle was `/app-c98d353431a01d17.js`.

In a new unlisted room on www.sameend.com, two disposable Chromium contexts on one Mac loaded that exact application. A generated tab supplied picture and sound, the viewer received its signed post over the peer connection, and native frames and playback time advanced after explicit Play. The viewer paused at 2.975 s, closed the receiving page, opened a fresh page in the same browser context and joined again. The page issued zero play calls before the viewer pressed Play. The first native playing event on the retained post occurred at 2.978 s, followed by observed playback at 3.136 s. The room was left and the browser and 24 resource observations passed cleanup and review. These are Mac browser and production-service observations. No person assessed the speaker output, and no physical phone, separate network or expanded reading-anchor acceptance is claimed for this release.

One earlier public check was launched from the wrong working directory and stopped before browser creation. The next check confirmed real peer playback but could not use an older hidden pause control. The successful run used the visible pause button on the post. Keep both earlier outcomes separate from the successful rerun.
