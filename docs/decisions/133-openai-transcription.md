# ADR-133: Programme sound may go to OpenAI for transcription, with the device's recogniser as the fallback

7 December 2026: [ADR-134](134-sharing-a-camera.md) extends this from a shared tab to a video file the host plays to the room. A camera's microphone remains excluded.

6 December 2026. Status: implemented for the family pilot.

## The decision, in the owner's words

"I think the rule for SE mk2 can be released for openai whisper as it is only audio. So allow the use of openAI whisper with a fallback to browser only transcription when openai credits runs out or not available for some reason."

"I think my friends and relatives will more appreciate SE mk2 getting it right rather than being sometimes wrong but keeping audio on the edge only."

## Why

ADR-132 measured it: the save and near-miss rules found 4 of 17 listed actions on the words of the app's on-device recogniser and 15 of 17 on the words of a large Whisper run offline. The goal reading in ADR-131 depends on the words in the same way.

## What it changes

Until now programme sound left the host's device only over peer connections (AGENTS.md), and the hosting settings say "With shared sound, your device transcribes English." With this decision the host's device may send short pieces of programme sound to OpenAI through the coordinator, and receive text back. Video and stills are not covered. Viewers still receive sound only from peers.

## Implementation

Following the owner’s 6 December request, OpenAI transcription of shared-tab sound and local scoreboard reading start enabled. Each browser remembers the host’s explicit choices across reloads and later rooms. The browser still requests a new tab capture after the host reloads. The browser takes mono sound from the shared programme tab and makes short WAV chunks. Microphones, guest conversation, images and video stay outside this route. The host can turn the option off during sharing.

The existing commentary Lambda accepts audio at `POST /api/transcription`. It checks the frontend origin, a live room, a ready host, its token and its current source key. Before sending any audio it atomically reserves time against the room’s UTC-day allowance, the request identity and cost against the same verified grant used for OpenAI text calls. A room can send up to 120 minutes per UTC day. Runtime settings on the server keep the OpenAI credential out of the browser.

The production choice is `gpt-transcribe` at OpenAI’s audio transcriptions endpoint. Its published rate on 6 December 2026 was $0.0045 per minute. The service rounds reservations up to whole seconds. The [grant policy](074-capped-ai-providers.md) reserves $10 headroom on a verified $200 award and stops at expiry. Only the app's own calls are within its ledger. [OpenAI transcription pricing](https://developers.openai.com/api/docs/models/gpt-transcribe)

If a cloud request fails, times out or cannot use the grant, the browser passes the same programme samples to its local recogniser. Subsequent eligible chunks can use the service again after backoff. The event recogniser can use the captured time window to request footage. A transcript with no word timestamps supplies no word-level timing or verified score. Live viewers keep receiving programme sound over their existing peer connections.
