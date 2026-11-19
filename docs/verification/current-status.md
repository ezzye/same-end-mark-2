# Same End release status

## Check the current release

The [public manifest](https://www.sameend.com/manifest.json) names the Mark 2 source commit in `sourceCommit` and the browser bundle in `appPath`. The homepage includes the same source commit. A merge into main and a successful publication are separate events.

## Verified publication on 19 November 2026, prior to the room-access update

The public frontend for [sameend.com](https://www.sameend.com/) was built from [Mark 2 commit 910f599c](https://github.com/ezzye/same-end-mark-2/commit/910f599cad566785869c132ed4fa2eb5492b4232), merged in [PR #485](https://github.com/ezzye/same-end-mark-2/pull/485). The Pages publication was `b6c9606cd2a0435f1170d43e43e2f4733ce9f236`. The homepage source stamp and [public manifest](https://www.sameend.com/manifest.json) identified that revision. The app SHA-256 is `0f576a6da886cf7ad0805f5fd1792588f12410e94866e7712d2f355c79556623`. All 42 listed assets were checked against the served bytes. This change required only a frontend deployment.

## What was tested

- On the Mac, 4,944 Node tests passed with zero skips. The build, type checks and documentation validation passed. Two independent Mac checkouts and one Linux checkout produced byte-identical release files at `9f16cb2f`. Five subsequent browser-harness edits left all build inputs unchanged.
- On the released homepage at phone width and on desktop, a host created an unlisted room, a viewer joined, sent a message and received the host's approval to share. Active recording controls stay reachable with Room settings folded. The native composer suite passed 18 component checks and both peer journeys, including keyboard focus and unsent drafts.
- In one Chrome window on the Mac, a host shared a generated 440 Hz tab through the normal picker. A viewer received the paced clip and played its AAC sound. The browser measured its dominant tone at 441.43 Hz. During a switch away from the room and back, only one host output was unmuted at each step. Stopping capture released the source monitor. Physical speaker output was not assessed.
- On sameend.com, an unlisted host shared a generated 440 Hz tab, and the joined viewer played the clip received from the peer. Chrome measured 441.43 Hz at the decoded output. The host switched from the selected post to the shared-tab sound and back with no observed overlap. Stop released the captured track. Both participants left and the isolated browser exited.
- A room can detect its own visibility. It cannot identify which other tab is selected. Source sound can also play when another tab is selected in that window. A separate source window that leaves Same End visible is outside this handoff check.
- GitHub's hosted jobs were prevented from starting by the account billing setting. Local test results, including native Chrome, are reported separately.

## Previous publication


On 19 November 2026 at 07:57 UTC the production homepage served the bundle from Mark 2 commit `20da7099e80e33cc82847adc38ac769c2ef21eeb` (PR #484). The Pages publication was `8346a527afa50f9eacab6c894b2971e269f70916`. The manifest listed 42 assets. The served app SHA-256 was `5d621b0970f3a615f8c326d5f1ec1a5aa7ed4d7db60c60ddf9b6fc19479cef2d`. This release includes the goal clip build-up and reaction changes. Source merges and production publications are recorded separately.

## Pull requests reviewed on 19 November

| PR | Focused tests on its original code | Disposition |
| --- | ---: | --- |
| #145 | 15 passed | Closed. Main includes its homepage capture and host playback fixes. Transcript passages and separately attributed posts keep their current presentation. |
| #135 | 22 passed | Closed. Alternate transfer windows were exercised in fixtures. The comparative trial did not finish a download. |
| #129 | 27 passed | Closed. Its autoplay design was superseded by deliberate playback and verified saved-copy recovery. |
| #92 | 7 passed | Closed. Its separate editorial holdout failed the meaning check. |
| #23 | 33 passed | Closed. The batching improvement was measured in a simulation. Browser reconnect and partial delivery remained unverified. |

The five PRs were confirmed closed and their five remote topic branches removed. The owner's working checkout, unpublished changes and unrelated branches were preserved.
