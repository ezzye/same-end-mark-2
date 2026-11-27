// Ordinary room UI over real WebRTC. The guest's probe observes DOM and frames without changing app logic.
import {clickChatPost} from './test-nickname.mjs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {launchResourceBrowser} from './owned-resource-browser.mjs';

const {
  PILOT_REPORT: output,
  PILOT_BROWSER: executablePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  STEADY_READER_COMMIT: commit,
  STEADY_READER_APP_SHA256: expectedHash,
  STEADY_READER_LIVE: live,
  STEADY_READER_EXPECT: expected = 'steady',
} = process.env;
assert(output?.startsWith('/') && (commit || expectedHash));
assert(!commit || /^[a-f0-9]{40}$/.test(commit));
assert(!expectedHash || /^[a-f0-9]{64}$/.test(expectedHash));
assert(['steady', 'flash'].includes(expected));
assert(!live || (live === '1' && commit && expectedHash));
await writeFile(output, '{"state":"running"}\n', {mode: 0o600, flag: 'wx'});

const seed = Array.from({length: 16}, (_, index) => index + 1);
const removed = 14;
const prefix = 'Steady reader check';
const words = index => `${prefix} ${String(index).padStart(2, '0')}. The forecast cleared after lunch. We met by the footbridge and walked back through the meadow.`;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const sanitise = error => String(error?.message ?? error).split('\n')[0]
  .replace(/(?:https?|wss?):\/\/[^\s)]+/g, '[URL]').replace(/[A-Za-z0-9_-]{22,}/g, '[id]').slice(0, 180);
const result = {passed: false, expected, commit: commit ?? null, mode: live ? 'production' : 'loopback',
  scope: 'Two isolated Chrome contexts on one Mac, ordinary private lasting-page UI, generated text, native peer transfer and unmodified app bundles.',
  viewport: {width: 390, height: 844}, anchorToleranceCssPx: 2, phases: {}, errors: []};
let owner, local, room, base, control, signal, appPath, stage = 'setup';
const pages = [], requests = [], seedTextSeenInControl = [];
let pageOpens = 0;

function readRows(prefix) {
  return [...document.querySelectorAll('#room-timeline > li')].flatMap(row => {
    const text = row.querySelector('[data-post-text]')?.textContent || '';
    if (!text.startsWith(prefix + ' ') || !row.checkVisibility()) return [];
    return [Number(text.slice(prefix.length + 1, prefix.length + 3))];
  });
}

