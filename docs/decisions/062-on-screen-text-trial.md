# ADR-062 — On-screen text: an optional trial on the sharer's laptop

Optional trial on 15 November 2026. Qualified with generated graphics in the VM and a real captured Chrome tab on the Mac. Broadcast accuracy and long-running impact on capture still need measurement.

## Owner decision

Yes, as an optional trial on the sharing laptop. Start with the scoreboard and match clock. Load the recognition model only when enabled, keep frames on the laptop, label the result as a screen reading. A replay can show an old score perfectly clearly. Measure accuracy and capture performance before making it a default.

## What it does

- **Opt-in.** A box under "Automatic transcript and AI options": "Trial: read the scoreboard and match clock from my shared screen". Unticked by default, cleared on leaving, sharer only.
- **Nothing loads until it is ticked.** The recogniser is not in `app.js`. Ticking the box fetches four files from this site (`ocr-assets.mjs`): a small engine bundle, the tesseract.js worker, the LSTM core and English data, 7.0 MB in all, third-party worker, core and data pinned by size and SHA-256 at build (the locally built engine is covered by the static manifest) and each below 4 MiB. No CDN and no remote language path. The browser may keep the language data in its own storage for the next time.
- **Frames stay on the laptop.** About every ten seconds, while sharing, one still is taken from the shared-screen track (`ImageCapture.grabFrame`), the top 28% is cropped and enlarged on a canvas, and the PNG is handed to a worker in the same page. It is never sent, stored or added to the room. `src/screen-reading.ts` contains no network call.
- **Narrow reading.** `parseScreenReading` accepts two team codes of two to four capitals around two numbers up to 19, and a minutes:seconds clock. Anything else is not a reading. The clock is removed before the score is looked for.
- **Worker lifecycle.** The page owns the pinned Tesseract worker directly using its 6.0.1 worker protocol, rather than the library startup wrapper, which does not expose its worker during setup. Startup is bounded to 45 seconds; failure, timeout or opt-out terminates the worker, rejects pending work and fences results. Rapid off/on changes cannot overlap workers; retry starts a fresh worker after the previous one terminates. The browser controls transport cancellation and cache behavior.
- **Two frames.** A score is shown only after two consecutive reads agree. Each displayed clock comes from that same second frame. An absent, failed or different reading clears the old result; a new read also clears it while in progress.
- **A screen reading, not a fact.** The sharer alone sees "Screen reading, not confirmed: HAL 1–0 MAR · clock 34:12." **Put in my message box** places "Screen reading from my shared screen, not confirmed: … A replay can show an old score." after any existing draft in the sharer's own composer. Nothing is posted unless the sharer then sends it, as their own member post. The reading is never sent to the Editor or the gateway; member posts never are, and the football score policy for AI text is unchanged.
- **Measurement.** The status line and the test-mode snapshot (`screenReading`) report recogniser load time, time per read, time per still, reads and reads with a scoreboard.

## Measured so far

`checks/screen-reading-browser.mjs`, headless Chromium in a Linux VM, six generated 1280×720 pictures with a drawn scoreboard:

- Nothing under `/ocr/` is requested before the engine is asked for; afterwards only the four pinned same-origin files (7,018,604 bytes with the engine bundle excluded from the pinned total).
- Recogniser ready in about 0.15 s from a local server. Average read 73 ms per enlarged band.
- Score read correctly on four of six boards and the clock on four of six. The two failures were the small-lettered boards (20-pixel type), which read as nothing. No board produced a wrong score.
- At the captured size the recogniser read nothing; the band is therefore enlarged to about 2,560 pixels wide. Sparse-text segmentation read nothing and was dropped. Three-times enlargement read the small boards but added noise and doubled the time, so it was not adopted.

On the Mac, the same six generated graphics yielded five correct scores, one unread score, no incorrect score and six correct clocks. Recognition averaged 69 ms. A separate generated scoreboard shared through the Chrome tab picker reached the room’s draft composer. The sharer can review and edit this draft. The first browser run exposed a missing separator after an existing draft. The control now inserts a space and leaves the draft intact if the complete new text would exceed the message limit. The failure and retry cases are covered separately. None of these runs establishes accuracy for broadcast graphics.

## To measure before any wider use

Accuracy on real broadcast scoreboards from several providers, including small and stylised type, scores in two digits and added time; misreads during wipes and replays; `grabFrame` and read time on the sharing laptop while it is also capturing, encoding and transcribing; any effect on capture start and fragment timing (ADR-061); download time on a home connection; Safari and Firefox, which lack `ImageCapture` (the trial then says it cannot take a still).

## Limits

The coordinator's legacy copy of the page does not package the recogniser, so the trial reports that it could not be started there; the Pages build includes it. There is no cue for which region holds the scoreboard, no confirmation by the commentary, and no use of the reading by the Editor. Those are later decisions for the owner, after measurement.

## Checks

`checks/screen-reading-engine.test.mjs` injects failures, stalls and cancellation at each setup stage and checks worker ownership. `checks/screen-reading.test.mjs`: parsing, including spacing the recogniser really produced; nothing loaded before enabling and nothing scheduled after disabling; two-frame agreement; failed and late loads; same-origin pinned paths and no recogniser in `app.ts`. `checks/clip-context-moments.test.mjs` fences accepted streams against cancelled or ended pickers. Both host capture entry points share that accepted-stream hook; stopping clears the track and worker. `checks/domain-support.test.mjs` and `checks/public-app-assets.test.mjs` include the new pinned files in the Pages manifest.

### Subsequent room observation, 18 November 2026

Football screen reading now can produce a signed text observation in the room when a gap separates two confirmed score pairs and prevents a video bracket. The capture and source checks are described in [the score-reading trial](../verification/score-reading-through-a-gap-20261118.md). Automatic and manually supplied scores have independent signed kinds. The screen observation keeps the source clock and makes no claim about a scorer or the time a goal occurred.

The same text update can preserve a four-frame score change when its selected video never commits. A successfully signed score caption fulfils the reading. See [the score export checks](../verification/score-reading-through-a-gap-20261118.md#a-confirmed-change-whose-clip-cannot-be-exported).
