# Build Same End from source

## Web app and coordinator

Use the Node version in [apps/family-pilot/.node-version](apps/family-pilot/.node-version).

```sh
cd apps/family-pilot
npm ci
npm run prepare:transcription -- --download
npm run build
npm run check
npm test
npm start
```

Open http://localhost:4180. The browser app and local room coordinator run from this checkout. The transcription preparation step downloads the pinned model and checks its digest. For independent deployment with your own AWS resources, see the [coordinator and static site instructions](apps/family-pilot/README.md).

## Keeper apps

- The [Mac and Windows build instructions](apps/room-keeper/README.md) explain the Electron build, tests and installers.
- The [Android build instructions](apps/android-keeper/README.md) list the SDK and tool versions, test commands and APK signing steps. Builders sign with their own keys.

## Licensing

Same End's original software and associated documentation are available under the [MIT licence](LICENSE). Dependencies retain their own licences. See the [bundled dependency notices](apps/family-pilot/dependency-notices.mjs), [photo credits](apps/family-pilot/assets/photos/CREDITS.md), and [transcription notices](transcription). The project licence does not grant permission to distribute programmes or other content people share in their rooms.
