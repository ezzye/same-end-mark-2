import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { createControlServer } from '../server.mjs';
import { launchOwnedBrowser } from './owned-browser.mjs';
import { openRoomSettings } from './room-settings-browser-controls.mjs';
import { clickChatPost } from './test-nickname.mjs';
import { freshInvitation } from './fresh-invitation-browser.mjs';

const {
  PILOT_BROWSER: executablePath, PILOT_BROWSER_VERSION: version,
  PRIVATE_ROOM_REPORT: output, PRIVATE_ROOM_LIVE_SHA: source,
  PRIVATE_ROOM_LIVE_BUNDLE: bundle,
} = process.env;
assert(output?.startsWith('/') && executablePath?.startsWith('/') && version);
assert(!source || /^[a-f0-9]{40}$/.test(source) && /^[a-f0-9]{64}$/.test(bundle));
const receipt = { mode: source ? 'production' : 'local', source, checks: {}, started: new Date().toISOString() };
const allPages = new Set();
const useAndroid = process.env.PRIVATE_ROOM_ANDROID === '1';
assert(!useAndroid || source, 'The attached Android fixture requires a verified public URL');
const adb = (...args) => execFileSync(process.env.PILOT_ADB || 'adb', ['-d', ...args], { encoding: 'utf8', timeout: 10000 }).trim();
let android, androidPage, phonePort;
const ready = (page, count) => page.waitForFunction(
  count => document.querySelector('#room-people')?.textContent === (count === 1 ? '1 person in the room' : `${count} people in the room`),
  count, { timeout: 40000 }
);
const flag = (page, locked) => page.waitForFunction(locked => document.body.classList.contains('room-private') === locked, locked);
const notice = (page, message) => page.locator('#room-timeline > li').filter({ hasText: message }).waitFor();
const downloadConsent = page => page.locator('#clip-export-opt-in');
const guestShare = page => page.locator('#unified-invite');
const name = 'QA private-room ' + randomUUID().slice(0, 8);
let control, owned, host, created = false, listed = false, stage = 'starting';

