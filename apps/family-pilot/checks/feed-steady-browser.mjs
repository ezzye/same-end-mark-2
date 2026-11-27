// Open a private lasting page in an owned Mac Chrome and exercise its signed
// feed with generated posts and small media. Browser contexts simulate devices.
import {clickChatPost} from './test-nickname.mjs';
import assert from 'node:assert/strict';
import feedPages from '../feed-pages.json' with {type:'json'};
import {execFileSync} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {createControlServer} from '../server.mjs';
import {launchResourceBrowser} from './owned-resource-browser.mjs';

const {PILOT_BROWSER: executablePath, PILOT_VERSION, PILOT_FFMPEG = 'ffmpeg'} = process.env;
assert(executablePath?.startsWith('/'), 'Set PILOT_BROWSER to an absolute Mac Chrome path');
const version = PILOT_VERSION || execFileSync('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleShortVersionString',
  join(executablePath.split('/Contents/MacOS/')[0], 'Contents/Info.plist')], {encoding: 'utf8'}).trim();
const run = randomUUID().slice(0, 8);
const reportPath = process.env.PILOT_REPORT ?? join(tmpdir(), `same-end-steady-${run}.json`);
assert(reportPath.startsWith('/'), 'PILOT_REPORT must be an absolute path');
process.env.PILOT_REPORT = reportPath;
function setting(name, fallback, min, max) {
  const value = Number(process.env[name] ?? fallback);
  assert(Number.isSafeInteger(value) && value >= min && value <= max, `Invalid ${name}`);
  return value;
}
const seconds = setting('FEED_SECONDS', 100, 4, 600);
const stepMs = setting('FEED_STEP_MS', 7000, 1000, 20000);
const timeout = setting('FEED_WAIT_MS', 65000, 5000, 120000);
const settleMs = setting('FEED_SETTLE_MS', 1500, 0, 10000);
const chatStride = Math.ceil(seconds * 1000 / stepMs / 30);

// kbps and latencyMs shape browser-originated data-channel sends in the probe.
export const DEVICES = {
  sharer: {viewport: {width: 1280, height: 800}},
  'iphone-size': {viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, deviceScaleFactor: 3, cpu: 2, kbps: 4000, latencyMs: 40},
  'android-mid': {viewport: {width: 412, height: 915}, isMobile: true, hasTouch: true, deviceScaleFactor: 2.6, cpu: 4, kbps: 1500, latencyMs: 80},
  'android-slow-3g': {viewport: {width: 360, height: 740}, isMobile: true, hasTouch: true, cpu: 6, kbps: 400, latencyMs: 300},
  'android-edge': {viewport: {width: 360, height: 740}, isMobile: true, hasTouch: true, cpu: 6, kbps: 150, latencyMs: 500},
  macbook: {viewport: {width: 1440, height: 900}, deviceScaleFactor: 2, kbps: 20000, latencyMs: 10},
  'windows-laptop': {viewport: {width: 1366, height: 768}, cpu: 3, kbps: 8000, latencyMs: 30},
};
const chosen = [...new Set(['sharer', ...(process.env.FEED_DEVICES?.split(',') ?? Object.keys(DEVICES))])];
assert(chosen.length > 1 && chosen.every(name => Object.hasOwn(DEVICES, name)), 'Choose at least one named reader');
const readers = chosen.slice(1);
const probe = await readFile(new URL('./feed-steady-probe.js', import.meta.url), 'utf8');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const report = {scope: 'Mac Chrome, simulated shapes, one local peer network, signed generated media and words',
  seconds, stepMs, timeout, settleMs, browserVersion: version, devices: {}, cut: {}, errors: []};
const pages = new Map();
const connections = new Map();
let base, owner, control, failure, stage = 'setup';
const safe = error => String(error?.message ?? error).split(/[\r\n]/, 1)[0]
  .replace(/(?:https?|wss?):\/\/[^\s)]+/g, '[URL]').replace(/[A-Za-z0-9_-]{22,}/g, '[id]').slice(0, 240);
