// Opt-in native Chrome journey. Run from apps/family-pilot after npm run build.
// Set STILL_REPORT_DIR to a new private evidence directory outside the checkout.
// STILL_FILM optionally names a prepared local MP4. STILL_ORIGIN=https://www.sameend.com
// requires EXPECTED_SOURCE to pin the deployed manifest and each room page.
// STILL_NARRATION optionally supplies local WAV, MP3, M4A, or Ogg speech for the
// generated source. Use STILL_TRANSCRIBE=1 to run local English recognition and
// STILL_EXPECT_QUOTE=1 to require attributed programme speech. STILL_EXPECT_WORDS
// can require a known phrase from the supplied narration.
// STILL_SEND_VIDEO=1 also downloads the same unplayed video on both peers.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {mkdir, readFile, stat, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {extname, join, resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createControlServer} from '../server.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';
import {openRoomSettings} from './room-settings-browser-controls.mjs';
import {postProgramme} from './programme-chat-browser-controls.mjs';

const {
  STILL_REPORT_DIR, STILL_ORIGIN, STILL_FILM, EXPECTED_SOURCE,
  STILL_TRANSCRIBE = '0', STILL_NARRATION, STILL_EXPECT_QUOTE = '0', STILL_EXPECT_WORDS,
  STILL_WAIT_MS = STILL_EXPECT_QUOTE === '1' ? '240000' : '190000', STILL_BRACKET_MS = '0',
  STILL_LINK_REJOIN = '0', STILL_SEND_VIDEO = '0',
  PILOT_BROWSER = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
} = process.env;
assert(STILL_REPORT_DIR, 'Set STILL_REPORT_DIR to a new evidence directory');
assert(!STILL_ORIGIN || STILL_ORIGIN === 'https://www.sameend.com', 'Unsupported public origin');
assert(!STILL_ORIGIN || /^[a-f0-9]{40}$/.test(EXPECTED_SOURCE || ''), 'Public test requires EXPECTED_SOURCE');
assert(!STILL_FILM || !STILL_NARRATION, 'Use only one source of programme audio');
assert(STILL_EXPECT_QUOTE !== '1' || STILL_TRANSCRIBE === '1', 'Quote evidence requires English transcription');
const stillWait = Number(STILL_WAIT_MS);
const bracketWait = Number(STILL_BRACKET_MS);
assert(Number.isInteger(stillWait) && stillWait >= 60_000 && stillWait <= 360_000);
assert(Number.isInteger(bracketWait) && bracketWait >= 0 && bracketWait <= 780_000);
const out = resolve(STILL_REPORT_DIR);
await mkdir(out, {mode: 0o700});
const report = {
  passed: false, mode: STILL_ORIGIN ? 'public' : 'local', sourceCommit: EXPECTED_SOURCE || null,
  programme: STILL_FILM ? 'local MP4' : 'generated moving scenes', startedAt: new Date().toISOString(),
  speech: {localEnabled: STILL_TRANSCRIBE === '1', knownNarration: !!STILL_NARRATION, quoteRequired: STILL_EXPECT_QUOTE === '1'},
  physicalViewer: false, separateNetworks: false, stages: [], checks: {}, errors: [],
};
const save = () => writeFile(join(out, 'result.json'), JSON.stringify(report, null, 2) + '\n', {mode: 0o600});
const stage = async name => {
  report.stages.push({name, at: new Date().toISOString()});
  await save();
  console.log(name);
};
const photoSelector = '#room-timeline > li[data-entry-type="programme-still"][data-still-id]';
const clipSelector = '#room-timeline > li[data-entry-type="clip"][data-clip-id]';
const shareSelector = '[data-action="share-programme-still"]';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const title = 'Same End programme still fixture ' + randomUUID().slice(0, 8);
const programmeTitle = STILL_FILM ? 'The Programme Photo Film' : 'The Programme Photo Test';
const handle = randomUUID();
const fixtureFile = STILL_FILM || STILL_NARRATION;
const fixtureLength = fixtureFile ? (await stat(fixtureFile)).size : 0;
const fixturePath = STILL_FILM ? '/programme.mp4' : '/narration';
const narrationMime = {'.wav':'audio/wav', '.mp3':'audio/mpeg', '.m4a':'audio/mp4', '.ogg':'audio/ogg'};
const fixtureMime = STILL_FILM ? 'video/mp4' : STILL_NARRATION ? narrationMime[extname(STILL_NARRATION).toLowerCase()] : undefined;
assert(!fixtureFile || (fixtureLength > 0 && fixtureMime), 'Expected a nonempty supported local media file');
const generated = `
<canvas width="960" height="540"></canvas>
${STILL_NARRATION ? '<audio src="/narration" preload="auto" loop></audio>' : ''}
<script>
 const context = document.querySelector('canvas').getContext('2d');
 let tick = 0;
 function paint() {
   const beat = Math.floor(tick / 4);
   for (let y = 0; y < 9; y++) for (let x = 0; x < 16; x++) {
     const hue = (x * 37 + y * 57 + beat * 81) % 360;
     context.fillStyle = 'hsl(' + hue + ' 70% ' + (35 + (x * 3 + y + beat) % 34) + '%)';
     context.fillRect(x * 60, y * 60, 60, 60);
   }
   context.beginPath(); context.fillStyle = '#fff6d6';
   context.arc(140 + tick * 13 % 680, 250, 84, 0, Math.PI * 2); context.fill();
   context.fillStyle = '#121733'; context.font = 'bold 35px sans-serif';
   context.fillText('Programme scene ' + beat, 60, 490);
   tick++;
 }
 paint();
 document.querySelector('button').onclick = async () => {
   const narration = document.querySelector('audio');
   if (narration) await narration.play();
   else {
     const audio = new AudioContext(); await audio.resume();
     const tone = audio.createOscillator(), gain = audio.createGain();
     tone.frequency.value = 440; gain.gain.value = .025;
     tone.connect(gain).connect(audio.destination); tone.start();
   }
   setInterval(paint, 125); window.sourceStarted = true;
   document.querySelector('button').hidden = true;
 };
</script>`;
const film = `
<video src="/programme.mp4" preload="auto" loop playsinline></video>
<script>
 document.querySelector('button').onclick = async () => {
   await document.querySelector('video').play();
   window.sourceStarted = true;
   document.querySelector('button').hidden = true;
 };
</script>`;
const source = createServer((request, response) => {
  if (request.url === '/' && request.method === 'GET') {
    response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store'});
    response.end(`<!doctype html><title>${title}</title><style>
      body{margin:0;background:#10131e} video,canvas{width:100vw;height:100vh;object-fit:contain}
      button{position:fixed;z-index:1;top:12px;left:12px}
      </style><button id="start-source">Start programme</button>${STILL_FILM ? film : generated}`);
    return;
  }
  if (!fixtureLength || request.url !== fixturePath || !['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(404).end();
    return;
  }
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range || '');
  const start = range ? (range[1] ? Number(range[1]) : Math.max(0, fixtureLength - Number(range[2]))) : 0;
  const end = range?.[1] && range[2] ? Math.min(Number(range[2]), fixtureLength - 1) : fixtureLength - 1;
  if ((request.headers.range && !range) || start < 0 || start > end) {
    response.writeHead(416, {'Content-Range': 'bytes */' + fixtureLength}).end();
    return;
  }
  response.writeHead(range ? 206 : 200, {
    'Content-Type': fixtureMime, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1,
    ...(range ? {'Content-Range': `bytes ${start}-${end}/${fixtureLength}`} : {}),
  });
  if (request.method === 'HEAD') response.end();
  else createReadStream(fixtureFile, {start, end}).on('error', () => response.destroy()).pipe(response);
});

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve('http://127.0.0.1:' + server.address().port));
  });
}

