# First scoped peer-fed social-feed journey — 13 November 2026

This is evidence for the first increment of the [resilient social-feed contract](resilient-social-feed.md), not completion of its seven acceptance groups. The initial trial below preceded the final display fixes. The publication section records the released candidate and its subsequent checks.

## Source and checks

The recorded journey used commit `2e47c6b5faaed2789fc12188dad760eb4a6949a1`, with application SHA-256 `7f7459c2babfd17c640ea30de2323b7378f150224760e25bafb2f81a745dd284`. The frozen full check passed build, types, standard checks, all **3,311 component tests in 347 files**, and document validation. No component test was skipped. All 2,494 recorded inputs remained unchanged.

The owned native trial completed in **141.043 seconds** with all 23 recorded checks passing. It used one publisher and one mobile-sized viewer on one Mac over loopback. This establishes neither a physical phone nor a separate-network result.

## Observed behaviour

| Area | Scoped observation |
| --- | --- |
| Useful representations | Signed peer-delivered text, a loaded JPEG, AAC audio and H.264/AAC video were exercised. Native playback time, video frames and decoded audio bytes advanced; received media was checked against signed object references and hashes. |
| Explicit playback | The observer counted native Play attempts, including rejected attempts. Initial load, join, arrival, richer representation, scrolling, replay announcement, another post ending, reconnection and same-context reopen did not add unsolicited Play attempts. Explicit Play and Resume were attributed to the requested post and player. |
| Ownership and intent | Only one audible player was observed. Pause, mute, switching posts and in-session per-post resume were checked. An already-playing local video advanced during a short ordinary connection interruption without another Play attempt. |
| Same moment | Preparing a richer video representation did not interrupt the selected audio representation or create another parent row. |
| Reader and draft | The draft and loaded image were retained. The measured reading anchor moved from 536.359375 to 536.0625 pixels, within the unchanged 24-pixel limit. The driver allowed the real wheel scroll to settle before sampling the baseline. |
| Ordinary capture | A generated canvas-and-tone tab was captured through the browser picker path. An automatically created finite post was verified and retrieved through the peer transport with default viewer video preparation enabled. |
| Media route | The request observer recorded no unexpected HTTP requests. No programme-media origin, CDN or web seed was added. |

Deterministic four-format staging disabled the publisher's supplementary generation and the viewer's automatic video preparation so that each representation could be exercised separately. The ordinary capture case restored automatic supplementary generation and default viewer preparation. This is not qualification of the whole mixed feed under default settings or constrained WAN bandwidth.

## Resource and cleanup evidence

The independent review found 69 complete paired resource samples, a peak measured ledger of **1,905,271,072 bytes** against the 3 GiB limit, zero observed swap growth against the 256 MiB limit, and normal pressure throughout. The run reported successful cleanup. A separate fresh check subsequently found all 96 recorded browser, helper and driver PIDs absent, confirmed profile and sampler removal, and archived and removed the exact owned native helper.

These observations do not exclude unobserved transient descendants or establish full-event endurance. No regular user browser was stopped.

## Failures and corrections retained

Earlier attempts remain failed evidence: CSP blocked the test inspector; a generated 30-second object violated the transport's six-second object bound; automatic publisher enrichment raced a manually staged still; and the image-ready and reading-anchor assertions failed. Test inspection now installs before navigation without relaxing CSP. Generated posts use validated two-second media objects. Fixture staging is isolated from automatic enrichment.

Actual screenshots also exposed an empty media rectangle and a repeated caption. Those were corrected. Local posters now decode eagerly while their figures remain hidden until usable; peer retrieval still uses its existing admission policy.

The initial claim that the draft screenshot scrolled the reader was **incorrect**: independent inspection of the frozen driver showed an untargeted screenshot call. That explanation is rejected. The later passing run used a settled wheel baseline and recorded coordinates; one successful run does not prove the earlier movement's cause.

The separate stream Editor reviewed visible text and sampled still frames. The Editor identified a redundant Play action during audio playback and a floating mute control covering video text. Those findings required correction and fresh review; the final recheck is recorded below.

## Remaining qualification

All rows in the [social-feed acceptance matrix](../social-feed-acceptance-matrix.csv) remain open. In particular, this trial does not establish two independent authorised publishers, durable partial recovery, missing-holder repair, persistent per-post progress through page closure, the deterministic pending-readiness recovery negative, delayed/corrected real-event storytelling, WAN or TURN paths, physical devices, full-match coverage or owner acceptance.

The fixture captions identify generated test content. Reading screenshots, seeing sampled frames and measuring decoded bytes do not constitute human listening, motion review, or evidence of an engaging football experience. These checks alone establish no deployment; publication is recorded separately below.

## Published increment and final recheck

PR #162 merged as `34edf5325b0465c14845eee4f04b1a9fe74f5e40`. The merged tree and all frozen input bytes exactly matched the final candidate, `928e61ede64a5bd9bf2cee622295fb81e3d1324f`. Its complete check passed **3,313 component tests**, build, types and document validation without skips. The final local native trial again passed all 23 checks. The separate Editor confirmed that the conflicting audio Play action and obscured video caption were resolved in the sampled screenshots; this remains a static visual review, not human listening or motion acceptance.

The existing AWS stack completed its code update. Both downloaded function packages matched all 30 prepared members, with configuration, concurrency, origins and bucket protections preserved. GitHub Pages published static commit `88f37535da4c0323f8b9e375574dc4f61f4f66bc`. Its successful build log recorded that exact checkout. Public readback verified all **27 assets, including five fonts**, the root page, apex redirect and AWS-served application files. Application SHA-256 is `ea72d2c7d3d3382593eae0b16c19f33bf5e390f91d2bd1a6e978f2a26c377ef6`.

A subsequent browser journey used the actual public homepage and AWS signalling. One browser created a private room through Share a tab; a second browser received its invitation and automatically prepared a finite video in **43.103 seconds**. Explicit Play advanced 15 native frames and decoded AAC bytes from zero to 2,047, with one audible owner. The run completed in 48.611 seconds with no unexpected HTTP requests. Both contexts ran on one Mac with generated picture and sound. This is not a phone, WAN, perceptual audio or full-event result. A fresh check found all 47 recorded browser, helper and driver PIDs absent after reported resource cleanup.

The source repository's hosted composer job did not execute: runner ID and executed step count were both zero, and GitHub reported failed recent payments or a spending-limit restriction. The native workflow was skipped. This is not green hosted CI; no billing settings were changed. The successful Pages build is separate evidence.

The first single-publisher increment is available at [www.sameend.com](https://www.sameend.com). All seven full acceptance groups remain open, including independent publishers, durable partial recovery, missing-holder repair and intended-device, separate-network, real-content and owner acceptance.
