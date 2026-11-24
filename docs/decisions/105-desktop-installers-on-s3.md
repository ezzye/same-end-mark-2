# ADR-105 · Desktop installers are hosted on S3

24 November 2026. The owner decided that the desktop app's installers are hosted on S3 and not on a code-hosting release page.

Installers and one small note, `latest.json`, live under `https://downloads.sameend.com/keeper/`, served from a bucket that holds nothing else. The note names the newest version and, for each platform uploaded, the installer's file name and SHA-256. The desktop app's **Check for updates…** reads that note, accepts only the expected file name for its own platform, and points the person to Home on sameend.com, where the download, checksum and signing status are shown. Installing stays a manual step.

Home's download block keeps using `keeperRelease` in `apps/family-pilot/src/keeper-release.ts`. Its addresses change to the S3 address when the first installer is uploaded there and its checksum recorded. Bucket name and credentials stay in the release machine's environment. The publishing steps are in `apps/room-keeper/README.md`.

A reader may also send an owner's video privately from a saved post; ADR-103 already allows it and the owner confirmed it on the same day.
