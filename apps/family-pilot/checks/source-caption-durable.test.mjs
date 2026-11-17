import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {webcrypto, createHash} from 'node:crypto';
import {build} from 'esbuild';

Object.defineProperty(globalThis, 'crypto', {configurable: true, value: webcrypto});
const bundle = await build({
  stdin: {
    contents: `
      export {createSourceClipHub} from './src/source-clip-hub';
      export {createSourceIdentity, randomKey} from './src/authority';
      export {publisherPostCardDigest, publisherCaptionDigest, publisherRenditionDigest} from './src/publisher-post-card';
      export {signClipAudioProof} from './src/clip-caption-room';
      export {buildObjectInfo} from './src/object-integrity';
    `,
    resolveDir: process.cwd(), loader: 'ts',
  },
  bundle: true, platform: 'node', format: 'esm', write: false,
});
const {createSourceClipHub, createSourceIdentity, randomKey, publisherPostCardDigest,
  publisherCaptionDigest, publisherRenditionDigest, signClipAudioProof, buildObjectInfo} = await import(
    'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
  );

const hash = (algorithm, bytes) => createHash(algorithm).update(bytes).digest('hex');
const signal = () => new AbortController().signal;
function makeEngine(engines) {
  const cache = new Map();
  return {
    cache, has: id => cache.has(id), peek: id => cache.has(id), drop: id => cache.delete(id),
    async put(input) {
      const {bytes, ...metadata} = input;
      const {info} = await buildObjectInfo(bytes);
      const descriptor = {...metadata, lengthBytes: bytes.length,
        infoHash: hash('sha1', info), sha256: hash('sha256', bytes)};
      cache.set(descriptor.infoHash, bytes.slice());
      return descriptor;
    },
    async fetch(descriptor, peers, abort) {
      if (abort.aborted) throw Error('aborted');
      const bytes = peers.map(peer => engines.get(peer)?.cache.get(descriptor.infoHash)).find(Boolean);
      if (!bytes || hash('sha256', bytes) !== descriptor.sha256) throw Error('missing');
      cache.set(descriptor.infoHash, bytes.slice());
      return bytes.slice();
    },
  };
}
const input = (kind, sequence, bytes) => ({
  kind, track: 'muxed', sequence, mediaStartMs: 0, durationMs: sequence ? 2000 : 0,
  mime: 'video/mp4; codecs="avc1.42E01E"', codecConfigId: 'test', bytes,
});

