// Run from apps/family-pilot: PILOT_REPORT=/private/path/result.json node checks/tab-share-recovery-browser.mjs
// Uses an isolated Chrome profile, a local test server and generated tab content.
// It checks host recovery and local playback on one Mac, not a remote peer or device.
import {createRequire} from 'node:module';
import {writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

const require = createRequire(process.cwd() + '/package.json');
const {chromium} = require('playwright');
const {createControlServer} = await import(process.cwd() + '/server.mjs');
const title = 'Same End Recovery Room Source';
const control = createControlServer({testMode: true, iceServers: [], creationLimit: 64});
const report = {checks: {}, errors: []};
let browser, host, stage = 'setup';

async function sourceTab(context) {
  const page = await context.newPage();
  await page.setContent(`<title>${title}</title><canvas width="640" height="360"></canvas>
    <script>
      const context = document.querySelector('canvas').getContext('2d');
      let frame = 0;
      setInterval(() => {
        context.fillStyle = 'green'; context.fillRect(0, 0, 640, 360);
        context.fillStyle = 'white'; context.fillText('Synthetic ' + frame++, 10, 40);
      }, 50);
      const audio = new AudioContext(), oscillator = audio.createOscillator();
      oscillator.connect(audio.destination); oscillator.start(); audio.resume();
    </script>`);
  return page;
}

try {
  await new Promise(resolve => control.server.listen(0, '127.0.0.1', resolve));
  browser = await chromium.launch({
    channel: 'chrome', headless: true, ignoreDefaultArgs: ['--mute-audio'],
    args: [`--auto-select-tab-capture-source-by-title=${title}`, '--autoplay-policy=no-user-gesture-required'],
  });
  const context = await browser.newContext();
  let source = await sourceTab(context);
  host = await context.newPage();
  await host.addInitScript(() => {
    window.captures = [];
    const capture = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getDisplayMedia = async (...args) => {
      const stream = await capture(...args);
      window.captures.push(stream);
      return stream;
    };
  });
  await host.goto(`http://127.0.0.1:${control.server.address().port}`);
  await host.waitForSelector('#share-create:not([disabled])');
  await host.click('#share-create');
  await host.waitForFunction(() => document.body.dataset.view === 'room' && !!document.querySelector('#invite-output')?.value, null, {timeout: 30000});
  const invite = await host.locator('#invite-output').inputValue();

  stage = 'source close';
  await source.close();
  await host.waitForSelector('#capture-ended-bar:not(.hidden)', {timeout: 20000});
  report.checks.endedMessage = await host.locator('#capture-ended-message').textContent();
  assert.match(report.checks.endedMessage, /sharing ended/i);

  stage = 'reselect';
  source = await sourceTab(context);
  await host.bringToFront();
  await host.waitForSelector('#capture-reselect:not([disabled])', {timeout: 15000});
  await host.click('#capture-reselect');
  await host.waitForSelector('#story-capture-bar:not(.hidden)', {timeout: 20000});
  await host.waitForFunction(() => document.querySelector('#capture-ended-bar').classList.contains('hidden'), null, {timeout: 15000});
  assert.equal(await host.locator('#invite-output').inputValue(), invite);
  report.checks.sameInvite = true;
  report.checks.reselected = true;

  stage = 'reconnect';
  await host.evaluate(() => window.sameEndPilotTest.renewStoryConnection());
  assert.equal(await host.evaluate(() => window.captures.at(-1).getVideoTracks()[0].readyState), 'live');
  assert.equal(await host.locator('#invite-output').inputValue(), invite);
  report.checks.reconnectPreservedCapture = true;

  stage = 'new clip';
  const row = host.locator('li[data-entry-type="clip"]').first();
  await row.locator('[data-action="play"]').waitFor({timeout: 110000});
  await row.locator('[data-action="play"]').click();
  await host.waitForFunction(() => {
    const video = document.querySelector('#clip-player');
    return video && !video.paused && video.currentTime > 0.5 && video.videoWidth > 0 && video.getVideoPlaybackQuality().totalVideoFrames > 3;
  }, null, {timeout: 30000});
  assert.equal(await row.locator('#clip-player').count(), 1, 'Player must remain within the new clip row');
  report.checks.newClipPlayed = true;

  stage = 'intentional stop';
  await host.click('#moments-stop-global');
  await host.waitForSelector('#story-capture-bar', {state: 'hidden'});
  assert(await host.locator('#capture-ended-bar').evaluate(element => element.classList.contains('hidden')));
  report.checks.intentionalStopNoPrompt = true;
  await context.close();
} catch (error) {
  report.errors.push(`${stage}: ${error.message}`);
  if (host && !host.isClosed()) {
    report.failure = await host.evaluate(() => ({
      bar: document.querySelector('#capture-ended-bar')?.className,
      story: document.querySelector('#story-capture-bar')?.className,
      status: document.querySelector('#moments-status')?.textContent,
      disabled: document.querySelector('#capture-reselect')?.disabled,
    })).catch(() => null);
  }
  process.exitCode = 1;
} finally {
  await browser?.close();
  await control.close();
  if (process.env.PILOT_REPORT) await writeFile(process.env.PILOT_REPORT, JSON.stringify(report, null, 2), {mode: 0o600});
  console.log(JSON.stringify(report));
}
