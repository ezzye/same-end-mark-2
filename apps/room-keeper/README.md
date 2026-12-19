# Same End room keeper

A small desktop app for a room's owner. It shows Same End in one window, keeps that window alive when it is closed, can start again when the owner logs in, and keeps the browser profile (keys, saved posts, clips) in its own folder, so the room's identity survives a restart. Viewers never need it.

It is a shell around the web app, not a second client. Everything a room does is still in `apps/family-pilot`.

## Apple silicon Mac · 0.1.3

[Download Same End 0.1.3](https://same-end-keeper-dist-20261124.s3.eu-west-2.amazonaws.com/keeper/Same-End-Room-Keeper-0.1.3-mac-arm64.dmg) · [What changed and how to verify the build](RELEASE-0.1.3.md)

The disk image is 119,713,077 bytes. Its app has an ad hoc signature. It has no Apple Developer ID or notarisation, so macOS may block it. Use a copy you trust. Compare `shasum -a 256` on the downloaded file with this value before opening it.

```text
c2497764dd8501e2f30de496eb001e51890408ec63cdd9d7a0cf18c3de05c9d3
```

**Updating from 0.1.2** — Check your saved count first. Keep another device online if you need uninterrupted access. In the menu bar choose **Check for updates…** or use [Same End](https://www.sameend.com/) → **People → Keep a room for longer**. Download the new disk image, choose **Quit and close my room**, then replace Same End in Applications and reopen it in the same Mac account. Leave the app's data and the owner's browser profile intact. An existing paired room should reopen without another code. Check **Online** and the saved count again.

**Pairing for the first time**

1. In the owner's browser choose **Keep room → Pair another device → Copy pairing link**. Keep the link private. It works once and expires after ten minutes.
2. In the Mac app choose **Room → Your lasting pages**. Paste the link into **Pairing link or private invitation**, choose **Keep this room in this app**, then **Keep on this device**.
3. On the owner’s screen check the device code, **Online** and the number saved. After adding a post, wait for that count to catch up. Keep the Mac awake and connected. Closing its app window hides it. Quitting stops service.
4. Close the owner's browser. Open a fresh visitor invitation in a separate browser profile and try a saved video. **Ready** means a visitor is connected. After they leave the device can go back to **Online**.

Use **Remove** on the owner’s device to revoke a pairing. Visitors only need a browser. A visitor invitation and a pairing link give different permissions. Never publish either one.

This build targets Apple silicon. The Android download remains 0.1.1. There is no Windows download for this release.

## Window and tray

The keeper opens Same End in one sandboxed window. Closing the window hides it so the room can continue serving. The tray opens the window, switches start-at-login on or off, or quits the keeper. Room links stay in the app and supported external links open in their normal application. The owner shares tabs in Chrome.

## Signed page storage (22 November 2026)

The native bridge is restricted to the main frame in the keeper's own window. It saves a signed manifest, exact post bytes and content-addressed media in a private SQLite database in the Electron profile. One transaction publishes a revision and releases bytes with no remaining references. Startup validates the room's key-derived ID, signature, manifest and all locally held bytes. A complete owner page must have every referenced object. A newly attached keeper can hold a verified partial replica while media arrives. Missing pieces return “unavailable” and matching pieces carry forward across signed revisions. A damaged page remains on disk for recovery and is withheld from the renderer.

The default budget is 5,000,000,000 bytes of post and asset payload across rooms. The page can set it and request a retention plan. The plan uses the signed oldest-first order, removes unkept media before words, and retains shared objects while a surviving entry references them. Pruning and session removal take effect when the owner signs and commits the revised list. The renderer also checks the public coordinator head before serving over peers. Keep the Electron profile and database together when backing up a page.

Use Node 24 or newer and run `npm ci`, `npm exec --offline -- install-electron`, `npm test`, then `npm run smoke`. The smoke harness uses three Electron launches with an ephemeral profile and a loopback fixture. It verifies the signed revision, post and asset after restart, purges the page over the native bridge, then checks the deletion persisted and a sibling page still opens. Login settings are not touched. To repeat against an installer, set `KEEPER_TEST_BINARY` to the installed copy's executable before running `npm run smoke`. Native runs require an interactive desktop. Source capture stays in Chrome.

On 22 November 2026 the source Mac arm64 Electron 45.4.1 application and its packaged app both passed the restart smoke check. Mac arm64 DMG and Windows x64 NSIS test packages built locally with publication disabled. The full Mac journey also closed the owner Chrome process, restarted the keeper from its mounted DMG, played a previously unplayed H.264/AAC clip in a fresh visitor, checked video and JPEG content hashes, and verified a returned owner’s photo removal on both devices. The first Windows native smoke verified two processes and matching page data. Its uninstaller failed the integrity check described below. The test packages have no distribution certificates or notarization. No package was published.

## Windows release builds

Run `npm ci`, `npm test` and `npm run dist:win` on Windows x64 for a private installer. For a signed release use `npm run release:win` on the Windows signing machine. NSIS writes the uninstaller natively. After packaging, the builder checks the outer NSIS CRC and extracts the uninstaller from the final installer to check its own CRC, including its PE resources. The check uses the builder's bundled 7-Zip. If that build lacks the NSIS reader, set `KEEPER_SEVEN_ZIP` to the full path of an installed full 7-Zip executable. `npm run dist` builds for the current OS.

Before distributing, verify the expected publisher and exercise install, restart and uninstall in a disposable Windows account. The private 0.1.0 installer built on macOS on 22 November was withdrawn after Windows detected a damaged embedded uninstaller. The app itself passed restart verification. Pass the candidate path, independently checked installer SHA256 and gate-reported uninstaller SHA256 to `scripts/test-windows-install.ps1 -Installer <exe> -InstallerSha256 <hash> -UninstallerSha256 <hash>`. Keep application smoke, uninstall and signing receipts with the exact candidate tested.

## Deleting a page (0.1.1)

When the owner deletes a page on Home, the web app asks the keeper to remove that page's signed list and every byte held for it (`purgeRoom`). A keeper older than 0.1.1 has no such call: the page is still deleted at the coordinator and the owner key is removed, and Home says the app needs updating to clear its disk.

## Publishing a release

Home offers each platform after a native run and an anonymous download check of the exact installer.

1. Build on Apple silicon or Windows x64. Use `npm run release:mac` or `npm run release:win` for signed releases. For an authorised release without distribution credentials, use `npm run dist:mac -- --arm64 -c.mac.identity=- -c.mac.notarize=false` or `npm run dist:win`. On Apple silicon verify the application's ad hoc signature using `codesign --verify --deep --strict`.
2. Launch the installed app in a disposable account or an isolated directory and profile. Repeat the restart and deletion smoke check. On Windows confirm the NSIS install and uninstall with the script above. Remove the test installation and record the OS, exact installer name, signing status, SHA-256 and file size. Hold back any platform that has not passed these checks with the exact candidate.
3. Upload the exact tested file to the dedicated software-only S3 bucket in `eu-west-2`. Set `KEEPER_FILE` to the installer path and `KEEPER_CONTENT_TYPE` to `application/x-apple-diskimage` for Mac or `application/vnd.microsoft.portable-executable` for Windows. Use the builder's exact filename and a create-only write. A retry that finds an existing object must verify its bytes and metadata before using it. A different file needs a new version.

   ```sh
   aws s3api put-object --region eu-west-2 --bucket same-end-keeper-dist-20261124 \
     --key "keeper/$(basename "$KEEPER_FILE")" --body "$KEEPER_FILE" \
     --if-none-match '*' --server-side-encryption AES256 \
     --checksum-algorithm SHA256 --checksum-sha256 "$(openssl dgst -sha256 -binary "$KEEPER_FILE" | openssl base64 -A)" \
     --content-type "$KEEPER_CONTENT_TYPE" --content-disposition attachment \
     --cache-control 'public,max-age=31536000,immutable'
   ```

   Enable versioning and bucket-owner-enforced ownership and keep public ACLs blocked. The bucket policy grants anonymous HTTPS `s3:GetObject` only for released installer keys and `keeper/latest.json`. Only the release operator can write. Keep programme media, private source and deploy packages out of this bucket.
4. Download each new installer anonymously over HTTPS from `https://same-end-keeper-dist-20261124.s3.eu-west-2.amazonaws.com/keeper/`. Verify status 200 without redirects, content type, byte size and SHA-256 against the native receipt. Update the platform entry in `keeperRelease` in `apps/family-pilot/src/keeper-release.ts` with its version, exact URL, SHA-256 and signing status. Release the site in the usual way and verify each download shown on public Home.
5. Publish `keeper/latest.json` last with content type `application/json` and `Cache-Control: no-store`. Use a create-only write for the first note and a conditional write against its current ETag thereafter. Each available platform has its own version, filename and lower-case SHA-256. Preserve prior entries for other qualified platforms and omit a platform that has no qualified build. Verify the anonymous note readback against Home and check the installed tray's result.

   ```json
   {
     "installers": {
       "darwin-arm64": {
         "version": "0.1.3",
         "file": "Same-End-Room-Keeper-0.1.3-mac-arm64.dmg",
         "sha256": "c2497764dd8501e2f30de496eb001e51890408ec63cdd9d7a0cf18c3de05c9d3"
       }
     }
   }
   ```

## Distribution and update checks

Starting with 0.1.2, **Check for updates…** in the tray shows the installed version and reads the S3 `latest.json` for that computer's platform. It distinguishes a newer release, no newer release for this computer and a failed check. It opens Same End, where Home shows the download, its checksum and signing status. Download and installation are manual.

The 0.1.1 tray still reads the former GitHub release list. To move to the S3 release, open [Same End Home](https://www.sameend.com/) in a browser and choose **People → Keep a room for longer**. Use the installer shown there after the new version is listed.

On the matching release machine, `npm run release:mac` and `npm run release:win` require working code-signing credentials and write under `dist-signed`. The Mac target requests provider notarization. Submit and staple the finished DMG through the authorised Apple release process. Run `npm run verify:release -- <app> <installer>` with the expected Apple team ID or Windows certificate thumbprint. The macOS check verifies the app, Gatekeeper assessment and stapled tickets. The Windows check verifies both Authenticode signatures and requires the exact publisher. Check installer and restart behaviour on each operating system before creating an official version tag. All package scripts disable publication.

The full synthetic journey lives in `../family-pilot/checks/kept-page-native-journey.mjs`. Build the local web app before running it from the family-pilot directory. Set `PILOT_BROWSER` to Chrome for Testing and `KEEPER_TEST_DMG` to a local Mac installer. `KEEPER_TEST_RECEIPT` optionally names a new private JSON file for the browser and Electron versions, input hashes and observed playback results. The test mounts the image read-only, uses isolated profiles, checks actual WebRTC delivery and unmounts at the end.
