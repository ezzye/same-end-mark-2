# Direct room links: scoped local qualification, 13 November 2026

A deliberately shared post link now admits its holder directly to an unlisted room as a viewer. It does not grant capture, source signing or administration. The visitor receives a separate bounded session, and the host can disable new shared-link admissions or enable a new generation. Source consent remains separate from joining and selected-media export.

Automatic post preparation and playback intent are separate. A fresh direct join follows the preparation preference (on by default); joining, reload, scrolling, post arrival and selected-post navigation do not start media. Playback requires Play. A missing selected post leaves the room usable, and an absent target does not indefinitely prevent reading-position restoration.

## Evidence

The final candidate passed build, type checking, standard checks, 3,448 component tests across 369 files, and document validation. A later test-only modal-close change passed syntax and 20 focused harness checks; all other 4,693 frozen input entries and the tested application bytes remained unchanged. The application SHA-256 is `3817bdd16b19b8956d072bfb53ecdd6fb56fe444d307bdbfd85b2cf5218fe125`.

The fourth local direct-room trial passed 14 checks in 49.247 seconds using one Mac, Chrome for Testing 156, a local coordinator, at most three app contexts and generated captured picture/sound. It exercised an unlisted room, a crawler GET without private content, immediate viewer admission without approval, rejection of viewer administration, peer chat, reload with the same participant session, automatic clip preparation, selected-file caption/link generation, newcomer selection of that post, missing-post fallback, and decoded video frames after explicit Play. Disabling links blocked a fresh visitor but allowed an admitted viewer to resume; re-enabling did not revive the old link. Full and expired-room responses used explicitly synthetic local metadata fixtures.

All 24 resource observations were complete; the largest observed owned-process ledger charge was 1,919,542,736 bytes under the declared 3 GiB limit. The resource and recorded cleanup checks passed. These are sampled observations, not a lifetime peak claim. Raw reports, room capabilities and process identities stay outside the repository.

Independent adversarial reviews covered admission and authority fences, source/export separation, selected-post fallback, the native harness and no-autoplay boundary, the preparation correction, and the recorded trial. A separate scoped design review checked the dark commentary provenance/action text contrast; computed browser appearance and actual editorial content remain separate gates.

## Earlier failures and corrections

The first two local direct-room trials timed out waiting for clip preparation. The second trial showed automatic preparation disabled on the viewer despite a current clip and a fresh supplier claim. The direct-join path had conflated preparation with playback by forcing the preparation preference off. The regression reproduces the disabled preparation before the fix, then verifies preparation with playback paused and respects an explicit preparation opt-out.

The third trial passed the selected-post and explicit video-play checks, then timed out clicking the host link control. The test had left its selected-media modal open. The fourth trial used the modal's ordinary visible Close button before those controls and completed the journey. Earlier runs remain failed, not retroactively qualified.

Portable repairs also retain deferred automatic preparation deadlines, continue preparing other posts after a transfer settles, and contain captured-tab size changes inside fixed encoded dimensions. A separate dual-publisher trial decoded generated frames across an actual input resize, but that whole trial stopped on incomplete resource telemetry; it does not qualify independent-publisher continuity.

## Release and remaining boundaries

This report records local source/browser qualification. Production publication and public behaviour require separate release receipts and are not established by this document. The existing authorised AWS coordinator and GitHub Pages release process is used, preserving provider settings and previous content-addressed frontend files for open clients.

All SF-01 through SF-07 groups remain open. In particular, this is not a physical-device, separate-network, full-match, human-listening, editorial or owner-acceptance result. Old member chat/reply history is not yet delivered to a newcomer merely because a link identifies an earlier text post. Full integrated qualification must combine immediate entry, all export formats, actual DeepSeek posts and concurrent-publisher/recovery behaviour. Opening a share preview or creating its package is not proof of a native target handoff or a completed social post.
