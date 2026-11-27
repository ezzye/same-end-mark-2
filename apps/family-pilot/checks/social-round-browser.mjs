// Run against npm run build with PILOT_BROWSER, PILOT_VERSION and a private absolute PILOT_REPORT.
// PILOT_EXPIRE_ROUND=1 also runs one real-time expired-grant return.
// The browser makes real popup and download events. Social requests are fulfilled locally,
// and ClipboardItem payloads go to a test sink so a user's clipboard is left alone.
import {clickChatPost} from './test-nickname.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { createControlServer } from '../server.mjs';
import { launchOwnedBrowser } from './owned-browser.mjs';

const { PILOT_BROWSER: executablePath, PILOT_VERSION: version, PILOT_REPORT: reportPath } = process.env;
assert(executablePath?.startsWith('/') && version && reportPath?.startsWith('/'));

const checkExpiredRound = process.env.PILOT_EXPIRE_ROUND === '1';
const mainSites = ['x', 'bluesky', 'threads'];
const labels = {x: 'X', bluesky: 'Bluesky', threads: 'Threads', whatsapp: 'WhatsApp', telegram: 'Telegram', facebook: 'Facebook'};
const destinations = {
  x: ['https://x.com', '/intent/tweet'],
  bluesky: ['https://bsky.app', '/intent/compose'],
  threads: ['https://www.threads.com', '/intent/post'],
  whatsapp: ['https://wa.me', '/'],
  telegram: ['https://t.me', '/share/url'],
  whatsappVideo: ['https://web.whatsapp.com', '/'],
};
const caption = 'The home side clears the ball and starts a quick attack.';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const report = {scope: 'Two fresh Chrome browser processes on one Mac, a loopback signed room with WebRTC media, intercepted destinations, synthetic source and clipboard/share-sheet sinks.', version, cases: {}, errors: []};
const controlOptions = {
  testMode: true,
  iceServers: [],
  commentaryEditor: true,
  commentaryGenerate: async ({transcripts, freshRefs}) => {
    const source = transcripts[(freshRefs?.at(-1) ?? transcripts.length) - 1];
    return {
      kind: 'update', headline: 'A quick attack', text: source.text, significance: 2,
      model: 'deepseek-flash', usage: {}, notes: [],
      evidence: [{id: source.id, revision: source.revision, quote: source.text.split('. ')[0] + '.'}],
    };
  },
};
const ready = page => page.waitForFunction(() =>
  document.querySelector('#chat-status')?.textContent.startsWith('1 chat connection')
  && !document.querySelector('#chat-send')?.disabled, null, {timeout: 30000});
const roomDialog = page => page.locator('dialog.selected-share[open]');
const siteButton = (dialog, id) => dialog.locator(`.social-share button[data-social="${id}"]`);
const redacted = error => String(error?.message ?? error).split('\n')[0]
  .replace(/(?:https?|wss?):\/\/\S+/gi, '[URL]')
  .replace(/[A-Za-z0-9_-]{32,}/g, '[identifier]').slice(0, 260);
const browsers = [];
let temp, control, origin, stage = 'fixture';

function makeMedia(directory) {
  const files = {video: join(directory, 'clip.mp4'), picture: join(directory, 'photo.jpg'), audio: join(directory, 'audio.m4a')};
  const ffmpeg = args => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', ...args], {timeout: 15000});
  ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=15', '-t', '4', '-an',
    '-c:v', 'libx264', '-profile:v', 'baseline', '-pix_fmt', 'yuv420p', '-g', '60',
    '-movflags', 'frag_keyframe+empty_moov+default_base_moof', files.video]);
  ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=1', '-frames:v', '1',
    '-q:v', '5', '-update', '1', files.picture]);
  ffmpeg(['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '4',
    '-c:a', 'aac', '-b:a', '64k', '-movflags', '+faststart', files.audio]);
  return files;
}

