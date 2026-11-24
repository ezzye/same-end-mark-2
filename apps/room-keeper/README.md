# Same End room keeper

A small desktop app for a room's owner. It shows Same End in one window, keeps that window alive when it is closed, starts again when the owner logs in, and keeps the browser profile (keys, saved posts, clips) in its own folder, so the room's identity survives a restart. Viewers never need it.

It is a shell around the web app, not a second client. Everything a room does is still in `apps/family-pilot`.

## Window and tray

The keeper opens Same End in one sandboxed window. Closing the window hides it so the room can continue serving. The tray opens the window, switches start-at-login on or off, or quits the keeper. Room links stay in the app and supported external links open in their normal application. The owner shares tabs in Chrome.

## Signed page storage (22 November 2026)

The native bridge is restricted to the main frame in the keeper's own window. It saves a signed manifest, exact post bytes and content-addressed media in a private SQLite database in the Electron profile. One transaction publishes a revision and releases bytes with no remaining references. Startup validates the room's key-derived ID, signature, manifest and all locally held bytes. A complete owner page must have every referenced object. A newly attached keeper can hold a verified partial replica while media arrives. Missing pieces return “unavailable” and matching pieces carry forward across signed revisions. A damaged page remains on disk for recovery and is withheld from the renderer.

The default budget is 5,000,000,000 bytes of post and asset payload across rooms. The page can set it and request a retention plan. The plan uses the signed oldest-first order, removes unkept media before words, and retains shared objects while a surviving entry references them. Pruning and session removal take effect when the owner signs and commits the revised list. The renderer also checks the public coordinator head before serving over peers. Keep the Electron profile and database together when backing up a page.

Use Node 24 or newer and run `npm ci`, `npx install-electron`, `npm test`, then `npm run smoke`. The smoke harness uses three Electron launches with an ephemeral profile and a loopback fixture. It verifies the signed revision, post and asset after restart, purges the page over the native bridge, then checks the deletion persisted and a sibling page still opens. Login settings are not touched. To repeat against an installer, set `KEEPER_TEST_BINARY` to the installed copy's executable before running `npm run smoke`. Native runs require an interactive desktop. Source capture stays in Chrome.

On 22 November 2026 the source Mac arm64 Electron 45.4.1 application and its packaged app both passed the restart smoke check. Mac arm64 DMG and Windows x64 NSIS test packages built locally with publication disabled. The full Mac journey also closed the owner Chrome process, restarted the keeper from its mounted DMG, played a previously unplayed H.264/AAC clip in a fresh visitor, checked video and JPEG content hashes, and verified a returned owner’s photo removal on both devices. The first Windows native smoke verified two processes and matching page data. Its uninstaller failed the integrity check described below. The test packages have no distribution certificates or notarization. No package was published.

## Windows release builds

Run `npm ci`, `npm test` and `npm run dist:win` on Windows x64 for a private installer. For a signed release use `npm run release:win` on the Windows signing machine. NSIS writes the uninstaller natively. After packaging, the builder checks the outer NSIS CRC and extracts the uninstaller from the final installer to check its own CRC, including its PE resources. The check uses the builder's bundled 7-Zip. If that build lacks the NSIS reader, set `KEEPER_SEVEN_ZIP` to the full path of an installed full 7-Zip executable. `npm run dist` builds for the current OS.

Before distributing, verify the expected publisher and exercise install, restart and uninstall in a disposable Windows account. The private 0.1.0 installer built on macOS on 22 November was withdrawn after Windows detected a damaged embedded uninstaller. The app itself passed restart verification. Pass the candidate path, independently checked installer SHA256 and gate-reported uninstaller SHA256 to `scripts/test-windows-install.ps1 -Installer <exe> -InstallerSha256 <hash> -UninstallerSha256 <hash>`. Keep application smoke, uninstall and signing receipts with the exact candidate tested.

## Deleting a page (0.1.1)