const marker = (kind, index, words) => `Steady ${run} ${kind} ${index}, ${words}.`;
const renderedRows = '#room-timeline > li:not([data-kept-replaced])';
// The feed is always in pages (ADR-110).
const grid = true;
const row = (page, words) => page.locator(renderedRows + ':visible').filter({hasText: words}).first();
// The page list appears above and below the page; the first is enough. Its arrows are disabled at either end.
const earlier = page => page.locator('.grid-pager').first().getByRole('button',{name:'Previous page',exact:true});
const later = page => page.locator('.grid-pager').first().getByRole('button',{name:'Next page',exact:true});
const can = async button => await button.isVisible() && await button.isEnabled();
async function showPost(page,target){
  if(!grid){await target.waitFor();return;}
  if(await target.isVisible())return;
  // Wait for the initial signed snapshot to choose its opening page. Chat
  // transport can be ready before the guest has a visible page or pager.
  await page.locator(renderedRows+':not(.grid-hold):visible').first().waitFor();
  const deadline=Date.now()+timeout;
  while(Date.now()<deadline){
    for(let i=0;i<25&&await can(earlier(page));i++)await earlier(page).click();
    for(let i=0;i<25;i++){
      if(await target.waitFor({timeout:3500}).then(()=>true,()=>false))return;
      if(!await can(later(page)))break;
      await later(page).click();
    }
    if(!await can(earlier(page))&&!await can(later(page))&&
      await target.waitFor({timeout:3500}).then(()=>true,()=>false))return;
  }
  throw Error('The post never became visible on its page');
}
async function diagnosePage(page){
  return page.evaluate(()=>({
    page:document.querySelector('#room-timeline')?.dataset.gridPage,
    navigation:[...document.querySelectorAll('.grid-pager button')].map(button=>[button.textContent,button.checkVisibility()]),
    rows:[...document.querySelectorAll('#room-timeline > li')].map(row=>({
      kind:row.dataset.entryType||row.dataset.savedPost?.split(':')[0]||row.dataset.gridKind,
      page:row.dataset.gridPage,hidden:row.hidden,replaced:row.hasAttribute('data-kept-replaced'),
      away:row.hasAttribute('data-grid-away'),visible:row.checkVisibility(),
      words:row.textContent?.match(/Steady [a-f0-9]+ (?:chat|photo|clip|editor|transcript) [^,]+/)?.[0],
    })),
  }));
}