function clipObjects(bytes) {
  let at = 0;
  while (at + 8 <= bytes.length && bytes.toString('ascii', at + 4, at + 8) !== 'moof') {
    const size = bytes.readUInt32BE(at);
    assert(size >= 8 && size <= bytes.length - at, 'generated MP4 box is incomplete');
    at += size;
  }
  assert(at > 0 && at + 8 < bytes.length, 'generated clip has an init and a fragment');
  const init = bytes.subarray(0, at);
  const avcc = init.indexOf('avcC');
  assert(avcc > 0 && init[avcc + 4] === 1, 'generated AVC configuration is valid');
  const mime = `video/mp4; codecs="avc1.${init.subarray(avcc + 5, avcc + 8).toString('hex')}"`;
  return [init, bytes.subarray(at)].map((part, i) => ({
    kind: i ? 'media' : 'init', track: 'muxed', sequence: i, mediaStartMs: 0,
    durationMs: i ? 4000 : 0, mime, codecConfigId: 'social-round-generated', data: part.toString('base64'),
  }));
}

function inspectMusicVideo(path) {
  const metadata = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries',
    'format=duration:stream=codec_type,codec_name,width,height', '-of', 'json', path], {timeout: 15000, encoding: 'utf8'}));
  const video = metadata.streams.find(track => track.codec_type === 'video');
  const audio = metadata.streams.find(track => track.codec_type === 'audio');
  assert(video?.codec_name === 'h264' && audio?.codec_name === 'aac', 'audio export uses H.264 video with AAC audio');
  assert(metadata.streams.length === 2 && video.width > 0 && video.height > 0, 'export has exactly one picture and one sound track');
  execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-xerror', '-i', path,
    '-map', '0:v:0', '-f', 'null', '-'], {timeout: 15000});
  const pcm = execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-xerror', '-i', path,
    '-vn', '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'], {timeout: 15000, maxBuffer: 2000000});
  const sampleRate = 48000;
  const durationSeconds = pcm.length / (4 * sampleRate);
  assert(durationSeconds >= 3.9 && durationSeconds <= 4.2, 'conversion preserves the four seconds of fixture audio');
  let zeroCrossings = 0, sumSquares = 0, previous = 0;
  // Ignore the encoder lead-in and tail when checking the unchanged test tone.
  for (let i = sampleRate; i < 3 * sampleRate; i++) {
    const sample = pcm.readFloatLE(i * 4);
    if (previous <= 0 && sample > 0) zeroCrossings++;
    sumSquares += sample ** 2;
    previous = sample;
  }
  const rms = Math.sqrt(sumSquares / (2 * sampleRate)), frequencyHz = zeroCrossings / 2;
  assert(rms > 0.04 && Math.abs(frequencyHz - 440) < 2, 'decoded sound preserves the audible 440 Hz test tone');
  return {videoCodec: video.codec_name, audioCodec: audio.codec_name, durationSeconds, rms, frequencyHz};
}

async function fixtureContext(owned, viewport) {
  const context = await owned.browser.newContext({viewport, acceptDownloads: true, serviceWorkers: 'block'});
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    const allowed = Object.values(destinations).some(([host, path]) => host === url.origin && path === url.pathname);
    if (allowed) return route.fulfill({body: '<!doctype html><title>Isolated composer handoff</title>', contentType: 'text/html'});
    report.errors.push('unexpected outbound browser request blocked');
    return route.abort();
  });
  await context.addInitScript(() => {
    const observed = window.socialRoundProbe = {pictures: [], text: [], videoPlays: 0, shares: []};
    document.addEventListener('play', event => {
      if (event.target instanceof HTMLVideoElement) observed.videoPlays++;
    }, true);
    Object.defineProperty(navigator, 'canShare', {value: () => observed.simulateShareSheet === true});
    Object.defineProperty(navigator, 'share', {value: async data => {
      observed.shares.push({keys: Object.keys(data), files: await Promise.all((data.files || []).map(async file => {
        const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
        return {name: file.name, sha256: [...new Uint8Array(hash)].map(x => x.toString(16).padStart(2, '0')).join('')};
      }))});
    }});
    const clipboard = navigator.clipboard;
    if (!clipboard) return;
    observed.pictureFingerprint = async blob => {
      const bitmap = await createImageBitmap(blob);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext('2d');
        context.drawImage(bitmap, 0, 0);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        const hash = await crypto.subtle.digest('SHA-256', pixels);
        return [canvas.width, canvas.height, [...new Uint8Array(hash)].map(x => x.toString(16).padStart(2, '0')).join('')];
      } finally {
        bitmap.close();
      }
    };
    Object.defineProperty(clipboard, 'write', {value: async items => {
      if (items.length !== 1) throw Error('Expected one clipboard item');
      const png = await items[0].getType('image/png');
      if (png.type !== 'image/png') throw Error('Expected a PNG clipboard image');
      observed.pictures.push(await observed.pictureFingerprint(png));
    }});
    Object.defineProperty(clipboard, 'writeText', {value: async value => observed.text.push(value)});
  });
  return context;
}

