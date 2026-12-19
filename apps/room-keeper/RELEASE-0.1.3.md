# Room Keeper 0.1.3 · 19 December 2026

[Install on an Apple silicon Mac or update from 0.1.2](README.md) · [Current pairing guide](https://github.com/ezzye/same-end-mark-2/blob/main/docs/edge-room-keeping.md)

This update changes the desktop build tools and the bundled [Electron runtime](https://releases.electronjs.org/release/v45.8.2). It keeps the same app identity, local storage format, pairing permissions and room protocol. The website points to the new Mac disk image. Android stays on 0.1.1. No Windows installer was qualified for this release.

## What triggered the update

GitHub identified 23 open alerts in `apps/room-keeper/package-lock.json` on the development dependency paths. One was critical, 20 were high and two were medium. Each row below groups alerts for the same package. The links illustrate the affected ranges.

| Package | GitHub alerts | Previous lock | Tested lock |
| --- | ---: | --- | --- |
| [tar](https://github.com/advisories/GHSA-7c32-79xj-j3jp) | 19 | 7.5.23 | 8.1.10 |
| [cross-spawn](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) | 3 | 7.0.6 | 7.1.2 |
| [glob](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) | 1 | 7.2.3 | 14.0.9 |

The separate npm audit counts affected packages, including dependants. It reported 13 before the update and zero after a clean install with development dependencies included. We also updated a nested [semver](https://github.com/advisories/GHSA-rfgr-cjwv-66j6) 7.7.4 to 7.8.6. The other two lines remain at 5.7.3 and 6.3.2.

These tools handle archives, file matching and child processes while making the app. The archive check compares every file in the packaged app with the expected sources and verifies the external page verifier. None of the three flagged packages is in the app archive. Electron itself ships with the app and moves from 45.4.1 to 45.8.2.

## Build and check

Use Node 24 and the checked-in lock. The build pins electron-builder 26.18.0. The overrides align `@electron/asar` 4.3.4 and `@electron/universal` 3.0.6 with the modern glob API. Recheck them when the builder updates. The dependency tests cover nested versions and a real tar and ASAR round trip in a path containing spaces. npm still flags deprecations for `boolean` and `rimraf`. The Windows packaging target is NSIS. Squirrel is outside these checks.

From `apps/room-keeper` on an Apple silicon Mac with an interactive desktop, run

```sh
npm ci
npm ls --all
npm audit
npm audit signatures
npm exec --offline -- install-electron
npm test
npm run smoke
npm run dist:mac -- --arm64 -c.mac.identity=- -c.mac.notarize=false
hdiutil verify dist/Same-End-Room-Keeper-0.1.3-mac-arm64.dmg
```

Mount the image read-only. Set `APP` to the full path of its `Same End.app` and run

```sh
codesign --verify --deep --strict "$APP"
node scripts/verify-package.mjs "$APP/Contents/Resources"
KEEPER_TEST_BINARY="$APP/Contents/MacOS/Same End" npm run smoke
```

The published Mac app uses an [ad hoc signature](https://www.electronjs.org/docs/latest/tutorial/code-signing) and has no Apple notarisation. Verify the [exact download](README.md) against its published SHA-256. A local rebuild can differ.

## Verify the handover

Run these checks from `apps/family-pilot` in the [current application repository](https://github.com/ezzye/same-end-mark-2). Install ffmpeg, set `PILOT_BROWSER` to the full path of Chrome for Testing and build the web app. The checks use disposable profiles. The test creates its own unlisted room, posts, invitations and media. Never use an actual room link.

```sh
npm ci
npm run build
npm run test:devices
export PILOT_KEEPER_BINARY="$APP/Contents/MacOS/Same End"
node checks/room-devices-browser.mjs
node checks/room-devices-browser.mjs --silent-wake
PILOT_KEEP_OUTAGE=47 node checks/room-devices-browser.mjs
PILOT_KEEP_EPOCH=90 node checks/room-devices-browser.mjs
PILOT_KEEPER_PREVIOUS="$OLD_APP/Contents/MacOS/Same End" node checks/room-devices-browser.mjs
KEEPER_TEST_BINARY="$PILOT_KEEPER_BINARY" node checks/kept-page-native-journey.mjs
```

For the upgrade run, set `OLD_APP` to the verified 0.1.2 app. The first launch pairs the older app, the second reuses the same isolated profile in 0.1.3. The checks cover a new post after pairing, hidden windows, actual visitor playback after the owner's browser closes, restart without the pairing link, revocation and deletion. They check file hashes, video frames and decoded audio. They do not measure what a person heard or prove overnight uptime.

The separate invitation test checks a photo and video, the returning owner's removal of a photo, and access control. One invitation goes to the app and another to a visitor. A stranger opening either form of a member's post link must ask to follow before reading the room.
