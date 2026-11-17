import assert from 'node:assert/strict';
import {createHash, webcrypto} from 'node:crypto';
import test from 'node:test';
import {build} from 'esbuild';

Object.defineProperty(globalThis, 'crypto', {configurable:true, value:webcrypto});
const bundle = await build({
  stdin:{contents:`
    export {createSourceIdentity, randomKey} from './src/authority';
    export {signClipCard} from './src/clip-contract';
    export {createClipStillRoom} from './src/clip-still-room';
    export {buildObjectInfo} from './src/object-integrity';
    export {createRoomMessageBudget} from './src/room-message-budget';
  `, resolveDir:process.cwd(), loader:'ts'},
  bundle:true, write:false, platform:'node', format:'esm',
});
const {createSourceIdentity, randomKey, signClipCard, createClipStillRoom, buildObjectInfo, createRoomMessageBudget} =
  await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

// A baseline 1×1 grayscale JPEG with a zero DC coefficient and end-of-block AC code.
const oneCode = [1, ...Array(15).fill(0), 0];
const jpeg = Uint8Array.from([
  0xff, 0xd8,
  0xff, 0xdb, 0, 67, 0, ...Array(64).fill(1),
  0xff, 0xc0, 0, 11, 8, 0, 1, 0, 1, 1, 1, 0x11, 0,
  0xff, 0xc4, 0, 38, 0, ...oneCode, 0x10, ...oneCode,
  0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0, 0x3f, 0xff, 0xd9,
]);
const hash = (algorithm, bytes) => createHash(algorithm).update(bytes).digest('hex');

async function signedPicture() {
  const identity = await createSourceIdentity();
  const now = Date.now();
  const parent = await signClipCard({
    type:'clip-card', version:'semk2-clip/1', roomId:'room', sourceKey:identity.publicKey,
    clipId:randomKey(), caption:'Test picture', issuedAtMs:now, expiresAtMs:now+30000,
    durationMs:2000, totalBytes:100, objectCount:2,
    manifest:{
      kind:'init', track:'muxed', sequence:0, mediaStartMs:0, durationMs:0,
      mime:'application/vnd.same-end.clip+json', codecConfigId:'clip-manifest/1',
      lengthBytes:120, infoHash:'a'.repeat(40), sha256:'b'.repeat(64),
    },
  }, identity.privateKey);
  const context = {
    roomId:parent.roomId, sourceKey:parent.sourceKey, current:()=>true,
    peers:()=>['sender'], canForward:()=>true, changed(){}, card:()=>parent,
  };
  const producer = createClipStillRoom();
  producer.attach({...context, privateKey:identity.privateKey, send:()=>true, engine:{
    async put({bytes, ...metadata}) {
      const {info} = await buildObjectInfo(bytes);
      return {...metadata, lengthBytes:bytes.length, infoHash:hash('sha1', info), sha256:hash('sha256', bytes)};
    },
    drop(){},
  }});
  try {
    const picture = await producer.publish(parent, {bytes:jpeg,width:1,height:1,atMs:1}, new AbortController().signal);
    return {picture, context};
  } finally {
    producer.clear();
  }
}

test('a picture fetch begun before deletion or revocation cannot keep bytes or advertise', async t => {
  const {picture, context} = await signedPicture();
  for (const reason of ['delete local copies', 'revoke authority']) {
    await t.test(reason, async () => {
      let authorised = true;
      let allowFetch, retained = 0;
      const out = [], cache = new Map();
      const viewer = createClipStillRoom();
      viewer.attach({...context, send:(_, raw)=>{out.push(JSON.parse(raw));return true}, retained(){retained++}, engine:{
        async fetch(descriptor) {
          await new Promise(resolve=>{allowFetch=resolve});
          cache.set(descriptor.infoHash, jpeg);
          return jpeg.slice();
        },
        peek:id=>cache.has(id),
        drop:id=>cache.delete(id),
      }});
      try {
        viewer.receive('sender', JSON.stringify(picture));
        viewer.receive('sender', JSON.stringify({type:'clip-still-have',clipIds:[picture.clipId]}));
        const fetch = viewer.download(picture.clipId, new AbortController().signal, false, ()=>authorised);
        assert.equal(typeof allowFetch, 'function', 'fetch is in progress');
        if (reason === 'delete local copies') viewer.clearLocal();
        else authorised = false;
        allowFetch();
        await assert.rejects(fetch, {name:'AbortError'});
        assert.equal(retained, 0);
        assert.equal(viewer.hasLocal(picture.clipId), false);
        assert.equal(await viewer.authorizeObject(picture.imageDescriptor.infoHash), false);
        assert.deepEqual(out, []);
        assert.equal(cache.size, 0);
      } finally {
        viewer.clear();
      }
    });
  }
});

test('retained picture history leaves eight queue slots available to chat', () => {
  const budget = createRoomMessageBudget(()=>false, ()=>0);
  const picture = id => JSON.stringify({
    type:'source-retained-still/1',
    source:{member:'member', sourceKey:'source', generation:1},
    payload:{type:id%2===0?'clip-still-card':'clip-still-v2-card',id},
  });
  try {
    for (let id=0; id<56; id++) assert.equal(budget.send('peer', picture(id)), true);
    assert.equal(budget.send('peer', picture(56)), false);
    for (let id=0; id<8; id++) assert.equal(budget.send('peer', JSON.stringify({type:'room-text',text:`Chat ${id}`})), true);
    assert.equal(budget.inspect().frames, 64);
  } finally {
    budget.clear();
  }
});
