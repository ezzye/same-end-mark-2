// Run with a built app, an owned Chrome binary, and a fresh private PILOT_REPORT.
// PILOT_REACH_BASELINE_APP points to the built pre-fix app. For a qualified public
// release, set PILOT_EXPECTED_RELEASE to its full source SHA. Faults are loopback only.
import {clickChatPost} from './test-nickname.mjs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launchOwnedBrowser} from './owned-browser.mjs';
import {openRoomSettings} from './room-settings-browser-controls.mjs';

const {PILOT_BROWSER: executablePath, PILOT_VERSION: version, PILOT_REPORT: reportPath,
  PILOT_EXPECTED_RELEASE: release, PILOT_REACH_BASELINE_APP: baselineApp} = process.env;
assert(executablePath?.startsWith('/') && version && reportPath?.startsWith('/'));
assert(!release || /^[a-f0-9]{40}$/.test(release));
assert(!baselineApp || baselineApp.startsWith('/') && !release);
const appRoot = resolve(baselineApp ?? '.');
const revision = execFileSync('git', ['rev-parse', 'HEAD'], {cwd: appRoot, encoding: 'utf8'}).trim();
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const bundleHash = digest(await readFile(resolve(appRoot, 'dist/app.js')));
const oldCopy = 'Some queued room updates were superseded or could not be sent. Check the connection and try again.';
const slowCopy = 'Updates are slow to send to 1 person.';
const fixtureName = `Private reach check ${randomUUID().slice(0, 8)}`;
const marker = `reach-qa-${randomUUID().slice(0, 8)}`;
const cases = {};
const contexts = [];
const pages = [];
const errors = [];
let owner, browserAudit, control, base, controlOrigin, stage = 'setup', failure, fixtureId, publicCreationAttempted = false;
let appPath = '/app.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const row = (page, text) => page.locator('#room-timeline > li[data-entry-type="text"]').filter({
  has: page.getByText(text, {exact: true}),
});
const ready = (page, count) => page.waitForFunction(count =>
  document.querySelector('#chat-status').textContent.startsWith(`${count} chat connection`) &&
  !document.querySelector('#chat-send').disabled, count);

async function post(page, text) {
  await page.locator('#chat-text').fill(text);
  await clickChatPost(page);
  await row(page, text).waitFor();
}
async function receipt(page, text, count) {
  await page.waitForFunction(({text, count}) => [...document.querySelectorAll('#room-timeline > li[data-entry-type="text"]')]
    .some(el => el.textContent.includes(text) && el.textContent.toLowerCase().includes(`accepted by ${count}`)), {text, count});
}
async function diagnostics(page) {
  if (baselineApp) {
    await openRoomSettings(page, '#transfer-dashboard');
  } else {
    await page.getByRole('button', {name: 'Check connections', exact: true}).click();
    assert(await page.locator('#room-controls').evaluate(element => element.open));
    assert(await page.locator('#transfer-dashboard').evaluate(element => element.open));
    assert(await page.locator('#transfer-dashboard > summary').evaluate(element => element === document.activeElement));
  }
  return page.locator('#transfer-dashboard-values');
}
async function noNotice(page) {
  const notice = page.locator('#room-reach');
  assert.equal(await notice.count(), 1, 'Room reach notice is present in the room shell');
  assert(await notice.isHidden(), 'Room reach notice should be hidden');
  assert(!await page.locator('#message').textContent().then(text => text.includes(oldCopy)), 'Old queue error should be absent');
}

// A channel-local OperationError is the browser’s signal that a send was refused.
// Keep the shared sender’s capacity and every other channel native.
async function block(page) {
  return page.evaluate(() => {
    const probe = window.reachProbe;
    if (probe.channel?.readyState !== 'open') throw Error('Missing real fixture data channel');
    probe.attempts = [];
    probe.notices = [];
    Object.defineProperty(probe.channel, 'send', {configurable: true, value() {
      probe.attempts.push(performance.now());
      throw new DOMException('Synthetic channel send refusal', 'OperationError');
    }});
    return performance.now();
  });
}
const unblock = page => page.evaluate(() => { delete window.reachProbe.channel.send; });
const faultObservations = page => page.evaluate(() => {
  const {attempts, channel, notices} = window.reachProbe;
  return {attempts: attempts.length, elapsedMs: performance.now() - attempts[0],
    channelOpen: channel?.readyState === 'open', noticeDelays: notices.map(at => at - attempts[0])};
});

