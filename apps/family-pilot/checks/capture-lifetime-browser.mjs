// Local generated capture only. Simulated track endings use stop() plus an explicit
// ended event because MediaStreamTrack.stop() does not itself dispatch that event.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';
import {mkdir, writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const bounded = (p, label, ms = 15000) => {
  let timer;
  return Promise.race([
    p,
    new Promise((_, reject) => (timer = setTimeout(() => reject(Error(label + ' timed out')), ms))),
  ]).finally(() => clearTimeout(timer));
};
const title = 'Same End capture lifetime fixture';
const fixtureBundle = (await build({
  entryPoints: ['src/app.ts'],
  bundle: true,
  platform: 'browser',
  format: 'iife',
  write: false,
  target: ['chrome120', 'safari17'],
  sourcemap: false,
})).outputFiles[0].text;
const control = createControlServer({testMode: true, iceServers: [], creationLimit: 64});
const results = [],
  cleanupErrors = [],
  cleanupWarnings = [];
const clean = async (label, fn) => {
  try {
    await bounded(Promise.resolve().then(fn), label, 12000);
  } catch {
    cleanupErrors.push(label);
  }
};
try {
  await bounded(
    new Promise((resolve, reject) => {
      control.server.once('error', reject);
      control.server.listen(0, '127.0.0.1', resolve);
    }),
    'server startup',
  );
  const base = `http://127.0.0.1:${control.server.address().port}`;
  const openBrowser = async () => {
    const chrome = await bounded(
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
      'browser startup',
    );
    const browser = await bounded(chromium.connect(chrome.wsEndpoint()), 'browser connection');
    return {chrome, browser};
  };
  const closeBrowser = async (chrome, browser, label) => {
    await clean(label + ' browser connection', () => browser.close());
    try {
      await bounded(chrome.close(), label + ' Chrome server', 12000);
    } catch {
      try {
        await bounded(chrome.kill(), label + ' forced cleanup', 5000);
      } catch {}
      const child = chrome.process();
      let alive = true;
      try {
        process.kill(child.pid, 0);
      } catch (e) {
        if (e.code === 'ESRCH') alive = false;
      }
      if (alive) {
        cleanupErrors.push(label + ' Chrome pid alive');
      } else {
        cleanupWarnings.push(label + ' Chrome API timeout; owned pid exited after forced cleanup');
      }
    }
  };
  const run = async ({kind, gate, real = false}) => {
    const {chrome, browser} = await openBrowser();
    let context, fixture;
    try {
      context = await browser.newContext();
      await context.route(base + '/app.js', route => route.fulfill({status: 200, contentType: 'text/javascript', body: fixtureBundle}));
      if (real) {
        fixture = await context.newPage();
        await fixture.setContent(
          `<!doctype html><title>${title}</title><canvas width="320" height="180"></canvas><script>const c=document.querySelector('canvas').getContext('2d');let n=0;window.timer=setInterval(()=>{c.fillStyle=n++%2?'#16412e':'#e0b444';c.fillRect(0,0,320,180)},50);window.audio=new AudioContext();window.osc=audio.createOscillator();const gain=audio.createGain();gain.gain.value=.1;osc.connect(gain).connect(audio.destination);osc.start();audio.resume();</script>`,
        );
      }
      const page = await context.newPage();
      const pageErrors = [];
      page.on('pageerror', (e) => pageErrors.push(e.name));
      await page.addInitScript(
        ({gate, real}) => {
          window.fixtureStreams = [];
          window.fixtureContexts = [];
          window.heads = 0;
          window.holdReached = false;
          window.releaseHeld = () => {};
          const watch = (stream) => {
            for (const t of stream.getTracks()) {
              const add = t.addEventListener.bind(t),
                remove = t.removeEventListener.bind(t),
                listeners = new Set();
              t.__endedListeners = listeners;
              t.addEventListener = (type, fn, opts) => {
                if (type === 'ended') listeners.add(fn);
                return add(type, fn, opts);
              };
              t.removeEventListener = (type, fn, opts) => {
                if (type === 'ended') listeners.delete(fn);
                return remove(type, fn, opts);
              };
            }
            return stream;
          };
          if (real) {
            const native = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
            navigator.mediaDevices.getDisplayMedia = async (options) =>
              watch(await native(options));
          }
          const send = WebSocket.prototype.send;
          WebSocket.prototype.send = function (data) {
            try {
              if (typeof data === 'string' && JSON.parse(data).type === 'head') window.heads++;
            } catch {}
            return send.call(this, data);
          };
          if (!real)
            Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
              configurable: true,
              value: async () => {
                const canvas = document.createElement('canvas');
                canvas.width = 320;
                canvas.height = 180;
                const ctx = canvas.getContext('2d');
                ctx.fillRect(0, 0, 320, 180);
                const stream = canvas.captureStream(20);
                const audio = new AudioContext(),
                  osc = audio.createOscillator(),
                  dest = audio.createMediaStreamDestination();
                osc.connect(dest);
                osc.start();
                await audio.resume();
                stream.addTrack(dest.stream.getAudioTracks()[0]);
                window.fixtureContexts.push({audio, osc});
                window.fixtureStreams.push(stream);
                return watch(stream);
              },
            });
          if (gate === 'identity') {
            const original = crypto.subtle.generateKey.bind(crypto.subtle);
            let first = true;
            Object.defineProperty(crypto.subtle, 'generateKey', {
              configurable: true,
              value: (...args) => {
                const result = original(...args);
                if (!first) return result;
                first = false;
                let release;
                const hold = new Promise((resolve) => (release = resolve));
                window.releaseHeld = () => release();
                window.holdReached = true;
                return Promise.all([result, hold]).then(([value]) => value);
              },
            });
          }
          if (gate === 'ticket') {
            const realFetch = fetch.bind(window);
            window.fetch = async (input, init) => {
              if (String(input) === '/api/config')
                return new Response(
                  JSON.stringify({
                    testMode: true,
                    socketAuth: 'ticket',
                    signalPath: '/signal',
                    maxPeers: 8,
                  }),
                  {headers: {'Content-Type': 'application/json'}},
                );
              if (String(input) === '/api/socket-ticket') {
                window.holdReached = true;
                return {
                  ok: true,
                  json: () =>
                    new Promise((resolve) => {
                      window.releaseHeld = () => resolve({ticket: 'A'.repeat(43)});
                    }),
                };
              }
              return realFetch(input, init);
            };
          }
          if (gate === 'welcome') {
            const Native = WebSocket,
              descriptor = Object.getOwnPropertyDescriptor(Native.prototype, 'onmessage');
            window.WebSocket = class extends Native {
              set onmessage(callback) {
                if (!callback) {
                  descriptor.set.call(this, null);
                  return;
                }
                descriptor.set.call(this, (event) => {
                  let message;
                  try {
                    message = JSON.parse(event.data);
                  } catch {}
                  if (message?.type === 'welcome' && !window.holdReached) {
                    window.holdReached = true;
                    window.releaseHeld = () => callback.call(this, event);
                    return;
                  }
                  callback.call(this, event);
                });
              }
              get onmessage() {
                return descriptor.get.call(this);
              }
            };
          }
          if (gate === 'room') {
            const realFetch = fetch.bind(window);
            window.fetch = async (input, init) => {
              const response = await realFetch(input, init);
              if (String(input) !== '/api/rooms') return response;
              const data = await response.json();
              window.holdReached = true;
              return {
                ok: response.ok,
                json: () =>
                  new Promise((resolve) => {
                    window.releaseHeld = () => resolve(data);
                  }),
              };
            };
          }
          if (gate === 'prepare') {
            const original = VideoEncoder.prototype.flush;
            let first = true;
            VideoEncoder.prototype.flush = function () {
              const result = original.call(this);
              if (!first) return result;
              first = false;
              let release;
              const hold = new Promise((resolve) => (release = resolve));
              window.releaseHeld = () => release();
              window.holdReached = true;
              return Promise.all([result, hold]).then(() => undefined);
            };
          }
        },
        {gate, real},
      );
      await page.goto(base);
      await page.waitForFunction(() => !document.querySelector('#start').disabled);
      await page.bringToFront();
      await page.click('#start');
      await page.waitForFunction(
        () => window.holdReached && document.querySelector('#preview').srcObject,
        null,
        {timeout: 30000},
      );
      const before = await page.evaluate(() => {
        window.captured = document.querySelector('#preview').srcObject;
        window.capturedTracks = captured.getTracks();
        return capturedTracks.map((t) => ({kind: t.kind, state: t.readyState}));
      });
      assert.equal(before.length, 2);
      assert(before.every((t) => t.state === 'live'));
      if (real) {
        await fixture.close();
        fixture = undefined;
        await page.waitForFunction(
          () => capturedTracks.some((t) => t.readyState === 'ended'),
          null,
          {timeout: 10000},
        );
      } else
        await page.evaluate((kind) => {
          const t = capturedTracks.find((t) => t.kind === kind);
          t.stop();
          t.dispatchEvent(new Event('ended'));
        }, kind);
      const start = Date.now();
      await page.waitForFunction(() => !document.querySelector('#start').disabled, null, {
        timeout: 3000,
      });
      const elapsedMs = Date.now() - start;
      const snapshot = () =>
        page.evaluate(() => ({
          startEnabled: !document.querySelector('#start').disabled,
          room: document.querySelector('#room-status').textContent,
          hostVisible: !document.querySelector('#host-panel').classList.contains('hidden'),
          invitePresent: !!document.querySelector('#invite-output').value,
          tracks: capturedTracks.map((t) => t.readyState),
          endedListeners: capturedTracks.map((t) => t.__endedListeners.size),
          publisher: document.querySelector('#publisher-state').textContent,
          message: document.querySelector('#message').textContent,
          messageError: document.querySelector('#message').classList.contains('error'),
          heads: window.heads,
          diagnostic: window.sameEndPilotTest.snapshot(),
        }));
      const settled = await snapshot();
      const outcome = {kind, gate, real, elapsedMs, settled};
      results.push(outcome);
      assert.equal(settled.room, 'No room joined');
      assert.equal(settled.hostVisible, false);
      assert.equal(settled.invitePresent, false);
      assert(settled.tracks.every((x) => x === 'ended'));
      assert(
        settled.endedListeners.every((x) => x === 0),
        'ended listeners must be disposed',
      );
      assert.equal(settled.messageError, false, 'capture ending is a normal user choice');
      assert.match(
        settled.message,
        real
          ? /^(Screen sharing|Shared sound) ended/
          : kind === 'audio'
            ? /^Shared sound ended/
            : /^Screen sharing ended/,
        'capture-ended reason',
      );
      assert(!settled.diagnostic.errors.length, 'capture ending must not be recorded as crash');
      await page.evaluate(() => window.releaseHeld());
      await new Promise((resolve) => setTimeout(resolve, 1500));
      const late = await snapshot();
      outcome.late = late;
      assert.equal(late.room, 'No room joined');
      assert.equal(late.hostVisible, false);
      assert.equal(late.invitePresent, false);
      assert.equal(late.heads, settled.heads, 'late operation published a head');
      assert.notEqual(late.diagnostic.publisherState, 'encoding');
      assert.deepEqual(pageErrors, []);
      outcome.pageErrors = pageErrors;
      console.log(JSON.stringify({kind, gate, real, elapsedMs, heads: late.heads}));
    } finally {
      if (fixture && !fixture.isClosed())
        await clean('fixture', () =>
          fixture.evaluate(async () => {
            clearInterval(window.timer);
            osc.stop();
            await audio.close();
          }),
        );
      for (const page of context?.pages() || [])
        if (!page.isClosed())
          await clean('page resources', () =>
            page.evaluate(async () => {
              await window.sameEndPilotTest?.leave();
              for (const x of window.fixtureContexts || []) {
                try {
                  x.osc.stop();
                } catch {}
                await x.audio.close().catch(() => {});
              }
              for (const s of window.fixtureStreams || []) s.getTracks().forEach((t) => t.stop());
            }),
          );
      if (context) await clean('context', () => context.close());
      await closeBrowser(chrome, browser, kind + '-' + gate);
    }
  };
  for (const spec of [
    {kind: 'video', gate: 'room', real: true},
    {kind: 'audio', gate: 'room'},
    {kind: 'video', gate: 'room'},
    {kind: 'audio', gate: 'identity'},
    {kind: 'video', gate: 'identity'},
    {kind: 'audio', gate: 'ticket'},
    {kind: 'video', gate: 'ticket'},
    {kind: 'audio', gate: 'welcome'},
    {kind: 'video', gate: 'welcome'},
    {kind: 'audio', gate: 'prepare'},
    {kind: 'video', gate: 'prepare'},
  ])
    await run(spec);
  // A late ended event belonging to the previous cast must not stop a replacement cast.
  {
    const {chrome, browser} = await openBrowser();
    let context, page;
    try {
      context = await browser.newContext();
      await context.route(base + '/app.js', route => route.fulfill({status: 200, contentType: 'text/javascript', body: fixtureBundle}));
      page = await context.newPage();
      await page.addInitScript(() => {
        window.testStreams = [];
        window.testAudio = [];
        const watch = (stream) => {
          for (const t of stream.getTracks()) {
            const add = t.addEventListener.bind(t),
              remove = t.removeEventListener.bind(t),
              listeners = new Set();
            t.__endedListeners = listeners;
            t.addEventListener = (type, fn, opts) => {
              if (type === 'ended') listeners.add(fn);
              return add(type, fn, opts);
            };
            t.removeEventListener = (type, fn, opts) => {
              if (type === 'ended') listeners.delete(fn);
              return remove(type, fn, opts);
            };
          }
          return stream;
        };
        Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
          configurable: true,
          value: async () => {
            const canvas = document.createElement('canvas');
            canvas.width = 320;
            canvas.height = 180;
            const c = canvas.getContext('2d');
            let n = 0;
            const timer = setInterval(() => {
              c.fillStyle = n++ % 2 ? '#224' : '#cc3';
              c.fillRect(0, 0, 320, 180);
            }, 50);
            const stream = canvas.captureStream(20);
            const audio = new AudioContext(),
              osc = audio.createOscillator(),
              dest = audio.createMediaStreamDestination();
            osc.connect(dest);
            osc.start();
            await audio.resume();
            stream.addTrack(dest.stream.getAudioTracks()[0]);
            window.testStreams.push(stream);
            window.testAudio.push({audio, osc, timer});
            return watch(stream);
          },
        });
      });
      await page.goto(base);
      await page.waitForFunction(() => !document.querySelector('#start').disabled);
      await page.click('#start');
      await page.waitForFunction(
        () =>
          window.sameEndPilotTest.snapshot().publisherState === 'encoding' &&
          !document.querySelector('#start').disabled,
        null,
        {timeout: 35000},
      );
      await page.click('#leave');
      await page.waitForFunction(
        () => document.querySelector('#room-status').textContent === 'No room joined',
      );
      await page.click('#start');
      await page.waitForFunction(
        () =>
          window.sameEndPilotTest.snapshot().publisherState === 'encoding' &&
          !document.querySelector('#start').disabled,
        null,
        {timeout: 35000},
      );
      const oldListeners = await page.evaluate(() =>
        window.testStreams[0].getTracks().map((t) => t.__endedListeners.size),
      );
      assert(
        oldListeners.every((n) => n === 0),
        'previous cast must remove ended listeners',
      );
      await page.evaluate(() =>
        window.testStreams[0].getTracks().forEach((t) => t.dispatchEvent(new Event('ended'))),
      );
      await new Promise((resolve) => setTimeout(resolve, 1500));
      const state = await page.evaluate(() => ({
        role: window.sameEndPilotTest.snapshot().role,
        publisher: window.sameEndPilotTest.snapshot().publisherState,
        tracks: window.testStreams[1].getTracks().map((t) => t.readyState),
      }));
      results.push({case: 'old-ended-after-new-cast', state});
      assert.equal(state.role, 'host');
      assert.equal(state.publisher, 'encoding');
      assert(state.tracks.every((s) => s === 'live'));
      console.log(JSON.stringify({case: 'old-ended-after-new-cast', passed: true}));
    } finally {
      if (page) await clean('old event resources', () =>
        page.evaluate(async () => {
          await window.sameEndPilotTest?.leave();
          for (const x of window.testAudio || []) {
            clearInterval(x.timer);
            try {
              x.osc.stop();
            } catch {}
            await x.audio.close().catch(() => {});
          }
          for (const s of window.testStreams || []) s.getTracks().forEach((t) => t.stop());
        }),
      );
      if (context) await clean('old event context', () => context.close());
      await closeBrowser(chrome, browser, 'old-event');
    }
  }
} catch (error) {
  results.push({failure: error.message});
  console.error('capture lifetime check failed:', error.message);
  process.exitCode = 1;
} finally {
  if (control.server.listening) await clean('control', () => control.close());
  await mkdir('.local/pilot', {recursive: true});
  await writeFile(
    process.env.CAPTURE_LIFETIME_REPORT || '.local/pilot/capture-lifetime-result.json',
    JSON.stringify({results, cleanupErrors, cleanupWarnings}, null, 2) + '\n',
    {mode: 0o600},
  );
  if (cleanupErrors.length || cleanupWarnings.length) process.exitCode = 1;
}