function observeHttp(page, host = false) {
  const controlPaths = new Set(['/api/directory', '/api/rooms', '/api/socket-ticket']);
  const counters = {fixtureRequests: 0, videoOrAudioResponses: 0, nonControlPosts: 0};
  let controlOrigin;
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.origin === sourceOrigin) counters.fixtureRequests++;
    if (request.method() === 'POST' && !controlPaths.has(url.pathname)) {
      if (host && url.origin === controlOrigin && url.pathname === '/api/programme-listing') {
        try {
          const body = request.postDataJSON();
          if (body.query === programmeTitle && Object.keys(body).sort().join(',') === 'hostToken,query,roomId') return;
        } catch { /* An unrecognized request counts as failure. */ }
      }
      counters.nonControlPosts++;
    }
  });
  page.on('response', response => {
    const url = new URL(response.url());
    if (response.ok() && url.pathname === '/api/config' && response.request().method() === 'GET') {
      controlOrigin = url.origin;
    }
    if (/^https?:/.test(response.url()) && /^(video|audio)\//i.test(response.headers()['content-type'] || '')) {
      counters.videoOrAudioResponses++;
    }
  });
  return counters;
}

async function observeRtc(context) {
  await context.addInitScript(() => {
    const probe = window.__programmeStillJourney = {cards: [], clipCards: new Map(), clipTimes: new Map(), opens: new Map(),
      frames: new Map(), jpegs: new Map(), videoPlays: 0};
    document.addEventListener('play', event => {
      if (event.target instanceof HTMLVideoElement &&
          (event.target.id === 'clip-player' || event.target.closest('dialog.selected-share'))) probe.videoPlays++;
    }, true);
    const createObjectURL = URL.createObjectURL.bind(URL), revokeObjectURL = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = object => {
      const url = createObjectURL(object);
      if (object instanceof Blob && object.type === 'image/jpeg') probe.jpegs.set(url, object);
      return url;
    };
    URL.revokeObjectURL = url => {
      probe.jpegs.delete(url);
      return revokeObjectURL(url);
    };
    const bind = channel => {
      channel.addEventListener('message', ({data}) => {
        if (typeof data === 'string') {
          try {
            const msg = JSON.parse(data);
            if (msg.type === 'programme-still-card' && probe.cards.length < 48) probe.cards.push(msg);
            if (msg.type === 'clip-card' && probe.clipTimes.size < 64) {
              probe.clipTimes.set(msg.clipId, msg.issuedAtMs);
              probe.clipCards.set(msg.clipId, msg);
            }
          } catch {}
        } else if (channel.label.startsWith('slot-') && data instanceof ArrayBuffer) {
          const frame = new DataView(data);
          if (frame.byteLength <= 5 || frame.getUint8(4) !== 0 || probe.frames.size >= 128) return;
          const key = channel.label + ':' + frame.getUint32(0);
          probe.frames.set(key, (probe.frames.get(key) || 0) + frame.byteLength - 5);
        }
      });
    };
    const send = RTCDataChannel.prototype.send;
    RTCDataChannel.prototype.send = function (data) {
      if (typeof data === 'string' && probe.opens.size < 128) {
        try {
          const msg = JSON.parse(data);
          if (msg.op === 'OPEN' && typeof msg.hash === 'string') probe.opens.set(msg.hash, 'slot-' + msg.slot + ':' + msg.g);
        } catch {}
      }
      return Reflect.apply(send, this, [data]);
    };
    window.RTCPeerConnection = new Proxy(RTCPeerConnection, {
      construct(target, args, newTarget) {
        const connection = Reflect.construct(target, args, newTarget);
        connection.addEventListener('datachannel', event => bind(event.channel));
        const create = connection.createDataChannel.bind(connection);
        connection.createDataChannel = (...options) => {
          const channel = create(...options);
          bind(channel);
          return channel;
        };
        return connection;
      },
    });
  });
}

