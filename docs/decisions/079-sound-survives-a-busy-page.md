# ADR-079: Captured sound survives a busy page

Date: 2026-11-19
Status: Proposed patch (owner report, 19 November). Not released.

## What the owner heard

Over a two-hour match the sound of downloaded clips got steadily worse and was almost unusable by the end.

## What the clips show

Thirteen clips saved between 18:48 and 21:08 were decoded and measured. The format never changed (AAC-LC, 44.1 kHz,
stereo, about 90 kbit/s) and the video kept a steady 25 frames a second. The sound has stretches of exact digital
silence that the programme did not contain, and they grow through the evening:

| Saved | Silence in the clip | Holes |
|---|---|---|
| 18:48 to 19:55 (five clips) | 0 to 4% | 0 to 3 |
| 20:03 | 5% | 25 |
| 20:08 | 2% | 22 |
| 20:13 | 8% | 47 |
| 20:23 | 19% | 77 |
| 20:25 | 19% | 90 |
| 21:02 to 21:08 (three clips) | 26 to 27% | 76 to 85 |

The holes are not spread evenly. They come in runs of 8 to 10 seconds about every 28 seconds. Inside a run, damage
recurs every 1.1 seconds: at 20:08 one 40 ms hole per 1.1 seconds; at 21:02 about a second of every 1.1, with only
8 ms slivers of sound left, 55 to 130 ms apart.

## Why sound is lost

Sound from the shared tab arrives as buffers of about 10 ms. The page's main thread takes each one and hands it to
the encoder. While the page is busy the buffers wait in a queue, which held 256 of them: about 2.5 seconds. When the
queue is full the oldest sound is discarded. The encoder then notices the missing time and fills it with silence so
that sound and picture stay in step (`AudioEncoderWrapper`, gap padding). So any stretch in which the page cannot
keep up for more than 2.5 seconds becomes silence in the clip. The picture is unaffected because the video path
re-times frames.

This was reproduced with the app's own capture code in a real browser (`checks/audio-queue-browser.mjs`): a steady
tone recorded while the page is held for 6 seconds loses 3.4 seconds (6 minus the 2.5 the queue holds), and held for
12 seconds loses 9.4.

## Decision

1. **The sound queue holds about 30 seconds** (3000 buffers, was 256; `AUDIO_QUEUE` in
   `scripts/patch-mediabunny.mjs`). A busy page now delays sound instead of losing it; the sound is encoded when the
   page is free again, with its original timing. Worst case about 11 MB of waiting sound.
2. **The page reports whether it is keeping up** (`src/capture-health.ts`). The publisher measures how late encoded
   sound arrives against the recording's clock. From two seconds late the sharer sees one plain line; near thirty,
   that sound is being lost. The last minute and the worst of the capture are kept on `window.sameEndCaptureHealth`.
3. **A way to measure clips** (`scripts/measure-clip-silence.mjs`): the table above for any set of saved clips.

## What is not settled

- **What keeps the page busy, and why more as the match goes on.** The 1.1 second rhythm is the period of the page's
  housekeeping timer in `app.ts` (`setInterval(..., 1100)`), which walks everything the room has accumulated, so its
  cost can grow with the length of the match; the 28 second rhythm has not been matched to anything. This is an
  inference from the timing. It was not reproduced, because that needs a real two-hour capture. The new report on
  `window.sameEndCaptureHealth` is there to confirm or refute it at the next match.
- A queue of thirty seconds hides holds of up to thirty seconds. If the page becomes busier still, sound is lost
  again; the sharer is now told. The lasting cure is to stop the page's own work growing with the match, or to take
  the sound off the main thread.
- While sound is late, the fragments that carry it are late too, so a clip cut during a busy stretch can arrive
  later or with partial context.

## Checked

- `checks/audio-queue-browser.mjs`, Chromium, Opus in place of AAC (this build cannot encode AAC; the queue and the
  gap filling are the same code): with 256 buffers, page held 6 s loses 3.41 s and held 12 s loses 9.42 s; with 3000
  buffers both lose nothing and the recording contains the extra sound.
- `checks/capture-health.test.mjs`; the Mediabunny patch tests, including the upgrade from the released 256 state.

## Not checked

Real tab capture, AAC on a Mac, a match. Proof for the owner's own case is `scripts/measure-clip-silence.mjs` on
clips saved late in the next match, beside the figures above.
