# First scoped peer-fed social-feed journey — 13 November 2026

This is evidence for the first increment of the [resilient social-feed contract](resilient-social-feed.md), not completion of its seven acceptance groups. The candidate remains subject to the subsequent display fixes, independent reviews and release verification.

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

The separate stream Editor reviewed visible text and sampled still frames. The Editor identified a redundant Play action during audio playback and a floating mute control covering video text. Those findings require correction and fresh review before the affected display claims are accepted.

## Remaining qualification

All rows in the [social-feed acceptance matrix](../social-feed-acceptance-matrix.csv) remain open. In particular, this trial does not establish two independent authorised publishers, durable partial recovery, missing-holder repair, persistent per-post progress through page closure, the deterministic pending-readiness recovery negative, delayed/corrected real-event storytelling, WAN or TURN paths, physical devices, full-match coverage or owner acceptance.

The fixture captions identify generated test content. Reading screenshots, seeing sampled frames and measuring decoded bytes do not constitute human listening, motion review, or evidence of an engaging football experience. No new deployment is established by these checks.
