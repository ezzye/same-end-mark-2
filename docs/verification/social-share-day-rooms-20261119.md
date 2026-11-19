# Social sharing and owner return — 19 November 2026

ADR-077 and ADR-078 change the release order. Publish the compatible interface and both smaller-video worker URLs first. Then allow new clients to request a day-long room from the coordinator. Keep the previous worker available to tabs that already selected it. Existing rooms retain their recorded deadline.

## Mac evidence before release

- All 4,955 Node checks on candidate b92d74bf passed on macOS. The type check passed. The Chrome owner-return journey passed eight checks, including a second tab, local storage denial, the original invitation and two-way conversation.
- Chromium and Firefox passed fifteen Editor sharing checks. A new viewer reached the selected signed post. An unavailable post left the rest of the room usable.
- The regular Mac Chrome captured a moving generated picture and sound in a tab. Opening Share prepared nonempty words, the link to the selected clip and its file. A single destination click produced a 442,316-byte download identical to the preview. It contained 30.1 seconds of 640 × 360 H.264 video and AAC sound. A third browser opened the shared post. Reloading the capturing tab restored the owner and conversation without starting capture again.
- The local loopback journey intercepted the Bluesky composer request before any words or room credential reached that service. X does not shorten loopback IP links. No post was submitted to any social site.
- The elapsed-day boundary is covered by advancing the test clock. These checks do not represent a full day of continuous use.