async function snapshot(dialog) {
  return dialog.locator('.social-share').evaluate(row => ({
    next: row.querySelector('[data-next=true]')?.dataset.social ?? null,
    checked: [...row.querySelectorAll('[data-selected=true]')].map(b => b.dataset.social),
    focused: document.activeElement?.dataset.social ?? null,
    progress: row.querySelector('[data-social-progress]')?.textContent ?? '',
  }));
}

async function verifyCaption(dialog, text, reference) {
  const display = dialog.locator('[data-share-caption]');
  await display.waitFor({state: 'visible'});
  const prepared = (await display.textContent()).trim();
  const match = prepared.match(/https?:\/\/\S+$/u);
  assert(match && prepared.includes(text), 'words and room link are prepared together');
  const link = match[0], url = new URL(link), tokens = new URLSearchParams(url.hash.slice(1));
  assert(url.origin === origin && url.pathname === '/' && !url.search, 'post link uses the fixture room origin');
  assert(tokens.get('room') && tokens.get('share'), 'post link admits the visitor to a room');
  assert(typeof reference === 'string' ? tokens.get('post') === reference : reference.test(tokens.get('post') || ''),
    'room link names the precise post');
  return {prepared, body: prepared.slice(0, match.index).trim(), link};
}

async function allowRealFocus(page) {
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setFocusEmulationEnabled', {enabled: false});
}

async function openSite(page, dialog, id, expected, beforeReturn) {
  const [host, path] = destinations[id];
  const [popup] = await Promise.all([
    page.context().waitForEvent('page', {timeout: 12000}),
    siteButton(dialog, id).click({timeout: 12000}),
  ]);
  try {
    await popup.waitForURL(url => url.origin === host && url.pathname === path, {waitUntil: 'domcontentloaded'});
    assert.equal(await popup.title(), 'Isolated composer handoff');
    const url = new URL(popup.url());
    assert(url.origin === host && url.pathname === path, 'opens expected composer address');
    const split = id === 'x' || id === 'telegram';
    assert(url.searchParams.get('text') === (split ? expected.body : expected.prepared), 'destination receives the exact prepared words');
    assert(url.searchParams.get('url') === (split ? expected.link : null), 'destination receives the exact unmodified post link');
    await beforeReturn?.(popup);
  } finally {
    await popup.close();
  }
}

