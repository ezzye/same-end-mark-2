// Generated-media timing diagnostic. No room, personal capture or programme data.
// The deterministic public-packet replay demonstrates the upstream muxer's
// fixed-threshold edge; it is a witness, not a replacement for live A/V tests.
import { build } from "esbuild";
import { chromium } from "playwright";
import { createServer } from "node:http";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const bounded = (p, label, ms = 15000) => {
  let timer;
  return Promise.race([
    p,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error(label + " timed out")), ms);
    }),
  ]).finally(() => clearTimeout(timer));
};
const report = {
  scope:
    "Generated canvas/audio on one Mac; sparse H.264 plus four AAC formats, manipulated key phase, independently demuxed/decoded actual fragments. No live MSE continuity claim from replay.",
  errors: [],
  cleanupErrors: [],
};
let browser, context, server;
try {
  const traceMuxer = {
    name: "local-muxer-predicate-observer",
    setup(build) {
      build.onLoad({ filter: /isobmff-muxer\.js$/ }, async (args) => {
        let source = await readFile(args.path, "utf8");
        const needle =
          "if (currentChunkDuration >= this.minimumFragmentDuration";
        if (source.split(needle).length !== 2)
          throw Error("Muxer instrumentation target changed");
        source = source.replace(
          needle,
          `if (currentChunkDuration >= 1.9 && (sample.type === 'key' || currentChunkDuration >= 2)) globalThis.__cutTrace?.({duration:currentChunkDuration,start:trackData.currentChunk.startTimestamp,timestamp:sample.timestamp,track:trackData.type,sampleType:sample.type,minimum:this.minimumFragmentDuration,keyFrameQueuedEverywhere,newer:sample.timestamp > this.maxWrittenTimestamp,maxWritten:this.maxWrittenTimestamp,fronts:this.trackDatas.map(t=>({track:t.type,closed:t.closed,type:t.sampleQueue[0]?.type,timestamp:t.sampleQueue[0]?.timestamp}))});
                ` + needle,
        );
        return { contents: source, loader: "js" };
      });
    },
  };
  const bundle = (
    await build({
      plugins: [traceMuxer],
      entryPoints: ["checks/fixtures/fragment-boundary-entry.ts"],
      bundle: true,
      write: false,
      format: "iife",
      platform: "browser",
    })
  ).outputFiles[0].contents;
  server = createServer((req, res) => {
    if (req.url === "/") {
      res.setHeader("content-type", "text/html");
      res.end('<!doctype html><script src="/bundle.js"></script>');
    } else if (req.url === "/bundle.js") {
      res.setHeader("content-type", "text/javascript");
      res.end(bundle);
    } else {
      res.statusCode = 404;
      res.end();
    }
  });
  await bounded(
    new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    }),
    "server startup",
  );
  browser = await bounded(
    chromium.launch({
      channel: "chrome",
      headless: true,
      args: [
        "--autoplay-policy=no-user-gesture-required",
        "--disable-background-timer-throttling",
        "--disable-renderer-backgrounding",
      ],
    }),
    "browser startup",
  );
  context = await browser.newContext();
  const page = await context.newPage();
  page.on("pageerror", (e) => report.errors.push(e.name));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  report.replay = await bounded(
    page.evaluate(() => window.replayBoundary()),
    "deterministic replay",
    240000,
  );
  console.log(
    JSON.stringify({
      replay: {
        control: report.replay.control,
        jittered: report.replay.jittered,
        diagnosticPolicyMinimum: report.replay.diagnosticPolicyMinimum,
        av: report.replay.av.map((x) => ({
          rate: x.rate,
          channels: x.channels,
          fps: x.fps,
          jitter: x.jitter,
          minimum: x.minimum,
          negative: x.negative,
          durations: x.durations,
          unsupported: x.unsupported,
        })),
      },
    }),
  );
  if (process.env.FRAGMENT_REPLAY_ONLY !== "1")
    report.live = await bounded(
      page.evaluate(() => window.liveBoundary(30000)),
      "live source",
      65000,
    );
  const media = (report.live?.objects || [])
    .slice(0, report.live?.beforeStop || 0)
    .filter((o) => o.kind === "media");
  const gaps = media.slice(1).map((o, i) => o.at - media[i].at);
  report.metrics = {
    steadyMediaCount: media.length,
    maxFragmentMs: Math.max(0, ...media.map((o) => o.duration)),
    maxDeliveryGapMs: Math.max(0, ...gaps),
    lastFragmentAdded:
      !!report.live && report.live.objects.length > report.live.beforeStop,
  };
  assert.deepEqual(report.errors, []);
  if (report.live) {
    assert.deepEqual(report.live.errors, []);
    assert(report.metrics.steadyMediaCount >= 10, "Too few live fragments");
    assert(report.metrics.lastFragmentAdded, "Final fragment not delivered");
  }
  // Hard timing limits flag loss of a 2-second boundary; full A/V continuity gate remains separate.
  report.liveWithinBounds = report.live
    ? report.metrics.maxFragmentMs <= 2100 &&
      report.metrics.maxDeliveryGapMs <= 2600
    : null;
  const av = report.replay.av;
  assert.equal(av.length, 84, "Incomplete phase and negative-control matrix");
  assert(
    av.every((x) => !x.unsupported),
    "An audio fixture format is unsupported",
  );
  const normal = av.filter((x) => !x.negative);
  report.baselineAudioTailCases = [];
  assert.equal(normal.filter((x) => x.minimum !== 2).length, 48);
  assert.equal(normal.filter((x) => x.minimum === 2).length, 12);
  assert.equal(av.filter((x) => x.negative === "missing-key").length, 12);
  assert.equal(av.filter((x) => x.negative === "delayed-key").length, 12);
  // Fixture video samples are one second apart and have one-second duration.
  // AAC uses 1024-sample frames, allowing one AAC frame plus 2 ms. Video
  // permits the deliberate nominal-frame-sized shift plus 2 ms.
  // These are fixture-specific bounds, not live playback guarantees.
  for (const x of normal) {
    assert(
      x.muxed && x.muxed.fragmentCount >= 2,
      "Expected at least two actual muxed fragments",
    );
    assert.equal(x.muxed.fragments.length, x.muxed.fragmentCount);
    const last = x.muxed.fragments.at(-1),
      previous = x.muxed.fragments.at(-2);
    // The comparison fixture deliberately rounds audio up to complete AAC
    // frames. Its old cut schedule can put that padding after video completion
    // in a separate terminal fragment. Never excuse missing midstream video or
    // any empty track in a policy case.
    const baselineAudioTail =
      x.minimum === 2 &&
      last.video.error === "NoPackets" &&
      last.video.decodedCount === 0 &&
      last.video.firstPacketType === null &&
      last.video.decodedRange === null &&
      previous.video.decodedRange &&
      last.audio.decodedRange &&
      last.audio.decodedRange.start >= previous.video.decodedRange.end;
    if (baselineAudioTail)
      report.baselineAudioTailCases.push({
        rate: x.rate,
        channels: x.channels,
        fps: x.fps,
        fragmentIndex: last.index,
      });
    for (const fragment of x.muxed.fragments) {
      for (const kind of ["video", "audio"]) {
        if (baselineAudioTail && fragment === last && kind === "video")
          continue;
        const track = fragment[kind];
        assert(
          track.present &&
            track.error === null &&
            track.firstPacketType !== null &&
            Number.isFinite(track.firstPacketTimestamp) &&
            track.decodedCount > 0 &&
            track.decodedRange &&
            Number.isFinite(track.decodedRange.start) &&
            Number.isFinite(track.decodedRange.end) &&
            track.decodedRange.end > track.decodedRange.start &&
            Number.isFinite(track.maxInternalGapSeconds),
          `Actual muxed fragment ${fragment.index} ${kind} failed independent decode`,
        );
      }
      if (!(baselineAudioTail && fragment === last))
        assert.equal(
          fragment.video.firstPacketType,
          "key",
          `Actual muxed fragment ${fragment.index} is not independently keyed`,
        );
    }
    // Only the deliberately shifted source packet can introduce a gap of up to
    // one nominal frame plus 1 microsecond; the extra 2 ms allows quantization.
    const videoGapSeconds = 1 / x.fps + 0.002;
    const audioFrameSeconds = 1024 / x.rate + 0.002;
    assert.equal(
      x.muxed.videoBoundaryGapsSeconds.length,
      x.muxed.fragmentCount - 1,
    );
    assert.equal(
      x.muxed.audioBoundaryGapsSeconds.length,
      x.muxed.fragmentCount - 1,
    );
    assert(
      x.muxed.fragments.every(
        (f) =>
          ((baselineAudioTail && f === last) ||
            f.video.maxInternalGapSeconds <= videoGapSeconds) &&
          f.audio.maxInternalGapSeconds <= audioFrameSeconds,
      ),
      "Muxed decoded track contains an excessive internal gap",
    );
    assert(
      x.muxed.videoBoundaryGapsSeconds.every(
        (gap, i) =>
          (baselineAudioTail &&
            i === x.muxed.fragmentCount - 2 &&
            gap === null) ||
          (Number.isFinite(gap) && Math.abs(gap) <= videoGapSeconds),
      ),
      "Muxed video boundary gap exceeds the injected phase allowance",
    );
    assert(
      x.muxed.audioBoundaryGapsSeconds.every(
        (gap) => Number.isFinite(gap) && Math.abs(gap) <= audioFrameSeconds,
      ),
      "Muxed audio boundary gap exceeds one AAC fixture frame",
    );
  }
  assert(
    normal
      .filter((x) => x.jitter === 0.000001 && x.minimum === 2)
      .every((x) => x.durations.some((d) => d > 2.5)),
    "Two-track jitter witness absent",
  );
  assert(
    normal
      .filter((x) => x.minimum !== 2)
      .every((x) => x.durations.every((d) => d < 2.1)),
    "Policy phase comparison failed",
  );
  assert(
    av
      .filter((x) => x.negative === "missing-key")
      .every((x) => x.durations.some((d) => d > 2.1)),
    "Missing-key negative control unexpectedly bounded",
  );
  assert(
    av
      .filter((x) => x.negative === "delayed-key")
      .every((x) =>
        x.firstVideoOffsets.some((offset) => offset !== null && offset > 0.4),
      ),
    "Delayed-key negative control failed to show a video gap",
  );
  report.replayWitnessed =
    report.replay.control.durations.every((x) => x <= 2.01) &&
    report.replay.jittered.durations.some((x) => x > 3.9) &&
    report.replay.diagnosticPolicyMinimum.durations.every((x) => x <= 2.01);
  if (process.env.FRAGMENT_EXPECT_BASELINE === "1")
    assert(
      report.replayWitnessed,
      "Expected boundary-sensitivity witness absent",
    );
  else {
    assert(
      report.replayWitnessed,
      "Replay did not demonstrate requested 1 microsecond boundary sensitivity",
    );
    if (report.live)
      assert(report.liveWithinBounds, "Live fragment timing exceeded bound");
  }
  console.log(
    JSON.stringify({
      metrics: report.metrics,
      liveWithinBounds: report.liveWithinBounds,
      replayWitnessed: report.replayWitnessed,
    }),
  );
} catch (error) {
  report.failure = { name: error.name, message: error.message };
  process.exitCode = 1;
  console.error("fragment diagnostic failed:", error.message);
} finally {
  for (const [name, fn] of [
    ["context", () => context?.close()],
    ["browser", () => browser?.close()],
    [
      "server",
      () =>
        server?.listening
          ? new Promise((resolve) => server.close(resolve))
          : undefined,
    ],
  ])
    try {
      await bounded(Promise.resolve().then(fn), name, 12000);
    } catch {
      report.cleanupErrors.push(name);
      process.exitCode = 1;
    }
  const file =
    process.env.FRAGMENT_REPORT ||
    ".local/improvements/fragment-boundary/result.json";
  report.passed = !report.failure && report.cleanupErrors.length === 0;
  await mkdir(new URL(".", new URL(file, `file://${process.cwd()}/`)), {
    recursive: true,
  });
  await writeFile(file, JSON.stringify(report, null, 2) + "\n", {
    mode: 0o600,
  });
}
