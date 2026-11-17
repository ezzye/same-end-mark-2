# Two publishers and creator departure — 17 November 2026

This gate remains **open**. The final run did not produce a new selected clip within the declared 150 seconds after the creator left. Do not turn the passing initial plays or resource checks into a survival claim.

## Fixed profile and preserved failures

The test used two authorised native Chrome tab captures and a separate viewer on one Mac. The application was the published PR #386 bundle `9d07df8c918d49a5`. Enrichment was initially off, with local speech enabled on the remaining publisher after departure. The predeclared limits remained 3 GiB for the owned browser group, 256 MiB swap growth, normal system pressure, ordinary ten-minute first routine-clip pacing, source-specific decoded colour gates, explicit Play, and a 150-second fresh-survivor window. This was not two physical laptops, two networks, both recognisers running concurrently, or a 90-minute renewal test.

- Room 9 failed its picture-area gate before departure. Raw capture diagnosis found the emulated viewport occupied only about a quarter of the native frame. Removing emulated source sizing restored the full picture. The failed verdict was retained.
- Room 10 used the full native picture and stopped at 3.214 GiB, above the unchanged resource cap. Two roughly 4K captures were active. Its resource failure was retained.
- A later native-size probe was refused before launching because system memory pressure was elevated. Its cleanup completed.
- Room 11 used a normal native window with test browser scale factor one, without an emulated source viewport. It retained all gates. This is a different explicitly recorded display profile, not a retrospective pass for rooms 9 or 10.

## Room 11

Two distinct source-correlated signed cards reached the viewer after about 621 seconds. No viewer Play occurred before the deliberate actions. Both exact-card Get and Play checks passed. Their decoded moving pictures matched their blue/red source markers, playback advanced about 0.66 to 1.77 seconds, decoded frames advanced, and audio decoding advanced. The creator then stopped and left. The remaining viewer and sharer each saw one connected peer; the second capture stayed live.

No fresh card reached either author's or viewer's inspected rows within the subsequent 150 seconds. The remaining recogniser repeatedly produced “Goal, the red team scored again…” and the expected continuation. A read-only investigation found that `isGoalEventCue` accepts “goal for”, “has/have/just scored”, “what a goal”, or sentence-start “Goal!”, but not this recognised wording. A pure replay of the recorded sentence returned false; a control using “Goal for the red team. The red team has scored.” returned true. The selector discards text without a recognised hint.

This explains a plausible selection failure before publication. It does **not** prove that publisher authority or transport broke on departure. Post-departure complete wire traffic and segment timing were not retained, so other factors cannot be independently excluded. The next qualification must exercise a recognised fresh event and preserve the original deadline, source identity, new-picture, intent and resource gates. The narrowness of natural goal-phrase recognition is also a product-quality follow-up; changing a fixture alone would not prove broad goal selection.

Resource checks passed with 391 paired observations, a 2,738,090,424-byte peak (2.550 GiB), zero swap growth and normal pressure. Sampling, browser, sampler and owned temporary-directory cleanup passed. The independent critic reviewed the failed gate and its diagnosis. Listening and a physical-device survival test were not performed.

Private raw reports, scripts, native-frame probes and the selector replay remain under the operator workspace `work/surviving-publisher-n17`; they are not public media or committed room invitations. The separately released [Editor increment](editor-cited-detail-20261117.md) does not resolve this gate.

## Natural announcement follow-up

A local follow-up recognizes a standalone punctuated “Goal” followed by an affirmative scoring clause, including the unchanged Room 11 recognition text. Focused tests exercise its selection from the same recording with bounded clip context, misleading near misses, explicit replay and the advertising-break gate. This is a speech hint, not proof of a goal. The matcher remains deliberately conservative and other natural phrasings may be missed. The older “goal for” pattern can also match non-sporting language; the separate advertising-break gate still applies. No change has been made to pacing, resource limits or playback intent. Local tests do not close the survival gate; fresh native capture, peer delivery, playback and resource evidence remain necessary.


## Unchanged-fixture native retry

The narrow cue candidate `bc8ca0c` was tested against the public coordinator with its frontend bytes substituted in three isolated browser contexts on one Mac. Its app SHA-256 was `e9c6dfad1392bf8598d1e5fd85f14ed3655624e24d9051f371c2fc73cf9bf75f`. The three generated audio fixtures were byte-identical to Room 11. The original time, source identity, new-picture, deliberate-play and resource gates were retained. A preceding startup was refused for warning-level system memory pressure; no test browser launched and sampler cleanup completed. That refusal is preserved separately.