async function verifyRound({page, name, entry, action, text, reference, file, format, selectFormat, width}) {
  stage = name;
  const downloads = [];
  const onDownload = download => downloads.push(download);
  page.on('download', onDownload);
  const dialog = roomDialog(page);
  const state = report.cases[name] = {opened: [], expectedAttachments: [], widths: width ? [width] : []};
  try {
    await entry.locator(`[data-action="${action}"]`).click();
    if (format) {
      const media = dialog.locator('select[data-share-representation]');
      state.mediaOptions = await media.locator('option').allTextContents();
      assert(state.mediaOptions.includes(format), 'selected signed media format is offered in the room dialog');
      if (selectFormat) await media.selectOption({label: format});
      assert.equal(await media.locator('option:checked').textContent(), format, 'normal Share starts on the right media');
    }
    stage = name + ' / prepare caption';
    const expected = await verifyCaption(dialog, text, reference);
    await siteButton(dialog, 'x').waitFor({state: 'visible'});
    assert.deepEqual(await dialog.locator('.social-share [data-social]').evaluateAll(buttons =>
      buttons.map(button => button.dataset.social)),
      ['whatsapp', 'messages', 'google-messages', 'telegram', 'email', ...mainSites, 'facebook', ...(name === 'picture' ? ['instagram'] : [])]);
    assert.deepEqual(await dialog.locator('.social-share-heading').allTextContents(), ['Send to people', 'Post publicly']);
    state.initial = await snapshot(dialog);
    state.xDisabled = await siteButton(dialog, 'x').isDisabled();
    state.preparedLength = expected.prepared.length;
    assert.deepEqual(state.initial.checked, [], 'no site selected at start');
    assert.equal(state.initial.next, 'x', 'X is next on initial preparation');
    const previousCopies = await page.evaluate(() => socialRoundProbe.pictures.length);
    let expectedPicture;
    if (name === 'picture') {
      expectedPicture = await page.evaluate(encoded => socialRoundProbe.pictureFingerprint(
        new Blob([Uint8Array.from(atob(encoded), c => c.charCodeAt(0))], {type: 'image/jpeg'})
      ), file.toString('base64'));
    }
    const sites = name === 'sound' ? [...mainSites, 'whatsapp', 'telegram'] : mainSites;
    for (const [i, id] of sites.entries()) {
      stage = name + ' / ' + id;
      let originalHandoffStatus;
      const testExpiry = checkExpiredRound && name === 'sound' && id === 'x';
      if (testExpiry) {
        await allowRealFocus(page);
        await page.evaluate(() => {
          const events = window.socialRoundProbe.returnEvents = [];
          window.addEventListener('focus', event => events.push(['focus', event.isTrusted]));
          window.addEventListener('blur', event => events.push(['blur', event.isTrusted]));
          document.addEventListener('visibilitychange', event => events.push([document.visibilityState, event.isTrusted]));
        });
      }
      await openSite(page, dialog, id, expected, testExpiry ? async popup => {
        stage = 'sound / waiting for the file grant to expire on X';
        originalHandoffStatus = await dialog.getByRole('status').first().textContent();
        await allowRealFocus(popup);
        await popup.bringToFront();
        const started = Date.now();
        const roomIsAway = await page.evaluate(() => ({hidden: document.hidden, focused: document.hasFocus()}));
        await new Promise(resolve => setTimeout(resolve, 31500));
        const result = state.expiredReturn = {waitedMs: Date.now() - started, roomIsAway};
        const full = dialog.locator('[data-share-caption]');
        await full.waitFor({state: 'hidden', timeout: 5000});
        result.oldCaptionWithdrawn = true;
        result.statusWhileExpired = redacted(await dialog.getByRole('status').first().textContent());
        assert(await siteButton(dialog, 'bluesky').isHidden(), 'expired file authority withdraws outbound sites');
        result.eventsWhileAway = await page.evaluate(() => socialRoundProbe.returnEvents.length);
      } : undefined);
      if (testExpiry) {
        stage = 'sound / returning after the file grant expired';
        await page.bringToFront();
        const realReturn = await page.waitForFunction(from => socialRoundProbe.returnEvents
          .slice(from).some(([name, trusted]) => trusted && (name === 'focus' || name === 'visible')),
          state.expiredReturn.eventsWhileAway, {timeout: 2000}).then(() => true, () => false);
        state.expiredReturn.returnEvent = realReturn ? 'native' : 'not observed';
        state.expiredReturn.tabEvents = await page.evaluate(() => socialRoundProbe.returnEvents);
        assert(realReturn, 'Chrome did not deliver a trusted return event');
        let restored;
        try {
          restored = await verifyCaption(dialog, text, reference);
        } finally {
          state.expiredReturn.statusAfterReturn = redacted(await dialog.getByRole('status').first().textContent());
        }
        assert(restored.prepared === expected.prepared, 'return restores the original words and exact post link');
        await siteButton(dialog, 'bluesky').waitFor({state: 'visible'});
        state.expiredReturn.captionAndPostLinkRenewed = true;
      }
      state.opened.push(id);
      const progress = await snapshot(dialog);
      const publicSites = state.opened.filter(site => mainSites.includes(site));
      const next = mainSites[publicSites.length] ?? 'facebook';
      assert.deepEqual(progress.checked, publicSites);
      assert.equal(progress.next, next);
      if (mainSites.includes(id)) {
        if (!testExpiry) assert.equal(progress.focused, next);
        assert(progress.progress.includes(labels[id]) && progress.progress.includes(labels[next]), 'progress names the visited site and next destination');
      } else {
        assert(!progress.progress.includes(labels[id]), 'a private send does not advance the public round');
      }
      const firstDownload = name === 'sound' && (i === 0 || id === 'whatsapp');
      if (firstDownload) {
        const download = downloads.at(-1);
        assert(download, 'browser observed download');
        const filename = download.suggestedFilename();
        const signedSuffix = digest(file).slice(0, 12);
        assert(filename.includes('-' + signedSuffix + '.'), 'download has suffix from the signed selected media');
        const path = await download.path();
        const saved = await readFile(path);
        const promotedAudio = name === 'sound' && i === 0;
        if (promotedAudio) {
          assert.match(download.suggestedFilename(), /\.mp4$/i);
          state.convertedAudio = inspectMusicVideo(path);
        } else {
          assert(saved.equals(file), 'browser saved the exact prepared media bytes');
        }
        const status = originalHandoffStatus ?? await dialog.getByRole('status').first().textContent();
        assert(status.includes(download.suggestedFilename()),
          'guidance includes the saved file name');
        state.expectedAttachments.push({type: promotedAudio ? 'audio as MP4' : name, byteLength: saved.length, sha256: digest(saved)});
      }
      const downloadCount = name === 'sound' ? i >= 3 ? 2 : 1 : 0;
      assert.equal(downloads.length, downloadCount, 'each file is saved once for the round');
      if (downloadCount && !firstDownload) {
        const status = await dialog.getByRole('status').first().textContent();
        assert(status.includes(downloads.at(-1).suggestedFilename()), 'subsequent site is told which existing file to attach');
      }
      if (state.expiredReturn && id === 'bluesky') {
        assert.equal(downloads.length, 1, 'Bluesky uses the existing video after the new grant');
        state.expiredReturn.audioVideoStillDownloadedOnce = true;
      }
      if (expectedPicture) {
        await page.waitForFunction(count => socialRoundProbe.pictures.length === count, previousCopies + i + 1);
        assert.deepEqual(await page.evaluate(() => socialRoundProbe.pictures.at(-1)), expectedPicture,
          'the copied PNG holds the same decoded pixels as the selected JPEG');
        state.expectedAttachments.push({copyFor: id, pixelWidth: expectedPicture[0], pixelHeight: expectedPicture[1]});
      }
    }
    if (name === 'chat') {
      stage = name + ' / edit';
      const changed = 'The away side wins the ball back & pushes forward.';
      await dialog.locator('textarea').fill(changed);
      const updated = await verifyCaption(dialog, changed, reference);
      assert(updated.prepared !== expected.prepared, 'editing creates a new prepared message');
      assert(updated.link === expected.link, 'editing retains the exact selected chat post link');
      await siteButton(dialog, 'x').waitFor({state: 'visible'});
      assert.deepEqual((await snapshot(dialog)).checked, [], 'the changed text starts a new pass');
      assert.equal((await snapshot(dialog)).next, 'x');
      await openSite(page, dialog, 'x', updated);
      state.editResetsProgress = true;
    }
    if (width) {
      stage = name + ' / narrow viewport';
      assert(await dialog.evaluate(e => {
        const box = e.getBoundingClientRect();
        return box.left >= 0 && box.right <= innerWidth && e.scrollWidth <= e.clientWidth + 1;
      }), 'the round fits the narrow viewport without horizontal scrolling');
    }
    state.exactWordsAndLink = true;
    state.passed = true;
  } finally {
    page.off('download', onDownload);
    await dialog.getByRole('button', {name: 'Close', exact: true}).click({timeout: 2000}).catch(() => {});
  }
}