try {
  let origin = 'https://www.sameend.com';
  let appUrl;
  if (!source) {
    control = createControlServer({ testMode: true, publicCreation: true, iceServers: [] });
    await new Promise((resolve, reject) => control.server.once('error', reject).listen(0, '127.0.0.1', resolve));
    origin = 'http://127.0.0.1:' + control.server.address().port;
    receipt.appSha256 = createHash('sha256').update(await readFile('dist/app.js')).digest('hex');
  } else {
    const manifest = await (await fetch(origin + '/manifest.json', { cache: 'no-store' })).json();
    assert.equal(manifest.sourceCommit, source);
    const app = manifest.assets.find(asset => /^\/app-[0-9a-f]+\.js$/.test(asset.path));
    assert.equal(app?.sha256, bundle);
    appUrl = new URL(app.path, origin).href;
    receipt.appSha256 = bundle;
  }
  owned = await launchOwnedBrowser({ executablePath, version, label: 'private-room-browser', autoplayPolicy: 'user-gesture-required' });

  if (useAndroid) {
    stage = 'Android connection';
    adb('shell', 'am', 'start', '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER', '-n', 'com.android.chrome/com.google.android.apps.chrome.Main');
    phonePort = adb('forward', 'tcp:0', 'localabstract:chrome_devtools_remote');
    assert(/^\d+$/.test(phonePort), 'Android debug port was not assigned');
    android = await chromium.connectOverCDP('http://127.0.0.1:' + phonePort);
    receipt.android = { model: adb('shell', 'getprop', 'ro.product.model'), browser: android.version() };
  }
  const pageFor = async (url, width = 1024, physical = false) => {
    const context = physical ? android.contexts()[0] :
      await owned.browser.newContext({ viewport: { width, height: 830 }, serviceWorkers: 'block' });
    const page = await context.newPage();
    if (physical) {
      androidPage = page;
      await page.route(appUrl, route => route.continue());
      await page.bringToFront();
    }
    allPages.add(page);
    page.setDefaultTimeout(16000);
    const response = appUrl ? page.waitForResponse(response => response.url() === appUrl && response.ok()) : undefined;
    await page.goto(url);
    if (response) {
      const bytes = await (await response).body();
      assert.equal(createHash('sha256').update(bytes).digest('hex'), bundle);
    }
    return page;
  };
  const directoryHasRoom = async () => {
    const response = await host.request.get(origin + '/api/directory?includeAway=1');
    assert(response.ok(), 'Directory responded');
    return (await response.json()).rooms.some(room => room.title === name);
  };
  const join = async (invitation, count, locked, width, physical = false) => {
    const guest = await pageFor(invitation, width, physical);
    await Promise.all([ready(guest, count), ready(host, count), flag(guest, locked)]);
    return guest;
  };
  const expectFull = async invitation => {
    const overflow = await pageFor(invitation);
    try {
      await overflow.getByText(/This room is full\. Try again when someone leaves\./).filter({ visible: true }).first().waitFor();
      assert.equal(await overflow.locator('#session-panel:not(.hidden)').count(), 0);
    } finally {
      await overflow.context().close();
      allPages.delete(overflow);
    }
  };

  stage = 'private setup';
  host = await pageFor(origin);
  await host.getByText('Hosting settings', { exact: true }).click();
  await host.locator('#entry-room-name').fill(name);
  assert.equal(await host.locator('#entry-undertaking').isChecked(), false);
  assert.equal(await host.locator('#entry-public').isDisabled(), true);
  for (const id of ['entry-transcript', 'entry-commentary', 'entry-captions', 'entry-score', 'entry-cloud']) {
    await host.locator('#' + id).uncheck();
  }
  await host.locator('#start-chat').click();
  await Promise.all([ready(host, 1), flag(host, true)]);
  await host.waitForFunction(() => !!document.querySelector('#invite-output')?.value);
  const invitation = await host.locator('#invite-output').inputValue();
  const params = new URLSearchParams(new URL(invitation).hash.slice(1));
  created = params.has('go');
  assert(created || params.has('room') && params.has('join'), 'The owner received a guest invitation');
  assert(!params.has('host'), 'The invitation contains no owner token');
  await host.locator('#unified-invite-copy').waitFor({ state: 'visible' });
  assert.equal(await downloadConsent(host).isDisabled(), true);
  assert.equal(await downloadConsent(host).isChecked(), false);
  assert.equal(await host.locator('#directory-listing input[name=listed]').isDisabled(), true);
  if (!source) assert.equal(await directoryHasRoom(), false);
  receipt.checks.defaultPrivate = true;

  stage = 'private capacity';
  const guests = [];
  for (let count = 2; count <= 4; count++) guests.push(await join(await freshInvitation(host), count, true, count === 4 ? 390 : 1024, useAndroid && count === 4));
  await openRoomSettings(guests[0]);
  await guestShare(guests[0]).waitFor({ state: 'hidden' });
  await expectFull(await freshInvitation(host));
  await ready(host, 4);
  receipt.checks.privateSlots = 4;

  stage = 'owner unlocks';
  await openRoomSettings(host, '#directory-host');
  await host.locator('#room-undertaking').check();
  await host.locator('#room-undertaking-save').click();
  await flag(host, false);
  await host.waitForFunction(() => !document.querySelector('#clip-export-opt-in')?.disabled &&
    document.querySelector('#clip-export-opt-in')?.checked &&
    !document.querySelector('#directory-listing input[name=listed]')?.disabled);
  if (!source) assert.equal(await directoryHasRoom(), false, 'Unlocking is separate from listing');
  receipt.checks.ownerUndertaking = true;

  stage = 'unlocked capacity';
  for (let count = 5; count <= 8; count++) guests.push(await join(await freshInvitation(host), count, false, count === 8 ? 390 : 1024));
  await openRoomSettings(guests.at(-1));
  await guestShare(guests.at(-1)).waitFor({ state: 'visible' });
  await expectFull(await freshInvitation(host));
  await Promise.all([host, ...guests].map(page => ready(page, 8)));
  receipt.checks.unlockedSlots = 8;
  receipt.checks.androidPresentAtBothCaps = useAndroid;

  stage = 'peer chat at capacity';
  const last = guests.at(-1);
  const text = 'Checking chat from the eighth device.';
  await last.locator('#chat-text').fill(text);
  await clickChatPost(last);
  await notice(host, text);
  await host.locator('#chat-text').fill('The owner received it.');
  await clickChatPost(host);
  await notice(last, 'The owner received it.');
  receipt.checks.twoWayChatAtCapacity = true;

  stage = 'reuse a free slot';
  await last.locator('#leave').click();
  await ready(host, 7);
  const replacement = await join(await freshInvitation(host), 8, false);
  receipt.checks.slotReused = true;
  await replacement.locator('#leave').click();

  if (!source) {
    stage = 'separate listing';
    const form = host.locator('#directory-listing');
    await form.locator('[name=title]').fill(name);
    await form.locator('[name=description]').fill('Short-lived isolated test room');
    await form.locator('[name=host]').fill('QA owner');
    await form.locator('[name=listed]').check();
    await host.locator('#directory-save').click();
    listed = true;
    await host.waitForFunction(() => document.querySelector('#room-visibility')?.textContent === 'Listed on the homepage');
    assert.equal(await directoryHasRoom(), true);
    receipt.checks.listingOptIn = true;
    await host.locator('#directory-unlist').click();
    await host.waitForFunction(() => document.querySelector('#room-visibility')?.textContent === 'Off the homepage');
    listed = false;
    assert.equal(await directoryHasRoom(), false);
  }
} catch (error) {
  receipt.failure = { stage, reason: String(error.message).split('\n')[0].replace(/https?:\/\/\S+/g, '[URL]').slice(0, 200),
    line: error.stack?.match(/private-room-browser\.mjs:(\d+):/)?.[1] };
} finally {
  if (listed) await host.locator('#directory-unlist').click({ timeout: 3000 }).catch(() => {});
  for (const page of [...allPages].reverse()) {
    const leave = page.locator('#leave');
    if (await leave.isVisible().catch(() => false)) await leave.click({ timeout: 2000 }).catch(() => {});
  }
  if (created) {
    try {
      const option = host.locator('#saved-pages option').filter({ hasText: name });
      await option.waitFor({ state: 'attached' });
      assert.equal(await option.count(), 1);
      await host.selectOption('#saved-pages', await option.getAttribute('value'));
      await Promise.all([
        host.waitForEvent('dialog').then(async dialog => {
          const correct = dialog.type() === 'confirm' && dialog.message().includes(name);
          if (correct) await dialog.accept();
          else await dialog.dismiss();
          assert(correct, 'Unexpected page delete confirmation');
        }),
        host.locator('#page-delete').click(),
      ]);
      await option.waitFor({ state: 'detached' });
      receipt.pageDeleted = true;
    } catch {
      receipt.pageDeleted = false;
    }
  }
  let androidClean = true;
  try {
    if (androidPage) await androidPage.close({ runBeforeUnload: false });
  } catch {
    androidClean = false;
  }
  try {
    if (phonePort && /^\d+$/.test(phonePort)) adb('forward', '--remove', 'tcp:' + phonePort);
  } catch {
    androidClean = false;
  }
  receipt.cleanup = owned ? (await owned.close()).passed && (!created || receipt.pageDeleted === true) && androidClean : false;
  if (control) await control.close();
  receipt.passed = !receipt.failure && receipt.cleanup;
  await writeFile(output, JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify(receipt));
  if (!receipt.passed) process.exitCode = 1;
}
