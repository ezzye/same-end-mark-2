# ADR-079 · Preserve clip sound while the sharing tab is busy

19 November 2026. Applies to local clip production.

## Incident

Thirteen distinct MP4 files saved during the reported evening contained AAC-LC stereo at 44.1 kHz. Decoding at the original sample rate and counting spans of at least 5 ms with *both* channels within two signed 16-bit amplitude units of zero gave these results. Times refer to the local files' modification times in UTC.

| Saved | Distinct files | Near-silence as a share of decoded audio |
| --- | ---: | ---: |
| 18:48–19:55 | 5 | 0–3.74% |
| 20:03–20:13 | 3 | 2.26–7.60% |
| 20:23–20:25 | 2 | 18.71–18.80% |
| 21:02–21:08 | 3 | 25.33–26.43% |

Two late clips averaged about 12.5–12.7 video frames per second. The original programme audio and a performance trace for the incident were unavailable. Quiet samples in a recording alone cannot identify where they arose.

## Change

The pinned Mediabunny native audio-track processor now requests a queue of 3,000 captured buffers, previously 256. At 10 ms per buffer this gives about 30 seconds of capacity. The actual window depends on the browser and buffer duration. At 48 kHz stereo, 30 seconds of float PCM represents about 11 MiB per full queue before overhead. The existing encoder backpressure and video recovery paths still apply. Browsers using the ScriptProcessor fallback do not use this queue.

The first-choice recorder mixes H.264 video with AAC. Its fixed-rate video path can switch recorders after a delay exceeding five seconds and retire the current clip window. A measurement of the audio queue in isolation cannot establish that an entire video clip will survive such a switch.

During host or additional-sharer capture, a local message appears beside the sharing controls if encoded sound has recently run at least two seconds late. Longer delays prompt a warning about possible gaps. Packet timestamps measure lag and cannot establish that a gap was filled with silence. Each recorder has its own baseline. Local capture statistics clear for the next sharing session and retain the last session's maxima after stop.

On the sharing tab, `window.sameEndCaptureHealth` gives `active`, `worstLagMs`, `worstHeldMs` (foreground timer delay), and `worstRoomUpdateMs` (synchronous duration of the 1.1-second room update). This uses constant space per active meter. Comparing callback runtime with observed delay helps distinguish expensive room updates from delays before they run. Asynchronous work scheduled by the update is outside its runtime measurement.

## Verification

The reproducible queue regression in `checks/audio-queue-browser.mjs` uses a continuous Web Audio tone, established pre-roll, two hold durations, and decoded Opus. The native Mac trial uses an actual captured Chrome tab with moving frames and a continuous independently generated tone. Independent checks include source audio-clock progression, video frames, decoded AAC duration, interior quiet intervals and tone at the end of the downloaded clip.

In the paired Mac trial the original and revised apps shared the same kind of generated Chrome tab, with a 440 Hz tone and moving square. The sharing page was held for 3.600 seconds about 104 seconds after capture started. The source advanced its audio clock and continued generating picture during the hold. Both builds published a normal highlight at about 121 seconds, which was exported through the post’s Share and Download controls. Both exports decoded to 30.000 seconds of stereo AAC with H.264 video. The original had a 2.862-second interior gap (9.54%). The revised export had zero qualifying quiet intervals and tone in the final second. This is local generated-source evidence. No listener or full broadcast was part of this trial.

To measure saved clips on the Mac:

```sh
node apps/family-pilot/scripts/measure-clip-silence.mjs ~/Downloads/same-end-clip*.mp4
```

The measurement streams decoded audio, keeps channels separate and reports near-silence. Compare with a known audible source where possible, and check audio and video durations separately for truncation.

## Remaining evidence

A continuous recorder retains finalized MP4 sample metadata. A synthetic 6,000-packet mux retained 5,916 finalized sample records during capture and 6,000 after finalization, with cleared payload fields in those records. That establishes growth in record count. Its memory cost, any CPU or garbage-collection impact, and the cause of the reported periodic pauses require profiling during a long capture. A late-match comparison on fresh clips remains open.