async function verifyPrivateVideo(guest, clipEntry, bytes) {
  stage = 'unplayed private video';
  const dialog = roomDialog(guest);
  const directLinks = request => {
    if (new URL(request.url()).pathname !== '/api/directory') return;
    if (request.method() === 'POST' && request.postDataJSON()?.action === 'direct-create') linkMinted++;
  };
  let linkMinted = 0;
  guest.on('request', directLinks);
  try {
    await clipEntry.waitFor();
    assert.equal(await clipEntry.getAttribute('data-local'), 'false', 'viewer has no local clip before pressing Send video');
    assert.equal(await guest.evaluate(() => socialRoundProbe.videoPlays), 0, 'viewer has not played a video');
    const send = clipEntry.locator('[data-action="send-video"]');
    await send.waitFor();
    await send.click();
    await dialog.getByRole('button', {name: 'Download media', exact: true}).waitFor({timeout: 15000});
    assert(await dialog.getByRole('heading', {name: 'Send video', exact: true}).isVisible());
    assert.equal(await dialog.locator('[data-share-caption]').textContent(), '');
    assert.equal(await dialog.locator('textarea').isVisible(), false);
    assert.equal(await dialog.locator('[data-social]').count(), 0);
    assert.deepEqual(await dialog.locator('[data-private-app]').evaluateAll(items =>
      items.map(item => item.dataset.privateApp)), ['whatsapp', 'messages', 'google-messages']);
    assert(await dialog.getByRole('button', {name: 'Share file', exact: true}).isHidden(), 'browser without a share sheet can download');
    const [download] = await Promise.all([
      guest.waitForEvent('download'), dialog.getByRole('button', {name: 'Download media', exact: true}).click(),
    ]);
    const saved = await readFile(await download.path());
    assert(saved.equals(bytes), 'download contains the exact signed video supplied by the other browser');
    assert.match(await dialog.getByRole('status').first().textContent(), /Check Downloads.*attach/);
    const [popup] = await Promise.all([
      guest.context().waitForEvent('page'), dialog.getByRole('button', {name: 'Open WhatsApp', exact: true}).click(),
    ]);
    try {
      await popup.waitForURL('https://web.whatsapp.com/', {waitUntil: 'domcontentloaded'});
      assert.equal(popup.url(), 'https://web.whatsapp.com/');
    } finally {
      await popup.close();
    }
    await dialog.getByRole('button', {name: 'Close', exact: true}).click();
    await guest.evaluate(() => { socialRoundProbe.simulateShareSheet = true; });
    await send.click();
    await dialog.getByRole('button', {name: 'Share file', exact: true}).click();
    await guest.waitForFunction(() => socialRoundProbe.shares.length === 1);
    const share = await guest.evaluate(() => socialRoundProbe.shares[0]);
    assert.deepEqual(share.keys, ['files']);
    assert.deepEqual(share.files, [{name: 'same-end-clip.mp4', sha256: digest(bytes)}]);
    assert.equal(await guest.evaluate(() => socialRoundProbe.videoPlays), 0, 'export does not start playback');
    assert.equal(linkMinted, 0, 'no invitation was minted by opening, downloading or handing off video');
    report.cases.video = {passed: true, returnedOriginalBytes: saved.length, sha256: digest(saved),
      noPlayback: true, linkMinted, desktopDownload: true, privateAppUrlHasNoPayload: true, shareSheetStubReceivedOnlyFile: true};
  } finally {
    guest.off('request', directLinks);
    await dialog.getByRole('button', {name: 'Close', exact: true}).click({timeout: 2000}).catch(() => {});
  }
}