async function makePage(isPhone = false, inspectChannel = false) {
  const profile = isPhone ? {viewport: {width: 393, height: 852}, isMobile: true, hasTouch: true} : {};
  const context = await owner.browser.newContext({...profile, serviceWorkers: 'block'});
  contexts.push(context);
  await context.route(/^https?:/, route => {
    const url = new URL(route.request().url());
    if (url.origin === controlOrigin && url.pathname === '/api/directory-cover' && route.request().method() === 'GET') {
      return route.abort(); // Leave other rooms' covers alone on the home page.
    }
    return [new URL(base).origin, controlOrigin].includes(url.origin) ? route.continue() : route.abort();
  });
  if (inspectChannel) await context.addInitScript(marker => {
    const probe = window.reachProbe = {channel: null, attempts: [], notices: [], received: new Set()};
    const observe = channel => {
      if (channel.label.includes('room-chat')) channel.addEventListener('message', ({data}) => {
        if (typeof data !== 'string' || !data.includes(marker)) return;
        let message;
        try { message = JSON.parse(data); } catch { return; }
        if (typeof message.text !== 'string' || !message.text.startsWith(marker)) return;
        probe.received.add(message.text);
        if (!probe.channel && message.text === `${marker}-witness`) probe.channel = channel;
      });
    };
    window.RTCPeerConnection = new Proxy(RTCPeerConnection, {construct(target, args, newTarget) {
      const pc = Reflect.construct(target, args, newTarget);
      const create = pc.createDataChannel.bind(pc);
      pc.createDataChannel = (...args) => {
        const channel = create(...args);
        observe(channel);
        return channel;
      };
      pc.addEventListener('datachannel', event => observe(event.channel));
      return pc;
    }});
    document.addEventListener('DOMContentLoaded', () => {
      const line = document.querySelector('#room-reach');
      if (!line) return;
      new MutationObserver(() => {
        if (!line.hidden) probe.notices.push(performance.now());
      }).observe(line, {attributes: true, subtree: true, childList: true});
    }, {once: true});
  }, marker);
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', error => errors.push(error.name));
  page.on('request', request => {
    if (request.url().includes(marker) || request.postData()?.includes(marker)) errors.push('fixture text in HTTP');
  });
  pages.push(page);
  return page;
}

async function open(page, url) {
  const delivered = page.waitForResponse(response => new URL(response.url()).pathname === appPath && response.ok());
  const [, response] = await Promise.all([page.goto(url), delivered]);
  assert.equal(digest(await response.body()), bundleHash, 'Browser executed the built app');
  if (release) assert.equal(await page.locator('meta[name="same-end-source-commit"]').getAttribute('content'), release);
}

async function start(host) {
  await open(host, base);
  if (release) {
    await host.locator('button[data-view-target="entry"]').first().click();
    await host.locator('#lasting-pages summary').click();
    await host.locator('#page-name').fill(fixtureName);
    await host.locator('#page-list-public').uncheck();
    publicCreationAttempted = true;
    await host.locator('#page-create').click();
  } else {
    await host.locator('#entry-public').uncheck();
    await host.locator('#start-chat').click();
  }
  await host.waitForFunction(() => !!document.querySelector('#invite-output').value);
  const invite = await host.locator('#invite-output').inputValue();
  assert.equal(new URL(invite).origin, new URL(base).origin);
  if (release) {
    const match = /^#go=([\w-]{22})\.([\w-]{43})$/.exec(new URL(invite).hash);
    assert(match, 'Expected a compact private room invitation');
    fixtureId = match[1];
  }
  return invite;
}

async function removePublicFixture() {
  const management = await contexts[0].newPage();
  await open(management, base);
  await management.locator('button[data-view-target="entry"]').first().click();
  const matching = management.locator('#saved-pages option').filter({hasText: new RegExp(`^${fixtureName}$`)});
  if (!fixtureId && !await matching.waitFor({state: 'attached', timeout: 2500}).then(() => true, () => false)) return;
  await matching.waitFor({state: 'attached'});
  assert.equal(await matching.count(), 1, 'The browser owns exactly one matching fixture');
  const target = await matching.getAttribute('value');
  assert.match(target, /^[\w-]{22}$/);
  if (fixtureId) assert.equal(target, fixtureId);
  await management.selectOption('#saved-pages', target);
  assert.equal(await management.locator('#saved-pages option:checked').textContent(), fixtureName);
  const confirmed = management.waitForEvent('dialog').then(async dialog => {
    const matches = dialog.type() === 'confirm' && dialog.message().includes(fixtureName);
    if (matches) await dialog.accept();
    else await dialog.dismiss();
    assert(matches, 'Confirmation must name this run’s fixture');
  });
  await Promise.all([confirmed, management.locator('#page-delete').click()]);
  await management.waitForFunction(id => ![...document.querySelector('#saved-pages').options].some(o => o.value === id), target);
  await management.close();
  cases.privateFixtureDeleted = true;
}