async function open(name, url) {
  const {cpu, kbps, latencyMs, ...shape} = DEVICES[name];
  const context = await owner.browser.newContext({...shape, serviceWorkers: 'block'});
  const origin = new URL(base).origin;
  await context.route(/^https?:/, route => {
    const target = new URL(route.request().url());
    if (target.origin === origin && target.pathname !== '/api/commentary') return route.continue();
    report.errors.push(`${name}: unexpected HTTP destination`);
    return route.abort();
  });
  await context.routeWebSocket('**/*', socket => {
    const target = new URL(socket.url());
    if (target.protocol === 'ws:' && target.host === new URL(base).host && target.pathname === '/signal') return socket.connectToServer();
    report.errors.push(`${name}: unexpected WebSocket destination`);
    return socket.close();
  });
  await context.addInitScript({content: `window.__feedLink=${JSON.stringify({kbps, latencyMs})};\n${probe}`});
  await context.addInitScript(({bandwidth,cpu})=>{
    Object.defineProperty(navigator,'connection',{value:{downlink:bandwidth/1000,effectiveType:bandwidth<1500?'3g':'4g'}});
    Object.defineProperty(navigator,'hardwareConcurrency',{value:cpu>=6?2:8});
    Object.defineProperty(navigator,'deviceMemory',{value:cpu>=6?2:8});
  },{bandwidth:kbps??20000,cpu:cpu??1});
  const page = await context.newPage();
  pages.set(name, page);
  page.setDefaultTimeout(timeout);
  page.on('pageerror', error => report.errors.push(`${name}: ${safe(error)}`));
  const stats = {sockets: 0, heads: 0, viewerAuthorisations: 0};
  connections.set(name, stats);
  page.on('websocket', () => {stats.sockets++;});
  page.on('response', response => {
    const request = response.request();
    if (!response.ok() || request.method() !== 'POST' || new URL(response.url()).pathname !== '/api/page') return;
    const action = request.postDataJSON()?.action;
    if (action === 'head') stats.heads++;
    if (action === 'viewer') stats.viewerAuthorisations++;
  });
  if (cpu > 1) {
    const session = await context.newCDPSession(page);
    await session.send('Emulation.setCPUThrottlingRate', {rate: cpu});
  }
  const [app] = await Promise.all([
    page.waitForResponse(response => response.url() === new URL('app.js', base).href),
    page.goto(url),
  ]);
  assert.equal(hash(await app.body()), report.appSha256, `${name}: wrong application build`);
  return page;
}
const ready = page => page.waitForFunction(() => {
  const pilot = window.sameEndPilotTest;
  return pilot?.storyState().roomConnected &&
    /^\d+ chat connections? ready\./.test(document.querySelector('#chat-status')?.textContent ?? '') &&
    !document.querySelector('#chat-send').disabled;
});
async function post(page, words) {
  await page.locator('#chat-text').fill(words);
  await clickChatPost(page);
  assert.equal(await page.locator('#chat-text').inputValue(), '', 'The fixture post did not submit');
}
function generatedMovie() {
  const bytes = execFileSync(PILOT_FFMPEG, ['-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'testsrc2=size=192x108:rate=12', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
    '-t', '4', '-c:v', 'libx264', '-profile:v', 'baseline', '-pix_fmt', 'yuv420p', '-g', '24', '-keyint_min', '24',
    '-sc_threshold', '0', '-bf', '0', '-c:a', 'aac', '-b:a', '48k',
    '-movflags', 'empty_moov+default_base_moof+frag_keyframe', '-f', 'mp4', 'pipe:1'],
  {timeout: 15000, maxBuffer: 1024 * 1024});
  const boxes = [];
  for (let offset = 0; offset < bytes.length;) {
    const size = bytes.readUInt32BE(offset);
    assert(size >= 8 && offset + size <= bytes.length);
    boxes.push({type: bytes.toString('ascii', offset + 4, offset + 8), bytes: bytes.subarray(offset, offset + size)});
    offset += size;
  }
  const init = Buffer.concat(boxes.filter(box => ['ftyp', 'moov'].includes(box.type)).map(box => box.bytes));
  const codec = init.indexOf('avcC');
  assert(codec > 0 && init[codec + 4] === 1);
  const common = {track: 'muxed', mime: 'video/mp4; codecs="avc1.' +
    init.subarray(codec + 5, codec + 8).toString('hex') + ', mp4a.40.2"', codecConfigId: 'steady-fixture'};
  const parts = [{...common, kind: 'init', sequence: 0, mediaStartMs: 0, durationMs: 0, bytes: [...init]}];
  for (let index = 0; index < boxes.length; index++) {
    if (boxes[index].type !== 'moof') continue;
    assert.equal(boxes[index + 1]?.type, 'mdat');
    const chunk = Buffer.concat([boxes[index].bytes, boxes[++index].bytes]);
    const sequence = parts.length;
    parts.push({...common, kind: 'media', sequence, mediaStartMs: (sequence - 1) * 2000, durationMs: 2000, bytes: [...chunk]});
  }
  assert.equal(parts.length, 3);
  return parts;
}
const publishTranscript = (page, text, at) => page.evaluate(async ({text, at}) =>
  !!(await window.sameEndPilotTest.publishFixtureTranscript(text, at, at + 3000))?.signature, {text, at});
