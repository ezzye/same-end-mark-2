// Disposable loopback room, real Chrome tab capture, synthetic video and sound.
// PILOT_BROWSER, PILOT_VERSION and PILOT_REPORT must identify the owned browser and private receipt.
import {clickChatPost} from './test-nickname.mjs';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createControlServer} from '../server.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';

const { PILOT_BROWSER: executablePath, PILOT_VERSION: version, PILOT_REPORT: reportPath } = process.env;
assert(executablePath?.startsWith('/') && version && reportPath?.startsWith('/'));
const durationMs = 25000;
const title = 'Same End generated page rollover ' + randomUUID().slice(0, 8);
const bundleDigest = async () => createHash('sha256').update(await readFile('dist/app.js')).digest('hex');
const control = createControlServer({ testMode: true, testPageEpochMs: durationMs, iceServers: [] });
const source = createServer((_request, response) => {
  response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store'});
  response.end(`<!doctype html><title>${title}</title><button>Start generated programme</button>
    <canvas width="640" height="360"></canvas><script>
    const canvas = document.querySelector('canvas'), ctx = canvas.getContext('2d');
    let frame = 0;
    setInterval(() => {
      ctx.fillStyle = '#203535'; ctx.fillRect(0, 0, 640, 360);
      ctx.fillStyle = '#fcc456'; ctx.fillRect((frame++ * 9) % 560, 120, 80, 80);
    }, 50);
    document.querySelector('button').onclick = async () => {
      const audio = new AudioContext(), tone = audio.createOscillator(), level = audio.createGain();
      tone.frequency.value = 440; level.gain.value = .08;
      tone.connect(level).connect(audio.destination); tone.start();
      await audio.resume(); window.started = audio.state === 'running';
    };
    </script>`);
});
const report = {
  scope: 'Generated moving tab and tone, real Chrome capture and two isolated browser profiles on the same Mac',
  durationMs, bundleSha256: await bundleDigest(), checks: {}, epochs: {}, errors: [],
};
let owned, host, guest, stage = 'start';

async function listen(server) {
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  return 'http://127.0.0.1:' + server.address().port;
}

function observeEpochs(page, role) {
  const epochs = report.epochs[role] = [];
  page.on('websocket', socket => socket.on('framereceived', ({payload}) => {
    if (typeof payload !== 'string') return;
    try {
      const frame = JSON.parse(payload);
      if (frame.type === 'welcome' && frame.role === role && Number.isSafeInteger(frame.expiresAtMs))
        epochs.push({expiresAtMs: frame.expiresAtMs, receivedAtMs: Date.now()});
    } catch { /* Only a valid welcome is relevant here. */ }
  }));
  page.on('pageerror', error => report.errors.push(redact(error)));
  return epochs;
}

function redact(error) {
  return String(error?.message ?? error).split('\n')[0]
    .replace(/https?:\/\/\S+|wss?:\/\/\S+|[A-Za-z0-9_-]{32,}/g, '[private]').slice(0, 250);
}

const ready = page => page.waitForFunction(() =>
  document.querySelector('#chat-status')?.textContent.startsWith('1 chat connection ready') &&
  !document.querySelector('#chat-send')?.disabled, null, {timeout: 16000});
