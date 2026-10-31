// Capability simulation, not an older-device test: deny every native Ed25519
// operation in the receiver while retaining native signing in the source.
import { chromium, webkit } from "playwright";
import { build } from "esbuild";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { createControlServer } from "../server.mjs";

const bounded = (promise, label, ms = 15000) => {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error(`${label} timed out`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const engine = process.env.RECEIVER_ENGINE || "chromium";
assert(["chromium", "webkit"].includes(engine));
const report = {
  scope:
    "One Mac, generated source, loopback peer media; native Ed25519 denied only in receiver. No physical or older-device claim.",
  engine,
  samples: [],
  pageErrors: [],
  cleanupErrors: [],
  passed: false,
};
const control = createControlServer({ testMode: true, iceServers: [] });
const contexts = [],
  browsers = [];
let host,
  viewer,
  stage = "setup";

async function sample() {
  return viewer.evaluate(() => {
    const video = document.querySelector("#player");
    const bins = new Float32Array(window.qaSound.analyser.frequencyBinCount);
    window.qaSound.analyser.getFloatFrequencyData(bins);
    const bin = Math.round(
      (440 * window.qaSound.analyser.fftSize) /
        window.qaSound.context.sampleRate,
    );
    const state = window.sameEndPilotTest.snapshot();
    return {
      at: performance.now(),
      frames: state.presentedFrames,
      playhead: state.playhead,
      receivedObjects: state.receivedObjects,
      tone: Math.max(-120, ...bins.slice(bin - 1, bin + 2)),
      paused: video.paused,
      errors: state.errors,
      waitingEvents: window.qaWaiting,
      blockedEdOperations: window.qaEdOperations,
    };
  });
}

try {
  const baseline = process.env.RECEIVER_BASELINE_BUNDLE;
  const bundle = baseline
    ? await readFile(baseline)
    : Buffer.from(
        (
          await build({
            entryPoints: ["src/app.ts"],
            bundle: true,
            write: false,
            platform: "browser",
            format: "iife",
            target: ["chrome120", "safari17"],
          })
        ).outputFiles[0].contents,
      );
  await bounded(
    new Promise((resolve, reject) => {
      control.server.once("error", reject);
      control.server.listen(0, "127.0.0.1", resolve);
    }),
    "Control startup",
  );
  const base = `http://127.0.0.1:${control.server.address().port}`;
  const chrome = await bounded(
    chromium.launch({
      channel: "chrome",
      headless: true,
      args: [
        "--autoplay-policy=no-user-gesture-required",
        "--disable-background-timer-throttling",
        "--disable-renderer-backgrounding",
      ],
    }),
    "Source browser startup",
  );
  browsers.push(chrome);
  const receiverBrowser =
    engine === "chromium"
      ? chrome
      : await bounded(webkit.launch({ headless: true }), "WebKit startup");
  if (receiverBrowser !== chrome) browsers.push(receiverBrowser);
  const hostContext = await chrome.newContext(),
    viewerContext = await receiverBrowser.newContext();
  contexts.push(hostContext, viewerContext);
  for (const context of contexts)
    await context.route("**/app.js", (route) =>
      route.fulfill({ contentType: "text/javascript", body: bundle }),
    );
  await viewerContext.addInitScript(() => {
    window.qaEdOperations = 0;
    const createElementSource = AudioContext.prototype.createMediaElementSource;
    AudioContext.prototype.createMediaElementSource = function (element) {
      const source = createElementSource.call(this, element);
      window.qaDecodedAudio = { context: this, source, element };
      return source;
    };
    for (const method of ["generateKey", "importKey", "sign", "verify"]) {
      const original = SubtleCrypto.prototype[method];
      SubtleCrypto.prototype[method] = function (...args) {
        const algorithm = args[method === "importKey" ? 2 : 0];
        if (
          (typeof algorithm === "string" ? algorithm : algorithm?.name) ===
          "Ed25519"
        ) {
          window.qaEdOperations++;
          return Promise.reject(
            new DOMException(
              "Native Ed25519 deliberately unavailable",
              "NotSupportedError",
            ),
          );
        }
        return original.apply(this, args);
      };
    }
  });
  host = await hostContext.newPage();
  viewer = await viewerContext.newPage();
  for (const page of [host, viewer]) {
    page.on("pageerror", (error) => report.pageErrors.push(error.name));
    await page.goto(base);
    await page.waitForFunction(() => !!window.sameEndPilotTest);
    await page.evaluate(() => window.sameEndPilotTest.enableTrace());
  }
  report.sourceBrowser = await chrome.version();
  report.receiverBrowser = await receiverBrowser.version();
  // Prove the injected restriction works before using the application.
  assert.equal(
    await viewer.evaluate(async () => {
      try {
        await crypto.subtle.importKey(
          "raw",
          new Uint8Array(32),
          "Ed25519",
          false,
          ["verify"],
        );
      } catch (error) {
        return error.name;
      }
    }),
    "NotSupportedError",
  );
  await viewer.evaluate(() => {
    window.qaEdOperations = 0;
  });
  stage = "source";
  const { inviteUrl } = await host.evaluate(() =>
    window.sameEndPilotTest.createAndPublish(),
  );
  stage = "join";
  await viewer.evaluate(
    (invitation) => window.sameEndPilotTest.join(invitation),
    inviteUrl,
  );
  await viewer.click("#play");
  await viewer.waitForFunction(
    () => {
      const state = window.sameEndPilotTest.snapshot();
      if (state.errors.length) throw Error(state.errors[0]);
      return state.presentedFrames > 30;
    },
    null,
    { timeout: 30000 },
  );
  await viewer.evaluate(async () => {
    const video = document.querySelector("#player");
    const decoded = window.qaDecodedAudio;
    if (!decoded || decoded.element !== video)
      throw Error("Current decoded-audio graph unavailable");
    const { context, source } = decoded,
      analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0;
    // A fresh analyser on the current element's decoded output avoids the
    // application's cumulative peak counter and does not require captureStream.
    source.connect(analyser);
    await context.resume();
    window.qaSound = { context, analyser, source };
    window.qaWaiting = 0;
    video.addEventListener("waiting", () => window.qaWaiting++);
  });
  await sleep(1500);
  stage = "playback";
  report.samples.push(await sample());
  for (let i = 0; i < 30; i++) {
    await sleep(1000);
    report.samples.push(await sample());
  }
  report.intervals = report.samples.slice(1).map((current, i) => {
    const previous = report.samples[i];
    return {
      elapsedMs: current.at - previous.at,
      frames: current.frames - previous.frames,
      playSeconds: current.playhead - previous.playhead,
      tone: current.tone,
      healthy:
        current.frames - previous.frames >= 5 &&
        current.playhead - previous.playhead >= 0.7 &&
        current.tone > -60 &&
        !current.paused,
    };
  });
  assert(report.samples.at(-1).at - report.samples[0].at >= 30000);
  assert(
    report.intervals.every((interval) => interval.healthy),
    "Receiver A/V continuity gate",
  );
  assert(report.samples.every((s) => !s.errors.length));
  assert(
    report.samples.every((s) => s.blockedEdOperations === 0),
    "Receiver attempted native Ed25519",
  );
  assert(
    report.samples.at(-1).receivedObjects >
      report.samples[0].receivedObjects + 8,
  );
  report.waitingEvents = report.samples.at(-1).waitingEvents;
  stage = "rejoin";
  await viewer.evaluate(() => {
    window.qaSound.source.disconnect(window.qaSound.analyser);
    window.qaSound.analyser.disconnect();
    delete window.qaSound;
  });
  await viewer.click("#rejoin");
  await viewer.waitForFunction(
    () => window.sameEndPilotTest.snapshot().presentedFrames > 30,
    null,
    { timeout: 30000 },
  );
  const first = await viewer.evaluate(() => window.sameEndPilotTest.snapshot());
  await sleep(5000);
  const last = await viewer.evaluate(() => window.sameEndPilotTest.snapshot());
  assert(last.presentedFrames > first.presentedFrames + 40);
  assert(last.playhead > first.playhead + 3);
  assert.deepEqual(last.errors, []);
  assert.equal(await viewer.evaluate(() => window.qaEdOperations), 0);
  report.rejoin = {
    frames: last.presentedFrames - first.presentedFrames,
    playSeconds: last.playhead - first.playhead,
  };
  stage = "stop";
  await host.evaluate(() => window.sameEndPilotTest.stopPublisher());
  assert.equal(
    await host.locator("#publisher-state").textContent(),
    "Cast stopped",
  );
  assert.deepEqual(report.pageErrors, []);
  report.passed = true;
} catch (error) {
  report.failure = { stage, name: error.name, message: error.message };
  process.exitCode = 1;
} finally {
  report.traces = {};
  for (const [name, page] of [["viewer", viewer], ["host", host]]) if (page && !page.isClosed()) {
    report.traces[name] = await bounded(page.evaluate(() => window.sameEndPilotTest?.traceSnapshot()), `${name} trace`)
      .catch(() => []);
  }
  for (const [name, page] of [
    ["viewer", viewer],
    ["host", host],
  ])
    if (page && !page.isClosed()) {
      await bounded(
        page.evaluate(async () => {
          if (window.qaSound) {
            window.qaSound.source.disconnect(window.qaSound.analyser);
            window.qaSound.analyser.disconnect();
          }
          await window.sameEndPilotTest?.leave();
        }),
        `${name} cleanup`,
      ).catch((error) => report.cleanupErrors.push(error.message));
    }
  for (const context of contexts)
    await bounded(context.close(), "Context cleanup").catch((error) =>
      report.cleanupErrors.push(error.message),
    );
  for (const browser of browsers)
    await bounded(browser.close(), "Browser cleanup").catch((error) =>
      report.cleanupErrors.push(error.message),
    );
  await bounded(control.close(), "Control cleanup").catch((error) =>
    report.cleanupErrors.push(error.message),
  );
  report.passed &&= report.cleanupErrors.length === 0;
  if (!report.passed) process.exitCode = 1;
  const destination =
    process.env.PORTABLE_RECEIVER_REPORT ||
    ".local/improvements/portable-receiver/result.json";
  await mkdir(new URL(".", new URL(destination, `file://${process.cwd()}/`)), {
    recursive: true,
  });
  await writeFile(destination, JSON.stringify(report, null, 2) + "\n", {
    mode: 0o600,
  });
  console.log(
    JSON.stringify({
      passed: report.passed,
      engine,
      failure: report.failure,
      healthyIntervals: report.intervals?.filter((x) => x.healthy).length,
      cleanupErrors: report.cleanupErrors,
    }),
  );
}