const publishPhoto = (page, caption, color) => page.evaluate(async ({caption, color}) => {
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = 108;
  const draw = canvas.getContext('2d');
  draw.fillStyle = color;
  draw.fillRect(0, 0, canvas.width, canvas.height);
  draw.fillStyle = '#d3b083';
  draw.fillRect(35, 28, 60, 54);
  const jpeg = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .8));
  return !!(await window.sameEndPilotTest.publishFixtureProgrammeStill({
    caption, width: canvas.width, height: canvas.height, capturedAtMs: Date.now(),
    bytes: [...new Uint8Array(await jpeg.arrayBuffer())],
  }))?.signature;
}, {caption, color});
const reportDevice = async (name, page) => {
  report.devices[name] = {shape: DEVICES[name], connections: connections.get(name),
    ...(await page.evaluate(() => window.__feedSteady()))};
};
const decodedPicture = (page, words) => page.waitForFunction(words => [...document.querySelectorAll('#room-timeline > li')]
  .some(row => !row.hidden && !row.hasAttribute('data-kept-replaced') && row.textContent.includes(words) &&
    [...row.querySelectorAll('img')].some(img => !img.hidden && img.complete && img.naturalWidth > 0 &&
      img.currentSrc.startsWith('blob:') && img.getClientRects().length)), words);