async function fixture(renditionIndex=false) {
  const owner = await createSourceIdentity();
  const publisherIdentity = await createSourceIdentity();
  const source = {member: 'a'.repeat(64), sourceKey: publisherIdentity.publicKey, generation: 1};
  const roomId = 'caption-' + randomKey();
  const expiresAtMs = Date.now() + 120000;
  const engines = new Map(), wire = [];
  let peers = ['publisher', 'holder'], parentProof, captionProof, renditionProof;
  const parents=new Map(),captions=new Map();let latestClip;
  let holder;

  function makeHub(who, ownerKey = owner.publicKey) {
    const engine = makeEngine(engines);
    engines.set(who, engine);
    return createSourceClipHub({
      roomId, ownerKey, expiresAtMs, engine, current: () => true,
      peers: () => peers.filter(peer => peer !== who),
      send: (to, raw) => (wire.push({who, to, raw}), true),
      canForward: () => true,
      mayPublish: (_source, peer, local) => local ? who === 'publisher' : peer === 'publisher',
      committed: id => parents.get(id), committedCaption: id => captions.get(id),
      committedRendition: renditionIndex ? id => renditionProof?.entry.clipId===id ? renditionProof : undefined : undefined,
      changed() {}, added() {},
    });
  }
  const publisher = makeHub('publisher');
  holder = makeHub('holder');
  publisher.register(source, publisherIdentity.privateKey);
  holder.register(source);
  function drain() {
    let count = 0;
    while (wire.length) {
      if (++count > 1000) throw Error('message loop');
      const message = wire.shift();
      if (message.to === 'holder') holder.receive(message.who, message.raw);
      if (message.to === 'publisher') publisher.receive(message.who, message.raw);
    }
  }
  async function publish(captionText = 'A shot is described.') {
    const card = await publisher.publish(source, 'Original', [
      input('init', 0, Uint8Array.of(1, 2)), input('media', 1, Uint8Array.of(3, 4, 5)),
    ], 2000, signal());
    drain();
    const speech = await signClipAudioProof({
      type: 'clip-audio-transcript', version: 'semk2-clip-audio/1', roomId,
      sourceKey: source.sourceKey, clipId: card.clipId, manifestSha256: card.manifest.sha256,
      durationMs: 2000, sampleStartMs: 0, sampleEndMs: 2000,
      id: randomKey(), revision: 0, text: 'A shot and a goal.',
    }, publisherIdentity.privateKey, card);
    const caption = await publisher.publishCaption(source, card, {
      text: captionText, model: 'deepseek-flash',
      evidence: [{id: speech.id, revision: 0, quote: 'shot'}],
    }, [speech], () => true);
    drain();
    const now = Date.now();
    const entry = {...source, clipId: card.clipId, cardSha256: await publisherPostCardDigest(card),
      committedAtMs: now, expiresAtMs: card.expiresAtMs};
    parentProof = {entry, now};
    captionProof = {entry, now, captionSha256: await publisherCaptionDigest(caption)};
    latestClip=card.clipId;parents.set(latestClip,parentProof);captions.set(latestClip,captionProof);
    return {card, caption};
  }
  function reopen() {
    holder.clear();
    peers = ['holder'];
    holder = makeHub('holder');
    holder.register(source, undefined, true);
    return holder;
  }
  async function header(card, change) {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('same-end-temporary-clips-v1');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('clips-v2', change ? 'readwrite' : 'readonly');
        const store = tx.objectStore('clips-v2');
        const request = store.get([JSON.stringify([roomId, owner.publicKey, source.sourceKey]), card.clipId]);
        let value;
        request.onsuccess = () => {
          value = request.result;
          if (change) store.put(change(value));
        };
        tx.oncomplete = () => resolve(value);
        tx.onerror = () => reject(tx.error);
      });
    } finally { db.close(); }
  }
  return {
    owner, source, publisher, publish, drain, reopen, header,
    async small(card) { publisher.ready('holder'); holder.ready('publisher'); drain(); const envelope=await publisher.publishRendition(source,card,[input('init',0,Uint8Array.of(7)),input('media',1,Uint8Array.of(9))],2000,signal(),()=>true); drain(); renditionProof={...parentProof,renditionSha256:await publisherRenditionDigest(envelope)}; return envelope; },
    get holder() {return holder},
    get captionProof() {return captionProof},
    set captionProof(value) {captionProof = value;if(value)captions.set(latestClip,value);else captions.delete(latestClip)},
    setCaptionProof(id,value){if(value)captions.set(id,value);else captions.delete(id)},
    close() {publisher.clear(); holder.clear()},
  };
}