const row = (page, text) => page.locator('#room-timeline').getByText(text, {exact: true});
async function say(page, words) {
  await page.locator('#chat-text').fill(words);
  await clickChatPost(page);
}
async function waitUntil(predicate, message, timeout = 16000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    if (await predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  assert.fail(message);
}
async function captureState(page) {
  return page.evaluate(() => {
    const probe = window.__pageRenewalCapture;
    const tracks = probe.stream?.getTracks() ?? [];
    return {calls:probe.calls, ended:probe.ended, liveKinds:tracks.filter(track => track.readyState === 'live')
      .map(track => track.kind).sort(), sameTracks:tracks.every((track, index) => track === probe.tracks[index]),
    surface:probe.stream?.getVideoTracks()[0]?.getSettings().displaySurface,
    handle:probe.stream?.getVideoTracks()[0]?.getCaptureHandle?.()?.handle ?? null};
  });
}

try {
  const origin = await listen(control.server);
  const sourceOrigin = await listen(source);
  stage = 'isolated Chrome profiles';
  owned = await launchOwnedBrowser({
    executablePath, version, label: 'kept-page-renewal', headless: false,
    autoplayPolicy: 'user-gesture-required',
    args: ['--auto-select-tab-capture-source-by-title=' + title,
      '--allow-loopback-in-peer-connection', '--disable-features=WebRtcHideLocalIpsWithMdns'],
  });
  const owner = owned.browser.contexts()[0];
  const viewer = await owned.browser.newContext({viewport:{width:390,height:790},hasTouch:true,isMobile:true});
  for (const context of [owner, viewer]) {
    await context.route('**/*', route => {
      const target = new URL(route.request().url());
      return target.origin === origin || target.origin === sourceOrigin ? route.continue() : route.abort();
    });
  }
  const programme = await owner.newPage();
  await programme.goto(sourceOrigin);
  const handle = randomUUID();
  await programme.evaluate(({origin, handle}) => navigator.mediaDevices.setCaptureHandleConfig({
    handle, permittedOrigins:[origin], exposeOrigin:true,
  }), {origin, handle});
  await programme.bringToFront();
  await programme.getByRole('button', {name:'Start generated programme'}).click();
  await programme.waitForFunction(() => window.started === true);

  host = await owner.newPage();
  guest = await viewer.newPage();
  for (const page of [host,guest]) page.setDefaultTimeout(10000);
  const hostEpochs = observeEpochs(host, 'host'), viewerEpochs = observeEpochs(guest, 'viewer');
  await host.addInitScript(() => {
    if (!navigator.mediaDevices?.getDisplayMedia) return;
    const probe = window.__pageRenewalCapture = {calls:0, ended:0, stream:null, tracks:[]};
    const capture = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getDisplayMedia = async options => {
      probe.calls++;
      const stream = await capture(options);
      probe.stream = stream;
      probe.tracks = stream.getTracks();
      for (const track of probe.tracks) track.addEventListener('ended', () => probe.ended++);
      return stream;
    };
  });

  stage = 'create an unlisted lasting page and join';
  await host.goto(origin);
  const settings = host.getByText('Hosting settings', {exact:true});
  if (await settings.isVisible()) {
    await settings.click();
    for (const id of ['entry-captions','entry-commentary','entry-transcript','entry-cloud']) {
      const option = host.locator('#' + id);
      if (await option.isVisible()) await option.uncheck();
    }
  }
  const controls = host.locator('#lasting-pages');
  if (!(await controls.isVisible())) await host.locator('button[data-view-target=entry]').first().click();
  await controls.locator('summary').click();
  await host.locator('#page-name').fill('The generated renewal page');
  await controls.locator('summary').click();
  await host.locator('#entry-public').uncheck();
  await host.bringToFront();
  await host.locator('#share-create').click();
  await host.waitForFunction(() => document.querySelector('#invite-output')?.value.includes('#go='));
  const invitation = await host.locator('#invite-output').inputValue();
  const id = new URL(invitation).hash.slice(4).split('.')[0];
  assert.ok(id);
  await guest.goto(invitation);
  await Promise.all([ready(host),ready(guest)]);
  assert.equal(hostEpochs[0]?.expiresAtMs,viewerEpochs[0]?.expiresAtMs,'host and guest started in the same transport epoch');
  const firstExpiry = hostEpochs[0].expiresAtMs;

  stage = 'confirm actual tab capture from Home';
  await host.waitForFunction(() => window.__pageRenewalCapture?.stream, null, {timeout:12000});
  const before = await captureState(host);
  assert.deepEqual(before,{calls:1,ended:0,liveKinds:['audio','video'],sameTracks:true,surface:'browser',handle});
  report.checks.realVideoAndAudio = true;

  stage = 'save posts and remove a published guest post';
  const earlier = 'A message to keep on the page before renewal.';
  const oldGuest = 'The guest was here before renewal.';
  const pruned = 'The guest wrote this before the owner removed it.';
  const draft = 'This draft should still be here after renewal.';
  await say(host, earlier);
  stage = 'read owner post';await row(guest,earlier).first().waitFor();
  await say(guest, oldGuest);
  stage = 'read guest post';await row(host,oldGuest).first().waitFor();
  await say(guest, pruned);
  stage = 'publish second guest post';await row(guest,pruned).first().waitFor();
  const prunable = row(host,pruned).first().locator('xpath=ancestor::li[1]');
  const manage = prunable.locator('.kept-actions');
  await manage.locator('summary').click();
  host.once('dialog', dialog => { void dialog.accept(); });
  await manage.getByRole('button',{name:'Remove',exact:true}).click();
  stage = 'confirm removal on guest';await row(guest,pruned).first().waitFor({state:'hidden'});
  await guest.locator('#chat-text').fill(draft);
  const head = async () => {
    const response = await fetch(origin + '/api/page', {method:'POST',
      headers:{'Content-Type':'application/json'}, body:JSON.stringify({action:'head',roomId:id})});
    assert.ok(response.ok);
    return response.json();
  };
  await waitUntil(async () => (await head()).revision >= 2, 'The owner did not publish the earlier post before expiry');
  assert.equal(await guest.locator('#chat-text').inputValue(),draft,'The guest draft is present before renewal');
  assert(Date.now() < firstExpiry, 'Setup crossed the first expiry before the draft was ready');

  stage = 'wait for automatic rollover in both browsers';
  await waitUntil(() => hostEpochs.some(epoch => epoch.expiresAtMs>firstExpiry) &&
    viewerEpochs.some(epoch => epoch.expiresAtMs>firstExpiry), 'Both browsers must receive a later welcome', durationMs + 14000);
  const hostNext = hostEpochs.find(epoch=>epoch.expiresAtMs>firstExpiry);
  const guestNext = viewerEpochs.find(epoch=>epoch.expiresAtMs>firstExpiry);
  assert.equal(hostNext.expiresAtMs, guestNext.expiresAtMs, 'Both browsers renewed into the same later transport epoch');
  await Promise.all([ready(host),ready(guest)]);
  // The page identity stays the same. The owner now supplies single-use
  // invitations while the existing guest renews with its own proof.
  const next = new URL(await host.locator('#invite-output').inputValue());
  assert.equal(next.origin,origin);
  assert.ok(next.hash.startsWith('#go='+id+'.'),'The next invitation must identify the same room');
  assert.equal((await head()).roomId,id,'The signed page keeps the same room identity');
  assert.deepEqual(await captureState(host),before,'The same live native audio and video tracks remain, with no second chooser');
  await host.waitForFunction(() => window.sameEndPilotTest?.storyState().sourceAudioState === 'live');
  report.checks.sameRoomAndCapture = true;

  stage = 'verify history, unchanged draft and two-way chat after rollover';
  assert(await row(guest,earlier).first().isVisible());
  assert(await row(host,oldGuest).first().isVisible());
  const after = await guest.locator('#chat-text').inputValue();
  report.composer = {draftCharactersBefore:draft.length,draftCharactersAfter:after.length};
  assert.equal(after,draft,'The guest’s unsent draft must survive hydration in the later epoch');
  assert(!await row(guest,pruned).first().isVisible(),'The guest’s removed post must remain absent after renewal');
  report.checks.removedPostDidNotReturn = true;
  await clickChatPost(guest);
  await row(host,draft).first().waitFor();
  const fresh = 'The host can still reply after the transport rollover.';
  await say(host,fresh);
  await row(guest,fresh).first().waitFor();
  report.checks.historyDraftAndChat = true;
  assert.equal(await bundleDigest(),report.bundleSha256,'The tested browser bundle changed mid-run');
  report.passed = report.errors.length===0;
} catch(error) {
  report.failure = {stage,reason:redact(error)};
  report.passed = false;
  for(const [role,page] of [['host',host],['viewer',guest]]) if(page&&!page.isClosed()) {
    report[role] = await page.evaluate(() => ({
      chat:document.querySelector('#chat-status')?.textContent,
      app:document.querySelector('#message')?.textContent.slice(0,100),
      clip:document.querySelector('#clip-status')?.textContent.slice(0,100),
      roomReady:!!document.querySelector('#invite-output')?.value,
    })).catch(()=>null);
    if(report[role]) for(const key of ['chat','app','clip']) report[role][key] = redact(report[role][key]??'');
  }
} finally {
  for(const page of [guest,host]) if(page&&!page.isClosed()) {
    const leave=page.locator('#leave');
    if(await leave.isVisible().catch(()=>false))await leave.click({timeout:3000}).catch(()=>{});
  }
  if(owned)report.normalBrowserCleanup=(await owned.close().catch(()=>null))?.passed===true;
  if(control.server.listening)await control.close();
  if(source.listening){source.closeAllConnections();await new Promise(resolve=>source.close(resolve));}
  report.passed &&= report.normalBrowserCleanup===true;
  await writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{mode:0o600});
  console.log(JSON.stringify(report));
  if(!report.passed)process.exitCode=1;
}