async function newViewer(browser) {
  const context = await browser.newContext({viewport: {width: 412, height: 850}, isMobile: true, hasTouch: true});
  await observeRtc(context);
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  const http = observeHttp(page);
  await page.goto(origin);
  await verifyPage(page);
  await page.locator('details:has(> label > #join-video-auto) > summary').click();
  await page.locator('#join-video-auto').uncheck();
  assert(await page.locator('#join-pictures-auto').isChecked(), 'Picture preference should be on');
  return {page, http};
}

async function verifyPage(page) {
  if (!STILL_ORIGIN) return;
  const provenance = page.locator('meta[name="same-end-source-commit"]');
  assert(await provenance.getAttribute('content') === EXPECTED_SOURCE, 'Wrong deployed page provenance');
}

const ready = page => page.waitForFunction(() =>
  /[1-9]\d* chat connections? ready\./.test(document.querySelector('#chat-status')?.textContent || '') &&
  !document.querySelector('#chat-send')?.disabled, null, {timeout: 55_000});

async function joinViewer(page, link) {
  assert(new URL(link).origin === origin, 'Viewer invitation has unexpected origin');
  await page.goto(link, {waitUntil: 'domcontentloaded'});
  await verifyPage(page);
  const joinButton = page.locator('#join');
  if (await joinButton.isVisible() && await joinButton.isEnabled()) await joinButton.click();
  await ready(page);
  assert(!await page.locator('#stream-video-auto').isChecked(), 'Auto video was enabled after joining');
  assert(await page.locator('#clip-pictures-auto').isChecked(), 'Auto pictures were disabled after joining');
}

