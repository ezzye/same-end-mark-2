# Mobile playback when a post preview arrives

## Public room on 15 November 2026

A Mac browser captured a generated moving pitch and spoken commentary in an unlisted room on www.sameend.com. The host loaded `app-8f144be7f886bb39.js`. A source note identified the clip. Each simulated viewer joined the same room and used the exposed media controls. AI and transcription were disabled for this fixture.

| Viewer | Video | Separate audio |
| --- | --- | --- |
| iPhone SE (2nd generation), Safari on simulated iOS 26.5 | The playhead advanced from 0:02 to 0:09 with visible pitch movement. Pause was observed at 0:18. | Audio was tried first. The first Play advanced from 0:02 to 0:09. |
| iPhone 18 Pro, Safari on simulated iOS 27.0 | Get followed by Play produced different pitch frames at 0:02 and 0:09. | Audio was tried first. The first Play advanced from 0:02 to 0:09. |
| Android 16/API 36, Pixel 9a emulator, Chrome 157 | Get and Play advanced the clock from 0.56 to 3.07 seconds and rendered 63 additional frames. The video also decoded audio. | Switching to Play audio advanced the clock from 0.47 to 2.97 seconds. The receiver observed at most one unmuted playing element. |

On the second Android run, decoding the exact local Blob selected by the audio player yielded a 30.05-second stereo signal. Its RMS was 0.116 and its peak was 0.814. Of 600 channel windows, 578 exceeded the 0.001 RMS threshold. Tapping **Pause this audio** held the position at 3.146 seconds for 1.4 seconds. An earlier attempt to read the Blob via fetch returned a TypeError. The successful measurement read the existing Blob directly. The microphone was unused.

A separate pair of Safari runs used the same handset profile across the two runtimes. Video played after an explicit tap on both. In the reopened 26.5 session, the first tap attempt yielded no visible playback. Before and after captures of the same post showed a pitch preview inserted above the action row. The centre of Play audio moved from 53.5% to 75.2% of the screen height, about 190 logical points. A retry at the settled position advanced audio from 0:01 to 0:06. The tap target at dispatch was unobserved. The first audio tap on 27.0 advanced from 0:02 to 0:06.

## Layout correction

Social clip cards put their existing playback actions before the media area. A verified preview can appear below them without adding an empty tile or recreating the focused control or player. The design critic reviewed the comparison of the rendered card before and after image arrival. The change affects position while the preview loads. Playback can still change which controls are shown once a member presses Play.

The browser regression mounts the production timeline renderer and page styles in a 320 × 568 CSS-pixel viewport. It decodes a 640-pixel-wide generated image into an already actionable card. We set a two-CSS-pixel limit on displacement for both primary buttons before measuring. On base `df01c668`, the buttons both moved down 129.25 CSS pixels. With the correction both moved 0 pixels. The figure occupied zero height before the image arrived, then 137.25 pixels. The focused button and attached player node kept their identities. This controlled trial checks geometry. The public receiver trials above check playback.

These results cover generated peer-delivered content and simulator playback on the identified builds. They do not establish speaker output on a physical phone, performance on a separate mobile network, pre-26 iOS support or capture of protected programming. SF-02 remains open for its broader acceptance criteria.