// Keep real composer traffic flowing faster than the queue expiry and quiet reset.
async function postWhileBlocked(host, healthy, label, count) {
  for (let i = 0; i < count; i++) {
    const text = `${marker}-${label}-${i}-end`;
    await post(host, text);
    await healthy.waitForFunction(text => window.reachProbe.received.has(text), text);
    await wait(900);
  }
}

try {
  if (release) {
    assert.equal(revision, release, 'Local app must be the exact release');
    base = 'https://www.sameend.com/';
    const response = await fetch(new URL('manifest.json', base), {cache: 'no-store', signal: AbortSignal.timeout(12000)});
    assert(response.ok);
    const manifest = await response.json();
    assert.equal(manifest.sourceCommit, release);
    appPath = '/app-' + bundleHash.slice(0, 16) + '.js';
    assert.equal(manifest.appPath, appPath);
    assert.match(manifest.controlOrigin, /^https:\/\/[a-z0-9-]+\.lambda-url\.[a-z0-9-]+\.on\.aws$/);
    controlOrigin = manifest.controlOrigin;
  } else {
    const {createControlServer} = await import(pathToFileURL(resolve(appRoot, 'server.mjs')));
    control = createControlServer({testMode: true, maxRooms: 1, maxPeers: 3, iceServers: [], stateFile: ''});
    await new Promise((resolve, reject) => control.server.once('error', reject).listen(0, '127.0.0.1', resolve));
    controlOrigin = `http://127.0.0.1:${control.server.address().port}`;
    base = controlOrigin + '/';
  }
  const config = await fetch(controlOrigin + '/api/config', {headers: {Origin: new URL(base).origin}, signal: AbortSignal.timeout(12000)});
  assert(config.ok);
  assert.equal((await config.json()).testMode, !release);
  owner = await launchOwnedBrowser({executablePath, version, label: 'reach-notice', args: release ? [] : [
    '--allow-loopback-in-peer-connection', '--disable-features=WebRtcHideLocalIpsWithMdns',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  ]});
  const host = await makePage(false, !release);
  const affected = await makePage(true);
  const healthy = await makePage(false, !release);
  stage = 'start private room';
  const invite = await start(host);
  stage = 'connect phone viewport';
  await open(affected, invite);
  await ready(host, 1);
  await ready(affected, 1);
  stage = 'observe guest post and real channel';
  await post(affected, `${marker}-witness`);
  await row(host, `${marker}-witness`).waitFor();
  await receipt(affected, `${marker}-witness`, 1);
  if (!release) assert(await host.evaluate(() => window.reachProbe.channel?.readyState === 'open'));
  stage = 'connect second guest';
  await open(healthy, invite);
  await Promise.all(pages.map(page => ready(page, 2)));
  async function exchange(label) {
    const text = `${marker}-${label}`;
    await post(host, text);
    await Promise.all([row(affected, text).waitFor(), row(healthy, text).waitFor(), receipt(host, text, 2)]);
  }
  stage = 'three-profile chat and receipts';
  await exchange('hello');
  if (!release) assert(await healthy.evaluate(text => window.reachProbe.received.has(text), `${marker}-hello`));
  cases.acceptedTwoWayChat = true;
  cases.mobileViewportFits = await affected.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  assert(cases.mobileViewportFits);
  stage = 'connection diagnostics';
  const metrics = await diagnostics(host);
  await metrics.getByText('Peers', {exact: true}).waitFor();
  await metrics.getByText(/2 chat-ready/).waitFor();
  await metrics.getByText('Local message queue', {exact: true}).waitFor();
  cases.connectionDiagnostics = true;
  if (!baselineApp) cases.checkConnectionsOpensDiagnostics = true;

  if (release) {
    await noNotice(host);
    await affected.locator('#leave').click();
    await healthy.locator('#leave').click();
  } else {
    const notice = host.locator('#room-reach');
    async function intermittent(label) {
      await block(host);
      stage = `${label}: healthy guest receives host posts`;
      await postWhileBlocked(host, healthy, label, 13);
      stage = `${label}: observe queue expiry`;
      const outcome = await faultObservations(host);
      assert(outcome.attempts > 10 && outcome.elapsedMs >= 10000 && outcome.channelOpen);
      await metrics.getByText(/latest issue:.*expired/i).waitFor();
      if (baselineApp) {
        assert.equal(await host.locator('#message').textContent(), oldCopy);
        assert(await host.locator('#message').isVisible());
      } else {
        await noNotice(host);
        assert.equal(outcome.noticeDelays.length, 0, 'Intermittent send stalls never showed the room notice');
      }
      stage = `${label}: drain and confirm chat receipt`;
      await unblock(host);
      await exchange(`${label}-drained`);
      return {attempts: outcome.attempts, elapsedMs: Math.round(outcome.elapsedMs)};
    }
    stage = 'expired queue frames with a working second guest';
    cases.firstIntermittent = await intermittent('first');
    if (baselineApp) {
      await wait(1200);
      assert.equal(await host.locator('#message').textContent(), oldCopy);
      assert(await host.locator('#message').isVisible());
      cases.oldWarningStayedAfterReceipt = true;
    } else {
      stage = 'second intermittent drain';
      cases.secondIntermittent = await intermittent('second');
      stage = 'sustained refusal with healthy guest still receiving';
      await block(host);
      await postWhileBlocked(host, healthy, 'sustained-early', 13);
      await noNotice(host);
      await postWhileBlocked(host, healthy, 'sustained-late', 12);
      const shown = await faultObservations(host);
      assert(shown.noticeDelays[0] >= 19900 && shown.channelOpen, 'The notice waited for sustained refusal');
      assert.equal(await notice.textContent(), slowCopy);
      assert(await notice.isVisible(), 'One healthy peer does not clear the affected peer’s notice');
      cases.sustained = {attempts: shown.attempts, displayedAfterMs: Math.round(shown.noticeDelays[0]), unaffectedGuestReceived: true};
      stage = 'check connections and recover';
      // Collapse the settings so the banner action has to open them again.
      await host.locator('#room-controls > summary').click();
      await (await diagnostics(host)).getByText('Local message queue', {exact: true}).waitFor();
      await unblock(host);
      await exchange('recovered');
      await notice.waitFor({state: 'hidden'});
      cases.clearedOnRecovery = true;
      stage = 'clear on affected guest leaving';
      await block(host);
      await postWhileBlocked(host, healthy, 'before-leave', 25);
      assert.equal(await notice.textContent(), slowCopy);
      assert(await notice.isVisible());
      await affected.locator('#leave').click();
      await ready(host, 1);
      await notice.waitFor({state: 'hidden'});
      await post(host, `${marker}-one-remains`);
      await row(healthy, `${marker}-one-remains`).waitFor();
      await receipt(host, `${marker}-one-remains`, 1);
      cases.clearedOnPeerLeave = true;
    }
  }
} catch (error) {
  const location = error.stack?.match(/reach-notice-browser\.mjs:(\d+:\d+)/)?.[1];
  failure = {stage, location, name: error.name, reason: String(error.message).split('\n')[0]
    .replace(/(?:https?|wss?):\/\/[^\s)]+/gi, '[URL]').replace(/\b[A-Za-z0-9_-]{22,}\b/g, '[redacted]').slice(0, 200)};
  if (!release) failure.fixtureCounts = await Promise.all(pages.map(page => page.evaluate(() => ({
    fixtureMessages: window.reachProbe?.received.size ?? 0,
    refusedAttempts: window.reachProbe?.attempts.length ?? 0,
    chatReady: Number(document.querySelector('#chat-status')?.textContent.match(/^([0-9]+) chat/)?.[1] ?? 0),
    localTextRows: document.querySelectorAll('#room-timeline > li[data-entry-type="text"]').length,
  })).catch(() => null)));
} finally {
  if (publicCreationAttempted) {
    await pages[0].close().catch(() => errors.push('fixture owner browser cleanup failed'));
    await removePublicFixture().catch(() => errors.push('private fixture cleanup failed'));
  }
  for (const context of contexts) await context.close().catch(() => errors.push('context cleanup failed'));
  if (owner) browserAudit = await owner.close().catch(() => undefined);
  if (control?.server.listening) await control.close().catch(() => errors.push('local server cleanup failed'));
}
const passed = !failure && errors.length === 0 && browserAudit?.passed === true && (!release || cases.privateFixtureDeleted);
const report = {passed, revision, browserVersion: version, bundleHash, mode: release ? 'published' : baselineApp ? 'baseline' : 'candidate',
  scope: 'Generated text in three isolated Chrome profiles on one Mac, including a mobile viewport. Only local runs simulate send refusal on a selected real room chat data channel.',
  cases, failure, errors, browserAudit};
await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n', {mode: 0o600, flag: 'wx'});
console.log(JSON.stringify({passed, revision, cases, failure, errors, browserCleanup: browserAudit?.passed}));
if (!passed) process.exitCode = 1;