test('caption received before media is durably saved and needs a fresh matching commitment', async () => {
  const f = await fixture();
  try {
    await f.holder.enableStorage();
    const {card, caption} = await f.publish();
    assert.equal(f.holder.captions().length, 1, 'publisher caption arrived first');
    await f.holder.refreshCommitted();
    await f.holder.download(card.clipId, signal());
    assert.deepEqual((await f.header(card)).caption, caption, 'download settles the caption write');

    const savedProof = f.captionProof;
    f.captionProof = undefined;
    const reopened = f.reopen();
    await reopened.enableStorage();
    assert.equal(reopened.has(card.clipId), true);
    assert.equal(reopened.captions().length, 0, 'no caption commitment');
    f.captionProof = {...savedProof, captionSha256: '0'.repeat(64)};
    await reopened.refreshCommitted();
    assert.equal(reopened.captions().length, 0, 'wrong commitment');
    f.captionProof = savedProof;
    await reopened.refreshCommitted();
    assert.deepEqual(reopened.captions(), [caption]);
    f.captionProof = undefined;
    assert.equal(reopened.captions().length, 0, 'revocation hides restored context');
    f.captionProof = savedProof;
    assert.deepEqual([...((await reopened.readLocal(card.clipId, signal(), () => true))[1])], [3, 4, 5]);

    reopened.clear();
    await f.header(card, row => ({...row, caption: {...caption, text: 'Altered'}}));
    const tampered = f.reopen();
    await tampered.enableStorage();
    assert.equal(tampered.has(card.clipId), true, 'invalid optional caption leaves media intact');
    assert.equal(tampered.captions().length, 0);
    tampered.clear();
    await f.header(card, row => {const legacy = {...row}; delete legacy.caption; return legacy});
    const legacy = f.reopen();
    await legacy.enableStorage();
    assert.equal(legacy.has(card.clipId), true, 'legacy media copy remains playable');
    assert.equal(legacy.captions().length, 0);
  } finally { f.close() }
});

test('media received before caption is updated when the caption commitment arrives', async () => {
  const f = await fixture();
  try {
    await f.holder.enableStorage();
    const {card, caption} = await f.publish();
    const proof = f.captionProof;
    f.captionProof = undefined;
    await f.holder.refreshCommitted();
    await f.holder.download(card.clipId, signal());
    assert.equal((await f.header(card)).caption, undefined);
    f.captionProof = proof;
    await f.holder.refreshCommitted();
    assert.deepEqual((await f.header(card)).caption, caption, 'refresh settles late caption write');
    const reopened = f.reopen();
    await reopened.enableStorage();
    assert.deepEqual(reopened.captions(), [caption]);
  } finally { f.close() }
});

test('first caption commitment arriving during another caption reconciliation is saved',async()=>{
 const f=await fixture();
 try{
  await f.holder.enableStorage();
  const first=await f.publish('First description.'),firstProof=f.captionProof;f.setCaptionProof(first.card.clipId,undefined);
  const second=await f.publish('Second description.');
  await f.holder.refreshCommitted();await f.holder.download(first.card.clipId,signal());await f.holder.download(second.card.clipId,signal());
  assert.equal((await f.header(first.card)).caption,undefined);assert.deepEqual((await f.header(second.card)).caption,second.caption);
  const digest=crypto.subtle.digest.bind(crypto.subtle);let count=0,release,entered;
  const gate=new Promise(r=>release=r),started=new Promise(r=>entered=r);
  Object.defineProperty(crypto.subtle,'digest',{configurable:true,value:async(algorithm,data)=>{
   if(new TextDecoder().decode(data).includes('Second description.')&&++count===2){entered();await gate}
   return digest(algorithm,data);
  }});
  try{
   const oldRefresh=f.holder.refreshCommitted();await started;
   f.setCaptionProof(first.card.clipId,firstProof);const newRefresh=f.holder.refreshCommitted();
   release();await Promise.all([oldRefresh,newRefresh]);
   assert.deepEqual((await f.header(first.card)).caption,first.caption,'the incoming first commitment is reconciled');
  }finally{release();delete crypto.subtle.digest}
  const reopened=f.reopen();await reopened.enableStorage();
  assert.deepEqual(reopened.captionFor(first.card).caption,first.caption,'the exact committed caption survives the holder reopening');
 }finally{f.close()}
});

