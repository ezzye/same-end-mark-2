import assert from 'node:assert/strict';
import {observation, passiveCheckpoint, requirePost, playPost, assertNoPlaySinceNavigation, decodedAudioEvidence} from './social-feed-journey-observer.mjs';

// Read committed IDB rows from the real app. These are candidate resume bytes;
// only the peer engine's later authenticated metadata check establishes reuse.
export async function committedFeed(page, parent) {
 return page.evaluate(async parent => {
  const request = r => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  if (!(await indexedDB.databases()).some(db => db.name === 'same-end-social-feed-v1')) return {posts: [], pieces: []};
  const db = await request(indexedDB.open('same-end-social-feed-v1'));
  try {
   const ns = JSON.stringify([parent.roomId, parent.sourceKey]);
   const tx = db.transaction(['posts', 'pieces'], 'readonly');
   const complete = new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = tx.onerror = () => reject(tx.error); });
   const [posts, pieces] = await Promise.all(['posts', 'pieces'].map(name => request(tx.objectStore(name).getAll())));
   await complete;
   return {
    posts: posts.filter(row => row.ns === ns).map(row => ({id: row.id, record: row.record})),
    pieces: pieces.filter(row => row.ns === ns && row.id === parent.clipId).map(row => ({
     hash: row.hash, index: row.index, bytes: row.bytes.length, descriptor: row.descriptor, until: row.until,
    })),
   };
  } finally { db.close(); }
 }, parent);
}

export function installRecoveryOutage() {
 const peers = [], sockets = [];
 const PC = RTCPeerConnection, WS = WebSocket, send = RTCDataChannel.prototype.send;
 const state = window.__recoveryOutage = {enabled: false, allowance: 0, sent: 0, dropped: 0, disconnect() {
  for (const socket of sockets) socket.close();
  for (const peer of peers) peer.close();
 }};
 window.RTCPeerConnection = new Proxy(PC, {construct(target, args, newTarget) {
  const peer = Reflect.construct(target, args, newTarget); peers.push(peer); return peer;
 }});
 window.WebSocket = new Proxy(WS, {construct(target, args, newTarget) {
  const socket = Reflect.construct(target, args, newTarget); sockets.push(socket); return socket;
 }});
 RTCDataChannel.prototype.send = function(data) {
  if (state.enabled && /(?:^|-)slot-[01]$/.test(this.label) && typeof data !== 'string') {
   const length = data.byteLength;
   if (state.sent + length > state.allowance) { state.dropped += length; return; }
   state.sent += length;
  }
  return Reflect.apply(send, this, [data]);
 };
}