function monitorReader({prefix, anchorIndex, tolerance}) {
  const list = document.querySelector('#room-timeline');
  const rowKey = row => {
    const text = row.querySelector('[data-post-text]')?.textContent || '';
    return text.startsWith(prefix + ' ') ? Number(text.slice(prefix.length + 1, prefix.length + 3)) : NaN;
  };
  const current = () => [...list.children].filter(row => Number.isFinite(rowKey(row)) && row.checkVisibility());
  const original = new Map(current().map(row => [rowKey(row), row]));
  const anchor = original.get(anchorIndex);
  const origin = anchor.getBoundingClientRect().top;
  const originalScroll = scrollY;
  const survives = new Set(original.keys());
  let stats, frame, stopped = false;
  function start(exclude) {
    if (exclude !== undefined) survives.delete(exclude);
    stats = {frames: 0, emptyFeedFrames: 0, emptyViewportFrames: 0, missingAnchorFrames: 0,
      maxAnchorDeltaPx: 0, minViewportRows: null, detachedUnchanged: new Set(),
      missingUnchanged: new Set(), replacedUnchanged: new Set(), maxFrameGapMs: 0, last: null, excursions: []};
  }
  function tick(timestamp) {
    if (stopped) return;
    const rows = current();
    const onScreen = rows.filter(row => {
      const rect = row.getBoundingClientRect();
      return rect.bottom > 0 && rect.top < innerHeight;
    }).length;
    stats.frames++;
    if (stats.last !== null) stats.maxFrameGapMs = Math.max(stats.maxFrameGapMs, timestamp - stats.last);
    stats.last = timestamp;
    if (!rows.length) stats.emptyFeedFrames++;
    if (!onScreen) stats.emptyViewportFrames++;
    stats.minViewportRows = Math.min(stats.minViewportRows ?? onScreen, onScreen);
    const seen = new Map(rows.map(row => [rowKey(row), row]));
    if (seen.get(anchorIndex) !== anchor) stats.missingAnchorFrames++;
    if (seen.get(anchorIndex) === anchor) {
      const delta = anchor.getBoundingClientRect().top - origin;
      stats.maxAnchorDeltaPx = Math.max(stats.maxAnchorDeltaPx, Math.abs(delta));
      if (Math.abs(delta) > tolerance && stats.excursions.length < 12) {
        stats.excursions.push({frame: stats.frames, driftPx: Number(delta.toFixed(2)), scrollY,
          listTopPx: Number(list.getBoundingClientRect().top.toFixed(2)),
          newest: rows.slice(0, 3).map(row => ({index: rowKey(row), saved: Boolean(row.dataset.savedPost),
            sessionLabel: Boolean(row.querySelector('.kept-session')), height: Number(row.getBoundingClientRect().height.toFixed(2))}))});
      }
    }
    for (const index of survives) {
      if (!seen.has(index)) stats.missingUnchanged.add(index);
      else if (seen.get(index) !== original.get(index)) stats.replacedUnchanged.add(index);
    }
    frame = requestAnimationFrame(tick);
  }
  const observer = new MutationObserver(records => {
    for (const record of records) for (const node of record.removedNodes) {
      for (const index of survives) if (node === original.get(index) && !node.isConnected) stats.detachedUnchanged.add(index);
    }
  });
  observer.observe(list, {childList: true});
  const snapshot = () => {
    const {last, ...values} = stats;
    const round = n => Number(n.toFixed(2));
    return {...values, maxAnchorDeltaPx: round(values.maxAnchorDeltaPx), maxFrameGapMs: round(values.maxFrameGapMs),
      detachedUnchanged: [...values.detachedUnchanged], missingUnchanged: [...values.missingUnchanged],
      replacedUnchanged: [...values.replacedUnchanged],
      anchorIndex, originalTopPx: round(origin), finalTopPx: anchor.isConnected ? round(anchor.getBoundingClientRect().top) : null,
      originalScroll, finalScroll: scrollY};
  };
  window.steadyReaderObservation = {start, snapshot, stop() {
    stopped = true;
    cancelAnimationFrame(frame);
    observer.disconnect();
  }};
  start();
  frame = requestAnimationFrame(tick);
}

const wait = (page, fn, arg, timeout = 18000) => page.waitForFunction(fn, arg, {timeout});
const order = page => page.evaluate(readRows, prefix);
const newestFirst = values => [...values].sort((a, b) => b - a);
const row = (page, index) => page.locator('#room-timeline > li:visible').filter({has: page.getByText(words(index), {exact: true})});
const post = async (host, index) => {
  await host.locator('#chat-text').fill(words(index));
  await clickChatPost(host);
  assert.equal(await host.locator('#chat-text').inputValue(), '', 'Host post did not submit');
};
const afterFrames = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const healthyHead = response => response.url() === new URL('/api/page', control).href && response.ok() &&
  response.request().method() === 'POST' && response.request().postDataJSON().action === 'head';

async function inspectDirectory() {
  const read = await fetch(new URL('/api/directory?includeAway=1', control), {
    redirect: 'error', headers: {Origin: new URL(base).origin}, signal: AbortSignal.timeout(10000),
  });
  assert(read.ok, 'Could not verify the room directory');
  const data = await read.json();
  assert(Array.isArray(data.rooms), 'Unexpected room directory response');
  return !data.rooms.some(entry => entry.roomId === room);
}

