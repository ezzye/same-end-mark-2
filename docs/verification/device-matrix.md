# Device matrix: does the feed hold steady on every kind of device?

Same End is a peer network, so a change has to be judged on several devices at once: one sharer and a mix of phones and laptops with different screens, processors and links. This page describes two tiers. Tier 1 runs with Chrome on a Mac and is the regression gate. Tier 2 records actual hardware and network observations separately.

## Tier 1: simulated devices (built, `npm run test:steady`)

`apps/family-pilot/checks/feed-steady-browser.mjs` starts the test-mode coordinator, opens a sharer and the selected reader profiles as separate contexts in one Chrome, and has the sharer publish signed dialogue, an Editor post, a generated picture and clip for `FEED_SECONDS` (default 100). `checks/feed-steady-probe.js` runs in every page and follows every sentence, picture and video in the room feed, wherever it sits. **A sentence that was on screen, left the feed and came back is a flash, and any flash fails the check.** Half-way through, every other reader has its coordinator connection cut, as a phone changing network would. The record also counts feed shrinks, slow frames and held rows (ADR-108), and keeps a short trace of rows entering and leaving to explain a failure.

| Name | Screen | Processor | Link (sending) |
| --- | --- | --- | --- |
| `iphone-size` | 390×844, touch | 2× slower | 4 Mbps, 40 ms |
| `android-mid` | 412×915, touch | 4× slower | 1.5 Mbps, 80 ms |
| `android-slow-3g` | 360×740, touch | 6× slower | 400 kbps, 300 ms |
| `android-edge` | 360×740, touch | 6× slower | 150 kbps, 500 ms |
| `macbook` | 1440×900 | full speed | 20 Mbps, 10 ms |
| `windows-laptop` | 1366×768 | 3× slower | 8 Mbps, 30 ms |

```
cd apps/family-pilot && npm run build
PILOT_BROWSER="/path/to/Google Chrome for Testing" npm run test:steady
```

The feed is always in pages (ADR-110). The signed peer-room check, `test:steady`, requires zero flashes and at most 40 measured passage shifts per profile. It then fills one more page than the largest template in `feed-pages.json` holds and turns pages deliberately to check late arrivals and signed removal. The separate `test:pages` gate runs nine capacity and configuration tests plus 23 layout scenarios in each selected browser engine, including focus, numbered navigation, clip position and on-demand picture loading.

```
PILOT_BROWSER="/path/to/Google Chrome for Testing" PILOT_VERSION="<exact version>" \
  PILOT_REPORT="/absolute/path/new-report.json" PILOT_GRID_ENGINES=chromium,webkit,firefox npm run test:pages
```

If the Mac’s process census reaches its diagnostic limit, run smaller groups in sequence. For the ADR-109 comparison, the Mac ran `iphone-size,macbook` and `android-edge,windows-laptop` with the sharer, then each other profile separately. The 400 kbps case used 50 seconds and the same message cadence in both modes after the resource guard stopped the longer trial. Other options include `FEED_SECONDS=300` for a longer room, `PILOT_REPORT=/abs/new-file.json` for the full record, or `FEED_HEADLESS=0` to see the browser.

What it does not prove. Every "device" is Chrome on one computer: no Safari, no Firefox, no real phone radio, no separate networks, no TURN. Processor speed is Chrome's own throttle. The link is shaped inside the page, on messages a device sends to peers; receiving is not shaped and packets are not dropped. The generated media and words carry the same signed transport and identity checks as ordinary posts. This is not a live-capture trial.

## Tier 2: real devices

1. **Android phone on 5G.** On the Mac, a separate operator check uses Chrome debugging over USB to install the same observation probe in one disposable Pixel tab. It uses the published HTTPS site, validated cellular routing with Wi-Fi off, and the existing encrypted peer path. The private test lasting page is removed afterwards.
2. **iPhone, iPad and other laptops on the same network.** They need an `https` address. Serve the test coordinator through a tunnel that gives one, have the coordinator add the probe to the page it serves in test mode, and have each device post its probe record back when the run ends. Peer links still go directly between devices.
3. **Different speeds on real links.** On the Mac, Network Link Conditioner or `dnctl`/`pfctl` shapes the Mac's own traffic, drops included. On Android, the developer options rate limit does the same.
4. **Other engines.** Playwright WebKit and Firefox run the isolated page layout checks. Real peer-room coverage in those engines remains open.

Record real-device results separately from simulated ones, as the product constraints require.

## Numbered feed browser coverage

The Mac composer gate checks 18 component cases and two real-peer cases. It includes draft and selection preservation, keyboard focus, deliberate Get and Play, and safety when a clip becomes ready during a tap. Use the exact-candidate receipt for run results. The page, steady-feed and composer runs only qualify their own scenarios.

The eleven longer peer drivers below were migrated and remain unrun in the standard ADR-110 qualification. Their individual run receipts are separate from the component, steady-feed and composer results.

| Driver | Behaviour still checked |
| --- | --- |
| `automatic-stream` | Generated peer capture, signed media and content, decoded pixels and sound, capacity recovery, reader protection and mute. The current-playing control reveals an already selected clip. |
| `card-stream`, `dense-card-stream` | Real capture, periodic clip arrivals, replay, reader position and focus, live sound alongside muted video, and cleanup. Use Play on the chosen post. |
| `clip-leanback` | Verified asset bytes, real audio permission and resume, picture-only requests, pause, reconnect, cancelled transfers and narrow playback. |
| `football-story` | Capture timing, signed goal evidence and still binding, decoded pitch and ball, replay, editorial receipt and source proof. Uses deliberate Play after the chat interaction. |
| `grouped-transcripts` and its fixture | Signed transcript ordering, passage boundaries, correction and identity, reader and composer position, and continued playback during later updates. |
| `invite-entry`, `late-viewer` | Admission, retries, reader caret and native live sound. Verify preparation before Play, incoming media identity and decoded playback after selection. Scrolling the old post does not select it. |
| `media-anchoring` and its fixture, `mobile-poster-position` | Playback and card continuity, a late poster retaining Play targets, and viewport anchoring. Historical comparator branches are diagnostic. |
| `narrative-reader`, `r119-fragment` | Readable passage and fragment placement, correction controls and focus in the paged component. |
| `room-timeline` | Mixed arrival order, peer message identity, stable receipt and availability updates, newest page access, rejoin, expiry and leave. |
| `shared-link` | Reviewed, frozen-input scarcity and recovery driver. Checks verified preparation under rate changes before explicit Play, cached replay, single sound ownership and evidence-accounted recovery. The review receipt includes the numbered-post helper. |
| `social-feed` | Combined representations, signed objects and native playback, draft and retained data, and a deliberate page turn with no new playback. |

The historical `newest-first-browser.mjs` and `newest-first-view.test.mjs` were removed. The Steady pages checkbox, floating Back to latest geometry, return-to-following clicks, and automatic playback on a scroll or page turn no longer have acceptance assertions. The optional `automatic-stream` assertion for an automatically played next clip after a director interlude was retired. Its reader and mute assertions still exercise an explicitly selected clip.
