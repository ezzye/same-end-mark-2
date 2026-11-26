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

The feed is always in pages (ADR-110), so `test:steady` is the page check. It fails above 40 measured passage shifts per profile during the watch, then fills one more page than the largest template in `feed-pages.json` holds and turns pages deliberately to check late arrivals and signed removal. The page-view check runs separately in the installed browser engines.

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

## Browser checks written for the newest-first feed (ADR-110)

These look for the removed **Back to latest** button, the **Steady pages** checkbox or newest-first order, and must be updated to the page list or retired: `automatic-stream`, `card-stream`, `clip-leanback`, `dense-card-stream`, `football-story`, `grouped-transcripts`, `invite-entry`, `late-viewer`, `media-anchoring` (and `media-anchoring-fixture.ts`), `mobile-poster-position`, `narrative-reader`, `r119-fragment`, `room-composer`, `room-timeline`, `shared-link`, `social-feed` (all `checks/*-browser.mjs`). `newest-first-browser.mjs` and `newest-first-view.test.mjs` were removed with the behaviour they tested.