for (const change of ['close storage', 'replace commitment']) {
  test(`${change} during caption verification fences the delayed restore`, async () => {
    const f = await fixture();
    try {
      await f.holder.enableStorage();
      const {card} = await f.publish();
      await f.holder.refreshCommitted();
      await f.holder.download(card.clipId, signal());
      const proof = f.captionProof;
      f.captionProof = undefined;
      const reopened = f.reopen();
      assert.equal(reopened.has(card.clipId), false, 'same owner does not restore without opt-in');
      await reopened.enableStorage();
      f.captionProof = proof;

      const originalDigest = crypto.subtle.digest.bind(crypto.subtle);
      let release, entered;
      const started = new Promise(resolve => {entered = resolve});
      const gate = new Promise(resolve => {release = resolve});
      Object.defineProperty(crypto.subtle, 'digest', {configurable: true, value: async (algorithm, data) => {
        if (new TextDecoder().decode(data).includes('A shot is described.')) {
          entered();
          await gate;
        }
        return originalDigest(algorithm, data);
      }});
      try {
        const pending = reopened.refreshCommitted();
        await started;
        if (change === 'close storage') reopened.closeStorage();
        else f.captionProof = {...proof, captionSha256: '0'.repeat(64)};
        release();
        await pending;
        assert.equal(reopened.captions().length, 0, 'stale hash cannot restore a caption');
      } finally {
        release();
        delete crypto.subtle.digest;
      }
    } finally { f.close() }
  });
}

test('a saved caption cannot revive an orphaned media header', async () => {
  const f = await fixture();
  try {
    await f.holder.enableStorage();
    const {card} = await f.publish();
    await f.holder.refreshCommitted();
    await f.holder.download(card.clipId, signal());
    f.holder.clear();
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('same-end-temporary-clips-v1');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction('parts-v2', 'readwrite');
      // Delete only the selected clip's first part, leaving its header and caption.
      const request = tx.objectStore('parts-v2').openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        if (Array.isArray(cursor.primaryKey) && cursor.primaryKey[1] === card.clipId && cursor.primaryKey[2] === 0) cursor.delete();
        cursor.continue();
      };
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    const reopened = f.reopen();
    await reopened.enableStorage();
    assert.equal(reopened.has(card.clipId), false);
    assert.equal(reopened.captions().length, 0);
  } finally { f.close() }
});


test('targeted caption read preserves restored commitment admission and live revocation',async()=>{
 const f=await fixture();try{
  await f.holder.enableStorage();const {card,caption}=await f.publish();await f.holder.refreshCommitted();await f.holder.download(card.clipId,signal());
  const reopened=f.reopen();await reopened.enableStorage();assert.deepEqual(reopened.captionFor(card).caption,caption);
  const proof=f.captionProof;f.captionProof=undefined;assert.equal(reopened.captionFor(card).caption,undefined);
  f.captionProof=proof;assert.deepEqual(reopened.captionFor(card).caption,caption);
  const detached=reopened.captionFor(card);detached.caption.text='Display copy only';assert.deepEqual(reopened.captionFor(card).caption,caption);
 }finally{f.close()}
});


test('committed caption follows a verified small-only copy across a return', async () => {
 const f=await fixture(true);
 try {
  await f.holder.enableStorage(); const {card,caption}=await f.publish(); const small=await f.small(card);
  f.holder.discover([f.captionProof.entry]); await f.holder.refreshCommitted();
  const proof=f.captionProof; f.captionProof=undefined;
  await f.holder.download(small.child.clipId,signal()); await f.holder.refreshCommitted();
  assert.equal((await f.header(small.child)).caption,undefined);
  f.captionProof=proof; await f.holder.refreshCommitted();
  assert.deepEqual((await f.header(small.child)).caption,caption);
  assert.equal(f.holder.has(card.clipId),false);
  const reopened=f.reopen(); await reopened.enableStorage(); await reopened.refreshCommitted();
  assert.equal(reopened.has(small.child.clipId),true);
  assert.deepEqual(reopened.captionFor(card).caption,caption);
  f.captionProof=undefined; assert.equal(reopened.captionFor(card).caption,undefined);
 } finally { f.close(); }
});
