// Synthetic browser faults: delayed capability checks and audio-source startup.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import http from 'node:http';
import assert from 'node:assert/strict';
const bundle = await build({
  stdin: {
    contents: `
      import {Output} from 'mediabunny';
      import {startPublisher} from './src/media-source';
      const counts = {cancel: 0, finalize: 0};
      const cancel = Output.prototype.cancel, finalize = Output.prototype.finalize;
      Output.prototype.cancel = function(...args) { counts.cancel++; return cancel.apply(this, args); };
      Output.prototype.finalize = function(...args) { counts.finalize++; return finalize.apply(this, args); };
      window.PublisherProbe = {startPublisher, counts};
    `,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  format: 'iife',
  platform: 'browser',
  write: false,
});
const server = http.createServer((req, res) => {
  res.setHeader('Content-Type', req.url === '/bundle.js' ? 'text/javascript' : 'text/html');
  res.end(
    req.url === '/bundle.js' ? bundle.outputFiles[0].text : '<script src="/bundle.js"></script>',
  );
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const bounded = (p, label, ms = 10000) => {
  let timer;
  return Promise.race([
    p,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error(label + ' timed out')), ms);
    }),
  ]).finally(() => clearTimeout(timer));
};
try {
  for (const mode of process.env.PUBLISHER_START_CASE
    ? [process.env.PUBLISHER_START_CASE]
    : ['video-abort', 'video-timeout', 'source-abort', 'source-timeout']) {
    let browser, chrome, context;
    try {
      chrome = await chromium.launchServer({
        channel: 'chrome',
        headless: true,
        args: ['--autoplay-policy=no-user-gesture-required'],
      });
      browser = await chromium.connect(chrome.wsEndpoint());
      context = await browser.newContext();
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.name));
      await page.goto(`http://127.0.0.1:${server.address().port}/`);
      const result = await page.evaluate(async (mode) => {
        const oldTimeout = window.setTimeout;
        window.setTimeout = (fn, ms, ...args) =>
          oldTimeout(fn, mode.startsWith('video') && ms === 15000 ? 300 : ms, ...args);
        let release,
          restore = () => {},
          held = 0;
        const audioContexts = [];
        const config = {
          codec: 'avc1.42001f',
          width: 1280,
          height: 720,
          bitrate: 1800000,
          framerate: 20,
        };
        if (mode.startsWith('video')) {
          const original = VideoEncoder.isConfigSupported.bind(VideoEncoder);
          const supported = await original(config);
          Object.defineProperty(VideoEncoder, 'isConfigSupported', {
            configurable: true,
            value: () => {
              held++;
              return new Promise((r) => {
                release = () => r(supported);
              });
            },
          });
        } else {
          const OriginalAudioContext = window.AudioContext;
          window.AudioContext = class extends OriginalAudioContext {
            constructor(...args) {
              super(...args);
              audioContexts.push(this);
            }
          };
          const originalProcessor = window.MediaStreamTrackProcessor;
          const originalPlay = HTMLVideoElement.prototype.play;
          const originalState = Object.getOwnPropertyDescriptor(AudioContext.prototype, 'state');
          window.MediaStreamTrackProcessor = undefined;
          HTMLVideoElement.prototype.play = () => Promise.resolve();
          Object.defineProperty(AudioContext.prototype, 'state', {
            get: () => 'suspended',
            configurable: true,
          });
          const original = AudioContext.prototype.resume;
          restore = () => {
            window.MediaStreamTrackProcessor = originalProcessor;
            HTMLVideoElement.prototype.play = originalPlay;
            if (originalState)
              Object.defineProperty(AudioContext.prototype, 'state', originalState);
            else delete AudioContext.prototype.state;
            AudioContext.prototype.resume = original;
            window.AudioContext = OriginalAudioContext;
          };
          AudioContext.prototype.resume = function () {
            held++;
            return new Promise((r) => {
              release = () => {
                if (this.state === 'closed') {
                  r();
                  return Promise.resolve('already-closed');
                }
                return original.call(this).then(
                  () => {
                    r();
                    return 'resumed';
                  },
                  (e) => {
                    r();
                    return 'failed:' + e.name;
                  },
                );
              };
            });
          };
        }
        const stream = document.createElement('canvas').captureStream();
        const audioContext = new AudioContext(),
          dest = audioContext.createMediaStreamDestination();
        stream.addTrack(dest.stream.getAudioTracks()[0]);
        const controller = new AbortController();
        let delivered = 0,
          states = [];
        const task = PublisherProbe.startPublisher(stream, {
          signal: controller.signal,
          onObject: async () => {
            delivered++;
          },
          onState: (state) => states.push(state),
        }).then(
          () => ({outcome: 'resolved'}),
          (e) => ({outcome: e.name, message: e.message}),
        );
        for (let i = 0; i < 1500 && !held; i++) await new Promise((r) => oldTimeout(r, 10));
        if (!held) throw Error('fault not reached');
        if (mode.endsWith('abort')) controller.abort();
        const settled = await Promise.race([
          task,
          new Promise((r) =>
            oldTimeout(
              () => r({outcome: 'pending'}),
              mode.startsWith('source') && mode.endsWith('timeout') ? 18000 : 1200,
            ),
          ),
        ]);
        const before = delivered,
          trackStatesBefore = stream.getTracks().map((t) => t.readyState);
        restore();
        const releaseResult = await Promise.race([
          Promise.resolve(release()),
          new Promise((r) => oldTimeout(() => r('release-timeout'), 3000)),
        ]);
        for (let i = 0; i < 300; i++) {
          if (audioContexts.filter((c) => c !== audioContext).every((c) => c.state !== 'running'))
            break;
          await new Promise((r) => oldTimeout(r, 10));
        }
        const dependencyAudioStates = audioContexts
          .filter((c) => c !== audioContext)
          .map((c) => c.state);
        stream.getTracks().forEach((t) => t.stop());
        await audioContext.close();
        return {
          ...settled,
          held,
          before,
          after: delivered,
          trackStatesBefore,
          states,
          releaseResult,
          dependencyAudioStates,
          outputCalls: {...PublisherProbe.counts},
        };
      }, mode);
      assert.equal(result.held, 1, mode + ' did not hit intended fault');
      assert.equal(
        result.outcome,
        mode.endsWith('abort') ? 'AbortError' : 'Error',
        mode + ' did not reject',
      );
      if (mode.endsWith('timeout')) assert.match(result.message, /timed out/, mode);
      assert.equal(result.before, 0, mode);
      assert.equal(result.after, 0, mode + ' delivered after cancellation');
      if (mode.startsWith('source'))
        assert(
          ['resumed', 'already-closed'].includes(result.releaseResult),
          mode + ' late release did not complete',
        );
      if (mode.startsWith('source')) {
        assert(
          result.dependencyAudioStates.length > 0,
          mode + ' did not create the fallback audio context',
        );
        assert(
          result.dependencyAudioStates.every(
            (state) => state === 'suspended' || state === 'closed',
          ),
          mode + ' fallback audio context remains running',
        );
        assert(result.outputCalls.cancel > 0, mode + ' did not cancel the live output');
        assert.equal(
          result.outputCalls.finalize,
          0,
          mode + ' incorrectly finalized an abandoned startup',
        );
      }
      assert(
        result.trackStatesBefore.every((s) => s === 'live'),
        mode + ' unexpectedly stopped caller-owned tracks',
      );
      assert(!result.states.includes('encoding'), mode);
      assert.deepEqual(errors, []);
      console.log(
        mode,
        JSON.stringify({
          outcome: result.outcome,
          held: result.held,
          lateObjects: result.after - result.before,
          callerTracksLive: true,
          dependencyAudioStates: result.dependencyAudioStates,
          outputCalls: result.outputCalls,
        }),
      );
    } finally {
      try {
        if (context) await bounded(context.close(), 'context cleanup');
      } finally {
        try {
          if (browser) await bounded(browser.close(), 'browser cleanup');
        } finally {
          if (chrome)
            await bounded(chrome.close(), 'Chrome cleanup').catch(async (e) => {
              await chrome.kill();
              throw e;
            });
        }
      }
    }
  }
} finally {
  await new Promise((resolve) => server.close(resolve));
}