async function decodeCard(row) {
  return row.evaluate(async element => {
    const image = element.querySelector('img');
    if (!image?.complete || !image.naturalWidth || !image.src.startsWith('blob:')) throw Error('No decoded blob');
    const probe = window.__programmeStillJourney;
    const blob = probe.jpegs.get(image.src);
    if (!blob) throw Error('No JPEG registered for decoded object URL');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const card = probe?.cards.find(item => item.stillId === element.dataset.stillId);
    return {
      caption: element.querySelector('figcaption')?.textContent,
      bytes: bytes.length, mime: blob.type, jpeg: bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
      width: image.naturalWidth, height: image.naturalHeight,
      sha256: Array.from(digest, value => value.toString(16).padStart(2, '0')).join(''),
      offer: card,
      requestedObject: !!card && probe.opens.has(card.imageDescriptor.infoHash),
      peerObjectWireBytes: card && (probe.frames.get(probe.opens.get(card.imageDescriptor.infoHash)) || 0),
    };
  });
}

function requireSamePhoto(viewer, host) {
  assert(viewer.bytes > 0 && viewer.bytes <= 32 * 1024 && viewer.jpeg && viewer.mime === 'image/jpeg', 'Expected bounded JPEG');
  assert(viewer.sha256 === host.sha256 && viewer.bytes === host.bytes, 'Viewer and host JPEG differ');
  assert(!!viewer.caption && viewer.caption === host.caption, 'Viewer and host captions differ');
}

async function downloadShare(page, row, photo, offer) {
  await page.bringToFront();
  // Exercise the real destination controls without posting a private fixture anywhere.
  await page.evaluate(() => {
    window.__photoDestinations = [];
    window.__photoClipboardWrites = 0;
    Object.defineProperty(navigator, 'clipboard', {configurable:true,value:{
      async write(items) {
        for (const item of items) await item.getType('image/png');
        window.__photoClipboardWrites++;
      },
      async writeText() { window.__photoClipboardWrites++; },
    }});
    window.open = url => { window.__photoDestinations.push(String(url)); return null; };
    Object.defineProperty(navigator, 'share', {configurable:true, value:() => {
      window.__photoDestinations.push('native');
      return Promise.resolve();
    }});
  });
  const action = row.locator(shareSelector);
  assert.equal(await action.textContent(), 'Share');
  await action.click();
  const dialog = page.getByRole('dialog', {name:'Share selected media'});
  const shareCaption = dialog.locator('[data-share-caption]:visible');
  await shareCaption.waitFor({timeout: 15_000});
  const edit = dialog.getByRole('textbox', {name:'Caption',exact:true});
  assert.equal(await edit.inputValue(), photo.caption, 'The opened photo has the wrong caption');
  const words = await shareCaption.textContent();
  assert(words.startsWith(photo.caption), 'Share caption differs from published caption');
  const link = new URL(words.trim().split(/\s+/u).at(-1));
  const destination = new URLSearchParams(link.hash.slice(1));
  assert(link.origin === origin && link.pathname === '/' && !link.search &&
    destination.get('room') === offer.roomId && /^[A-Za-z0-9_-]{43}$/.test(destination.get('share') || '') &&
    destination.get('post') === 'still:' + offer.stillId + ':' + offer.sourceKey, 'Share link does not identify the exact still');
  const targets = dialog.getByRole('group', {name:'Sharing destinations'});
  const x = targets.locator('[data-social="x"]'), whatsapp = targets.locator('[data-social="whatsapp"]');
  assert(await x.isVisible() && await whatsapp.isVisible(), 'Expected the usual social destinations');
  assert.deepEqual(await page.evaluate(() => window.__photoDestinations), [], 'Opening Share launched a destination');
  assert.equal(await page.evaluate(() => window.__photoClipboardWrites),0,'Opening Share changed the clipboard');
  const edited = 'My pick from this programme.';
  await edit.fill(edited);
  await page.waitForFunction(text => document.querySelector('dialog[open] [data-share-caption]:not([hidden])')?.textContent.startsWith(text), edited);
  await whatsapp.click();
  const handoff = await page.evaluate(() => window.__photoDestinations);
  assert(handoff.length === 1 && new URL(handoff[0]).hostname === 'wa.me', 'Expected only the chosen WhatsApp intent');
  const message = new URL(handoff[0]).searchParams.get('text') || '';
  assert(message.startsWith(edited) && message.endsWith(link.href), 'Edited caption and exact room link did not reach the destination');
  assert.equal(await row.locator('figcaption').textContent(), photo.caption, 'Export edit changed the programme caption');
  const saveJpeg = dialog.getByRole('button', {name:'Download media',exact:true});
  const [download] = await Promise.all([
    page.waitForEvent('download', {timeout: 10_000}),
    saveJpeg.click(),
  ]);
  assert(!await download.failure(), 'JPEG download failed');
  const file = await readFile(await download.path());
  assert(file.length === photo.bytes && hash(file) === photo.sha256, 'Downloaded file differs from peer JPEG');
  return {file, link, dialog, saveJpeg, shareCaption};
}

