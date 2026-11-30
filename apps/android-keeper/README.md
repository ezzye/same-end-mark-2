# Same End for Android

A small Android app for someone who wants a phone or tablet to keep their room. It shows Same End in a window of its own and, while a room is being kept, runs a foreground service with a permanent notification, which is what lets Android leave it running with the screen off. Nobody needs it to read or post. See [ADR-125](../../docs/decisions/125-keeping-for-longer.md).

It is a shell around the web app, like `apps/room-keeper`, and not a second client. Everything a room does is still in `apps/family-pilot`.

## What it does

- **One window.** It loads `https://www.sameend.com/` and nothing else. Other https links open in the person's browser after a press. Every other scheme is refused (`Policy.java`).
- **Keeping.** The page says `keep:` and the room's name when it is in a room, and `stop` when it leaves. The app starts or stops `KeepService`, which shows "Keeping “name”", and holds a partial wake lock. On Android versions before 14 it also requests the legacy Wi-Fi lock. The messages are accepted only from Same End's origin, in the main frame (`Rooms.java`).
- **Stop keeping**, on the notification, asks the page to leave its room.
- **The page outlives the screen.** The WebView belongs to the process, not the activity, so the keeper can continue without its activity. When the physical display is off, the app moves its WebView into a tiny private display to keep WebRTC signalling responsive. The display renders only the keeper’s own window and immediately discards its frames. The notification is the way back in and the way to stop.
- **The first time a room is kept** it asks for the notification permission (Android 13 and later) and offers the setting that lets it run without battery limits.
- **Storage.** Keys, the nickname and kept posts live in the window's own storage inside the app. They are excluded from cloud backup and device transfer. Uninstalling the app, or clearing its data, loses them.
- **No capture.** Camera, microphone and screen requests are refused. Sharing a tab stays in Chrome on a computer.

It does not start by itself after the phone restarts, and it has no updater. Home, opened inside an older app, shows a newer version when one is published.

## Build

Needs JDK 17 or newer, the Android SDK (platform 35, build-tools 35.0.0) and Gradle 8.11 or newer. Set `ANDROID_HOME`. The following versions were used on an Apple Silicon Mac for the build in this handoff:

- Eclipse Temurin JDK 21.0.13.1+2; macOS AArch64 archive SHA-256 `48067f2b7c958ed104a9d8a5749be7d25220b0a356b4d2d1bcfaab3e16ad0b14`.
- Gradle 8.14.3 binary distribution SHA-256 `bd71102213493060956ec229d946beee57158dbd89d0e62b91bca0fa2c5f3531`.
- Android command-line tools for macOS ARM 15859902 SHA-256 `835b62a26162b229b441d1f6d4680383815a270809eb33522c0d480fa5002c4e`, SDK platform 35 and build-tools 35.0.0.

Download the JDK from [Adoptium](https://adoptium.net/temurin/releases/), Gradle from [Gradle releases](https://gradle.org/releases/) and Android tools from [Android Developers](https://developer.android.com/studio#command-line-tools-only); verify the publisher's checksum for the exact archive and platform you use. Installing the Android SDK requires accepting its licence. The Gradle wrapper and dependency verification metadata are not included, and dependencies are fetched from Google and Maven Central; these instructions do not guarantee byte-for-byte reproducible builds.

```sh
gradle testDebugUnitTest      # the link and message rules
gradle assembleDebug          # app/build/outputs/apk/debug/Same-End-Room-Keeper-<version>-android-debug.apk
```

A debug build is for trying on your own phone. It is signed with a throwaway key, cannot be updated by a release build, and is never published.

## A release

A release is signed with its publisher's own key. Third-party builders must create and protect their own key; the official Same End key is private and is never needed to build the source. Android accepts an update only when it is signed with the same key as the installed app, so a third-party build cannot update the official app or vice versa. **Keep and back up your key, and never commit it or its passwords.** Losing it means users of your signed app must uninstall and start again.

1. Once, make a key outside the repository: `keytool -genkeypair -v -keystore <somewhere safe>/same-end-android.jks -keyalg RSA -keysize 4096 -validity 10000 -alias sameend`.
2. Beside this README, write `keystore.properties` (ignored by git) with `storeFile=<absolute path>`, `storePassword=…`, `keyAlias=sameend`, `keyPassword=…`.
3. Raise `versionCode` and `versionName` in `app/build.gradle`, then `gradle testDebugUnitTest assembleRelease`. The file is `app/build/outputs/apk/release/Same-End-Room-Keeper-<version>-android.apk`.
4. Check it: `$ANDROID_HOME/build-tools/35.0.0/apksigner verify --print-certs <file>`. Record the certificate's SHA-256; it must be the same for every release.

## Before it is published: the run on a real phone

Use the exact file to be published and record the phone, Android version, file SHA-256 and test outcomes. See the GitHub release for the published build’s acceptance evidence.

1. Install the file. Open Same End, pick a nickname, open your room from its private invitation under Your lasting pages with **Keep this room in this app**.
2. The notification "Keeping “your room”" appears. Allow notifications and the battery setting when asked.
3. Turn the screen off. From another device, with the owner's browser closed, open the room and read a post, load a picture and play a clip that the other device has never held. Repeat after 10 minutes, 1 hour and overnight on a charger and Wi-Fi.
4. Swipe the app away from recent apps. The notification should stay and the room should still be reachable.
5. Press **Stop keeping**. The notification goes and the other device shows the room as away.
6. Open an outside link from a post: it opens in the browser, not in the app.
7. Try the same on mobile data, and note whether the room is reachable; some networks will not allow it.

If step 3 fails on a phone, note the make. Some makers stop apps more harshly than Android itself, and the fix is a setting on that phone, which the page should then name.

## Publishing

As for the computer installers (`apps/room-keeper/README.md`, "Publishing a release"): upload the exact tested file to `same-end-keeper-dist-20261124` under `keeper/` with content type `application/vnd.android.package-archive`, create-only, then verify an anonymous download byte for byte. Add an `android` entry to `keeperRelease` in `apps/family-pilot/src/keeper-release.ts` with the version, exact URL, SHA-256 and `signing: "own-key"`, and release the site. The page refuses any other file name, host or signing.
