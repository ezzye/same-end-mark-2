# Proposed local recognition qualification — 14 November 2026

This is a prepared test, not a result. Run only after other release/browser tests have completed and their owned-browser cleanup has been verified. The runner enforces its existing owned-resource guard, source/bundle identity, a fresh private mode-0700 report directory and an eight-minute outer deadline. No real programme, provider, account, publication, native share or social destination is used.

The host and receiver join one private loopback room on one Mac. A trusted source-tab click plays the existing vetted fictional-football-72s.wav and draws moving generated pixels. The host leaves clip sampled-speech recognition enabled, disables live transcript and AI commentary, and starts ordinary automatic screen-and-tab-audio capture. No fixture publishes a post, transcript, signature, picture or media. The local coordinator has no commentary provider configured, and the browser network route blocks all non-allowlisted or external requests. Its observed WebSocket frames must be JSON control with no binary or media-shaped fields; the allowed HTTP endpoints contain no media route. This is an application-level observation and allowlist, not a browser-process or packet-level network audit.

Pass requires all of the following in a single run:

- The captured source contains live browser tab video and audio, and an automatically generated signed post arrives through the ordinary peer path.
- One locally recognised, signed source passage arrives for that exact card, manifest and clip-relative sample range, passes the production validator, and appears verbatim on the ordinary post with the speech-recognition label. A missing, fragmented, late or otherwise ineligible sample is a failure, never substituted with fixture words. An opening capital and terminal punctuation are a narrow boundary heuristic, not proof of accuracy or semantic completeness.
- Before the receiver chooses Play, there are no native media play calls or WebAudio starts. One trusted Play for the exact post yields advancing native video frames and decoded audio bytes. The received manifest and each selected video object are observed via P2P OPEN and verified against the stored signed manifest.
- The receiver opens the ordinary selected-media share dialog. Its draft must match the actual signed recognition and its attribution must identify uncertain sampled speech recognition. No prepare, download, native share, link creation or external publication is performed, and opening the dialog must not start another player.
- The private report retains the actual signed card and recognition text/range, capture and playback observations, source WAV hash and scenario metadata, a hash-identified copy of the exact received MP4, and screenshots of the actual post and share dialog. An independent Editor must separately read the text and watch and listen to the captured MP4; native decode counters are not a listening review. Capture-start fixture playback offsets are approximate and never presented as match or sample timestamps.
- Provider availability is false, no provider request is observed, all tracker observations and cleanup/resource/input-integrity checks pass, and no prohibited request or page error occurs.

The qualification does not establish real match speech quality, semantic faithfulness, human audibility, multi-publisher support, device/network diversity or production acceptance. Missing artifacts, timeout, model initialization failure, ASR boundary rejection, unknown network or cleanup state remain explicit failures.

After the release tests are complete, create a fresh private directory and choose a fresh report filename. From `apps/family-pilot`, with the source and bundle already built:

```sh
PILOT_RECOGNITION_NATIVE=1 \
PILOT_BROWSER='/Users/errolelliott/IdeaProjects/same-end-mark-2/apps/family-pilot/.local/chrome-for-testing/156.0.8078.73/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing' \
PILOT_VERSION='156.0.8078.73' \
PILOT_FFMPEG='/opt/homebrew/bin/ffmpeg' \
PILOT_FFPROBE='/opt/homebrew/bin/ffprobe' \
PILOT_REPORT='/absolute/private-0700-directory/recognition-native.json' \
node checks/social-feed-browser.mjs
```

The qualification uses the pinned Chrome for Testing binary. Verify its version before the run. Save and protect the report plus `.captured.mp4`, `.post.png`, `.share-preview.png` and resource evidence together. The source fixture remains at `checks/fixtures/fictional-football-72s.wav`; its expected hash and scenario description are in `checks/fixtures/fictional-football-README.md`. No qualification browser was launched during preparation.

### Native1 diagnostic and follow-up

The first native run produced a signed source-bound sample, actual receiver Play with native video/audio decode, and a labelled share preview, but the run failed its HTTP guard on eleven `blocked-request/other` observations. That report did not retain request paths or methods, so those exact requests cannot be identified from the saved evidence. Source inspection found the recognition-specific guard omitted the normal local directory endpoint: the app requests a directory listing on mount, polls while visible, and the host can send a metadata-only review request. The revised guard admits only exact same-origin directory GET and bounded, correctly shaped host-review POST; HTTP media, provider requests, unrelated actions, unknown paths, queries and external origins remain blocked. Future reports record only safe fixed paths or `[redacted]`, method, decision category and blocked or HTTP error status; request bodies, tokens and query values are never recorded. This is a hypothesis for native1's failure, not retrospective proof of its paths.

The generated script explicitly names Green United; an independent Editor has reported the recognised buildup and team name as supported by the supplied script and exact captured audio. This is an editorial finding for that sample, not a general ASR accuracy result. The recognised passage ends before the outcome; the interface does not infer a result.

### Native2 local directory status

Native2's diagnostic identified the blocked request as a same-origin `POST /api/directory` but deliberately retained no body. The ordinary host join unconditionally invokes `refreshDirectLinkStatus`, which sends exactly `{action:'direct-status', roomId, hostToken}`; the local coordinator authenticates the host and returns only the enabled state. Its timing and the absence of a prepare/share action make this the identified normal request for the observed block, although the redacted native2 body cannot independently prove its action. The gate now permits that exact bounded action and key shape alongside the existing host review. It continues to reject direct link creation, revocation, enabling, extra fields, invalid credentials shapes, HTTP media, provider calls and external requests. No response credential, request body, invitation or private token enters the diagnostic ledger.
