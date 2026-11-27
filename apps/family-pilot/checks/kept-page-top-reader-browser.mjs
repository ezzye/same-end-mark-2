// A late desktop reader sees live and saved entries in a real private room.
// Only the disposable author uses built-in test-mode media publication.
import {clickChatPost} from './test-nickname.mjs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {launchResourceBrowser} from './owned-resource-browser.mjs';

const {PILOT_REPORT: output, PILOT_BROWSER: executablePath, PILOT_VERSION: version,
  TOP_READER_APP_SHA256: expectedHash, TOP_READER_EXPECT: expected = 'steady'} = process.env;
assert(output?.startsWith('/') && executablePath && version && /^[a-f0-9]{64}$/.test(expectedHash ?? ''));
assert(['steady', 'jump'].includes(expected));
await writeFile(output, '{"state":"running"}\n', {mode: 0o600, flag: 'wx'});

const viewport = {width: 1280, height: 1000};
const result = {passed: false, appSha256: expectedHash, expected, viewport, phases: {}, errors: []};
const words = {
  photo: 'Newest generated room photo from the green studio.',
  olderPhoto: 'Earlier generated photo from the blue studio.',
  video: 'Generated studio video and tone.',
  transcript: 'The speaker explains why the numbers in the test rise at the end.',
  arrival: 'A new synthetic room note reaches the reader.',
  secondArrival: 'Another synthetic note after reconnecting.',
};
const seed = index => `Generated studio note ${index}. The room is quiet while the group reads the older posts.`;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const safeError = error => String(error?.message ?? error).split('\n')[0]
  .replace(/(?:https?|wss?):\/\/[^\s)]+/g, '[URL]').replace(/[A-Za-z0-9_-]{22,}/g, '[id]').slice(0, 200);
const pages = [], headReads = [];
let control, browser, base, room, stage = 'setup';

function generatedMovie() {
  const audio = ['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000'];
  const video = ['-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=15'];
  const videoEncoding = ['-c:v','libx264','-profile:v','baseline','-pix_fmt','yuv420p','-g','30','-keyint_min','30',
    '-sc_threshold','0','-bf','0'];
  const bytes = execFileSync(process.env.PILOT_FFMPEG || '/opt/homebrew/bin/ffmpeg', [
    '-hide_banner', '-loglevel', 'error', ...video, ...audio, '-t', '4',
    ...videoEncoding, '-c:a', 'aac', '-b:a', '64k',
    '-movflags', 'empty_moov+default_base_moof+frag_keyframe', '-f', 'mp4', 'pipe:1',
  ], {timeout: 15000, maxBuffer: 1024 * 1024});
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
    init.subarray(codec + 5, codec + 8).toString('hex') + ', mp4a.40.2"', codecConfigId: 'top-reader-fixture'};
  const media = [{...common, kind: 'init', sequence: 0, mediaStartMs: 0, durationMs: 0, bytes: [...init]}];
  for (let index = 0; index < boxes.length; index++) {
    if (boxes[index].type !== 'moof') continue;
    assert.equal(boxes[index + 1]?.type, 'mdat');
    const fragment = Buffer.concat([boxes[index].bytes, boxes[++index].bytes]);
    const sequence = media.length;
    media.push({...common, kind: 'media', sequence, mediaStartMs: (sequence - 1) * 2000, durationMs: 2000, bytes: [...fragment]});
  }
  assert.equal(media.length, 3);
  return media;
}

