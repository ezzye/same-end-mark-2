# Archived-football acceptance

This is a **public-only** test of the deployed app using an openly licensed archived football clip and clearly labelled, locally generated English test narration. The original footage and its natural sound repeat the same earlier goal; a repeat is not another goal. The fixture media and the standalone source HTML are private local inputs and are not committed to this repository.

The test permits at most **four forwarded AI POSTs** and has a **240-second main run limit**. Reaching the ceiling before evidence is complete is a failure, not permission to send more requests. It uses the configured public gateway; the report does not independently establish the gateway's provider identity. Run only when the source licence, attribution and use of that gateway are authorised.

Run `node checks/archived-football-browser.mjs` from the family-pilot app directory after setting:

- `PILOT_PUBLIC=1`.
- `PILOT_BROWSER` to the absolute path of the pinned browser and `PILOT_VERSION` to its exact version.
- `PILOT_REPORT` to a fresh absolute `.json` path. The corresponding `-source.png`, `-viewer.png`, `-clip.png` and `-still.png` files must not already exist.
- `PILOT_DEPLOYMENT_FILE` and `PILOT_SECRET_FILE` to the absolute paths of the authorised deployment outputs and private host-access file. Keep their contents private.
- `PILOT_FOOTBALL_FIXTURE_JSON` to the absolute path of the verified local fixture manifest.

The manifest supplies absolute `htmlPath`, `videoPath` and `narrationPath` values and their lowercase SHA-256 values in `htmlSha256`, `videoSha256` and `narrationSha256`. It also declares the title `Same End Archived Football Test`, `durationSeconds: 90`, true `archival`, `generatedNarration` and `repeatedSameGoal` flags, and the explicitly sharer-supplied historical score Qatar 0–1 Ecuador. The operator should retain the source licence, credit and source-page evidence with the fixture. The runner checks the asset hashes and deployed app parity before capture; it does not serve the programme through the app or a CDN.

The self-contained offline source page must expose `#start-test`, `#stop-test`, `#archive-video`, `#test-narration`, and `window.sameEndTestSource.snapshot()`. Its snapshot supplies elapsed and video time, loop count and boundaries, duration, playback and completion state, decoded video frames, current and maximum natural-sound, narration and mixed RMS, and visibility of archive, generated-narration and credit labels. Its source media must be embedded locally: the source tab blocks HTTP, HTTPS and file requests.

The private report and screenshots record automated evidence from two browser contexts on **one Mac**. They do not establish a separate family network, physical-device acceptance or a full-match experience. Review the source, clip, still and viewer screenshots to decide whether the displayed material is recognisably the intended football footage. Separately review the ASR excerpts for mistakes and the AI descriptions/commentary for unsupported claims, repeated-goal or score confusion, and clear uncertainty. An automated `passed` result does not replace those reviews or independent verification of the live provider.