async function downloadPrivateVideo(page, row, matchingFilename) {
  let issuedLinks = 0;
  const observeLink = request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/directory' &&
        request.postDataJSON()?.action === 'direct-create') issuedLinks++;
  };
  page.on('request', observeLink);
  try {
    await page.bringToFront();
    await row.locator('[data-action="send-video"]').click();
    const dialog = page.getByRole('dialog', {name: 'Send video'});
    if (matchingFilename) {
      const chooser = dialog.locator('select[data-share-representation]');
      const labels = await chooser.locator('option').allTextContents();
      const variant = matchingFilename.startsWith('same-end-smaller-clip') ? 'Smaller video excerpt' :
        labels.includes('Original video excerpt') ? 'Original video excerpt' : 'Video excerpt';
      assert(labels.includes(variant), 'Matching signed video format is unavailable');
      if (await chooser.locator('option:checked').textContent() !== variant)
        await chooser.selectOption({label: variant});
    }
    const save = dialog.getByRole('button', {name: 'Download media', exact: true});
    await save.waitFor({timeout: 20_000});
    assert(!(await dialog.locator('textarea').isVisible()) && (await dialog.locator('[data-social]').count()) === 0);
    assert.equal(await dialog.locator('[data-share-caption]').textContent(), '');
    assert.equal(issuedLinks, 0, 'The video export must not create a room link');
    const [download] = await Promise.all([page.waitForEvent('download'), save.click()]);
    assert(!await download.failure(), 'Video download failed');
    const file = await readFile(await download.path());
    assert.equal(await page.evaluate(() => window.__programmeStillJourney.videoPlays), 0, 'Export started video playback');
    await dialog.getByRole('button', {name: 'Close', exact: true}).click();
    return {file, filename: download.suggestedFilename()};
  } finally {
    page.off('request', observeLink);
  }
}

async function clipPositions(page, at) {
  return page.evaluate(({at, clipSelector, photoSelector}) => {
    const probe=window.__programmeStillJourney;
    const clipTimes=[...document.querySelectorAll(clipSelector)].map(row=>probe.clipTimes.get(row.dataset.clipId)).filter(Number.isFinite);
    const photos=[...document.querySelectorAll(photoSelector)].filter(row=>row.querySelector('img')?.naturalWidth).map(row=>
      probe.cards.find(card=>card.stillId===row.dataset.stillId)?.issuedAtMs).filter(Number.isFinite);
    return {
      before:clipTimes.some(time=>time<at),after:clipTimes.some(time=>time>at),
      signedClipsWithRows:clipTimes.length,decodedPhotoRows:photos.length,
      photoBetweenClipPublications:photos.some(photo=>clipTimes.some(clip=>clip<photo)&&clipTimes.some(clip=>clip>photo)),
    };
  }, {at,clipSelector,photoSelector});
}