try {
  const proof = JSON.parse(await readFile(new URL('../dist/build-provenance.json', import.meta.url), 'utf8'));
  report.sourceCommit = proof.sourceCommit;
  report.appSha256 = hash(await readFile(new URL('../dist/app.js', import.meta.url)));
  assert.equal(report.appSha256, proof.assets['/app.js']);
  control = createControlServer({testMode: true, maxPeers: chosen.length, maxRooms: 1, iceServers: []});
  await new Promise((yes, no) => control.server.once('error', no).listen(0, '127.0.0.1', yes));
  base = `http://127.0.0.1:${control.server.address().port}/`;
  owner = await launchResourceBrowser({executablePath, version, label: 'feed-steady', headless: process.env.FEED_HEADLESS !== '0',
    autoplayPolicy: 'document-user-activation-required',
    args: ['--allow-loopback-in-peer-connection', '--disable-features=WebRtcHideLocalIpsWithMdns']});

  stage = 'create the unlisted lasting page';
  const host = await open('sharer', base);
  if (!await host.locator('#start-chat').isVisible()) await host.getByRole('button', {name: 'Start a room', exact: true}).click();
  await host.locator('#entry-public').uncheck();
  await host.locator('#host-start-controls .se-setup > summary').click();
  for (const id of ['entry-cloud', 'entry-transcript', 'entry-commentary', 'entry-captions', 'entry-score', 'entry-export']) {
    const option = host.locator('#' + id);
    if (await option.isVisible()) await option.uncheck();
  }
  await host.locator('#start-chat').click();
  await host.waitForFunction(() => document.querySelector('#invite-output')?.value.includes('#go='));
  const invite = await host.locator('#invite-output').inputValue();
  assert.match(new URL(invite).hash, /^#go=[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/);
  const seed = marker('chat', 0, 'the first conversation stays in the room');
  const transcript = marker('transcript', 0, 'the audience waits for the opening whistle');
  const picture = marker('photo', 0, 'the green studio is ready for the broadcast');
  const clip = marker('clip', 0, 'the generated studio film has moving pictures and a tone');
  const editor = marker('editor', 0, 'the studio opens its programme with the crowd waiting for play') +
    ' The referee checks the ball before the teams begin.';
  await post(host, seed);
  await row(host, seed).locator('.kept-actions').waitFor();

  stage = 'write and verify the signed media and Editor fixtures';
  const witness = await open(readers[0], invite);
  await Promise.all([ready(host), ready(witness)]);
  assert(await publishTranscript(host, transcript, 0), 'The signed transcript is missing');
  await showPost(host,row(host, transcript).locator('.kept-actions'));
  const other = marker('transcript', 1, 'blue shirts are taking their positions in the field');
  assert(await publishTranscript(host, other, 7500), 'The signed Editor evidence is missing');
  // The Editor cites one source, leaving a separate earlier transcript for late readers.
  const editorialPosted = await host.evaluate(async ({editor, text, run}) => {
    const pilot = window.sameEndPilotTest;
    const second = await pilot.publishFixtureTranscript(text, 15000, 18000);
    if (!second?.signature) return false;
    await pilot.publishFixtureCommentary({
      kind: 'scene', headline: `Steady ${run} studio opening`, text: editor, significance: 2, model: 'deepseek-flash',
      evidence: [{id: second.id, revision: second.revision, quote: second.text}],
    });
    return true;
  }, {editor, text: marker('transcript', 2, 'the referee checks the ball just before the opening'), run});
  assert(editorialPosted, 'The Editor fixture has no signed source');
  await showPost(host,row(host, editor).locator('.kept-actions'));
  assert(await publishPhoto(host, picture, '#365844'), 'The signed room photo is missing');
  await showPost(host,row(host, picture).locator('.kept-actions'));
  const clipId = await host.evaluate(async ({parts, clip}) => (await window.sameEndPilotTest.publishFixtureClip(
    parts.map(part => ({...part, bytes: Uint8Array.from(part.bytes)})), 4000, clip))?.clipId,
  {parts: generatedMovie(), clip});
  assert(clipId, 'The signed playable clip is missing');
  await host.waitForFunction(id => [...document.querySelectorAll('#room-timeline > li')]
    .some(row => (row.dataset.clipId === id || row.dataset.savedPost === 'clip:' + id) && row.querySelector('.kept-actions')), clipId);

  stage = 'join late readers and confirm actual delivery';
  for (const name of readers.slice(1)) await open(name, invite);
  await Promise.all(readers.map(async name => {
    const page = pages.get(name);
    await ready(page);
    for (const [kind, words] of [['chat',seed],['transcript',transcript],['Editor',editor],['photo',picture]]) {
      await showPost(page,row(page, words)).catch(async error=>{
        (report.failedPages??={})[name]=await diagnosePage(page).catch(()=>null);
        throw Error(name+': '+kind+' content did not arrive: '+safe(error));
      });
    }
    await page.waitForFunction(id => [...document.querySelectorAll('#room-timeline > li')]
      .some(row => !row.hidden && !row.hasAttribute('data-kept-replaced') &&
        (row.dataset.clipId === id || row.dataset.savedPost === 'clip:' + id) && row.getClientRects().length), clipId);
    const photoLoad=row(page,picture).getByRole('button',{name:/^Load (picture|photo)$/});
    if(grid&&await photoLoad.isVisible())await photoLoad.click();
    await decodedPicture(page, picture);
  }));

  stage = 'publish new posts during coordinator interruption and recovery';
  await Promise.all([...pages.values()].map(page=>page.evaluate(()=>window.__startSteadyWatch())));
  const start = performance.now();
  const end = start + seconds * 1000;
  const cutAt = start + seconds * 500;
  const targets = readers.filter((_, index) => index % 2 === 0);
  let index = 0;
  while (performance.now() < end) {
    if (performance.now() >= cutAt && !Object.keys(report.cut).length) {
      for (const name of targets) {
        const stats = connections.get(name);
        const before = {sockets: stats.sockets, viewerAuthorisations: stats.viewerAuthorisations};
        const closed = await pages.get(name).evaluate(() => window.__feedDropConnection());
        assert(closed > 0, `${name}: fixture did not cut a coordinator socket`);
        report.cut[name] = {closed, before};
      }
    }
    index++;
    if (index <= 13 && await host.evaluate(()=>/^[1-9]\d* chat connections? ready/.test(document.querySelector('#chat-status')?.textContent||''))) {
      const words = marker('transcript', index + 2, 'the two sides move the ball through midfield');
      assert(await publishTranscript(host, words, 15000 + index * 7000), `Transcript ${index} was not published`);
    }
    // Keep the oldest anchors inside the signed page's normal display window.
    if ((index - 1) % chatStride === 0) await post(host, marker('chat', index, 'the group comments on this passage of play'));
    const remaining = Math.min(stepMs, end - performance.now(), Object.keys(report.cut).length ? Infinity : cutAt - performance.now());
    if (remaining > 0) await sleep(remaining);
  }
  assert(Object.keys(report.cut).length === targets.length, 'The coordinator interruption never ran');
  for (const name of targets) {
    const stats = connections.get(name), cut = report.cut[name];
    await ready(pages.get(name));
    assert(stats.sockets > cut.before.sockets && stats.viewerAuthorisations > cut.before.viewerAuthorisations,
      `${name}: no fresh lasting-page connection was observed`);
    cut.rejoined = true;
  }

  stage = 'verify the latest signed post arrives and the original posts remain';
  const final = marker('chat', 'final', 'the closing update reaches every returning browser');
  await post(host, final);
  if(!grid)await row(host, final).locator('.kept-actions').waitFor();
  await Promise.all(chosen.map(async name => {
    const page = pages.get(name);
    if(!grid)for (const words of [seed, editor, picture, final]) await row(page, words).waitFor();
    assert(connections.get(name).heads > 0, `${name}: no confirmed page checks were observed`);
  }));
  await sleep(settleMs);
  for (const [name, page] of pages) await reportDevice(name, page);
  for (const [name, watched] of Object.entries(report.devices)) {
    assert(watched.frames > 10 && watched.sentences >= 5, `${name}: the probe did not observe enough feed data`);
    assert.equal(watched.flashes.length, 0, `${name}: visible feed content disappeared and returned`);
    // On steady pages a post keeps its position. The allowance covers words still being added to a post above.
    if (grid) assert(watched.grid && watched.moves <= 40, `${name}: posts moved ${watched.moves} times on steady pages`);
  }

  stage = 'remove a signed post while readers are online';
  const last=grid?marker('chat','rollover','a reader can turn to the final signed update'):final;
  if(grid){
    // One more chat than the largest page in feed-pages.json holds, so every reader's page rolls over.
    const fill=Math.max(...Object.values(feedPages.templates).map(t=>t.posts))+1;
    for(let i=0;i<fill;i++){
      await post(host,marker('chat','page'+i,'the room fills its final page'));
      await sleep(220);
    }
    await post(host,last);
    await showPost(host,row(host,last).locator('.kept-actions'));
  }
  if(grid)await Promise.all(chosen.map(async name=>{
    const page=pages.get(name),before=report.devices[name].gridPage;
    const open=async(words,kind)=>showPost(page,row(page,words)).catch(async error=>{
      (report.failedPages??={})[name]=await diagnosePage(page).catch(()=>null);
      throw Error(name+': '+kind+' '+safe(error));
    });
    await open(last,'the final chat');
    assert.notEqual(await page.locator('#room-timeline').getAttribute('data-grid-page'),before,
      name+': final post should open after deliberately turning the page');
    await open(picture,'the earlier photo');
  }));
  const photoRow = row(host, picture);
  await photoRow.getByText('Manage post', {exact: true}).click();
  host.once('dialog', dialog => {void dialog.accept();});
  await photoRow.getByRole('button', {name: 'Remove post', exact: true}).click();
  await Promise.all(chosen.map(name => row(pages.get(name), picture).waitFor({state: 'hidden'})));
  report.removedOnAllPages = true;
  assert.deepEqual(report.errors, []);
} catch (error) {
  failure = `${stage}: ${safe(error)}`;
} finally {
  for (const [name, page] of pages) {
    if (page.isClosed() || report.devices[name]) continue;
    try {
      await reportDevice(name, page);
    } catch (error) {
      report.errors.push(`${name} probe: ${safe(error)}`);
    }
  }
  if (owner) {
    try {
      const cleanup = await owner.close();
      assert(cleanup.passed, 'Owned browser cleanup or resource evidence did not pass');
    } catch (error) {
      report.errors.push(safe(error));
      failure ??= 'Owned browser cleanup or resource evidence did not pass';
    }
  }
  await control?.close();
}
report.passed = !failure && !report.errors.length;
report.failure = failure ?? report.errors[0] ?? null;
await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n', {flag: 'wx', mode: 0o600});
for (const [name, device] of Object.entries(report.devices)) {
  console.log(`${name}: ${device.posts} posts, ${device.sentences} passages watched, ${device.flashes.length} flashes, ${device.moves} moves, ${device.swaps} swaps, layout shift ${device.layoutShift} (${device.feedShift} from posts), ${device.heldRowsSeen} held rows`);
}
console.log(report.passed ? 'PASS: signed posts survived coordinator cuts and online removal propagated' : `FAIL: ${report.failure}`);
process.exitCode = report.passed ? 0 : 1;
