// Real local room transport with synthetic camera/microphone and generated file media.
// Build the app first. Set GUEST_MEDIA_FILE and GUEST_MEDIA_REPORT to absolute private paths.
// The MP4 must have a moving H.264 picture and 120 seconds of 16 kHz mono AAC speech.
// Example, run from apps/family-pilot (choose an absolute output path):
// ffmpeg -f lavfi -i 'testsrc2=size=640x360:rate=15' -stream_loop -1 -i checks/fixtures/shared-audio-english.wav -t 120 -c:v libx264 -preset ultrafast -pix_fmt yuv420p -c:a aac -ar 16000 -ac 1 -movflags +faststart /absolute/path/fixture.mp4
// Run: node checks/guest-media-browser.mjs
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { createControlServer } from "../server.mjs";
const file = process.env.GUEST_MEDIA_FILE, reportPath = process.env.GUEST_MEDIA_REPORT;
assert(file?.startsWith("/") && reportPath?.startsWith("/"));
const result = { passed: false, cases: {}, errors: [] };
let browser, stage = "initialise", base;
const control = createControlServer({ testMode: true, iceServers: [], maxPeers: 4 }), server = control.server;
const handlers = server.listeners("request"), requests = [];
server.removeAllListeners("request");
server.on("request", (req, res) => {
  const url = new URL(req.url, base);
  if (req.method === "GET" && url.pathname === "/api/config") {
    const end = res.end.bind(res);
    res.end = (body) => end(JSON.stringify({ ...JSON.parse(body), transcription: { available: true, url: new URL("/api/transcription", base).href, maxDurationMs: 15e3 } }));
  } else if (url.pathname === "/api/transcription") {
    const chunks = [];
    req.on("data", (b) => chunks.push(b));
    req.on("end", () => {
      requests.push({ bytes: Buffer.concat(chunks).length });
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ requestId: req.headers["x-request-id"], model: "gpt-transcribe", text: "The keeper parries the shot." }));
    });
    return;
  }
  for (const handler of handlers) handler.call(server, req, res);
});
const timeout = 9e4;
const pages = [];
try {
  await new Promise((ok, fail) => server.once("error", fail).listen(0, "127.0.0.1", ok));
  base = new URL(`http://127.0.0.1:${server.address().port}`);
  browser = await chromium.launch({ executablePath: process.env.PILOT_BROWSER || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--allow-loopback-in-peer-connection", "--disable-features=WebRtcHideLocalIpsWithMdns", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required", "--disable-background-timer-throttling", "--disable-renderer-backgrounding"] });
  async function page() {
    const c = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 800 } });
    await c.grantPermissions(["camera", "microphone"], { origin: base.origin });
    await c.addInitScript(() => {
      window.__captures = [];
      const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (options) => {
        const stream = await gum(options);
        window.__captures.push({ options, tracks: stream.getTracks().map((t) => ({ kind: t.kind, state: t.readyState })) });
        return stream;
      };
    });
    const p = await c.newPage();
    pages.push(p);
    p.on("pageerror", (e) => result.errors.push(e.message));
    p.setDefaultTimeout(3e4);
    await p.goto(base.href);
    return p;
  }
  async function run(kind) {
    stage = kind + " host";
    const host = await page(), guest = await page();
    await host.locator("#entry-room-name").fill("Synthetic " + kind);
    await host.waitForFunction(() => !document.querySelector("#share-create").disabled && document.querySelector("#entry-source").options.length > 1);
    await host.selectOption("#entry-source", kind);
    if (kind === "camera") await host.click("#share-create");
    else {
      const choose = host.waitForEvent("filechooser");
      await host.click("#share-create");
      await (await choose).setFiles(file);
    }
    await host.waitForFunction(() => document.body.dataset.view === "room" && !!document.querySelector("#invite-output")?.value, null, { timeout });
    const invitation = await host.locator("#invite-output").inputValue();
    stage = kind + " join";
    await guest.fill("#invite-input", invitation);
    await guest.click("#join");
    const ready = (p) => p.waitForFunction(() => document.querySelector("#chat-status")?.textContent.startsWith("1 chat connection"), null, { timeout: 3e4 });
    await Promise.all([ready(host), ready(guest)]);
    const hostEvidence = await host.evaluate(() => ({ label: document.querySelector("#capture-bar-label")?.textContent, transcript: document.querySelector("#transcript-opt-in")?.checked, hosted: document.querySelector("#hosted-transcription")?.checked, captures: window.__captures, file: (() => {
      const p = document.querySelector("#file-player");
      return { paused: p.paused, muted: p.muted, time: p.currentTime, blob: p.src.startsWith("blob:") };
    })() }));
    assert.equal(hostEvidence.label, kind === "camera" ? "Sharing your camera" : "Playing your video to the room");
    if (kind === "camera") assert.deepEqual(hostEvidence.captures[0]?.tracks.map((t) => t.kind).sort(), ["audio", "video"]);
    else assert.deepEqual(hostEvidence.captures, []);
    if (kind === "file") assert(hostEvidence.file.blob && !hostEvidence.file.paused && !hostEvidence.file.muted);
    stage = kind + " guest live picture and sound";
    await guest.locator("#room-live-player").waitFor({ state: "visible", timeout });
    if (await guest.locator("#room-live-play").isVisible()) await guest.click("#room-live-play");
    if (await guest.locator("#room-live-sound").getAttribute("aria-pressed") !== "true") await guest.click("#room-live-sound");
    await guest.evaluate(async () => {
      const v = document.querySelector("#room-live-video"), c = new AudioContext(), n = c.createAnalyser();
      n.fftSize = 2048;
      c.createMediaElementSource(v).connect(n);
      n.connect(c.destination);
      await c.resume();
      window.__audio = { c, n };
    });
    await guest.waitForFunction(() => {
      const v = document.querySelector("#room-live-video"), { n } = window.__audio, a = new Float32Array(n.fftSize);
      n.getFloatTimeDomainData(a);
      const rms = Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
      window.__audio.peak = Math.max(window.__audio.peak || 0, rms);
      return rms > 1e-3 && !v.paused && !v.muted && v.videoWidth > 0 && v.getVideoPlaybackQuality().totalVideoFrames > 5;
    }, null, { timeout });
    const audio = await guest.evaluate(() => ({ peakRms: __audio.peak, state: __audio.c.state, time: document.querySelector("#room-live-video").currentTime }));
    const picture = await guest.evaluate(async () => {
      const v = document.querySelector("#room-live-video"), start = { time: v.currentTime, frames: v.getVideoPlaybackQuality().totalVideoFrames };
      const canvas = document.createElement("canvas");
      canvas.width = 64;
      canvas.height = 36;
      const ctx = canvas.getContext("2d");
      const frame = () => {
        ctx.drawImage(v, 0, 0, 64, 36);
        return ctx.getImageData(0, 0, 64, 36).data;
      };
      const first = frame();
      await new Promise((r) => setTimeout(r, 1500));
      const second = frame();
      let min = 255, max = 0, difference = 0;
      for (let i = 0; i < second.length; i += 4) {
        for (let j = 0; j < 3; j++) {
          min = Math.min(min, second[i + j]);
          max = Math.max(max, second[i + j]);
          difference += Math.abs(second[i + j] - first[i + j]);
        }
      }
      return { width: v.videoWidth, height: v.videoHeight, frames: v.getVideoPlaybackQuality().totalVideoFrames - start.frames, seconds: v.currentTime - start.time, pixelRange: max - min, frameDifference: difference };
    });
    assert(picture.frames >= 5 && picture.seconds > 0.3 && picture.pixelRange > 20 && picture.frameDifference > 1e3, "guest live picture must advance and change");
    const transport = await guest.evaluate(() => window.sameEndPilotTest?.edgeStream?.() ?? null);
    assert(transport && transport.receivedFromHost + transport.receivedFromViewers > 0, "guest received room peer bytes");
    result.cases[kind] = { host: hostEvidence, guest: { audio, picture, transport }, transcriptionRequests: requests.length };
    if (kind === "camera") assert.equal(requests.length, 0, "camera must not send audio for transcription");
    if (kind === "file") assert(requests.length > 0, "file should send audio for transcription with the enabled controlled endpoint");
    if (kind === "file") {
      stage = "file pause seek and resume";
      const pause = await host.evaluate(async () => {
        const v = document.querySelector("#file-player");
        v.pause();
        const at = v.currentTime;
        await new Promise((r) => setTimeout(r, 700));
        const held = v.paused && Math.abs(v.currentTime - at) < 0.1;
        v.currentTime = Math.min(v.duration - 10, at + 5);
        await new Promise((r) => v.addEventListener("seeked", r, { once: true }));
        const seek = v.currentTime;
        await v.play();
        await new Promise((r) => setTimeout(r, 700));
        return { held, seek, advanced: v.currentTime > seek + 0.3 };
      });
      assert(pause.held && pause.advanced);
      const before = await guest.evaluate(() => {
        const v = document.querySelector("#room-live-video");
        return { time: v.currentTime, frames: v.getVideoPlaybackQuality().totalVideoFrames };
      });
      await guest.waitForFunction((b) => {
        const v = document.querySelector("#room-live-video");
        return !v.paused && v.currentTime > b.time + 1 && v.getVideoPlaybackQuality().totalVideoFrames > b.frames + 5;
      }, before, { timeout: 3e4 });
      result.cases.file.pauseSeekResume = pause;
      stage = "file end and reshare";
      await host.evaluate(() => {
        const v = document.querySelector("#file-player");
        v.currentTime = v.duration - 0.5;
      });
      await host.waitForFunction(() => {
        const v = document.querySelector("#file-player");
        return !v.getAttribute("src") && document.querySelector("#file-player-row").classList.contains("hidden");
      }, null, { timeout: 3e4 });
      await host.locator("#capture-reselect").waitFor({ state: "visible" });
      const chooser = host.waitForEvent("filechooser");
      await host.click("#capture-reselect");
      await (await chooser).setFiles(file);
      await host.waitForFunction(() => document.querySelector("#capture-bar-label")?.textContent === "Playing your video to the room" && !document.querySelector("#file-player").paused, null, { timeout: 3e4 });
      result.cases.file.eofAndReshare = true;
    }
    await host.context().close();
    await guest.context().close();
  }
  if (process.env.GUEST_MEDIA_CASE !== "file") {
    await run("camera");
    requests.length = 0;
  }
  if (process.env.GUEST_MEDIA_CASE !== "camera") await run("file");
  assert.deepEqual(result.errors, []);
  result.passed = true;
} catch (e) {
  result.requests = requests;
  result.failure = { stage, message: String(e.message).split("\n")[0] };
  for (const p of pages) if (!p.isClosed()) result.failure[`${pages.indexOf(p)}`] = await p.evaluate(() => ({ ui: Object.fromEntries(["chat-status", "moments-status", "watch-status", "transcript-status", "capture-bar-label"].map((id) => [id, document.getElementById(id)?.textContent])), story: window.sameEndPilotTest?.storyState?.(), edge: window.sameEndPilotTest?.edgeStream?.(), file: (() => {
    const v = document.querySelector("#file-player");
    return { time: v.currentTime, paused: v.paused, ended: v.ended, ready: v.readyState, error: v.error?.message };
  })() })).catch(() => null);
  process.exitCode = 1;
} finally {
  await writeFile(reportPath, JSON.stringify(result, null, 2) + "\n", { mode: 384 });
  await browser?.close().catch(() => {
  });
  await control.close().catch(() => {
  });
  console.log(JSON.stringify(result));
}