let control, owned, host, viewer, lateViewer, sourceOrigin, origin;
try {
  await stage('Verify app and serve private fixture');
  if (STILL_ORIGIN) {
    const response = await fetch(STILL_ORIGIN + '/manifest.json', {cache: 'no-store', signal: AbortSignal.timeout(12000)});
    assert(response.ok && (await response.json()).sourceCommit === EXPECTED_SOURCE, 'Wrong deployed manifest provenance');
    origin = STILL_ORIGIN;
  } else {
    control = createControlServer({testMode: true, iceServers: [],
      programmeLookup: async () => ({status: 'empty', results: []})});
    origin = await listen(control.server);
    const bundle = await fetch(origin + '/app.js', {signal: AbortSignal.timeout(12000)});
    assert(bundle.ok, 'Build the local family-pilot bundle first');
    await bundle.body.cancel();
  }
  sourceOrigin = await listen(source);

  await stage('Open owned Chrome and start programme');
  const version = process.env.PILOT_VERSION || execFileSync(PILOT_BROWSER, ['--version'], {
    encoding: 'utf8', timeout: 12000, stdio: ['ignore', 'pipe', 'pipe'],
  }).trim().split(/\s+/).at(-1);
  owned = await launchOwnedBrowser({
    executablePath: PILOT_BROWSER, version, label: 'programme-still-peer', headless: false,
    autoplayPolicy: 'document-user-activation-required',
    args: ['--auto-select-tab-capture-source-by-title=' + title,
      '--allow-loopback-in-peer-connection', '--disable-features=WebRtcHideLocalIpsWithMdns'],
  });
  report.browser = owned.browser.version();
  const hostContext = owned.browser.contexts()[0];
  const sourcePage = await hostContext.newPage();
  await sourcePage.goto(sourceOrigin);
  await sourcePage.evaluate(({origin, handle}) =>
    navigator.mediaDevices.setCaptureHandleConfig({handle, permittedOrigins: [origin], exposeOrigin: true}), {origin, handle});
  await sourcePage.bringToFront();
  await sourcePage.locator('#start-source').click();
  await sourcePage.waitForFunction(() => {
    const media = document.querySelector('video, audio');
    return window.sourceStarted && (!media || media.currentTime > .3 && !media.muted);
  }, null, {timeout: 20000});

  host = await hostContext.newPage();
  host.setDefaultTimeout(12_000);
  const hostHttp = observeHttp(host, true);
  await observeRtc(host);
  await host.addInitScript(() => {
    const capture = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getDisplayMedia = async options => {
      const stream = await capture(options);
      window.__programmeCapture = stream;
      return stream;
    };
  });
  await host.goto(origin);
  await verifyPage(host);
  const guest = await newViewer(owned.browser);
  viewer = guest.page;

  await stage('Share programme tab in an unlisted room');
  await host.bringToFront();
  await host.locator('#share-create:enabled').waitFor({timeout: 30_000});
  await host.getByText('Hosting settings', {exact: true}).click();
  for (const id of ['entry-public', 'entry-cloud', 'entry-captions', 'entry-commentary']) {
    await host.locator('#' + id).uncheck();
  }
  await host.locator('#entry-score').setChecked(Boolean(STILL_FILM && bracketWait));
  await host.locator('#entry-transcript').setChecked(STILL_TRANSCRIBE === '1');
  assert(await host.locator('#entry-export').isChecked(), 'The fresh sharer keeps the outside sharing default');
  await host.locator('#share-create').click();
  await host.waitForFunction(() => !!document.querySelector('#invite-output')?.value, null, {timeout: 45_000});
  const programmeType = STILL_FILM ? 'film' : 'programme';
  await postProgramme(host, `We’re watching the ${programmeType} ${programmeTitle}`, programmeTitle);
  await host.waitForFunction(handle => window.__programmeCapture?.getVideoTracks()[0]?.getCaptureHandle?.()?.handle === handle,
    handle, {timeout: 15_000});
  await host.waitForFunction(() => document.querySelector('#room-visibility')?.textContent.includes('Off the homepage'),
    null, {timeout:25_000});
  report.capture = await host.evaluate(({sourceOrigin, handle}) => {
    const track = window.__programmeCapture.getVideoTracks()[0];
    const original = track.getCaptureHandle();
    return {
      liveTab: track.readyState === 'live' && track.getSettings().displaySurface === 'browser',
      captureHandleMatched: original.handle === handle && original.origin === sourceOrigin,
      sound: window.__programmeCapture.getAudioTracks()[0]?.readyState === 'live',
      unlisted: document.querySelector('#room-visibility')?.textContent.includes('Off the homepage'),
    };
  }, {sourceOrigin, handle});
  assert(report.capture.liveTab && report.capture.captureHandleMatched && report.capture.unlisted, 'Expected verified private tab capture');
  if (STILL_TRANSCRIBE === '1') {
    assert(report.capture.sound && await host.locator('#transcript-opt-in').isChecked(), 'Expected local transcription of captured tab audio');
  }
  const invite = await host.locator('#invite-output').inputValue();
  await joinViewer(viewer, invite);
  await ready(host);
  report.checks.privateJoin = true;
  report.checks.hostNamedProgrammeInChat = true;
  report.checks.videoPreparationOff = true;
  await viewer.bringToFront();

  await stage('Wait for standalone photo on mobile-sized peer');
  const quote = /In the programme, someone said, “[^”]+[.!]”/u;
  const captions = viewer.locator(photoSelector + ' figcaption:visible');
  const accepted = STILL_EXPECT_QUOTE === '1' ? captions.filter({hasText: quote}) : captions;
  const visiblePhoto = (STILL_EXPECT_WORDS ? accepted.filter({hasText: STILL_EXPECT_WORDS}) : accepted).first();
  await visiblePhoto.waitFor({timeout: stillWait});
  report.checks.peerPhotoRowVisible = true;
  const viewerCard = visiblePhoto.locator('xpath=ancestor::li[1]');
  const id = await viewerCard.getAttribute('data-still-id');
  assert(/^[A-Za-z0-9_-]{43}$/.test(id), 'Missing programme photo identity');
  const viewerPhoto = viewer.locator(photoSelector + '[data-still-id="' + id + '"]');
  const hostPhoto = host.locator(photoSelector + '[data-still-id="' + id + '"]');
  await hostPhoto.locator('figcaption:visible').waitFor();
  const received = await decodeCard(viewerPhoto);
  const original = await decodeCard(hostPhoto);
  requireSamePhoto(received, original);
  const offer = received.offer;
  assert(offer?.version === 'semk2-programme-still/1' && offer.stillId === id, 'No standalone signed offer on the data channel');
  assert(offer.imageDescriptor.sha256 === received.sha256 && offer.imageDescriptor.lengthBytes === received.bytes &&
    offer.caption === received.caption, 'Room offer differs from the rendered standalone JPEG');
  assert(received.requestedObject && received.peerObjectWireBytes >= received.bytes, 'No peer object transfer for the signed JPEG');
  await viewerPhoto.screenshot({path: join(out, 'viewer-card.png')});
  report.photo = {
    bytes: received.bytes, mime: received.mime, width: received.width, height: received.height, sha256: received.sha256,
    caption: received.caption, descriptorAndCaptionMatch: true, objectRequestedOverPeer: true,
    peerObjectWireBytes: received.peerObjectWireBytes, timeFromCaptureToPublishMs: offer.issuedAtMs - offer.capturedAtMs,
    isLocalSpeechQuote: quote.test(received.caption),
  };
  report.checks.peerJpeg = true;

  if (STILL_SEND_VIDEO === '1') {
    await stage('Download an unplayed clip privately on both peers');
    const send = viewer.locator(clipSelector + '[data-local="false"] [data-action="send-video"]:visible').first();
    await send.waitFor({timeout: stillWait});
    const id = await send.locator('xpath=ancestor::li[1]').getAttribute('data-clip-id');
    const signed = await viewer.evaluate(clip => window.__programmeStillJourney.clipCards.get(clip), id);
    assert(signed?.signature && signed.totalBytes > 0, 'The viewer received the signed clip metadata');
    const peer = await downloadPrivateVideo(viewer, viewer.locator(clipSelector + '[data-clip-id="' + id + '"]'));
    const source = await downloadPrivateVideo(host, host.locator(clipSelector + '[data-clip-id="' + id + '"]'), peer.filename);
    report.comparedVideoFiles = {peer: {bytes:peer.file.length,filename:peer.filename,sha256:hash(peer.file)},
      host: {bytes:source.file.length,filename:source.filename,sha256:hash(source.file)}, signedOriginalBytes:signed.totalBytes};
    assert.equal(peer.filename, source.filename, 'Both downloads must use the same signed file');
    assert(peer.file.equals(source.file), 'Peer and host bytes differ for the same signed file');
    if (!peer.filename.startsWith('same-end-smaller-clip')) {
      assert.equal(peer.file.length, signed.totalBytes);
      assert(peer.filename.includes(signed.manifest.sha256.slice(0, 12)), 'Filename should match signed manifest');
    }
    report.privateVideo = {bytes: peer.file.length, sha256: hash(peer.file), noPlayback: true, linkIssued: false};
  }

  await stage('Save the host JPEG and verify the caption and exact private photo link');
  const hostShare = await downloadShare(host, hostPhoto, original, offer);
  await writeFile(join(out, 'same-end-photo.jpg'), hostShare.file, {mode: 0o600});
  await hostShare.dialog.getByRole('button', {name: 'Close', exact: true}).click();
  report.hostShare = {sameJpeg: true, sameCaption: true, exactPrivatePhotoLink: true};

  await stage('Save the same JPEG as a viewer with host consent');
  const viewerShare = await downloadShare(viewer, viewerPhoto, received, offer);
  report.viewerShare = {sameJpeg: true, sameCaption: true, exactPrivatePhotoLink: true, externalPost: false};
  assert(await viewerShare.saveJpeg.isVisible(), 'Viewer handoff was not prepared before withdrawal');
  await stage('Withdraw host consent while viewer sharing is ready');
  await host.bringToFront();
  await openRoomSettings(host);
  await host.locator('#clip-export-opt-in').uncheck();
  await viewerShare.saveJpeg.waitFor({state: 'hidden', timeout: 8_000});
  assert(!await viewerShare.shareCaption.isVisible(), 'Viewer share caption remained ready after withdrawal');
  report.checks.viewerHandoffWithdrawn = true;
  if (await viewerShare.dialog.isVisible()) await viewerShare.dialog.getByRole('button', {name: 'Close', exact: true}).click();

  if (STILL_LINK_REJOIN === '1') {
    await stage('Open the exact still link in a fresh peer profile');
    const lateGuest = await newViewer(owned.browser);
    lateViewer = lateGuest.page;
    await joinViewer(lateViewer, viewerShare.link.href);
    const target = lateViewer.locator(photoSelector + '[data-still-id="' + id + '"][aria-current="true"]');
    await target.locator('figcaption:visible').waitFor({timeout: 35_000});
    requireSamePhoto(await decodeCard(target), original);
    assert(!lateGuest.http.fixtureRequests && !lateGuest.http.videoOrAudioResponses && !lateGuest.http.nonControlPosts,
      'Unexpected HTTP media or processing on late viewer');
    report.checks.exactLinkOpensPhoto = true;
  }

  if (bracketWait > 0) {
    await stage('Observe optional adjacent clip timing');
    const deadline = Date.now() + bracketWait;
    while (Date.now() < deadline && !(await clipPositions(viewer, offer.issuedAtMs)).photoBetweenClipPublications) await delay(750);
  }
  report.clipWitness = await clipPositions(viewer, offer.issuedAtMs);
  if(bracketWait) assert(report.clipWitness.photoBetweenClipPublications,
    'A decoded photo between two distinct signed clip publications was not observed');
  report.http = {host: hostHttp, viewer: guest.http};
  assert(!guest.http.fixtureRequests && !guest.http.videoOrAudioResponses &&
    !guest.http.nonControlPosts && !hostHttp.nonControlPosts, 'Unexpected HTTP media or processing');
  report.passed = true;
} catch (error) {
  // Never print a browser error or URL. Playwright errors can include capability links.
  const safeMessage = error?.code === 'ERR_ASSERTION' && !/https?:|#room=|\n/.test(error.message) ? error.message : undefined;
  report.errors.push({stage: report.stages.at(-1)?.name, name: error?.name || 'Error', message: safeMessage});
  if (host && viewer) {
    for (const [role,page] of [['host',host],['viewer',viewer]]) {
      report[role+'Observation'] = await page.evaluate(() => ({
        captions:[...document.querySelectorAll('li[data-entry-type="programme-still"] figcaption')].slice(0,6).map(e=>e.textContent.slice(0,165)),
        clipRows:document.querySelectorAll('li[data-entry-type="clip"]').length,
        clipOffers:window.__programmeStillJourney?.clipTimes.size,
        transcriptRows:document.querySelectorAll('li[data-entry-type="transcript"]').length,
        localWords:[...document.querySelectorAll('li[data-entry-type="transcript"]')].slice(0,2).map(e=>e.textContent.slice(0,170)),
        status:document.querySelector('#transcript-status')?.textContent?.slice(0,140),
      })).catch(()=>undefined);
    }
  }
  if (error?.audit) report.browserClose = {passed: error.audit.passed, errors: error.audit.errors?.length};
} finally {
  if (host && !host.isClosed()) {
    const stop = host.locator('#moments-stop-global');
    if (await stop.isVisible().catch(() => false)) await stop.click({timeout: 2000}).catch(() => {});
  }
  for (const page of [lateViewer, viewer, host]) {
    if (!page || page.isClosed()) continue;
    const leave = page.locator('#leave');
    if (await leave.isVisible().catch(() => false)) await leave.click({timeout: 2000}).catch(() => {});
  }
  if (owned) {
    const audit = await owned.close().catch(() => undefined);
    report.browserClose = {passed: audit?.passed === true, normalExit: audit?.exit?.code === 0 && audit.exit.signal === null,
      observedRemaining: audit?.remaining?.length, receipt: owned.evidencePaths.audit};
    if (!report.browserClose.passed) report.passed = false;
  }
  source.closeAllConnections();
  await new Promise(resolve => source.close(resolve));
  if (control) await control.close();
  report.finishedAt = new Date().toISOString();
  await save();
  console.log(JSON.stringify({passed: report.passed, stages: report.stages.map(entry => entry.name), errors: report.errors}));
  if (!report.passed) process.exitCode = 1;
}