function observeScroll() {
  const writes = [], events = [], player = {requests: 0, played: 0};
  let generation = 0;
  const probe = window.topReaderProbe = {active: false, writes, events, player};
  const descriptor = node => node instanceof Element
    ? {tag: node.tagName, id: node.id || null, card: node.closest('li')?.dataset.entryType ?? null,
      savedCard: !!node.closest('[data-saved-post]')} : null;
  const trace = (api, target, args) => {
    if (!probe.active || writes.length >= 160) return;
    const requested = ['scrollTo', 'scrollBy'].includes(api) ? args[0]?.top ?? args[1] ?? null : null;
    const stack = (new Error().stack || '').split('\n').slice(2, 8).map(line =>
      line.trim().replace(/https?:\/\/[^/\s]+\//g, '/'));
    const large = Math.abs(requested - (api === 'scrollTo' ? scrollY : 0)) >= 250;
    const ordered = large ? [...document.querySelectorAll('#room-timeline > li')].slice(0, 12).map(descriptor) : undefined;
    writes.push({api, target: descriptor(target), from: scrollY, requested, ordered, at: Math.round(performance.now()), stack});
  };
  for (const key of ['scrollTo', 'scrollBy']) {
    const original = window[key];
    window[key] = function (...args) {trace(key, null, args);return Reflect.apply(original, this, args);};
  }
  const originalScrollInto = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (...args) {
    trace('scrollIntoView', this, args);
    return Reflect.apply(originalScrollInto, this, args);
  };
  const originalFocus = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function (...args) {
    if (!args[0]?.preventScroll) trace('focus', this, args);
    return Reflect.apply(originalFocus, this, args);
  };
  const originalPlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...args) {
    player.requests++;
    return Reflect.apply(originalPlay, this, args);
  };
  document.addEventListener('play', () => {player.played++;}, true);
  window.addEventListener('scroll', () => {
    if (probe.active && events.length < 160) events.push({y: scrollY, at: Math.round(performance.now())});
  }, {passive: true});
  probe.start = ({selection}) => {
    const observing = ++generation;
    const node = selection ? document.querySelector(selection) : null;
    if (selection && !node) throw Error('Cannot observe the selected reading card');
    writes.length = events.length = 0;
    const initial = scrollY, anchor = node?.getBoundingClientRect().top, observed = {frames: 0, initial, maxYDelta: 0,
      maxAnchorDelta: 0, detachedFrames: 0, archiveInViewport: 0, minY: initial, maxY: initial};
    probe.active = true;
    const frame = () => {
      if (!probe.active || generation !== observing) return;
      const y = scrollY;
      observed.frames++;
      observed.minY = Math.min(observed.minY, y);
      observed.maxY = Math.max(observed.maxY, y);
      observed.maxYDelta = Math.max(observed.maxYDelta, Math.abs(y - initial));
      if (node && !node.isConnected) observed.detachedFrames++;
      if (node?.isConnected) observed.maxAnchorDelta = Math.max(observed.maxAnchorDelta, Math.abs(node.getBoundingClientRect().top - anchor));
      const hit = document.elementFromPoint(innerWidth / 3, innerHeight / 2);
      if (hit?.closest('.kept-story')) observed.archiveInViewport++;
      requestAnimationFrame(frame);
    };
    probe.finish = () => {
      probe.active = false;
      return {...observed, finalY: scrollY, scrollCalls: [...writes], scrollEvents: [...events], player: {...player}};
    };
    requestAnimationFrame(frame);
  };
}

const wait = (page, fn, value, timeout = 25000) => page.waitForFunction(fn, value, {timeout});
const ready = page => wait(page, () => /1 chat connection ready/.test(document.querySelector('#chat-status')?.textContent));
const row = (page, text) => page.locator('#room-timeline > li:visible').filter({has: page.getByText(text, {exact: true})});
const ownerHas = (page, text) => row(page, text).locator('.kept-actions').waitFor({state: 'visible'});
const post = async (page, text) => {
  await page.locator('#chat-text').fill(text);
  await clickChatPost(page);
  assert.equal(await page.locator('#chat-text').inputValue(), '');
};
const photo = (page, caption, color) => page.evaluate(async ({caption, color}) => {
  const canvas = document.createElement('canvas');
  canvas.width = 320;canvas.height = 180;
  const draw = canvas.getContext('2d');
  draw.fillStyle = color;draw.fillRect(0, 0, 320, 180);
  draw.fillStyle = '#d3b083';draw.fillRect(60, 46, 100, 90);
  const jpeg = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.8));
  return window.sameEndPilotTest.publishFixtureProgrammeStill({
    caption, width: 320, height: 180, capturedAtMs: Date.now(), bytes: [...new Uint8Array(await jpeg.arrayBuffer())],
  });
}, {caption, color});
async function open(href, observe = false) {
  const context = await browser.browser.newContext({viewport, serviceWorkers: 'block'});
  const origin = new URL(base).origin;
  await context.route('**/*', route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin) {
      result.errors.push('Blocked unexpected external browser request');
      return route.abort();
    }
    return route.continue();
  });
  if (observe) await context.addInitScript(observeScroll);
  const page = await context.newPage();
  pages.push(page);
  page.setDefaultTimeout(25000);
  if (observe) page.on('response', response => {
    const request = response.request();
    if (!response.ok() || request.method() !== 'POST' || new URL(response.url()).pathname !== '/api/page') return;
    const message = request.postDataJSON();
    if (message.action === 'head' && message.roomId === room) headReads.push(performance.now());
  });
  page.on('pageerror', error => result.errors.push(safeError(error)));
  const js = page.waitForResponse(response => response.url() === new URL('app.js', base).href);
  await page.goto(href);
  assert.equal(digest(await (await js).body()), expectedHash);
  await page.evaluate(() => document.fonts.ready);
  return page;
}
async function watchPhase(viewer, label, selection, action) {
  await viewer.evaluate(selection => window.topReaderProbe.start({selection}), selection);
  try {await action();}
  finally{result.phases[label] = await viewer.evaluate(() => window.topReaderProbe.finish());}
}
async function thereIsNoListing() {
  const response = await fetch(new URL('/api/directory?includeAway=1', base), {signal: AbortSignal.timeout(10000)});
  assert(response.ok);
  return !(await response.json()).rooms.some(entry => entry.roomId === room);
}
async function wheelTop(page) {
  await page.mouse.move(250, 500);
  await page.mouse.wheel(0, -14000);
  await wait(page, () => scrollY <= 2);
  await sleep(230);
  assert((await page.evaluate(() => scrollY)) <= 2);
}

