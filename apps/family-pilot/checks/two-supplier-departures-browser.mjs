import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp, readFile, rm, stat, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {dirname, isAbsolute, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {installClipResumeWireObserver} from './clip-resume-wire-observer.mjs';
import {
 chooseManualVideo, completeVideo, diskSnapshot, generatedFixture, getClip,
 itemDescriptors, joinRoom, movingPlayback, ready, state,
} from './clip-piece-browser-helpers.mjs';
import {acquireOwned, ownedRegularContext, settleCleanup} from './editorial-owned-acquire.mjs';
import {installObservedPreviewBlobs} from './observed-preview-blobs.mjs';
import {launchResourceBrowser} from './owned-resource-browser.mjs';
import {
 assertNoPlaySinceNavigation, installSocialFeedObserver, observation, playPost, requirePost,
} from './social-feed-journey-observer.mjs';

const app = process.env.PILOT_APP ?? process.cwd();
const {PILOT_BROWSER: executablePath, PILOT_VERSION: version, PILOT_REPORT: reportPath} = process.env;
assert([app, executablePath, reportPath].every(path => path && isAbsolute(path)) && version,
 'Use absolute PILOT_APP, PILOT_BROWSER and PILOT_REPORT paths and the exact PILOT_VERSION');
process.umask(0o077);
const reportDir = await stat(dirname(reportPath));
assert(reportDir.isDirectory() && reportDir.uid === process.getuid() && !(reportDir.mode & 0o077), 'Use a private report directory');

const limits = {pieceBytes: 16384, newFullPiecesPerDeparture: 2, bulkPrefixBytes: 72000, handoverMs: 40000, getToReadyMs: 100000};
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const iso = () => new Date().toISOString();
const clean = error => String(error?.message || error).split('\n')[0].replace(/(?:https?|wss?):\/\/\S+/g, '[URL]').replace(/[A-Za-z0-9_-]{26,}/g, '[id]').slice(0, 240);
const report = {
 startedAt: iso(), version, limits, errors: [], cleanup: [], checkpoints: [],
 scope: 'Four browser contexts on one Mac using loopback signalling and direct WebRTC. Two browser pages close during one continuous receiver Get. Genuine availability messages are delayed to introduce each next holder after the preceding attempt opens.',
};
const deadline = performance.now() + 230000;
const contexts = [], late = [], pages = {};
let control, browser, fixture, origin, card, room;

function stage(name) {
 report.stage = name;
 console.log(JSON.stringify({stage: name, at: iso()}));
}
const remaining = ms => Math.max(1, Math.min(ms, deadline - performance.now()));
const owned = (promise, ms, dispose) => acquireOwned(promise, remaining(ms), dispose,
 pending => late.push(pending.then(() => true, () => false)));
async function until(read, accept, label, ms = 15000) {
 const end = performance.now() + remaining(ms);
 while (performance.now() < end) {
  if (browser?.resources?.stop) throw Error('Browser resource guard stopped');
  const value = await read();
  if (accept(value)) return value;
  await new Promise(resolve => setTimeout(resolve, 75));
 }
 throw Error('Timed out waiting for ' + label);
}

// Delay genuine availability on the original chat channels. Only the latest
// full-copy advertisement on each channel is retained. Fragment advertisements
// made during preload are withheld until that holder is ready to advertise.
function installSupplierFixture() {
 const send = RTCDataChannel.prototype.send, held = new Map();
 let hold = false, allowance = Infinity, sent = 0, dropped = 0;
 window.__supplierFixture = {
  hold() {hold = true;},
  release() {
   hold = false;
   let released = 0;
   for (const [channel, raw] of held) if (channel.readyState === 'open') {
    Reflect.apply(send, channel, [raw]); released++;
   }
   held.clear();
   return released;
  },
  cap(bytes) {allowance = bytes; sent = 0; dropped = 0;},
  snapshot() {return {sent, dropped, heldChannels: [...held.keys()].filter(channel => channel.readyState === 'open').length};},
 };
 RTCDataChannel.prototype.send = function(data) {
  if (hold && typeof data === 'string' && /(?:^|-)room-chat-1$/.test(this.label)) {
   let type;
   try {type = JSON.parse(data)?.type;} catch {/* Pass unrelated traffic through. */}
   if (type === 'clip-have') {held.set(this, data); return;}
   if (type === 'clip-fragments') return;
  }
  if (allowance !== Infinity && typeof data !== 'string' && /(?:^|-)slot-[01]$/.test(this.label)) {
   if (dropped || sent + data.byteLength > allowance) {dropped += data.byteLength; return;}
   sent += data.byteLength;
  }
  return Reflect.apply(send, this, [data]);
 };
}
async function openPage(label, context) {
 const receiver = label === 'receiver';
 if (!context) {
  context = await owned(browser.browser.newContext({viewport: {width: 1280, height: 900}, serviceWorkers: 'block'}), 15000, c => c.close());
  contexts.push(context);
 }
 context.setDefaultTimeout(10000);
 await context.route('**/*', route => {
  const url = new URL(route.request().url());
  const httpMedia = url.protocol !== 'blob:' &&
   (route.request().resourceType() === 'media' || /\.(mp4|m4a|m4v|webm|wav)$/i.test(url.pathname));
  if (url.origin !== origin || httpMedia) {
   report.errors.push({type: 'blocked-http', label});
   return route.abort();
  }
  return route.continue();
 });
 await context.routeWebSocket('**/*', route => {
  const url = new URL(route.url());
  if (url.origin.replace(/^ws/, 'http') === origin && url.pathname === '/signal') return route.connectToServer();
  report.errors.push({type: 'blocked-websocket', label});
  return route.close();
 });
 if (receiver) {
  await installSocialFeedObserver(context);
  await context.addInitScript(installObservedPreviewBlobs);
 }
 await context.addInitScript({content: 'window.__wire=(' + installClipResumeWireObserver + ')();' +
  (receiver ? '' : '(' + installSupplierFixture + ')();')});
 const page = pages[label] = await owned(context.newPage(), 15000, p => p.close());
 page.on('pageerror', error => report.errors.push({type: 'pageerror', label, name: error.name}));
 await page.goto(origin, {waitUntil: 'load', timeout: 16000});
 await page.waitForFunction(() => !document.querySelector('#start-chat')?.disabled && !!window.sameEndPilotTest);
 return page;
}
const phase = (page, name) => page.evaluate(name => window.__wire.setPhase(name), name);
const wire = page => page.evaluate(() => window.__wire.snapshot());
const gate = page => page.evaluate(() => window.__supplierFixture.snapshot());
const putCap = page => page.evaluate(bytes => window.__supplierFixture.cap(bytes), limits.bulkPrefixBytes);
const key = ({hash, index}) => hash + ':' + index;

async function run(media, contracts) {
 stage('seed-four-joined-participants');
 const regular = ownedRegularContext(browser.browser);
 for (const page of regular.pages()) await page.close();
 const a = await openPage('A'), b = await openPage('B'), c = await openPage('C');
 const receiver = await openPage('receiver', regular);
 let navigations = 0;
 receiver.on('framenavigated', frame => {if (frame === receiver.mainFrame()) navigations++;});
 const documentStart = await receiver.evaluate(() => performance.timeOrigin);

 await a.click('#start-chat');
 await a.waitForFunction(() => !!document.querySelector('#invite-output')?.value);
 const invite = await a.locator('#invite-output').inputValue();
 const roomId = new URLSearchParams(new URL(invite).hash.slice(1)).get('room');
 room = control.rooms.get(roomId);
 assert(room && room.members.size === 1, 'Expected one initial room member');
 const aId = [...room.members.keys()][0];
 async function joinAndIdentify(page) {
  const former = new Set(room.members.keys());
  await chooseManualVideo(page);
  await joinRoom(page, invite, former.size);
  const [id, ...extras] = [...room.members.keys()].filter(id => !former.has(id));
  assert(id && extras.length === 0 && room.members.size === former.size + 1);
  return id;
 }
 const bId = await joinAndIdentify(b), cId = await joinAndIdentify(c);
 const receiverId = await joinAndIdentify(receiver);
 await Promise.all([ready(a, 3), ready(b, 3), ready(c, 3)]);
 await Promise.all([b, c].map(page => page.evaluate(() => window.__supplierFixture.hold())));
 await a.evaluate(() => {
  for (const id of ['clip-still-opt-in', 'clip-audio-opt-in', 'transcript-opt-in', 'commentary-opt-in', 'clip-caption-opt-in']) {
   const input = document.getElementById(id);
   input.checked = false;
   input.dispatchEvent(new Event('change', {bubbles: true}));
  }
 });
 const caption = 'This six-second sample shows a moving colour test pattern with a steady tone.';
 card = await a.evaluate(({objects, caption}) => window.sameEndPilotTest.publishFixtureClip(
  objects.map(({data, ...object}) => ({...object, bytes: Uint8Array.from(atob(data), char => char.charCodeAt(0))})), 6000, caption),
 {objects: media.objects, caption});
 contracts.validateClipCard(card, roomId, room.sourceKey);
 assert.equal(card.totalBytes, media.bytes);
 assert(media.parts.slice(1).every(part => part.length > 2 * limits.bulkPrefixBytes + limits.pieceBytes),
  'Each generated media object must have missing pieces after both capped prefixes');
 report.clip = {caption, manifestSha256: card.manifest.sha256, sha256: media.sha256, bytes: media.bytes};

 for (const [label, page] of [['B', b], ['C', c]]) {
  await getClip(page, card.clipId);
  const copy = await until(() => state(page, card.clipId), completeVideo, label + ' complete preload');
  assert.equal(copy.card.manifest.sha256, card.manifest.sha256);
  assert.deepEqual(itemDescriptors(copy).map(d => d.sha256), [card.manifest.sha256, ...media.parts.map(sha)]);
  await until(() => gate(page), value => value.heldChannels === 3, label + ' withheld full-copy advertisements');
 }
 await requirePost(receiver, card.clipId, 'text', caption);
 await until(() => state(receiver, card.clipId), value => value.card?.freshAvailabilityClaims === 1,
  'only A advertised to the receiver at Get');
 await assertNoPlaySinceNavigation(receiver);
 report.seed = {completeHolders: ['A', 'B', 'C'], receiverClaims: 1, members: room.members.size};

 const read = () => diskSnapshot(receiver, card);
 const isFullMedia = piece => piece.bytes.length === limits.pieceBytes && JSON.parse(piece.descriptor).kind === 'media';
 async function cappedPrefix(page, label, timeout) {
  const outage = await until(() => gate(page), value => value.dropped > 0, label + ' capped transfer', timeout);
  const snapshot = await wire(page);
  assert.deepEqual(snapshot.errors, []);
  const sent = snapshot.events.filter(event => event.type === 'piece' && event.phase === label);
  assert(sent.length >= limits.newFullPiecesPerDeparture, label + ' emitted too few complete piece frames');
  return {outage, sent, committed: disk => sent.every(piece => disk.pieces.some(row => key(row) === key(piece)))};
 }
 await putCap(a);
 await Promise.all([phase(receiver, 'A'), phase(a, 'A')]);
 stage('one-get-and-verified-prefix-from-A');
 const getAt = performance.now();
 await getClip(receiver, card.clipId);
 const prefixA = await cappedPrefix(a, 'A', 15000);
 const first = await until(read, value => prefixA.committed(value) && value.pieces.filter(isFullMedia).length >= limits.newFullPiecesPerDeparture,
  'verified media pieces from A');
 assert.deepEqual(first.stored, card, 'Receiver committed the original signed text post');
 const manifestBytes = Buffer.concat(first.pieces.filter(piece => piece.hash === card.manifest.infoHash)
  .sort((left, right) => left.index - right.index).map(piece => Buffer.from(piece.bytes)));
 assert.equal(sha(manifestBytes), card.manifest.sha256, 'Retained manifest does not match the signed card');
 const manifest = contracts.validateClipManifest(JSON.parse(manifestBytes), card);
 const originals = new Map([[card.manifest.infoHash, {descriptor: card.manifest, bytes: manifestBytes}]]);
 for (const descriptor of manifest.objects) {
  const bytes = media.parts[descriptor.sequence];
  assert.equal(sha(bytes), descriptor.sha256);
  originals.set(descriptor.infoHash, {descriptor, bytes});
 }
 const describe = pieces => pieces.map(piece => {
  const original = originals.get(piece.hash);
  assert(original, 'Unknown object in committed piece store');
  assert.deepEqual(JSON.parse(piece.descriptor), original.descriptor);
  const offset = piece.index * limits.pieceBytes;
  const bytes = Buffer.from(piece.bytes);
  assert(offset < original.bytes.length);
  assert.deepEqual(bytes, original.bytes.subarray(offset, offset + limits.pieceBytes));
  return {hash: piece.hash, index: piece.index, bytes: bytes.length, sha256: sha(bytes)};
 });
 const target = manifest.objects.find(descriptor => first.pieces.filter(piece => isFullMedia(piece) && piece.hash === descriptor.infoHash).length >= limits.newFullPiecesPerDeparture);
 assert(target, 'Expected the minimum prefix in one media object');
 report.targetObject = target;
 const targetPieces = Math.ceil(target.lengthBytes / limits.pieceBytes);
 const rangeEvents = (snapshot, type, name) => {
  assert.deepEqual(snapshot.errors, [], 'WebRTC wire evidence must parse without errors');
  return snapshot.events.filter(event => event.type === type && event.phase === name && originals.has(event.hash)).map(event => {
   const offset = event.index * limits.pieceBytes;
   assert.equal(event.offset, 0);
   assert(offset < originals.get(event.hash).bytes.length);
   assert.equal(event.length, Math.min(limits.pieceBytes, originals.get(event.hash).bytes.length - offset));
   return {hash: event.hash, index: event.index, bytes: event.length};
  });
 };
 const assertSamePost = async () => {
  const page = await assertNoPlaySinceNavigation(receiver);
  const posts = page.posts.filter(post => post.id === card.clipId);
  assert(posts.length === 1 && posts[0].text.includes(caption), 'Same useful text must remain in one post');
  assert(page.media.every(player => player.paused), 'Players must remain paused before deliberate Play');
  assert.equal(await receiver.evaluate(() => performance.timeOrigin), documentStart);
  assert.equal(navigations, 0, 'Receiver navigated during Get');
  assert(room.members.has(receiverId), 'Receiver room membership changed');
  assert(await receiver.evaluate(() => window.sameEndPilotTest.storyState().roomConnected), 'Receiver signalling continuity was lost');
  assert.equal(page.observer.clicks.filter(click => click.post === card.clipId && click.action === 'get').length, 1, 'Expected one trusted Get');
  return posts[0];
 };
 async function checkpoint(label, page, disk, outage, previous = []) {
  const pieces = describe(disk.pieces);
  const prior = new Set(previous.map(key));
  const newTarget = pieces.filter(piece => piece.hash === target.infoHash && piece.bytes === limits.pieceBytes && !prior.has(key(piece)));
  const supplied = rangeEvents(await wire(page), 'piece', label);
  const requests = rangeEvents(await wire(receiver), 'request', label);
  report.checkpoints.push({label, outage, pieces, requests, supplied, newTarget});
  assert.deepEqual(disk.stored, card);
  for (const piece of previous) assert.deepEqual(pieces.find(next => key(next) === key(piece)), piece, 'Retained verified bytes changed');
  assert(newTarget.length >= limits.newFullPiecesPerDeparture, label + ' must supply new verified pieces of the same object');
  assert(pieces.filter(piece => piece.hash === target.infoHash).length < targetPieces, 'Target must remain incomplete at departure');
  assert(newTarget.every(piece => supplied.some(event => key(event) === key(piece)) && requests.some(event => key(event) === key(piece))),
   'Every newly committed piece must match a real request and supplier send');
  assert(!requests.some(piece => prior.has(key(piece))), 'A successor re-requested a previously verified piece');
  assert(!supplied.some(piece => prior.has(key(piece))), 'A successor resent a previously verified piece');
  assert(!completeVideo(await state(receiver, card.clipId)), 'A partial receiver must not claim a complete copy');
  report.checkpoints.at(-1).post = await assertSamePost();
  return pieces;
 }
 const verifiedA = await checkpoint('A', a, first, prefixA.outage);

 async function depart(label, leaving, leavingId, successor, successorLabel, survivors) {
  stage('advertise-' + successorLabel + '-then-close-' + label);
  await phase(successor, successorLabel);
  const released = await successor.evaluate(() => window.__supplierFixture.release());
  assert(released >= 2, 'The successor did not release genuine availability on live links');
  const advertised = await until(() => state(receiver, card.clipId), value => value.card?.freshAvailabilityClaims === 2,
   'receiver sees preceding and successor holdings before departure', 5000);
  assert.deepEqual(rangeEvents(await wire(successor), 'piece', successorLabel), [],
   'The successor must begin supplying after its predecessor departs');
  const evidence = {departed: label, successor: successorLabel, released, claimsBefore: advertised.card.freshAvailabilityClaims};
  (report.departures ??= []).push(evidence);
  await phase(receiver, successorLabel);
  const closedAt = performance.now();
  await leaving.close();
  assert(leaving.isClosed());
  await until(async () => [...room.members.keys()], members => !members.includes(leavingId) &&
   members.length === survivors.length && survivors.every(id => members.includes(id)), label + ' removed from real room membership', 5000);
  evidence.remainingMembers = survivors.length;
  evidence.signalledDepartureMs = Math.round(performance.now() - closedAt);
  return closedAt;
 }

 await putCap(b);
 const aClosedAt = await depart('A', a, aId, b, 'B', [bId, cId, receiverId]);
 stage('same-get-verified-prefix-from-B');
 const prefixB = await cappedPrefix(b, 'B', limits.handoverMs - (performance.now() - aClosedAt));
 const keysA = new Set(verifiedA.map(key));
 const second = await until(read, value => prefixB.committed(value) && value.pieces.filter(piece => isFullMedia(piece) &&
  piece.hash === target.infoHash && !keysA.has(key(piece))).length >= limits.newFullPiecesPerDeparture,
 'new verified pieces of the same object from B', limits.handoverMs - (performance.now() - aClosedAt));
 report.departures.at(-1).progressMs = Math.round(performance.now() - aClosedAt);
 assert(report.departures.at(-1).progressMs <= limits.handoverMs, 'B handover exceeded the declared elapsed limit');
 const verifiedB = await checkpoint('B', b, second, prefixB.outage, verifiedA);

 const bClosedAt = await depart('B', b, bId, c, 'C', [cId, receiverId]);
 stage('same-get-completes-with-only-C');
 const readyState = await until(() => state(receiver, card.clipId), value => completeVideo(value) || value.viewer?.failedCount > 0,
  'one Get reaches ready or terminal failure with C', Math.min(limits.handoverMs, limits.getToReadyMs - (performance.now() - getAt)));
 report.final = {state: readyState, getToReadyMs: Math.round(performance.now() - getAt)};
 const requests = rangeEvents(await wire(receiver), 'request', 'C');
 const sent = rangeEvents(await wire(c), 'piece', 'C');
 const verifiedKeys = new Set(verifiedB.map(key)), missing = [];
 for (const [hash, {bytes}] of originals) for (let index = 0; index * limits.pieceBytes < bytes.length; index++) {
  if (!verifiedKeys.has(key({hash, index}))) missing.push({hash, index});
 }
 report.final.transfer = {requests, sent, missing};
 report.departures.at(-1).readyMs = Math.round(performance.now() - bClosedAt);
 assert(completeVideo(readyState), 'The same Get did not become ready after the second departure');
 assert(report.departures.at(-1).readyMs <= limits.handoverMs && report.final.getToReadyMs <= limits.getToReadyMs,
  'Get-to-ready or second handover exceeded the declared elapsed limit');
 assert.deepEqual(itemDescriptors(readyState).map(d => d.sha256), [card.manifest.sha256, ...manifest.objects.map(d => d.sha256)]);
 assert(missing.some(piece => piece.hash === target.infoHash), 'C must repair missing ranges of the same incomplete object');
 assert(!requests.some(piece => verifiedKeys.has(key(piece))), 'C re-requested a previously verified piece');
 assert(!sent.some(piece => verifiedKeys.has(key(piece))), 'C resent a previously verified piece');
 for (const piece of missing) assert(requests.some(event => key(event) === key(piece)) && sent.some(event => key(event) === key(piece)),
  'A missing signed piece was not requested from and supplied by C');
 report.final.postBeforePlay = await assertSamePost();

 stage('one-trusted-play');
 const playback = await playPost(receiver, card.clipId, 'video', 12000);
 const played = await movingPlayback(receiver);
 assert(played.width === 640 && played.height === 360 && played.changedPixels >= 12 && played.elapsed > 0.1,
  'Moving decoded video not established');
 assert.equal(played.blob.sha256, media.sha256, 'Played bytes differ from the signed original');
 assert.equal(played.blob.bytes, media.bytes);
 const final = await observation(receiver);
 assert.equal(final.observer.clicks.filter(click => click.post === card.clipId && click.action === 'play').length, 1);
 assert.equal(final.observer.calls.length, 1, 'Only the deliberate Play may reach native playback');
 report.playback = {...played, trustedClick: playback.click, nativeCall: playback.nativeCall, active: playback.active};
 assert.equal(navigations, 0);
 assert(room.members.has(receiverId) && room.members.has(cId) && room.members.size === 2);
 stage('complete');
}

try {
 process.chdir(app);
 for (const variable of ['PILOT_STATE_FILE', 'DEEPSEEK_API_KEY', 'OPENAI_API_KEY']) delete process.env[variable];
 const {createControlServer} = await import(pathToFileURL(join(app, 'server.mjs')).href);
 const {build} = createRequire(join(app, 'package.json'))('esbuild');
 const output = await build({entryPoints: ['src/clip-contract.ts'], bundle: true, platform: 'node', format: 'esm', write: false});
 const contracts = await import('data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].contents).toString('base64'));
 report.head = spawnSync('git', ['rev-parse', 'HEAD'], {encoding: 'utf8'}).stdout.trim();
 const bundleSha = async () => sha(await readFile('dist/app.js'));
 report.appSha256 = await bundleSha();
 fixture = await mkdtemp(join(tmpdir(), 'semk2-two-departures-'));
 const media = await generatedFixture(fixture);
 control = createControlServer({testMode: true, maxPeers: 4, iceServers: [], allowedOrigins: [], holderLookup: false});
 await new Promise((resolve, reject) => {control.server.once('error', reject); control.server.listen(0, '127.0.0.1', resolve);});
 origin = 'http://127.0.0.1:' + control.server.address().port;
 browser = await owned(launchResourceBrowser({
  executablePath, version, label: 'two-supplier-departures', autoplayPolicy: 'document-user-activation-required',
  args: ['--allow-loopback-in-peer-connection', '--disable-features=WebRtcHideLocalIpsWithMdns',
   '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
 }), 55000, value => value.close());
 await run(media, contracts);
 assert.equal(await bundleSha(), report.appSha256, 'App bundle changed during verification');
} catch (error) {
 report.failure = {stage: report.stage ?? 'setup', message: clean(error)};
 if (card && pages.receiver && !pages.receiver.isClosed()) {
  try {
   report.failureState = await state(pages.receiver, card.clipId);
   report.failureWire = await wire(pages.receiver);
  } catch {/* The last completed checkpoint remains available. */}
 }
} finally {
 async function cleanup(name, operation, ms = 8000) {
  const result = await settleCleanup(operation, ms);
  report.cleanup.push({name, status: result.status});
  if (result.status !== 'closed') report.errors.push({type: 'cleanup', name, status: result.status});
  return result.value;
 }
 for (const [name, page] of Object.entries(pages)) if (!page.isClosed()) await cleanup(name, () => page.close());
 for (const [index, context] of contexts.entries()) await cleanup('context-' + index, () => context.close());
 if (browser) report.resourceAudit = (await cleanup('owned Chromium', () => browser.close(), 55000))?.passed === true;
 if (control?.server.listening) await cleanup('control server', () => control.close());
 if (late.length) {
  const disposed = await cleanup('late resource acquisition', () => Promise.all(late), 55000);
  if (disposed?.some(ok => !ok)) report.errors.push({type: 'late-resource-cleanup'});
 }
 if (fixture) await cleanup('private generated media', () => rm(fixture, {recursive: true, force: true}));
 report.finishedAt = iso();
 report.passed = !report.failure && !report.errors.length && report.resourceAudit === true && report.stage === 'complete';
 await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n', {flag: 'wx', mode: 0o600});
 console.log(JSON.stringify({passed: report.passed, failure: report.failure, departures: report.departures, resourceAudit: report.resourceAudit, errors: report.errors}));
 if (!report.passed) process.exitCode = 1;
}