async function open(host, href) {
  const context = await owner.browser.newContext({
    serviceWorkers: 'block',
    ...(host ? {viewport: {width: 1280, height: 900}} : {viewport: result.viewport, isMobile: true, hasTouch: true}),
  });
  const frontend = new URL(base).origin;
  const coordinator = new URL(control).origin;
  // Only the actual app, its coordinator and one private room's own actions are admitted.
  await context.route('**/*', route => {
    const request = route.request(), url = new URL(request.url()), method = request.method();
    if (method === 'GET' && [frontend, coordinator].includes(url.origin)) return route.continue();
    if (method === 'OPTIONS' && url.origin === coordinator &&
        ['/api/config', '/api/page', '/api/socket-ticket', '/api/directory', '/api/directory-cover'].includes(url.pathname)) return route.continue();
    if (method === 'POST' && url.origin === coordinator) {
      const data = request.postDataJSON();
      if (JSON.stringify(data).includes(prefix)) seedTextSeenInControl.push(url.pathname);
      if (url.pathname === '/api/page') {
        if (host && ['head', 'challenge'].includes(data.action) && !room && /^[A-Za-z0-9_-]{22}$/.test(data.roomId)) {
          room = data.roomId;
        }
        if (data.roomId === room) {
          if (host && data.action === 'open' && !pageOpens) {
            pageOpens++;
            return route.continue();
          }
          if (data.action === 'head' || (host ? ['challenge', 'publish'] : ['viewer']).includes(data.action)) {
            requests.push({host, action: data.action, at: performance.now()});
            return route.continue();
          }
        }
      }
      if (url.pathname === '/api/socket-ticket' && data.roomId === room) return route.continue();
      if (url.pathname === '/api/directory') {
        if (['direct-status', 'cover-status'].includes(data.action) ||
            (data.action === 'review' && !Object.hasOwn(data, 'id') && !Object.hasOwn(data, 'decision')) ||
            (host && data.roomId === room && data.action === 'listing' && data.listed === false)) return route.continue();
      }
    }
    result.errors.push(`Blocked unexpected ${method} ${url.pathname}`);
    return route.abort();
  });
  await context.routeWebSocket('**/*', socket => {
    const url = new URL(socket.url());
    if (url.origin === signal.origin && url.pathname === signal.pathname) return socket.connectToServer();
    result.errors.push('Blocked unexpected WebSocket');
    return socket.close({code: 1008});
  });
  const page = await context.newPage();
  pages.push(page);
  page.setDefaultTimeout(18000);
  page.on('pageerror', error => result.errors.push(sanitise(error)));
  const received = page.waitForResponse(response => response.url() === new URL(appPath, base).href);
  await page.goto(href);
  assert.equal(hash(await (await received).body()), result.appSha256);
  if (live) assert.equal(await page.locator('meta[name="same-end-source-commit"]').getAttribute('content'), commit);
  await page.evaluate(() => document.fonts.ready);
  return page;
}

