// Local-only timing investigation using real tab capture and two isolated contexts.
// Run from apps/family-pilot: node checks/pipeline-trace-browser.mjs
import {chromium} from 'playwright';
import {build} from 'esbuild';
import {mkdir, writeFile} from 'node:fs/promises';
import {createControlServer} from '../server.mjs';
import assert from 'node:assert/strict';

const bounded = (p, label, ms = 15000) => {
  let timer;
  return Promise.race([
    p,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error(`${label} timed out`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
};
const title = 'Same End Local Pipeline Trace Fixture';
const control = createControlServer({testMode: true, iceServers: []});
let chrome,
  browser,
  fixture,
  host,
  viewer,
  result,
  cleanupFailed = false;
const contexts = [],
  cleanupErrors = [];
const cleanupError = (label) => {
  cleanupFailed = true;
  cleanupErrors.push(label);
};
try {
  await build({
    entryPoints: ['src/app.ts'],
    bundle: true,
    platform: 'browser',
    format: 'iife',
    outfile: 'dist/app.js',
    target: ['chrome120', 'safari17'],
    sourcemap: false,
  });
  await bounded(
    new Promise((resolve, reject) => {
      control.server.once('error', reject);
      control.server.listen(0, '127.0.0.1', resolve);
    }),
    'control startup',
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
  fixture = await contexts[0].newPage();
  await fixture.setContent(
    `<!doctype html><title>${title}</title><canvas width="640" height="360"></canvas><script>const c=document.querySelector('canvas').getContext('2d');let n=0;window.draw=setInterval(()=>{c.fillStyle='#12372c';c.fillRect(0,0,640,360);c.fillStyle='#ffc139';c.fillRect((n++*7)%580,100,60,60)},50);window.audio=new AudioContext();window.osc=audio.createOscillator();const gain=audio.createGain();osc.frequency.value=440;gain.gain.value=.1;osc.connect(gain).connect(audio.destination);osc.start();audio.resume();</script>`,
  );
  host = await contexts[0].newPage();
  viewer = await contexts[1].newPage();
  for (const p of [host, viewer]) {
    await p.goto(base);
    await p.waitForFunction(() => !!window.sameEndPilotTest);
    await p.evaluate(() => window.sameEndPilotTest.enableTrace());
  }
  await host.bringToFront();
  await host.click('#start');
  await host.waitForFunction(() => Boolean(document.querySelector('#invite-output').value), null, {
    timeout: 30000,
  });
  const tracks = await host.evaluate(() => {
    window.traceTracks = document.querySelector('#preview').srcObject.getTracks();
    return traceTracks.map((t) => ({kind: t.kind, state: t.readyState}));
  });
  assert.equal(tracks.length, 2);
  assert(tracks.every((t) => t.state === 'live'));
  const invite = await host.locator('#invite-output').inputValue();
  await viewer.fill('#invite-input', invite);
  await viewer.click('#join');
  await viewer.waitForSelector('#viewer-panel:not(.hidden)', {timeout: 30000});
  await viewer.bringToFront();
  await viewer.click('#play');
  await viewer.waitForFunction(
    () => document.querySelector('#player').getVideoPlaybackQuality().totalVideoFrames > 20,
    null,
    {timeout: 45000},
  );
  await new Promise((resolve) => setTimeout(resolve, 30000));
  result = {
    scope: 'local control, actual generated-tab capture, two Chrome contexts on one Mac',
    tracks,
    host: await host.evaluate(() => window.sameEndPilotTest.traceSnapshot()),
    viewer: await viewer.evaluate(() => window.sameEndPilotTest.traceSnapshot()),
    viewerState: await viewer.evaluate(() => window.sameEndPilotTest.snapshot()),
  };
  assert(
    result.host.some((e) => e.event === 'mdat') &&
      result.viewer.some((e) => e.event === 'append-end'),
    'Expected trace events missing',
  );
} catch (error) {
  result = {...(result || {}), failure: error.message};
  for (const [name, p] of [
    ['host', host],
    ['viewer', viewer],
  ])
    if (p && !p.isClosed())
      result[name] = await bounded(
        p.evaluate(() => window.sameEndPilotTest?.traceSnapshot() || []),
        'failure trace',
        3000,
      ).catch(() => []);
  process.exitCode = 1;
} finally {
  for (const p of [viewer, host])
    if (p && !p.isClosed())
      await bounded(
        p.evaluate(() => window.sameEndPilotTest?.leave()),
        'room cleanup',
        12000,
      ).catch(() => cleanupError('room'));
  if (fixture && !fixture.isClosed())
    await bounded(
      fixture.evaluate(async () => {
        clearInterval(window.draw);
        window.osc?.stop();
        await window.audio?.close();
      }),
      'fixture cleanup',
      5000,
    ).catch(() => cleanupError('fixture'));
  for (const c of contexts)
    await bounded(c.close(), 'context cleanup', 10000).catch(() => cleanupError('context'));
  if (browser)
    await bounded(browser.close(), 'browser cleanup', 10000).catch(() => cleanupError('browser'));
  if (chrome)
    await bounded(chrome.close(), 'Chrome cleanup', 10000).catch(async () => {
      cleanupError('Chrome');
      await chrome.kill();
    });
  if (control.server.listening)
    await bounded(control.close(), 'control cleanup', 10000).catch(() => cleanupError('control'));
  if (result) {
    result.cleanupPassed = !cleanupFailed;
    result.cleanupErrors = cleanupErrors;
    await mkdir('.local/pilot', {recursive: true});
    await writeFile(
      process.env.PIPELINE_TRACE_REPORT || '.local/pilot/pipeline-trace-result.json',
      JSON.stringify(result, null, 2) + '\n',
      {mode: 0o600},
    );
  }
  if (cleanupFailed) process.exitCode = 1;
  console.log(
    JSON.stringify({
      failure: result?.failure,
      cleanupPassed: !cleanupFailed,
      cleanupErrors,
      hostEvents: result?.host?.length,
      viewerEvents: result?.viewer?.length,
      report: '.local/pilot/pipeline-trace-result.json',
    }),
  );
}