When the owner deletes a page on Home, the web app asks the keeper to remove that page's signed list and every byte held for it (`purgeRoom`). A keeper older than 0.1.1 has no such call: the page is still deleted at the coordinator and the owner key is removed, and Home says the app needs updating to clear its disk.

## Publishing a release

Home offers each platform once the exact installer has passed its native checks and is available publicly:

1. Build on Apple silicon and Windows x64 respectively. Use `npm run release:mac` and `npm run release:win` for signed releases. For an authorised release without distribution credentials, use `npm run dist:mac -- --arm64 -c.mac.identity=- -c.mac.notarize=false` and `npm run dist:win`. On Apple silicon verify the application's ad hoc signature using `codesign --verify --deep --strict`.
2. Install on a disposable account or in an isolated directory and profile, repeat the restart and deletion smoke check, and remove the test installation. On Windows use the verified NSIS installer and run the uninstall check above. Record the signing status, SHA-256 and file size for each tested installer.
3. Upload the exact tested installers to the Same End download bucket on S3, which is served at `https://downloads.sameend.com/keeper/`. Use the artifact names emitted by the builders, and upload each installer before `latest.json`:

   ```
   aws s3 cp dist/Same-End-Room-Keeper-X.Y.Z-mac-arm64.dmg s3://$KEEPER_BUCKET/keeper/ --content-type application/x-apple-diskimage --cache-control "public,max-age=31536000,immutable"
   aws s3 cp dist/Same-End-Room-Keeper-X.Y.Z-win-x64.exe s3://$KEEPER_BUCKET/keeper/ --content-type application/vnd.microsoft.portable-executable --cache-control "public,max-age=31536000,immutable"
   aws s3 cp latest.json s3://$KEEPER_BUCKET/keeper/latest.json --content-type application/json --cache-control "no-cache"
   ```

   `latest.json` names the version and only the platforms uploaded for it: `{"version":"X.Y.Z","installers":{"darwin-arm64":{"file":"Same-End-Room-Keeper-X.Y.Z-mac-arm64.dmg","sha256":"…"},"win32-x64":{"file":"Same-End-Room-Keeper-X.Y.Z-win-x64.exe","sha256":"…"}}}`. The bucket holds installers and this note only: keep it private behind the distribution that serves it, read-only to the public, with versioning on. Bucket name and credentials stay in the release machine's environment.
4. Verify each installer can be downloaded anonymously from `https://downloads.sameend.com/keeper/` and matches its SHA-256. Set `keeperRelease` in `apps/family-pilot/src/keeper-release.ts` to the version and each available platform's URL, SHA-256 and signing status. Release the site in the usual way.

## Distribution and update checks

“Check for updates…” in the tray shows the installed version and reads `https://downloads.sameend.com/keeper/latest.json` for a newer version with an installer for that computer. It offers to open Same End, where Home shows the download, its checksum and how it is signed. Downloads and installation remain manual.

On the matching release machine, `npm run release:mac` and `npm run release:win` require working code-signing credentials and write under `dist-signed`. The Mac target requests provider notarization. Submit and staple the finished DMG through the authorised Apple release process. Run `npm run verify:release -- <app> <installer>` with the expected Apple team ID or Windows certificate thumbprint. The macOS check verifies the app, Gatekeeper assessment and stapled tickets. The Windows check verifies both Authenticode signatures and requires the exact publisher. Check installer and restart behaviour on each operating system before creating an official version tag. All package scripts disable publication.

The full synthetic journey lives in `../family-pilot/checks/kept-page-native-journey.mjs`. Build the local web app before running it from the family-pilot directory. Set `PILOT_BROWSER` to Chrome for Testing and `KEEPER_TEST_DMG` to a local Mac installer. `KEEPER_TEST_RECEIPT` optionally names a new private JSON file for the browser and Electron versions, input hashes and observed playback results. The test mounts the image read-only, uses isolated profiles, checks actual WebRTC delivery and unmounts at the end.
