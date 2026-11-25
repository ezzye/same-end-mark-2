# Device matrix: does the feed hold steady on every kind of device?

Same End is a peer network, so a change has to be judged on several devices at once: one sharer and a mix of phones and laptops with different screens, processors and links. This page describes two tiers. Tier 1 runs anywhere and is the regression gate. Tier 2 uses real hardware and is not built yet.

## Tier 1: simulated devices (built, `npm run test:steady`)

`apps/family-pilot/checks/feed-steady-browser.mjs` starts the test-mode coordinator, opens one sharer and six readers as separate browser contexts in one Chrome, and has the sharer make transcript lines, chat and Editor requests for `FEED_SECONDS` (default 100). `checks/feed-steady-probe.js` runs in every page and follows every sentence, picture and video in the room feed, wherever it sits. **A sentence that was on screen, left the feed and came back is a flash, and any flash fails the check.** Half-way through, every other reader has its coordinator connection cut, as a phone changing network would. The record also counts feed shrinks, slow frames and held rows (ADR-107), and keeps a short trace of rows entering and leaving to explain a failure.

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

Options: `FEED_DEVICES=sharer,android-slow-3g` to pick devices, `FEED_SECONDS=300` for a longer room, `PILOT_REPORT=/abs/new-file.json` for the full record, `FEED_HEADLESS=1`, `FEED_NO_SANDBOX=1` (containers only).

What it does not prove. Every "device" is Chrome on one computer: no Safari, no Firefox, no real phone radio, no separate networks, no TURN. Processor speed is Chrome's own throttle. The link is shaped inside the page, on messages a device sends to peers; receiving is not shaped and packets are not dropped. The sharer makes words only: no real clips, pictures or Editor posts reach readers in this run.

## Tier 2: real devices (to build on the Mac)

1. **Android phone over USB.** `adb reverse tcp:PORT tcp:PORT` lets Chrome on the phone open the Mac's test coordinator as `http://127.0.0.1:PORT`, which the browser treats as a secure page. `adb forward tcp:9222 localabstract:chrome_devtools_remote` lets the check attach to that Chrome (`chromium.connectOverCDP`) and install the same probe. Peer links then run over the real Wi-Fi between phone and Mac.
2. **iPhone, iPad and other laptops on the same network.** They need an `https` address. Serve the test coordinator through a tunnel that gives one, have the coordinator add the probe to the page it serves in test mode, and have each device post its probe record back when the run ends. Peer links still go directly between devices.
3. **Different speeds on real links.** On the Mac, Network Link Conditioner or `dnctl`/`pfctl` shapes the Mac's own traffic, drops included. On Android, the developer options rate limit does the same.
4. **Other engines in Tier 1.** With Playwright's WebKit and Firefox installed on the Mac, add reader contexts in those engines. Not tried.

Record real-device results separately from simulated ones, as the product constraints require.
