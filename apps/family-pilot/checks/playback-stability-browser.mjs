// Repeatable local real-capture playback gate. This does not establish Internet/NAT coverage.
import {chromium} from 'playwright';
import {build} from 'esbuild';
import {mkdir, writeFile} from 'node:fs/promises';
import {createControlServer} from '../server.mjs';
import assert from 'node:assert/strict';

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
const progress = (stage) => console.log(JSON.stringify({stage}));
const title = 'Same End Playback Stability Fixture';
const control = createControlServer({testMode: true, iceServers: []});
const report = {
  scope:
    'One Mac, real generated tab capture, separate browser contexts, loopback P2P; no Internet/NAT or physical-device claim',
  windows: [],
  faults: [],
  pageErrors: [],
  cleanupErrors: [],
};
const contexts = [];
let chrome, browser, fixture, host, viewer;
let headHoldUntil = 0,
  headDelayMs = 0,
  headQueue = [],
  headTimer,
  headFault;

async function sample() {
  return viewer.evaluate(() => {
    const api = window.sameEndPilotTest,
      p = document.querySelector('#player');
    const bins = new Float32Array(window.qaAudio.analyser.frequencyBinCount);
    window.qaAudio.analyser.getFloatFrequencyData(bins);
    const bin = Math.round(
      (440 * window.qaAudio.analyser.fftSize) / window.qaAudio.context.sampleRate,
    );
    const tone = Math.max(...bins.slice(bin - 1, bin + 2));
    const s = api.snapshot();
    return {
      at: performance.timeOrigin + performance.now(),
      ...s,
      tone: Number.isFinite(tone) ? tone : -120,
      ended: p.ended,
      readyState: p.readyState,
    };
  });
}

async function healthyWindow(number) {
  const samples = [await sample()];
  const waitingAtStart = await viewer.evaluate(
    () => window.sameEndPilotTest.traceSnapshot().filter((e) => e.event === 'waiting').length,
  );
  for (let i = 0; i < 30; i++) {
    await sleep(1000);
    samples.push(await sample());
  }
  const trace = await viewer.evaluate(() => window.sameEndPilotTest.traceSnapshot());
  const waitingAfter = trace.filter((e) => e.event === 'waiting').length;
  const deltas = samples
    .slice(1)
    .map((s, i) => ({
      seconds: (s.at - samples[i].at) / 1000,
      play: s.playhead - samples[i].playhead,
      frames: s.presentedFrames - samples[i].presentedFrames,
      tone: s.tone,
      buffer: s.bufferedSeconds,
    }));
  const lastVideo = await host.evaluate(() =>
    window.sameEndPilotTest
      .traceSnapshot()
      .filter((e) => e.event === 'video-packet')
      .at(-1),
  );
  const out = {
    number,
    durationSeconds: (samples.at(-1).at - samples[0].at) / 1000,
    waitingEvents: waitingAfter - waitingAtStart,
    encodedTimelineLagSeconds: lastVideo
      ? lastVideo.mediaMs / 1000 - samples.at(-1).playhead
      : undefined,
    samples,
    deltas,
  };
  report.windows.push(out);
  assert(out.durationSeconds >= 30, 'Healthy observation window too short');
  assert.equal(out.waitingEvents, 0, `Healthy window ${number}: playback waited for data`);
  for (const d of deltas) {
    assert(d.play >= 0.7, `Healthy window ${number}: playhead stalled (${d.play.toFixed(3)}s)`);
    assert(d.frames >= 5, `Healthy window ${number}: frames stalled`);
    assert(d.tone > -60, `Healthy window ${number}: decoded tone missing (${d.tone.toFixed(1)}dB)`);
  }
  assert.deepEqual(samples.at(-1).errors, [], `Healthy window ${number}: application error`);
  progress(`healthy-window-${number}-passed`);
}