export async function runSocialFeedRecovery(ctx) {
 const {host, hostContext, viewerContext, invite, base, inputObjects, actualPost, prepareVideo,
  ready, wait, observePage, hash, sourcePlayable, inspectPlayingBlob, screenshot, result, scenario} = ctx;
 let viewer = ctx.viewer;
 const caption = 'Generated recovery test: moving colours and a tone remain the same saved post after an interruption.';
 const step = name => { result.evidence.recoveryStage = name; };
 if(scenario?.beforeRecovery)await scenario.beforeRecovery(viewer);
 step('publish');
 const card = await actualPost(host, viewer, inputObjects, caption);
 const poll = async (read, accept, timeout = 20000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) { const value = await read(); if (accept(value)) return value; await new Promise(resolve => setTimeout(resolve, 150)); }
  throw Error('Durable recovery condition timed out');
 };
 step('save-post');
 await poll(() => committedFeed(viewer, card), state => state.posts.some(p => p.id === card.clipId));
 await host.evaluate(() => Object.assign(window.__recoveryOutage, {enabled: true, allowance: 80000, sent: 0, dropped: 0}));
 step('prepare-partial');
 await prepareVideo(viewer, card.clipId);
 const before = await poll(() => committedFeed(viewer, card), state => state.pieces.some(p => {
  const d = JSON.parse(p.descriptor); return d.kind === 'media' && p.bytes === 16384 && d.lengthBytes > 65536;
 }));
 assert(before.pieces.length > 0, 'committed partial bytes required before closing page');
 const partialByHash = new Map();
 for (const piece of before.pieces) {
  const list = partialByHash.get(piece.hash) || []; list.push(piece); partialByHash.set(piece.hash, list);
 }
 const partial = [...partialByHash.values()].find(list => {
  const descriptor = JSON.parse(list[0].descriptor);
  return descriptor.kind === 'media' && list.reduce((sum, piece) => sum + piece.bytes, 0) < descriptor.lengthBytes;
 });
 assert(partial?.length, 'require an incomplete media object, not only complete-object persistence');
 step('observe-injected-bulk-loss');
 const outage = await poll(() => host.evaluate(() => ({sent: window.__recoveryOutage.sent, dropped: window.__recoveryOutage.dropped})), state => state.dropped > 0);
 assert(outage.dropped > 0, 'declared bulk loss must actually occur before disconnecting');
 result.evidence.recovery = {scope: 'one publisher, real page closure, all holders temporarily disconnected, same-origin IndexedDB retained', card: {clipId: card.clipId, manifestSha256: card.manifest.sha256}, outage, committedBefore: before};
 step('disconnect-holder-and-close-receiver');
 assert(outage.sent > 0, 'outage injection must follow real P2P data');
 if(scenario?.beforeClose)await scenario.beforeClose(viewer);
 await hostContext.setOffline(true);
 await host.evaluate(() => window.__recoveryOutage.disconnect());
 await viewer.close();
 viewer = await viewerContext.newPage(); observePage(viewer); ctx.setViewer(viewer);
 await viewer.goto(base, {waitUntil: 'load'}); await assertNoPlaySinceNavigation(viewer);
 await wait(viewer, () => !document.querySelector('#join')?.disabled);
 await viewer.evaluate(() => { document.querySelector('#join-video-auto').checked = true; });
 await viewer.fill('#invite-input', invite);
 step('restore-without-holder');
 await passiveCheckpoint(viewer, 'fresh page restores context without a holder', async () => {
  await viewer.click('#join');
  await requirePost(viewer, card.clipId, 'text', caption, 30000);
 }, 1200);
 const restored = await committedFeed(viewer, card);
 assert(await viewer.locator('#stream-video-auto').isChecked(), 'default automatic preparation remains on after reopen');
 assert.equal(restored.posts.filter(p => p.id === card.clipId).length, 1, 'one durable record per parent');
 assert.equal(restored.posts.find(p => p.id === card.clipId).record.parent.signature, card.signature, 'restore the same signed parent');
 for (const piece of partial) assert(restored.pieces.some(p => p.hash === piece.hash && p.index === piece.index && p.bytes === piece.bytes), 'committed piece lost after fresh-page restore');
 const missing = await observation(viewer);
 assert.equal(missing.posts.filter(p => p.id === card.clipId).length, 1);
 assert.equal(missing.observer.calls.length, 0, 'restoration must not attempt playback');
  const unavailable = await viewer.evaluate(id => {
   const card = window.sameEndPilotTest.sharedLinkState().clipRoom.cards.find(card => card.clipId === id);
   const row = [...document.querySelectorAll('li[data-clip-id]')].find(row => row.dataset.clipId === id);
   return {card, text: row?.innerText || '', peers: window.sameEndPilotTest.snapshot().peers};
  }, card.clipId);
  assert.equal(unavailable.peers, 0, 'the receiver must have no connected holder');
  assert.equal(unavailable.card.freshAvailabilityClaims, 0, 'stale holder claims must be cleared');
  assert(!unavailable.card.memory?.complete && !unavailable.card.disk?.indexed, 'partial candidates must not claim complete media');
  assert(unavailable.text.includes('Waiting for a peer to offer this video.'), 'a readable post must show the truthful waiting state');
  result.evidence.recovery = {scope: 'one publisher, real page closure, all holders temporarily disconnected, same-origin IndexedDB retained',card: {clipId: card.clipId, manifestSha256: card.manifest.sha256},outage,committedBefore: before,committedAfter: restored,missingHolder: missing,unavailable};
 result.checks.durableContextWithoutHolder = true;
 await screenshot(viewer, 'text', card.clipId);
 if(scenario?.whileMissing)await scenario.whileMissing(viewer,card);
 const callsBeforeReturn=(await observation(viewer)).observer.calls.length;
 await host.evaluate(() => { window.__recoveryOutage.enabled = false; });
 step('return-holder');
 const returnAt = Date.now(); await hostContext.setOffline(false);
 await Promise.all([ready(host), ready(viewer)]);
 if(scenario?.beforeRepair)await scenario.beforeRepair(viewer,card);
 try{await passiveCheckpoint(viewer, 'holder return and resumed preparation', async () => {
  await requirePost(viewer, card.clipId, 'video', caption, 60000);
 }, 800)}catch(error){if(scenario?.onRepairFailure)try{await Promise.race([scenario.onRepairFailure(viewer,card,partial),new Promise((_,reject)=>setTimeout(()=>reject(Error('repair failure evidence timeout')),3000))])}catch{result.evidence.repairFailureDetails={unavailable:true}}throw error}
 const wire = await viewer.evaluate(() => window.__recoveryWire.snapshot());
 assert.deepEqual(wire.errors, [], 'wire observer must parse the real request stream');
 const requests = wire.events.filter(event => event.type === 'request' && event.hash === partial[0].hash);
 assert(requests.length > 0, 'return must fetch the missing pieces of the interrupted object');
 for (const piece of partial) assert(!requests.some(request => request.index === piece.index), 'verified saved piece must not be requested again');
 const final = await observation(viewer);
 assert.equal(final.posts.filter(p => p.id === card.clipId).length, 1, 'holder return must repair one post');
 assert.equal(final.observer.calls.length,callsBeforeReturn,'repair must remain silent');
 if(scenario?.afterRepair)await scenario.afterRepair(viewer,card,final);
 step('explicit-play-recovered-post');
 if(scenario?.beforeAPlay)await scenario.beforeAPlay(viewer,card);
 const playback = await playPost(viewer, card.clipId, 'video');
 const decode = decodedAudioEvidence(playback.before, playback.after, 'clip-player');
 assert(decode.qualified, 'recovered video must show native AAC decoded-byte progress');
 const blob = await inspectPlayingBlob(viewer, 'video');
 assert.equal(blob.sha256, hash(sourcePlayable), 'played bytes must equal the original complete source');
 assert.equal(blob.videoCount, 1); assert.equal(blob.audioCount, 1);
 result.evidence.recovery.return = {elapsedMs: Date.now() - returnAt, reusedCandidateBytes: partial.reduce((sum, piece) => sum + piece.bytes, 0), skippedIndexes: partial.map(piece => piece.index), requests, wire, blob, decode, playback};
 result.checks.durablePartialReusedAcrossPageClose = true;
 result.checks.returningHolderRepairsSamePostSilently = true;
 result.checks.recoveredPostExplicitPlayback = true;
 if(scenario?.afterAPlay)await scenario.afterAPlay(viewer,card);
 await screenshot(viewer, 'video', card.clipId);
 return viewer;
}
