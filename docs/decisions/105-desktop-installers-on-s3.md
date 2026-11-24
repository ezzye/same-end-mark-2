# ADR-105 · Desktop installers are hosted on S3

24 November 2026. The owner decided that the desktop app's installers are hosted on S3 and not on a code-hosting release page.

The distribution origin is the dedicated S3 regional HTTPS endpoint `https://same-end-keeper-dist-20261124.s3.eu-west-2.amazonaws.com/keeper/`. It serves versioned installers and `latest.json`. Anonymous access is limited to reading those release objects over HTTPS. The bucket holds software release objects only. The object policy and the release publisher's credentials are separate from room and media infrastructure.

Each qualified platform has its own latest version, exact installer filename and SHA-256 in the note. An omitted platform has no release on S3. Starting with 0.1.2 the desktop app's **Check for updates…** reads the note without following redirects. It validates its platform's version, filename and checksum before announcing an update. It can also report no newer release for this computer or a failed check. The app opens Home on sameend.com for manual download and installation. Users on 0.1.1 can visit Home in a browser for the first S3-backed update, because their tray still checks GitHub.

Home's download block keeps using `keeperRelease` in `apps/family-pilot/src/keeper-release.ts`. Each platform changes to its S3 address only after the exact installer passes native checks and anonymous readback. The publisher uploads the versioned installer with a create-only, checksum-verified write, verifies the Home release, then publishes the uncached `latest.json`. See the [Room Keeper release procedure](../../apps/room-keeper/README.md).
