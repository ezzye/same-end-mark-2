# Sharing one match post from a phone

A member can share a specific verified file and its attributed caption when the source author enables outside sharing. The caption includes a direct room link. Someone who follows it joins as an ordinary member and can choose to play the selected post.

## When the phone's share sheet stays open

Preparing the file requires a current permission. The preparation lasts at most 30 seconds. Opening the phone's share sheet while that permission is valid is a deliberate handoff of those bytes. The chooser may outlast the preparation. The app now reports the result of the original tap, even if the permission to start another handoff has expired. Cancelling keeps the member's draft. A fresh preparation is required to send expired media again. An old chooser or clipboard result cannot replace the status of a different post or a newer draft. The own-chat text flow uses the same timing rule.

The browser tests support for the complete file-and-text payload. If the receiving app omits the text, members can copy the caption, including its room link. Browsers without file sharing offer **Download media** and **Copy caption**. The receiving app determines what it will use. The app labels a successful handoff without claiming publication. See the [Web Share API](https://www.w3.org/TR/web-share/) and the [existing X composer and selected-file checks](selected-post-export-20261113.md).

## Failure history and scope

The independent critic reproduced a valid share that took 31 seconds. The previous client reported only the expired preparation and lost the cancellation result. Delayed success or cancellation is now reported for the same open draft. Independent checks also exercised stale completions across reopening and replacement.

The first phone run stopped at a selector matching both the chat and media dialogs. Two later runs stopped at a mobile Prepare-button click. All three recorded genuine Wi-Fi-to-cellular clip playback before the failed share steps. A focused physical baseline showed that the enabled button lay below the visible viewport with the keyboard up. An ordinary scroll and tap succeeded, and the real Android chooser opened and cancelled. That run did not prove the keyboard was the cause of each earlier timeout. A further harness correction let the newcomer follow the link's normal automatic admission flow. A hidden Join button is not part of that journey.

Physical-device and recipient results are recorded separately from source checks. A selected file reaching the Android share sheet, a receiving application saving the bytes, a newcomer joining and playing, and a person sending a social post are distinct outcomes. No public social post is required for these checks.