try {
  const app = await readFile('dist/app.js');
  assert.equal(digest(app), expectedHash);
  const proof = JSON.parse(await readFile('dist/build-provenance.json', 'utf8'));
  result.sourceCommit = proof.sourceCommit;
  assert.equal(proof.assets['/app.js'], expectedHash);
  const {createControlServer} = await import(pathToFileURL(resolve('server.mjs')));
  control = createControlServer({testMode: true, maxPeers: 2, maxRooms: 1, iceServers: []});
  await new Promise((yes, no) => control.server.once('error', no).listen(0, '127.0.0.1', yes));
  base = `http://127.0.0.1:${control.server.address().port}/`;
  browser = await launchResourceBrowser({executablePath, version, label: 'kept-page-top-reader',
    autoplayPolicy: 'document-user-activation-required'});
  stage = 'create fixture room off the directory';
  const host = await open(base);
  if (!await host.locator('#start-chat').isVisible()) {
    await host.getByRole('button', {name: 'Start a room', exact: true}).click();
  }
  await host.locator('#entry-public').uncheck();
  await host.locator('#host-start-controls .se-setup > summary').click();
  for (const id of ['entry-cloud', 'entry-transcript', 'entry-commentary', 'entry-captions', 'entry-score', 'entry-export']) {
    const option = host.locator('#' + id);
    if (await option.isVisible() && await option.isChecked()) await option.uncheck();
  }
  await host.locator('#start-chat').click();
  await wait(host, () => document.querySelector('#invite-output')?.value.includes('#go='));
  const invite = await host.locator('#invite-output').inputValue();
  room = new URL(invite).hash.slice(4).split('.')[0];
  assert(room && await thereIsNoListing());

  stage = 'seed signed archive for a late visitor';
  for (let index = 0; index < 20; index++) {
    await post(host, seed(index));
    await sleep(125);
  }
  await ownerHas(host, seed(19));
  await photo(host, words.olderPhoto, '#245881');
  await ownerHas(host, words.olderPhoto);
  const video = await host.evaluate(({media, caption}) => window.sameEndPilotTest.publishFixtureClip(
    media.map(part => ({...part, bytes: Uint8Array.from(part.bytes)})), 4000, caption),
  {media: generatedMovie(), caption: words.video});
  await wait(host, clipId => !!window.sameEndPilotTest.fixtureAudioReady(clipId), video.clipId);
  const witness = await open(invite);
  await Promise.all([ready(host), ready(witness)]);
  await host.evaluate(text => window.sameEndPilotTest.publishFixtureTranscript(text, 15000, 18000), words.transcript);
  await ownerHas(host, words.transcript);
  await witness.locator('#leave').click();
  await wait(witness, () => ['board', 'entry'].includes(document.body.dataset.view));
  await wait(host, () => !/chat connection ready/.test(document.querySelector('#chat-status')?.textContent));

  stage = 'late reader opens the ordinary room invitation';
  const viewer = await open(invite, true);
  let webSockets = 0;
  viewer.on('websocket', () => {webSockets++;});
  await Promise.all([ready(host), ready(viewer)]);
  await row(viewer, seed(0)).waitFor();
  await row(viewer, words.transcript).waitFor();
  result.archive = await viewer.evaluate(() => [...document.querySelectorAll('#room-timeline .kept-story:not([hidden])')]
    .reduce((tally, row) => {
      const kind = row.dataset.savedPost?.split(':', 1)[0] ?? 'other';
      tally[kind] = (tally[kind] ?? 0) + 1;
      return tally;
    }, {}));
  result.archivedRows = Object.values(result.archive).reduce((sum, n) => sum + n, 0);
  result.totalRows = await viewer.locator('#room-timeline > li:visible').count();
  assert(result.archivedRows >= 3 && result.totalRows >= 20 && result.archive.transcript && result.archive.audio,
    'The feed needs a long signed history with several displayed archived formats');
  await photo(host, words.photo, '#487848');
  const newest = row(viewer, words.photo);
  await newest.waitFor();
  const normal = newest.and(viewer.locator('#room-timeline > li[data-entry-type="programme-still"]'));
  await normal.waitFor();
  await wait(viewer, caption => [...document.querySelectorAll('#room-timeline > li[data-entry-type="programme-still"]')]
    .some(row => row.textContent.includes(caption) && [...row.querySelectorAll('img')].some(img => img.complete && img.naturalWidth > 0)), words.photo);
  const image = await normal.locator('img').first().evaluate(img => ({width: img.naturalWidth, height: img.naturalHeight,
    blob: img.currentSrc.startsWith('blob:')}));
  assert(image.width && image.blob, 'Newest real photo must decode from verified peer bytes');
  result.newestPhoto = image;

  stage = 'ordinary wheel return to page top while the newest live photo is present';
  await wheelTop(viewer);
  result.topStart = await normal.evaluate(node => ({y: scrollY, top: node.getBoundingClientRect().top,
    height: node.getBoundingClientRect().height, viewport: innerHeight, first: node === node.parentElement.firstElementChild}));
  assert(result.topStart.first && result.topStart.top < result.topStart.viewport && result.topStart.y <= 2,
    'The latest normal photo and the document top must be visible together');
  await watchPhase(viewer, 'topArrival', null, async () => {
    await post(host, words.arrival);
    await row(viewer, words.arrival).waitFor();
    await sleep(1350);
  });

  stage = 'reader parks on an older saved passage';
  const passage = row(viewer, words.transcript).and(viewer.locator('li[data-saved-post]'));
  const selector = await passage.evaluate(node => 'li[data-saved-post="' + CSS.escape(node.dataset.savedPost) + '"]');
  await passage.evaluate(node => node.scrollIntoView({block: 'center'}));
  await viewer.mouse.move(250, 500);
  await viewer.mouse.wheel(0, 12);
  await sleep(300);
  assert((await viewer.evaluate(() => scrollY)) > 180, 'The second phase should read down in the archive');
  await watchPhase(viewer, 'readingArrival', selector, async () => {
    await post(host, words.secondArrival);
    await row(viewer, words.secondArrival).waitFor();
    await sleep(1500);
  });

  stage = 'wheel back to the top and observe two normal coordinator polls';
  await wheelTop(viewer);
  await watchPhase(viewer, 'topPolls', null, async () => {
    const firstRead = headReads.length;
    await sleep(42500);
    const observed = headReads.slice(firstRead);
    const spacings = observed.flatMap((at, i) => observed.slice(i + 1).map(later => Math.round(later - at)));
    result.betweenPollsMs = spacings.find(gap => gap >= 18500 && gap <= 22000);
    assert(result.betweenPollsMs, 'Expected two successive healthy 20-second polls during the quiet phase');
  });
  result.headReads = headReads.length;

  stage = 'explicit room reconnect followed by another ordinary wheel return';
  const controls = viewer.locator('#room-controls');
  if (!await controls.evaluate(element => element.open)) await controls.locator(':scope > summary').click();
  const socketsBefore = webSockets;
  await viewer.locator('#rejoin').click();
  const begin = performance.now();
  while (webSockets <= socketsBefore && performance.now() - begin < 14000) await sleep(80);
  assert(webSockets > socketsBefore, 'Reconnect must open a new signalling socket');
  await Promise.all([ready(host), ready(viewer)]);
  await row(viewer, words.secondArrival).waitFor();
  await wheelTop(viewer);
  await watchPhase(viewer, 'topAfterReconnect', null, async () => {
    await photo(host, 'Reconnected fixture photo from the purple studio.', '#68298f');
    await row(viewer, 'Reconnected fixture photo from the purple studio.').waitFor();
    await sleep(1350);
  });
  result.reconnected = true;
  result.player = await viewer.evaluate(() => window.topReaderProbe.player);
  assert.deepEqual(result.player, {requests: 0, played: 0}, 'No viewer playback request or active player');
  const top = ['topArrival','topPolls','topAfterReconnect'];
  result.steady = top.every(key => result.phases[key].maxYDelta <= 2) &&
    result.phases.readingArrival.maxAnchorDelta <= 2 && !result.phases.readingArrival.detachedFrames;
  result.jumpReproduced = top.some(key => result.phases[key].maxYDelta >= 200);
  assert(expected === 'steady' ? result.steady : result.jumpReproduced, 'Reader behaviour did not match the expected revision');
  result.passed = true;
} catch (error) {
  result.errors.push(stage + ': ' + safeError(error));
} finally {
  for (const page of [...pages].reverse()) {
    try {if (await page.locator('#leave').isVisible()) await page.locator('#leave').click({timeout: 3500});}
    catch (error) {result.errors.push('Leave: ' + safeError(error));}
  }
  if (room) {
    try {result.notListed = await thereIsNoListing();}
    catch (error) {result.errors.push('Directory: ' + safeError(error));}
  }
  if (browser) {
    try {
      const audit = await browser.close();
      result.ownedCleanup = audit.passed;
      result.resourceSamples = audit.resources?.samples.length;
      if (!audit.passed) result.errors.push('Resource guard: ' + safeError(audit.resources?.stop?.reason ?? 'cleanup failed'));
    } catch (error) {result.errors.push('Cleanup: ' + safeError(error));}
  }
  if (control) await control.close();
  result.passed &&= result.ownedCleanup && result.notListed && !result.errors.length;
  await writeFile(output, JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify({passed: result.passed, phases: Object.fromEntries(Object.entries(result.phases).map(([key, value]) =>
    [key, {frames: value.frames, maxYDelta: value.maxYDelta, maxAnchorDelta: value.maxAnchorDelta, finalY: value.finalY}])), errors: result.errors}));
  process.exitCode = result.passed ? 0 : 1;
}