try {
  const bundle = await build({
    entryPoints: ['src/app.ts'],
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'iife',
    target: ['chrome120', 'safari17'],
  });
  await bounded(
    new Promise((resolve, reject) => {
      control.server.once('error', reject);
      control.server.listen(0, '127.0.0.1', resolve);
    }),
    'Control startup',
  );
  const base = `http://127.0.0.1:${control.server.address().port}`;
  chrome = await bounded(
    chromium.launchServer({
      channel: 'chrome',
      headless: true,
      ignoreDefaultArgs: ['--mute-audio'],
      args: [
        `--auto-select-tab-capture-source-by-title=${title}`,
        '--autoplay-policy=no-user-gesture-required',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
      ],
    }),
    'Chrome startup',
  );
  browser = await bounded(chromium.connect(chrome.wsEndpoint()), 'Chrome connection');
  contexts.push(await browser.newContext(), await browser.newContext());
  for (const context of contexts)
    await context.route('**/app.js', (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: Buffer.from(bundle.outputFiles[0].contents),
      }),
    );
  await contexts[0].addInitScript(() => {
    // A complete ordered channel pause, preserving protocol bytes and frame order.
    const send = RTCDataChannel.prototype.send;
    const queues = new Map();
    window.qaFault = {until: 0, armMs: 0, held: 0, released: 0, firstHeldAt: 0, releasedAt: 0};
    RTCDataChannel.prototype.send = function (data) {
      if (!this.label.startsWith('slot-')) return send.call(this, data);
      if (window.qaFault.armMs) {
        window.qaFault.until = performance.now() + window.qaFault.armMs;
        window.qaFault.armMs = 0;
        window.qaFault.firstHeldAt = performance.timeOrigin + performance.now();
      }
      let queue = queues.get(this);
      if (performance.now() < window.qaFault.until || queue) {
        if (!queue) {
          queue = [];
          queues.set(this, queue);
          setTimeout(
            () => {
              queues.delete(this);
              window.qaFault.releasedAt = performance.timeOrigin + performance.now();
              if (this.readyState === 'open')
                for (const item of queue) {
                  send.call(this, item);
                  window.qaFault.released++;
                }
            },
            Math.max(0, window.qaFault.until - performance.now()),
          );
        }
        queue.push(
          data instanceof ArrayBuffer
            ? data.slice(0)
            : ArrayBuffer.isView(data)
              ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice()
              : data,
        );
        window.qaFault.held++;
        return;
      }
      return send.call(this, data);
    };
  });
  fixture = await contexts[0].newPage();
  await fixture.setContent(
    `<!doctype html><title>${title}</title><canvas width="640" height="360"></canvas><script>const c=document.querySelector('canvas').getContext('2d');let n=0;window.draw=setInterval(()=>{c.fillStyle='#12372c';c.fillRect(0,0,640,360);c.fillStyle='#ffc139';c.fillRect((n++*7)%580,100,60,60)},50);window.audio=new AudioContext();window.osc=audio.createOscillator();const gain=audio.createGain();osc.frequency.value=440;gain.gain.value=.1;osc.connect(gain).connect(audio.destination);osc.start();audio.resume();</script>`,
  );
  host = await contexts[0].newPage();
  viewer = await contexts[1].newPage();
  await viewer.routeWebSocket('**/signal', (socket) => {
    const remote = socket.connectToServer();
    remote.onMessage((message) => {
      let isHead = false;
      try {
        isHead = typeof message === 'string' && JSON.parse(message).type === 'head';
      } catch {}
      if (isHead && headDelayMs) {
        headHoldUntil = Date.now() + headDelayMs;
        headFault = {firstHeldAt: Date.now(), durationMs: headDelayMs, held: 0};
        headDelayMs = 0;
      }
      if (isHead && (Date.now() < headHoldUntil || headQueue.length)) {
        headQueue.push(message);
        headFault.held++;
        if (!headTimer)
          headTimer = setTimeout(
            () => {
              headTimer = undefined;
              headFault.releasedAt = Date.now();
              for (const item of headQueue.splice(0)) socket.send(item);
            },
            Math.max(0, headHoldUntil - Date.now()),
          );
      } else socket.send(message);
    });
  });
  for (const page of [host, viewer]) {
    page.on('pageerror', (error) => report.pageErrors.push(error.message));
    await page.goto(base);
    await page.waitForFunction(() => !!window.sameEndPilotTest);
    await page.evaluate(() => window.sameEndPilotTest.enableTrace());
  }
  progress('app-pages-ready');
  await host.bringToFront();
  await host.click('#start');
  await host.waitForFunction(
    () => window.sameEndPilotTest.snapshot().publisherState === 'encoding',
    null,
    {timeout: 30000},
  );
  await host.evaluate(() => {
    window.qaCaptureTracks = document.querySelector('#preview').srcObject.getTracks();
  });
  const invite = await host.locator('#invite-output').inputValue();
  await viewer.fill('#invite-input', invite);
  await viewer.click('#join');
  await viewer.waitForSelector('#viewer-panel:not(.hidden)', {timeout: 30000});
  await viewer.bringToFront();
  await viewer.click('#play');
  await viewer.waitForFunction(
    () => window.sameEndPilotTest.snapshot().presentedFrames > 30,
    null,
    {timeout: 45000},
  );
  await viewer.evaluate(async () => {
    const p = document.querySelector('#player'),
      context = new AudioContext(),
      stream = p.captureStream();
    if (!stream.getAudioTracks().length)
      throw Error('No decoded audio track available for independent tone measurement');
    const analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0;
    context.createMediaStreamSource(stream).connect(analyser);
    await context.resume();
    window.qaAudio = {context, analyser, stream};
  });
  await sleep(1500);
  progress('actual-capture-playing');
  for (let n = 1; n <= 3; n++) await healthyWindow(n);

  for (const fault of [
    {kind: 'head', durationMs: 1000},
    {kind: 'object', durationMs: 4000},
  ]) {
    const before = await sample(),
      started = Date.now();
    if (fault.kind === 'head') headDelayMs = fault.durationMs;
    else
      await host.evaluate((ms) => {
        window.qaFault.armMs = ms;
      }, fault.durationMs);
    const samples = [];
    for (let i = 0; i < 12; i++) {
      await sleep(1000);
      samples.push(await sample());
    }
    const after = samples.at(-1);
    const held =
      fault.kind === 'object' ? await host.evaluate(() => ({...window.qaFault})) : headFault;
    report.faults.push({...fault, started, before, samples, held});
    assert(after.playhead > before.playhead + 5, `${fault.kind}: playback did not recover`);
    assert(
      after.presentedFrames > before.presentedFrames + 100,
      `${fault.kind}: decoded frames did not recover`,
    );
    assert(after.tone > -60, `${fault.kind}: decoded audio did not recover`);
    assert.deepEqual(after.errors, [], `${fault.kind}: application error`);
    assert(held?.held > 0, `${fault.kind}: fault did not hold real messages`);
    assert(
      held.releasedAt - held.firstHeldAt >= fault.durationMs - 20,
      `${fault.kind}: injected delay was shorter than requested`,
    );
    if (fault.kind === 'object') {
      assert.equal(held.held, held.released, 'Object fault did not release all ordered bytes');
      assert(
        samples.some((s) => s.playbackState === 'buffering'),
        'Starvation did not display buffering',
      );
      assert.equal(after.playbackState, 'playing', 'Recovered playback did not display playing');
    }
    progress(`${fault.kind}-delay-recovered`);
  }

  // Pause during an actual starvation event. Release of the held bytes must preserve consent.
  // Recovery retains a few extra seconds of media. Use a separate longer hold to
  // exhaust that reserve; the 1s/4s recovery gate above remains unchanged.
  const pauseFaultMs = 8000;
  assert(
    (await sample()).bufferedSeconds < 6,
    'Unexpected reserve before pause-during-buffering check',
  );
  await host.evaluate((ms) => {
    window.qaFault.armMs = ms;
  }, pauseFaultMs);
  await viewer.waitForFunction(
    () => window.sameEndPilotTest.snapshot().playbackState === 'buffering',
    null,
    {timeout: 12000},
  );
  const buffering = await sample();
  await viewer.click('#pause');
  const pausedBefore = await sample();
  await sleep(6000);
  const pausedAfter = await sample();
  report.pause = {
    faultDurationMs: pauseFaultMs,
    buffering,
    before: pausedBefore,
    after: pausedAfter,
  };
  assert(pausedAfter.paused, 'Incoming objects overrode user pause');
  assert.equal(
    pausedAfter.playbackState,
    'paused',
    'Pause during buffering did not remain visible',
  );
  assert(
    Math.abs(pausedAfter.playhead - pausedBefore.playhead) < 0.1,
    'Playhead advanced while paused',
  );
  assert(
    pausedAfter.receivedObjects > pausedBefore.receivedObjects,
    'No arrivals exercised user-pause preservation',
  );
  await viewer.click('#play');
  await sleep(2000);
  const beforeStop = await sample();
  await bounded(
    host.evaluate(() => window.sameEndPilotTest.stopPublisher()),
    'Source stop',
    30000,
  );
  await viewer.waitForFunction(() => document.querySelector('#player').ended, null, {
    timeout: 30000,
  });
  report.stop = {
    before: beforeStop,
    after: await sample(),
    host: await host.evaluate(() => window.sameEndPilotTest.snapshot()),
    captureTracks: await host.evaluate(() =>
      window.qaCaptureTracks.map((t) => ({kind: t.kind, state: t.readyState})),
    ),
  };
  assert(report.stop.after.playhead > beforeStop.playhead, 'Final buffered fragments did not play');
  assert(report.stop.after.ended, 'Viewer did not reach final media end');
  assert(
    report.stop.captureTracks.length === 2 &&
      report.stop.captureTracks.every((t) => t.state === 'ended'),
    'Stop left capture tracks active',
  );
  report.hostTrace = await host.evaluate(() => window.sameEndPilotTest.traceSnapshot());
  report.viewerTrace = await viewer.evaluate(() => window.sameEndPilotTest.traceSnapshot());
  const video = report.hostTrace.filter((e) => e.event === 'video-packet');
  const appended = report.viewerTrace.filter((e) => e.event === 'append-end' && e.seq > 0);
  report.captureToAppendDelaySeconds = appended
    .map((e) => {
      const encoded = video.find(
        (v) =>
          v.mediaMs >=
          (report.hostTrace.find((h) => h.event === 'enqueue' && h.seq === e.seq)?.mediaMs ??
            Infinity),
      );
      return encoded ? Math.round(e.at - encoded.at) / 1000 : undefined;
    })
    .filter((v) => v !== undefined);
  assert.deepEqual(report.pageErrors, [], 'Unexpected browser errors');
  report.passed = true;
} catch (error) {
  report.failure = error.stack;
  process.exitCode = 1;
  for (const [name, page] of [
    ['host', host],
    ['viewer', viewer],
  ])
    if (page && !page.isClosed())
      report[`${name}Trace`] = await page
        .evaluate(() => window.sameEndPilotTest?.traceSnapshot() || [])
        .catch(() => []);
} finally {
  clearTimeout(headTimer);
  headQueue = [];
  const clean = async (label, task, ms = 12000) => {
    try {
      await bounded(task(), label, ms);
    } catch {
      report.cleanupErrors.push(label);
    }
  };
  if (viewer && !viewer.isClosed())
    await clean('Audio measurement', () =>
      viewer.evaluate(async () => {
        window.qaAudio?.stream.getTracks().forEach((t) => t.stop());
        await window.qaAudio?.context.close();
      }),
    );
  for (const page of [viewer, host])
    if (page && !page.isClosed())
      await clean('Room leave', () => page.evaluate(() => window.sameEndPilotTest?.leave()));
  if (fixture && !fixture.isClosed())
    await clean('Fixture', () =>
      fixture.evaluate(async () => {
        clearInterval(window.draw);
        window.osc?.stop();
        await window.audio?.close();
      }),
    );
  for (const context of contexts) await clean('Context', () => context.close());
  if (browser) await clean('Browser', () => browser.close());
  if (chrome)
    await clean('Chrome', async () => {
      try {
        await bounded(chrome.close(), 'Chrome graceful close', 10000);
      } catch {
        report.forcedChromeCleanup = true;
        await chrome.kill();
      }
    });
  if (control.server.listening) await clean('Control server', () => control.close());
  report.cleanupPassed = !report.cleanupErrors.length;
  if (!report.cleanupPassed) process.exitCode = 1;
  await mkdir('.local/improvements', {recursive: true});
  const path =
    process.env.PLAYBACK_STABILITY_REPORT || '.local/improvements/playback-stability-result.json';
  await writeFile(path, JSON.stringify(report, null, 2) + '\n', {mode: 0o600});
  console.log(
    JSON.stringify({
      passed: !!report.passed,
      failure: report.failure?.split('\n')[0],
      windows: report.windows.length,
      faults: report.faults.length,
      cleanupPassed: report.cleanupPassed,
      report: path,
    }),
  );
}