try {
  if (live) {
    base = 'https://www.sameend.com/';
    const index = await fetch(base, {redirect: 'error', signal: AbortSignal.timeout(15000)});
    assert(index.ok, 'Unable to fetch production index');
    const html = await index.text();
    assert(html.includes(`<meta name="same-end-source-commit" content="${commit}">`), 'Unexpected deployed revision');
    control = html.match(/<meta name="same-end-control-origin" content="(https:\/\/[^"/]+)">/)?.[1];
    appPath = html.match(/<script[^>]*\bsrc="(\/app-[a-f0-9]{16}\.js)"/)?.[1];
    assert(control && appPath);
    const response = await fetch(new URL(appPath, base), {redirect: 'error', signal: AbortSignal.timeout(15000)});
    assert(response.ok, 'Unable to fetch production app');
    result.appSha256 = hash(Buffer.from(await response.arrayBuffer()));
    assert.equal(result.appSha256, expectedHash);
    assert.equal(appPath, `/app-${expectedHash.slice(0, 16)}.js`);
  } else {
    const proof = JSON.parse(await readFile('dist/build-provenance.json', 'utf8'));
    assert.equal(proof.sourceCommit, result.commit);
    result.appSha256 = hash(await readFile('dist/app.js'));
    assert.equal(proof.assets['/app.js'], result.appSha256);
    if (expectedHash) assert.equal(result.appSha256, expectedHash);
    const {createControlServer} = await import(pathToFileURL(resolve('server.mjs')));
    local = createControlServer({testMode: true, iceServers: [], maxRooms: 1, maxPeers: 2});
    await new Promise((yes, no) => local.server.once('error', no).listen(0, '127.0.0.1', yes));
    base = control = `http://127.0.0.1:${local.server.address().port}/`;
    appPath = '/app.js';
  }
  const configReply = await fetch(new URL('/api/config', control), {
    redirect: 'error', headers: {Origin: new URL(base).origin}, signal: AbortSignal.timeout(10000),
  });
  assert(configReply.ok);
  const config = await configReply.json();
  assert.equal(config.persistentPages, 1);
  assert.equal(config.testMode, !live);
  assert.equal(config.chatRoomProfile, 'semk2-room/1');
  signal = new URL(config.signalUrl || config.signalPath, control);
  if (!config.signalUrl) signal.protocol = live ? 'wss:' : 'ws:';
  assert.equal(signal.protocol, live ? 'wss:' : 'ws:');

  stage = 'admit owned Chrome';
  result.browserVersion = execFileSync('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleShortVersionString',
    executablePath.split('/Contents/MacOS/')[0] + '/Contents/Info.plist'], {encoding: 'utf8'}).trim();
  owner = await launchResourceBrowser({executablePath, version: result.browserVersion, label: 'steady-reader-room',
    autoplayPolicy: 'document-user-activation-required'});

  stage = 'open private lasting page';
  const host = await open(true, base);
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
  assert.equal(new URL(invite).hash.slice('#go='.length).split('.')[0],room);
  assert(await inspectDirectory(), 'Test room unexpectedly listed on arrival');

  for (const index of seed) {
    stage = 'publish saved seed post ' + index;
    await post(host, index);
    await row(host, index).waitFor();
    await sleep(120);
  }
  stage = 'verify seed signing before reader opens';
  await row(host, seed.at(-1)).getByText('Manage post', {exact: true}).waitFor();

  stage = 'reader joins and scrolls through arrived saved posts';
  const viewer = await open(false, invite);
  const chatReady = page => wait(page, () => /1 chat connection ready/.test(document.querySelector('#chat-status')?.textContent));
  await Promise.all([chatReady(host), chatReady(viewer)]);
  await row(viewer, seed[0]).waitFor();
  assert.deepEqual(result.orderBefore = await order(viewer), newestFirst(seed));
  assert.equal(await viewer.locator('#room-timeline .kept-actions').count(), 0);
  const initial = await viewer.evaluate(() => scrollY);
  await viewer.mouse.move(150, 600);
  await viewer.mouse.wheel(0, 1700);
  await sleep(350);
  const anchorIndex = await viewer.evaluate(prefix => {
    const rows = [...document.querySelectorAll('#room-timeline > li')];
    const valid = rows.flatMap(row => {
      const text = row.querySelector('[data-post-text]')?.textContent || '';
      const rect = row.getBoundingClientRect();
      if (!text.startsWith(prefix + ' ') || !row.checkVisibility() || rect.top < 180 || rect.bottom > innerHeight - 100) return [];
      return [{index: Number(text.slice(prefix.length + 1, prefix.length + 3)), top: rect.top}];
    });
    return valid.find(row => row.index > 1 && row.index < 14)?.index;
  }, prefix);
  assert((await viewer.evaluate(() => scrollY)) > initial + 300 && anchorIndex, 'Reader did not scroll to an older post');
  await viewer.evaluate(monitorReader, {prefix, anchorIndex, tolerance: result.anchorToleranceCssPx});
  await afterFrames(viewer);

  const snapshot = name => viewer.evaluate(() => window.steadyReaderObservation.snapshot())
    .then(data => { result.phases[name] = data; });
  const reset = exclude => viewer.evaluate(index => window.steadyReaderObservation.start(index), exclude);
  stage = 'host publishes two new messages while guest reads';
  for (const index of [17, 18]) {
    const signed = host.waitForResponse(response => response.url() === new URL('/api/page', control).href &&
      response.ok() && response.request().method() === 'POST' && response.request().postDataJSON().action === 'publish');
    const verified = signed.then(response => response.json()).then(head => head.hash);
    const convergence = viewer.waitForResponse(async response => healthyHead(response) &&
      (await response.json()).hash === await verified);
    const [, converged] = await Promise.all([post(host, index), convergence]);
    assert(converged.ok());
    await row(viewer, index).waitFor();
    await row(viewer, seed[0]).waitFor();
    await afterFrames(viewer);
  }
  await sleep(700);
  await snapshot('arrivals');
  assert.deepEqual(result.orderAfterPublish = await order(viewer), newestFirst([...seed, 17, 18]));

  stage = 'ordinary 20-second healthy coordinator poll';
  await reset();
  const start = performance.now();
  const poll = await viewer.waitForResponse(healthyHead, {timeout: 24000});
  const polledHead = await poll.json();
  assert(/^[a-f0-9]{64}$/.test(polledHead.hash));
  result.pollWaitMs = Math.round(performance.now() - start);
  const guestHeadReads = requests.filter(request => !request.host && request.action === 'head');
  result.guestHeadReads = guestHeadReads.length;
  result.pollSinceFirstHeadReadMs = Math.round(guestHeadReads.at(-1).at - guestHeadReads[0].at);
  await sleep(750);
  await snapshot('healthyPoll');

  stage = 'owner removes a post above the guest anchor';
  await reset(removed);
  await row(host, removed).getByText('Manage post', {exact: true}).click();
  host.once('dialog', dialog => dialog.accept());
  const signedRemoval = host.waitForResponse(response => response.url() === new URL('/api/page', control).href &&
    response.ok() && response.request().method() === 'POST' && response.request().postDataJSON().action === 'publish');
  await row(host, removed).getByRole('button', {name: 'Remove post', exact: true}).click();
  await (await signedRemoval).finished();
  await row(host, removed).waitFor({state: 'hidden'});
  await row(viewer, removed).waitFor({state: 'hidden'});
  await row(viewer, seed[0]).waitFor();
  await sleep(650);
  await snapshot('ownerRemoval');
  assert.deepEqual(result.finalOrder = await order(viewer), newestFirst([...seed, 17, 18].filter(index => index !== removed)));
  result.removed = await viewer.getByText(words(removed), {exact: true}).count() === 0;
  assert(result.removed);
  await viewer.evaluate(() => window.steadyReaderObservation.stop());
  assert.equal(seedTextSeenInControl.length, 0, 'Fixture text was seen in a coordinator HTTP request');
  const stable = readings => readings.frames > 1 && readings.emptyFeedFrames === 0 && readings.emptyViewportFrames === 0 &&
    readings.missingAnchorFrames === 0 && readings.maxAnchorDeltaPx <= result.anchorToleranceCssPx &&
    !readings.detachedUnchanged.length && !readings.missingUnchanged.length && !readings.replacedUnchanged.length;
  result.steady = Object.values(result.phases).every(stable);
  const arrivals = result.phases.arrivals;
  result.flashReproduced = arrivals.emptyFeedFrames > 0 || arrivals.emptyViewportFrames > 0 ||
    arrivals.missingAnchorFrames > 0 || arrivals.detachedUnchanged.length > 0;
  assert(expected === 'steady' ? result.steady : result.flashReproduced, 'Observed feed behavior did not match the expected revision');
  if (!live && process.env.STEADY_READER_OFFLINE === '1') {
    const offlineRemoval = 15;
    stage = 'retain read-only text while the guest is offline';
    await viewer.context().setOffline(true);
    await wait(viewer, () => !navigator.onLine);
    const staleAt = performance.now();
    const retained = row(viewer, offlineRemoval);
    await retained.waitFor();
    await retained.evaluate(card => {
      const share = [...card.querySelectorAll('button')].find(button => button.textContent.trim() === 'Share post');
      if (share) share.click();
      else if (!card.inert) throw new Error('The retained live card is still interactive');
    });
    assert.equal(await viewer.locator('dialog[open]').count(), 0, 'An offline retained post can be shared');
    stage = 'remove the post while the reader is offline';
    await row(host, offlineRemoval).getByText('Manage post', {exact: true}).click();
    host.once('dialog', dialog => dialog.accept());
    const publish = host.waitForResponse(response => response.url() === new URL('/api/page', control).href &&
      response.ok() && response.request().method() === 'POST' && response.request().postDataJSON().action === 'publish');
    await row(host, offlineRemoval).getByRole('button', {name:'Remove post',exact:true}).click();
    await (await publish).finished();
    assert(await row(viewer, offlineRemoval).isVisible(), 'The reader lost the retained post before the deadline');
    stage = 'expire the retained feed with the network still offline';
    await row(viewer, offlineRemoval).waitFor({state:'hidden',timeout:122000});
    result.offline = {shared:false,clearedAfterMs:Math.round(performance.now()-staleAt)};
    stage = 'restore the guest to the verified list';
    await viewer.context().setOffline(false);
    await row(viewer, seed[0]).waitFor({timeout:45000});
    assert.equal(await row(viewer, offlineRemoval).count(), 0, 'A removed post returned on reconnect');
    result.offline.recovered = true;
  }
  result.passed = true;
} catch (error) {
  result.errors.push(stage + ': ' + sanitise(error));
} finally {
  for (const page of [...pages].reverse()) {
    try {
      if (await page.locator('#leave').isVisible()) await page.locator('#leave').click({timeout: 3000});
    } catch (error) { result.errors.push('Leave: ' + sanitise(error)); }
  }
  if (room) {
    try { result.notListed = await inspectDirectory(); }
    catch (error) { result.errors.push('Directory: ' + sanitise(error)); }
  }
  if (owner) {
    try {
      const audit = await owner.close();
      result.ownedCleanup = audit.passed;
      result.resourceSamples = audit.resources?.samples.length ?? 0;
      if (!audit.passed) result.errors.push('Resource guard: ' + sanitise(audit.resources?.stop?.reason ?? 'cleanup failed'));
    } catch (error) { result.errors.push('Resource cleanup: ' + sanitise(error)); }
  }
  if (local) await local.close();
  result.passed &&= result.ownedCleanup && result.notListed && !result.errors.length;
  await writeFile(output, JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result));
  process.exitCode = result.passed ? 0 : 1;
}