In the completed 677.774-second retry, both sources produced signed cards at about 620 seconds. Each initially nonlocal card was deliberately downloaded and played with advancing picture and decoded audio. No viewer Play occurred during the initial waiting period. The creator stopped and left at about 630 seconds. The surviving capture remained live, and local recognition returned the unchanged “Goal, the red team scored again…” passage. A fresh signed post was issued 35.459 seconds after the new source marker; the viewer selected it about 38 seconds after departure, inside the original 150-second gate. Its key, member and source generation matched the surviving publisher. Its initial context still showed the earlier red picture, followed by the new green picture at approximately 5.07 and 5.54 seconds (about 89.7 percent of each decoded frame). This was genuinely new footage, not a claim that the entire contextual clip was green.

All three exact-card Get/Play checks passed. The third request preserved the paused earlier post, its position, mute state and typed draft until the deliberate Play action. Playback advanced and audio bytes decoded; no human listening was performed. The signed card was cryptographically checked and correlated with the viewer's received payload. Source-envelope identity/generation and application admission were checked; this is not an independent cryptographic validation of the entire grant chain.

The native captures reported 1728 by 1117 pixels; these resource figures are not a matched-load benchmark against earlier display profiles. The 338 paired resource observations peaked at 2,674,520,288 bytes (2.491 GiB), with no swap growth and normal pressure throughout. Resource input hashes were unchanged. Sampling, browser, sampler and owned-profile cleanup passed. The technical critic independently recomputed the results. A separate Editor read the delivered words and viewed the three screenshots: no blocker for the cue increment, while repetitive fixture words, listening and real-event engagement remain outside this acceptance.

## Integration and remaining scope

During qualification, the separate provider release PR #392 reached main. The cue branch integrated it without changing the tested cue or focused-test blobs and retained all current main test paths. The combined run exposed one old commentary-dispatch test still waiting 12 seconds despite ADR-074's new 21-second browser deadline. Its repair checks both sides of the deadline, cancellation, retry of the exact passage, rejection of the late result and one current publication; production timeout code is unchanged. The initial combined 2,194/2,195 result is retained; after this test repair, all 2,195 tests passed. TypeScript and the production build also passed.

The owner subsequently requested no further capture tests for now. The native retry had already finished when that reply was handled. No physical phone or public capture repeat was run after that instruction. The native survival result belongs to the earlier candidate bytes above; it must not be presented as a capture run of the integrated or deployed bundle. The narrow release is tracked in [PR #391](https://github.com/ezzye/same-end-mark-2/pull/391). This frontend-only cue increment does not redeploy the AWS gateway or change the concurrent provider release.

SF-05 remains open for the distinct physical-device/separate-network fresh-survivor journey, broader departures/recovery, resource profiles and endurance. The prepared public-phone harness is not a test result. Prior failures above remain failures; the narrow local gate now has an additional passing run. Private receipts are under the operator workspace `work/natural-goal-cue-n17` and contain no public programme-media origin.


## Published increment

PR #391 merged as `dab401e2677d7f654aba254a3326c26d429bc2ec`. The frontend was published on the authorised `mark2-live` branch as `b3ddb303a2e525523ce8516793341436d0e75a9a`, with app `/app-689a0edee747b4c5.js`. The live manifest, all 38 asset hashes and MIME types, retained previous app, public creation and control capabilities were verified. The first manifest read occurred before propagation and failed; that attempt was preserved before the later complete readback passed.

A separate two-context check loaded the exact released HTML and app bytes from `www.sameend.com`, created an unlisted room from the homepage, joined using its private link and exchanged messages in both directions. Its resource and owned-browser cleanup passed. This was text-only and did not use the Pixel, capture a tab, or repeat media playback. The updated provider release from PRs #392/#393 was preserved; this increment changed only the frontend deployment.

The native cue/survival evidence above remains scoped to the earlier candidate; the integrated release passed 2,195 automated tests, TypeScript/build/document checks and the published text-room flow. Further capture and phone tests remain held following the owner's instruction. This release is progress toward SF-05, not completion of the full goal.