try {
  temp = await mkdtemp(join(tmpdir(), 'same-end-social-round-'));
  const files = makeMedia(temp);
  const [video, picture, audio] = await Promise.all(Object.values(files).map(path => readFile(path)));
  const objects = clipObjects(video);
  stage = 'browser';
  const listen = (server, port) => new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  const reservation = createServer();
  await listen(reservation, 0);
  const port = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));
  const loopbackAlias = 'sameend.example.com';
  origin = 'http://' + loopbackAlias + ':' + port;
  control = createControlServer({...controlOptions, allowedOrigins: [origin]});
  await listen(control.server, port);
  // A reserved public-looking domain preserves X's URL weighting while all
  // application traffic resolves to our test server on loopback.
  for (const role of ['host', 'viewer']) browsers.push(await launchOwnedBrowser({
    executablePath, version, label: 'social-round-' + role, autoplayPolicy: 'user-gesture-required', headless: !checkExpiredRound,
    args: ['--host-resolver-rules=MAP ' + loopbackAlias + ' 127.0.0.1',
      '--unsafely-treat-insecure-origin-as-secure=' + origin, '--no-proxy-server'],
  }));
  const host = await (await fixtureContext(browsers[0], {width: 1280, height: 900})).newPage();
  const guest = await (await fixtureContext(browsers[1], {width: 390, height: 700})).newPage();
  for (const page of [host, guest]) {
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => report.errors.push(redacted(error)));
    await page.goto(origin);
  }
  stage = 'room';
  assert(await host.locator('#entry-export').isChecked(), 'the fresh sharer keeps the outside sharing default');
  await host.locator('#start-chat').click();
  assert(await host.locator('#clip-export-opt-in').isChecked(), 'room creation preserves the outside sharing default');
  await guest.locator('#join-video-auto').evaluate(input => { input.checked = false; });
  await host.waitForFunction(() => document.querySelector('#invite-output')?.value);
  await guest.locator('#invite-input').fill(await host.locator('#invite-output').inputValue());
  await guest.locator('#join').click();
  await Promise.all([ready(host), ready(guest)]);
  await guest.locator('#chat-text').fill(caption);
  await clickChatPost(guest);
  const post = (page, type, text = '') => page.locator(`#room-timeline > li[data-entry-type="${type}"]`).filter({hasText: text});
  await post(host, 'text', caption).waitFor();
  await verifyRound({
    page: guest, name: 'chat', entry: post(guest, 'text', caption), action: 'share-own', text: caption,
    reference: /^text:[A-Za-z0-9_-]{16}:[a-f\d-]{36}$/, width: 390,
  });
  stage = 'editor fixture';
  await host.evaluate(() => sameEndPilotTest.enableFixtureEditor());
  assert(await host.evaluate(async () => !!(await sameEndPilotTest.publishFixtureTranscript(
    'The winger sends a low cross into the area and the defenders clear it. The home side wins the ball back and starts a quick attack.',
    0, 9000
  ))?.signature), 'signed transcript published');
  const editor = post(host, 'commentary', 'A quick attack');
  await verifyRound({
    page: host, name: 'editor', entry: editor, action: 'share-editor', text: 'A quick attack.',
    reference: /^ai:[A-Za-z0-9_-]{43}:[A-Za-z0-9_-]{43}$/,
  });
  stage = 'clip fixture';
  // The generated JPEG and AAC fixture bytes are supplied below. Turn off the
  // supplementary source jobs to avoid a generated clip producing another still.
  await host.evaluate(() => {
    for (const id of ['clip-still-opt-in', 'clip-audio-opt-in']) {
      const input = document.getElementById(id);
      input.checked = false;
      input.dispatchEvent(new Event('change', {bubbles: true}));
    }
  });
  const clip = await host.evaluate(({objects, caption}) => sameEndPilotTest.publishFixtureClip(
    objects.map(({data, ...object}) => ({...object, bytes: Uint8Array.from(atob(data), c => c.charCodeAt(0))})), 4000, caption
  ), {objects, caption});
  assert(clip?.signature && clip.totalBytes === video.length, 'signed clip was published');
  const reference = `clip2:${clip.clipId}:${clip.sourceKey}:${clip.manifest.sha256}`;
  const clipPost = page => page.locator(`#room-timeline > li[data-entry-type="clip"][data-clip-id="${clip.clipId}"]`);
  await verifyPrivateVideo(guest, clipPost(guest), video);
  const clipEntry = clipPost(host);
  stage = 'image and audio fixtures';
  const publishAsset = (kind, data, metadata) => host.evaluate(({id, kind, data, metadata}) => sameEndPilotTest.publishFixtureAsset(
    id, kind, {...metadata, bytes: Uint8Array.from(atob(data), c => c.charCodeAt(0))}
  ), {id: clip.clipId, kind, data: data.toString('base64'), metadata});
  assert((await publishAsset('image', picture, {width: 320, height: 180, atMs: 2000}))?.signature, 'signed picture was published');
  assert((await publishAsset('audio', audio, {durationMs: 4000}))?.signature, 'signed sound was published');
  await host.setViewportSize({width: 390, height: 700});
  await verifyRound({
    page: host, name: 'picture', entry: clipEntry, action: 'share-clip', width: 390,
    format: 'Image at 2.0s', text: caption, reference, file: picture,
  });
  // The host has the video, so normal Share chooses the picture. Exercise the
  // same dialog's explicit representation chooser for the audio round.
  await verifyRound({
    page: host, name: 'sound', entry: clipEntry, action: 'share-clip', selectFormat: true,
    format: 'Audio excerpt', text: caption, reference, file: audio,
  });
} catch (error) {
  report.failure = {stage, reason: redacted(error)};
} finally {
  const audited = await Promise.all(browsers.map(browser => browser.close().catch(() => null)));
  report.cleanup = {passed: audited.length === 2 && audited.every(audit => audit?.passed),
    errors: audited.flatMap(audit => audit?.errors?.map(redacted) ?? [])};
  if (control?.server.listening) await control.close().catch(() => report.errors.push('control server cleanup failed'));
  if (temp) await rm(temp, {recursive: true, force: true});
}

report.passed = !report.failure && !report.errors.length && report.cleanup.passed
  && ['chat', 'editor', 'video', 'picture', 'sound'].every(name => report.cases[name]?.passed);
await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n', {mode: 0o600});
console.log(JSON.stringify(report));
if (!report.passed) process.exitCode = 1;
