// App-level capture consent and recovery when the browser cannot start encoding.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {createControlServer} from '../server.mjs';

const bundle = (
  await build({
    entryPoints: ['src/app.ts'],
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'iife',
  })
).outputFiles[0].contents;
const control = createControlServer({testMode: true, iceServers: []});
let browser;
const contexts = [];
try {
  await new Promise((resolve, reject) => {
    control.server.once('error', reject);
    control.server.listen(0, '127.0.0.1', resolve);
  });
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--autoplay-policy=no-user-gesture-required'],
  });
  for (const mode of ['unsupported-audio', 'cancel-capability']) {
    const context = await browser.newContext();
    contexts.push(context);
    await context.route('**/app.js', (route) =>
      route.fulfill({contentType: 'application/javascript', body: Buffer.from(bundle)}),
    );
    const page = await context.newPage(),
      pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.addInitScript((mode) => {
      const original = VideoEncoder.isConfigSupported.bind(VideoEncoder);
      if (mode === 'cancel-capability')
        VideoEncoder.isConfigSupported = (config) =>
          new Promise((resolve) => {
            window.releaseCapability = () => original(config).then(resolve);
          });
      else AudioEncoder.isConfigSupported = async (config) => ({supported: false, config});
      navigator.mediaDevices.getDisplayMedia = async () => {
        const canvas = document.createElement('canvas');
        canvas.width = 320;
        canvas.height = 180;
        const draw = canvas.getContext('2d');
        let n = 0;
        window.drawTimer = setInterval(() => {
          draw.fillStyle = n++ % 2 ? 'green' : 'blue';
          draw.fillRect(0, 0, 320, 180);
        }, 50);
        window.fixtureAudio = new AudioContext();
        await window.fixtureAudio.resume();
        const dest = fixtureAudio.createMediaStreamDestination();
        window.osc = fixtureAudio.createOscillator();
        osc.connect(dest);
        osc.start();
        const stream = canvas.captureStream(20);
        stream.addTrack(dest.stream.getAudioTracks()[0]);
        window.captureTracks = stream.getTracks();
        return stream;
      };
    }, mode);
    await page.goto(`http://127.0.0.1:${control.server.address().port}/`);
    await page.waitForFunction(() => !document.querySelector('#start').disabled);
    await page.click('#start');
    if (mode === 'cancel-capability') {
      await page.waitForFunction(() => !!window.releaseCapability);
      await page.click('#cancel-action');
    }
    await page.waitForFunction(() => !document.querySelector('#start').disabled, null, {
      timeout: 8000,
    });
    if (mode === 'cancel-capability') {
      await page.evaluate(() => window.releaseCapability());
      await page.waitForTimeout(500);
    }
    const result = await page.evaluate(() => ({
      tracks: captureTracks.map((t) => t.readyState),
      room: document.querySelector('#room-status').textContent,
      message: document.querySelector('#message').textContent,
      hostVisible: !document.querySelector('#host-panel').classList.contains('hidden'),
      joined: window.sameEndPilotTest.snapshot().joined,
    }));
    assert(
      result.tracks.every((state) => state === 'ended'),
      'Capture continued after failed/cancelled encoder startup',
    );
    assert.equal(result.room, 'No room joined');
    assert.equal(result.hostVisible, false);
    assert.equal(result.joined, false);
    assert.deepEqual(pageErrors, []);
    if (mode === 'unsupported-audio') assert.match(result.message, /not supported/i);
    console.log(JSON.stringify({mode, ...result}));
    await page.evaluate(async () => {
      clearInterval(drawTimer);
      osc.stop();
      await fixtureAudio.close();
    });
    await context.close();
  }
} finally {
  await Promise.allSettled(contexts.map((context) => context.close()));
  await browser?.close();
  await control.close();
}
