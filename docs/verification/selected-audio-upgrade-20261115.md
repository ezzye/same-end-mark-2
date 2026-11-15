# Playing audio while a post gains video

On 15 November the original two-browser check ended at `upgrade-selected-audio` after its resource monitor lost process-identity evidence and closed the browser. Its report recorded a closed page. A repeat on regular Mac Chrome 156.0.8078.82 identified a previously observed updater child in the zombie state. Another attempt observed a child disappear between enumeration and measurement. The original report cannot identify its precise kernel event. None establishes that an audio decoder crashed, a disk filled up or the room coordinator dropped a viewer.

## Reproducing the regression

Follow the [browser operator instructions](social-feed-browser-operator.md) with `PILOT_SELECTED_AUDIO_UPGRADE=1`. On Chrome for Testing 156.0.8078.4, two local browser contexts passed the focused case in 28.6 seconds. The viewer played the signed AAC audio, paused, resumed and continued advancing as video arrived on the same post. Pressing Play switched to H.264 video with AAC audio. The resource measurements, input integrity and cleanup passed.

The full public-room fixture passed all 27 checks in 156.9 seconds. It saw a request for the signed audio fragment manifest and for all four fragment objects, and verified the played bytes. It also checked two-column layout, fresh tab-captured media, interrupted connectivity, reopen and cleanup. The test excludes posts already restored from disk when identifying the new capture. This avoids counting an older announcement as a new recording.

## Repeating the phone check

1. On a Mac, share a moving tab with sound, create a room and list it on the homepage.
2. On a cellular Android phone with Wi-Fi off, open the homepage and tap **Join room** on that listing.
3. To exercise an audio-first transfer, open **Viewing options** and turn off **Automatically prepare available video clips**. Choose a post with **Play audio** and **Get video**.
4. Play the audio. On the same post tap **Get video**. The audio should keep its place and continue playing when **Play video** becomes available.
5. Tap **Play video**. Check that the same post plays moving picture and sound and that the separate audio player goes quiet. Restore the viewing preference after the check.

## Physical production result

The integrated run on www.sameend.com passed 24 checks. Regular Mac Chrome shared a generated moving picture and spoken audio. A physical Pixel 10 Pro XL running Chrome 157 opened the homepage, tapped the newly listed room and joined its peer. Automated trusted touch selected Play audio, Get video and Play video on the same card. Automatic video preparation was off for this test to make the transfer reproducible.

- The selected audio position advanced from 2.12 to 19.95 seconds while video was prepared. All 130 sampled positions advanced. The largest gap between observations was 157 milliseconds.
- One card remained. The same card owned the audio before and after preparation and the video after selection. The video advanced from frame 11 to frame 73, with decoded audio increasing from 7,588 to 34,440 bytes. The separate audio player was quiet. No listener evaluated the phone speaker.
- At entry and after playback the default network was validated cellular, Wi-Fi was off, and Android reported its 5G non-standalone indicator. The selected WebRTC pair used host and server-reflexive candidates and received 1,053,492 bytes. The phone loaded the application bundle identified by the live manifest. These observations establish the tested network path; they do not measure carrier scheduling or general 5G performance.
- The listing was removed, the host left, the owned test tab and browser were closed, the USB debugging forward was removed, and the original viewing preference and Wi-Fi setting were restored.

Private integrated receipt SHA-256 `471c9e34569338acf1bf8b59b8761c645cdd42063e0b1b0eae341bc597d20edd`. Public application SHA-256 `9b748e85316ddaa9e76722c906a64461d40541b8164e136f66cb8f9adf047dea`. The repair changes verification code and documentation. Its built app matches the public app byte for byte.
