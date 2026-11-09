# ADR-047: Automatic smaller clip selection

Status: implementation under verification; not a deployed or device-qualified result.

## Decision

Keep the signed original moment as the only timeline card. Its sharer may prepare one optional `small-video/1` representation in a dedicated, bounded worker. The representation is separately signed and bound to the exact parent signature and manifest. Original video, sound, chat, images and transcripts remain available through their existing owners. Media travels through peer data channels; the coordinator supplies policy and executable metadata, never clip payloads.

The worker requests AVC at 320×180, 15 frames per second and 180 kbit/s. It copies AAC rather than reducing audio quality in this slice. Actual output must fit its existing byte limit and be smaller, including the manifest allowance. Requested bitrate is not an output-size guarantee. Preparation has one active operation, the newest pending moment and a one-minute start interval. Failure cannot undo publication of an original. An unsettled encoder disables this optional preparation for the page. During an active audio capture, preparation is admitted only while the expected audio epoch is running, source metadata is fresh and its media edge keeps advancing. Unknown health, a source error or 1.5 seconds without observed progress holds or aborts optional work. Head updates and the existing status tick drive this guard. It is a conservative source-progress heuristic, not a real-time CPU quota or proof of remote listening; concurrent browser audio and encoding still need a separate gate.

## Delivery and orientation

Choose a representation before calling the existing admission policy once. Retained original pieces keep their exact identity across reconnection or an audio-safety hold; a late smaller copy cannot replace them. Otherwise, prefer a complete local original, then a local smaller copy. Unknown or constrained delivery prefers an available smaller copy. Original video requires sufficient measured delivery, available allowance and a twofold margin to finish within half its duration, bounded to 5–30 seconds. An original above the automatic byte limit also prefers the smaller copy. Normal admission and live-audio protection still apply. A smaller-copy cold probe may use recent peer-verified progress of at least a quarter of its bytes (and one 16 KiB piece) for the existing single extension; originals retain their 256 KiB floor. Cached, stale, foreign or insufficient progress cannot extend a probe. The original 60-second extension ceiling and whole-request charging remain unchanged.

A new remote moment may wait up to five monotonic seconds for smaller metadata before committing to an original. Arriving smaller metadata can end the wait early. The wait spends no admission allowance, does not restart on repeated renders and does not pause live audio. It does not wait indefinitely for an unsupported sharer. Existing playback, reading, typing, pause intent, newest-first card order and programme positions remain owned by their existing controllers.

The final mux is checked against its parent: AAC configuration, packet bytes and timestamps must match; remux origin movement is limited to 3 ms; video first and last timestamps must remain within 100 ms. These checks bound media clocks. They do not establish exact scene equivalence, visual quality, speech intelligibility or an editorial judgement.

## Storage and compatibility

Original and smaller copies share the room's existing 32 MiB retained-memory accounting and 64-item limits, including verified-resume reservations. Caller buffers, publication staging, decoder allocations and active enrichment copies are separately bounded; 32 MiB is not a total process-memory guarantee. Optional copies are evicted first and cannot displace an original to make room for themselves. Parent removal removes its child; active and resumable families are protected. Smaller copies are memory-only. The existing opt-in laptop storage format continues to store originals.

Peers exchange a bounded capability handshake before rendition metadata or inventory. Older peers continue to receive original cards. Announcements send the newest parent, its rendition and local availability together before moving to older items. The first capability acknowledgement fences and immediately replaces an active history pass, so it does not wait behind older cards. Repeated acknowledgements cannot restart it again. Asset authorization, hash verification and forwarding remain within the existing peer engine.

## Cancellation

Before the final remux starts, a requested cancellation joins the operation and the public conversion and cached output-cancellation promises before acknowledging it. The worker checks the abort fence after asynchronous codec lookup and before allocating output. Input disposal invokes the documented cancellation of reads and decoders; its private asynchronous demux disposal is not an awaitable guarantee. Remux-stage cancellation, rejected release, missing acknowledgement or timeout remains uncertain and disables the optional encoder for the page. The original clip remains available.

## Executable distribution

The build writes a fingerprinted encoder JavaScript file and a bounded manifest. The coordinator advertises verified code metadata; local and AWS routes serve only that exact executable, with immutable caching. Pages preparation copies the same verified file. The browser creates the worker from its own origin. This is application code distribution, not an HTTP media route. Code loading has an initial bandwidth cost; cache reuse prevents downloading the same encoder for every clip. Unsupported or unavailable workers leave the original path usable.

## Evidence and remaining checks

An independently reviewed synthetic codec observation on the earlier controller source produced 357,059 media bytes from 1,778,122 original bytes. Both outputs rendered at least three native video frames; 282 AAC packets matched and a generated tone decoded. This is one six-second synthetic example, not a football compression ratio, a full-clip quality review, a live-audio continuity test or peer delivery evidence. Earlier failed observations remain failed.

The integrated path, stricter final-clock checks, cancellation, constrained peer delivery, code packaging, release deployment and physical Android/Windows/Mac acceptance require their own evidence before qualification. No 100-viewer capacity claim follows from this decision. Lower-bitrate audio variants and tracker allocation are separate later work.
