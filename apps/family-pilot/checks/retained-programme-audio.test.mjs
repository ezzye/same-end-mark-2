import test from 'node:test';import assert from 'node:assert/strict';import {webcrypto} from 'node:crypto';import {build} from 'esbuild';
globalThis.crypto??=webcrypto;
const built=await build({stdin:{contents:"export {createExperimentalNativeAudio} from './src/experimental-native-audio';export {createSharedRetainedBudget} from './src/shared-retained-budget';export {createRetainedProgrammeAudio} from './src/retained-programme-audio';export {signAudioRenditionHead} from './src/live-audio-rendition-contract';export {verifiedRenditionAudioView} from './src/live-audio-view';export {signAudioHead,LIVE_AUDIO_CONFIG,LIVE_AUDIO_MIME} from './src/live-audio-contract';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createExperimentalNativeAudio,createSharedRetainedBudget,createRetainedProgrammeAudio,signAudioRenditionHead,signAudioHead,LIVE_AUDIO_CONFIG,LIVE_AUDIO_MIME,verifiedRenditionAudioView}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const pair=await crypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']),key=Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url');
const map={timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000}, id=n=>n.toString(16).padStart(40,'0');
const payload=n=>new Uint8Array(100).fill(n),sha=async b=>Buffer.from(await crypto.subtle.digest('SHA-256',b)).toString('hex');
async function signed({first=1,last=2,sequence=1,now=100000,profile='aac48mono',recordingId='R'.repeat(43),epochId='E'.repeat(43),state='running',mapping=map}={}){const init=payload(0),media=[];for(let i=first;i<=last;i++)media.push([i,(i-1)*48000,48000,100,id(i+1),await sha(payload(i))]);const body={type:'live-audio-rendition-head',version:2,roomId:'room',sourceKey:key,recordingId,epochId,profile,sequence,issuedAtMs:now,expiresAtMs:now+15000,state,map:mapping,init:[100,id(1),await sha(init)],media};return signAudioRenditionHead(body,pair.privateKey)}
const envelope={maxBytesPerSecond:100,burstBytes:0,minFragmentSeconds:1};
const setup=(sourceEnvelope=envelope)=>{let t=100000;const ledger=createRetainedProgrammeAudio({roomId:'room',sourceKey:key,maxBytes:65536,maxEntries:20,maxDurationSeconds:60,sourceEnvelope,now:()=>t});return {ledger,setTime(v){t=v}}};
async function loaded(sourceEnvelope=envelope){const f=setup(sourceEnvelope);f.ledger.acceptHead(await signed());await f.ledger.append(0,payload(0));await f.ledger.append(1,payload(1));await f.ledger.append(2,payload(2));f.ledger.begin(.25);return f}

test('authenticates source heads and verified bytes and retains only local copies beyond expiry',async()=>{const f=setup(),h=await signed();const tampered=structuredClone(h);tampered.media[0][3]++;assert.throws(()=>f.ledger.acceptHead(tampered));f.ledger.acceptHead(h);await assert.rejects(f.ledger.append(0,payload(1)),/hash/);await f.ledger.append(0,payload(0));const data=payload(1);await f.ledger.append(1,data);data[0]=99;f.setTime(115000);assert.equal(f.ledger.read(1).bytes[0],1);assert.deepEqual(f.ledger.read(1).signedProof,h);await assert.rejects(f.ledger.append(2,payload(2)),/authorized/);assert.throws(()=>f.ledger.acceptHead(h));f.ledger.close()});

test('validates a real signed legacy head before retaining init and media',async()=>{const f=setup(),b0=payload(0),b1=payload(1);const descriptor=(n,b,digest)=>({kind:n?'media':'init',track:'audio',sequence:n,mediaStartMs:0,durationMs:n?1000:0,startTicks:0,durationTicks:n?48000:0,mime:LIVE_AUDIO_MIME,codecConfigId:LIVE_AUDIO_CONFIG,lengthBytes:b.length,infoHash:id(n+1),sha256:digest});const body={type:'live-audio-head',version:1,roomId:'room',sourceKey:key,epochId:'L'.repeat(43),sequence:1,issuedAtMs:100000,expiresAtMs:115000,state:'running',map,init:descriptor(0,b0,await sha(b0)),media:[descriptor(1,b1,await sha(b1))]};const h=await signAudioHead(body,pair.privateKey);f.ledger.acceptHead(h);await f.ledger.append(0,b0);await f.ledger.append(1,b1);f.ledger.begin(.5);assert.equal(f.ledger.status().profile,'legacy');assert.equal(f.ledger.read(1).bytes.length,100);f.ledger.close()});

test('rolling overlap is immutable and contiguous, with signed recording identity fixed',async()=>{const f=await loaded();const next=await signed({first:2,last:3,sequence:2});f.ledger.acceptHead(next);await f.ledger.append(3,payload(3));assert.equal(f.ledger.status().receivedEdge,3);const gap=await signed({first:5,last:6,sequence:3});assert.throws(()=>f.ledger.acceptHead(gap),/gap/);const other=await signed({first:3,last:4,sequence:3,recordingId:'Q'.repeat(43)});assert.throws(()=>f.ledger.acceptHead(other),/identity/);const conflict=structuredClone(next);conflict.sequence=3;conflict.media[0][5]=await sha(payload(9));const {signature,...body}=conflict;const changed=await signAudioRenditionHead(body,pair.privateKey);assert.throws(()=>f.ledger.acceptHead(changed),/Conflicting/);f.ledger.close()});

test('finite reservation protects unheard bytes and decreases as verified media arrives',async()=>{const f=await loaded();const lease=f.ledger.reserve({clipSeconds:2,maxBytesPerSecond:100,recoverySeconds:2,maxFragments:4});assert.equal(lease.ok,true);const before=f.ledger.status().reservedBytes;assert.throws(()=>f.ledger.advance(1),/reserved/);f.ledger.acceptHead(await signed({first:2,last:3,sequence:2}));await f.ledger.append(3,payload(3));assert(f.ledger.status().reservedBytes<before);assert(f.ledger.read(1));assert.equal(f.ledger.release(lease.lease),true);assert.equal(f.ledger.release(lease.lease),false);f.ledger.advance(2);assert.equal(f.ledger.read(1),undefined);assert(f.ledger.read(2));assert.equal(f.ledger.status().cursor,2);f.ledger.close()});

test('admission preview leaves the playing cursor free and reserve rechecks current state',async()=>{const f=await loaded();try{const budget=bounded();const before=f.ledger.status();const preview=f.ledger.previewReservation(budget);assert.equal(preview.ok,true);assert.deepEqual(f.ledger.status(),before);f.ledger.advance(1);assert.equal(f.ledger.status().cursor,1);const lease=f.ledger.reserve(budget);assert.equal(lease.ok,true);assert.throws(()=>f.ledger.advance(1.1),/reserved/);assert.equal(f.ledger.previewReservation(budget).reason,'already-reserved');assert.equal(f.ledger.release(lease.lease),true)}finally{f.ledger.close()}});

test('preview does not promise capacity after a newer signed receive window',async()=>{const ledger=createRetainedProgrammeAudio({roomId:'room',sourceKey:key,maxBytes:65536,maxEntries:7,maxDurationSeconds:60,sourceEnvelope:envelope,now:()=>100000});try{ledger.acceptHead(await signed());for(const sequence of [0,1,2])await ledger.append(sequence,payload(sequence));ledger.begin(.25);const budget=bounded(4);assert.equal(ledger.previewReservation(budget).ok,true);ledger.acceptHead(await signed({first:2,last:4,sequence:2}));const before=ledger.status();assert.equal(ledger.reserve(budget).reason,'insufficient-space');assert.deepEqual(ledger.status(),before);ledger.advance(.5);assert.equal(ledger.status().cursor,.5)}finally{ledger.close()}});

test('admission refuses unknown and insufficient capacity without moving the cursor',async()=>{const f=await loaded();const before=f.ledger.status();assert.equal(f.ledger.reserve({clipSeconds:NaN,maxBytesPerSecond:100,recoverySeconds:5,maxFragments:4}).reason,'unknown-budget');assert.equal(f.ledger.reserve({clipSeconds:59,maxBytesPerSecond:100,recoverySeconds:5,maxFragments:64}).reason,'insufficient-space');assert.equal(f.ledger.reserve({clipSeconds:2,maxBytesPerSecond:10000,recoverySeconds:2,maxFragments:4}).reason,'insufficient-space');assert.equal(f.ledger.status().cursor,before.cursor);assert(f.ledger.read(1));f.ledger.close()});

test('consistent head or consumed cursor advance survives hashing while close fences held hashes',async()=>{for(const action of ['head','advance','close']){const f=await loaded();f.ledger.acceptHead(await signed({first:2,last:3,sequence:2}));const later=await signed({first:2,last:4,sequence:3});const subtle=crypto.subtle,original=subtle.digest.bind(subtle);let release,entered;const started=new Promise(r=>entered=r),gate=new Promise(r=>release=r);Object.defineProperty(subtle,'digest',{configurable:true,value:async(...args)=>{entered();await gate;return original(...args)}});try{const pending=f.ledger.append(3,payload(3));await started;if(action==='head')f.ledger.acceptHead(later);else if(action==='advance')f.ledger.advance(.5);else f.ledger.close();release();if(action==='close')await assert.rejects(pending);else {assert.equal(await pending,true);assert.equal(f.ledger.read(3).bytes.length,100)}}finally{release?.();delete subtle.digest;f.ledger.close()}}});


test('retained and replay bytes never alias overridden slice or typed-array subclass input',async()=>{for(const mode of ['override','subclass']){const f=setup();f.ledger.acceptHead(await signed());await f.ledger.append(0,payload(0));class Aliasing extends Uint8Array {slice(){return this}}const input=mode==='subclass'?new Aliasing(payload(1)):payload(1);if(mode==='override')input.slice=()=>input;const subtle=crypto.subtle,original=subtle.digest.bind(subtle);let release,entered;const gate=new Promise(r=>release=r),started=new Promise(r=>entered=r);Object.defineProperty(subtle,'digest',{configurable:true,value:async(...args)=>{entered();await gate;return original(...args)}});try{const work=f.ledger.append(1,input);await started;input.fill(77);release();assert.equal(await work,true);input.fill(88);const first=f.ledger.read(1);assert.equal(first.bytes.constructor,Uint8Array);assert.equal(first.bytes[0],1);first.bytes.fill(66);assert.equal(f.ledger.read(1).bytes[0],1)}finally{release?.();delete subtle.digest;f.ledger.close()}}});

test('a held digest admits only one append flight, before another allocation or hash',async()=>{const f=setup();f.ledger.acceptHead(await signed());await f.ledger.append(0,payload(0));const subtle=crypto.subtle,original=subtle.digest.bind(subtle);let release,entered,calls=0;const gate=new Promise(r=>release=r),started=new Promise(r=>entered=r);Object.defineProperty(subtle,'digest',{configurable:true,value:async(...args)=>{calls++;entered();await gate;return original(...args)}});try{const first=f.ledger.append(1,payload(1));await started;let duplicateState='pending',copies=0;const duplicateInput=payload(1);duplicateInput.slice=()=>{copies++;return payload(1)};const duplicate=f.ledger.append(1,duplicateInput);void duplicate.then(()=>{duplicateState='resolved'},()=>{duplicateState='rejected'});await new Promise(r=>setImmediate(r));const beforeRelease=duplicateState,hashesBeforeRelease=calls,copiesBeforeRelease=copies;release();const results=await Promise.allSettled([first,duplicate]);assert.equal(beforeRelease,'rejected','second flight must reject before the first digest releases');assert.equal(hashesBeforeRelease,1,'second object must not be hashed');assert.equal(copiesBeforeRelease,0,'second object must not be copied');assert.equal(results[0].status,'fulfilled')}finally{release?.();delete subtle.digest;f.ledger.close()}});

test('oversized and sparse untrusted heads are rejected before oversized encoding or array traversal',async()=>{const f=setup(),h=await signed(),proto=TextEncoder.prototype,original=proto.encode;let hugeEncodes=0;proto.encode=function(s){if(typeof s==='string'&&s.length>4096)hugeEncodes++;return original.call(this,s)};try{const giant=structuredClone(h);giant.roomId='x'.repeat(100000);assert.throws(()=>f.ledger.acceptHead(giant));assert.equal(hugeEncodes,0,'unbounded strings must be rejected before serializing or encoding');let traversed=false;const sparse=[];sparse.length=100000;const trapped=new Proxy(sparse,{ownKeys(){traversed=true;throw Error('must not enumerate enormous arrays')}});const bad={...h,media:trapped};assert.throws(()=>f.ledger.acceptHead(bad));assert.equal(traversed,false,'reject array length before enumerating it');const property=structuredClone(h);property['x'.repeat(5000)]=1;assert.throws(()=>f.ledger.acceptHead(property));assert.equal(hugeEncodes,0)}finally{proto.encode=original;f.ledger.close()}});

// Source envelope is a caller-verified protocol assumption, not proof that an encoder enforces it.
const bounded=(maxFragments=4,maxBytesPerSecond=100)=>({clipSeconds:2,maxBytesPerSecond,recoverySeconds:2,maxFragments});
test('reservation refuses absent source ceilings and budgets below the configured source envelope',async()=>{for(const sourceEnvelope of [null]){const f=await loaded(sourceEnvelope);try{const result=f.ledger.reserve(bounded());assert.equal(result.ok,false);assert.match(result.reason,/unknown|source|bound/i)}finally{f.ledger.close()}}const f=await loaded();try{assert.equal(f.ledger.reserve(bounded(4,99)).ok,false);assert.equal(f.ledger.reserve(bounded(3,100)).ok,false);assert.equal(f.ledger.status().hasReservation,false)}finally{f.ledger.close()}});

test('admission reserves fragment slots and metadata as well as payload',async()=>{const f=await loaded();try{const lease=f.ledger.reserve(bounded(4));assert.equal(lease.ok,true);const h=await signed({first:2,last:7,sequence:2});assert.throws(()=>f.ledger.acceptHead(h),/bound|reserv|capacity|fragment/i);assert(f.ledger.read(1));assert(f.ledger.read(2));assert.equal(f.ledger.status().hasReservation,true);assert.equal(f.ledger.release(lease.lease),true)}finally{f.ledger.close()}});

test('an over-ceiling source fragment fails closed without evicting unread audio',async()=>{const f=await loaded();try{const lease=f.ledger.reserve(bounded(4,100));assert.equal(lease.ok,true);const h=await signed({first:2,last:3,sequence:2});const {signature,...body}=h;body.media[1][2]=24000;const faster=await signAudioRenditionHead(body,pair.privateKey);assert.throws(()=>f.ledger.acceptHead(faster),/bound|rate|ceiling|duration/i);assert(f.ledger.read(1));assert(f.ledger.read(2));assert.equal(f.ledger.status().cursor,.25)}finally{f.ledger.close()}});

test('signed ended epochs cannot resume and issued-at time cannot regress',async()=>{for(const action of ['terminal','issued']){const f=await loaded();try{if(action==='terminal'){f.ledger.acceptHead(await signed({first:2,last:3,sequence:2,state:'ended'}));const resumed=await signed({first:2,last:3,sequence:3,state:'running'});assert.throws(()=>f.ledger.acceptHead(resumed),/terminal|ended|state/i)}else{const old=await signed({first:2,last:3,sequence:2,now:99999});assert.throws(()=>f.ledger.acceptHead(old),/issued|time|regress/i)}}finally{f.ledger.close()}}});


test('known authenticated fragments must obey the configured source ceiling',async()=>{const f=setup({maxBytesPerSecond:99,burstBytes:0,minFragmentSeconds:1});try{const h=await signed();assert.throws(()=>f.ledger.acceptHead(h),/source|bound|rate|ceiling/i);assert.equal(f.ledger.status().entries,0)}finally{f.ledger.close()}});

test('typed-array proxies without genuine buffer slots are rejected before copying', async () => {
 const f = setup();
 try {
  f.ledger.acceptHead(await signed());
  await f.ledger.append(0, payload(0));
  const proxy = new Proxy(payload(1), {});
  await assert.rejects(f.ledger.append(1, proxy), /Invalid retained object/);
  assert.equal(f.ledger.read(1), undefined);
 } finally {
  f.ledger.close();
 }
});


test('a forged byteLength cannot bypass the bounded copy and hash limit', async () => {
    const fixture = setup();
    fixture.ledger.acceptHead(await signed());
    await fixture.ledger.append(0, payload(0));
    const oversized = new Uint8Array(600000).fill(1);
    Object.defineProperty(oversized, 'byteLength', {value: 100});
    const subtle = crypto.subtle;
    const original = subtle.digest.bind(subtle);
    let hashCalls = 0;
    Object.defineProperty(subtle, 'digest', {configurable: true, value: async (...args) => {
        hashCalls++;
        return original(...args);
    }});
    try {
        await assert.rejects(fixture.ledger.append(1, oversized), /length|size|bounded/i);
        assert.equal(hashCalls, 0, 'reject before allocating a copy or hashing oversized bytes');
        assert.equal(fixture.ledger.read(1), undefined);
    } finally {
        delete subtle.digest;
        fixture.ledger.close();
    }
});


test('a signed final head cannot extend its final sequence with another ended head', async () => {
    const fixture = await loaded();
    try {
        fixture.ledger.acceptHead(await signed({first: 2, last: 3, sequence: 2, state: 'ended'}));
        const before = fixture.ledger.status();
        const extension = await signed({first: 3, last: 4, sequence: 3, state: 'ended'});
        assert.throws(() => fixture.ledger.acceptHead(extension), /terminal|ended|final|state/i);
        assert.deepEqual(fixture.ledger.status(), before, 'rejection must not mutate the retained final state');
        await fixture.ledger.append(3, payload(3));
        assert.equal(fixture.ledger.status().receivedEdge, 3, 'already authorised final bytes remain ingestible');
        assert.equal(fixture.ledger.read(4), undefined);
    } finally {
        fixture.ledger.close();
    }
});

test('capacity admission includes retained identity, tail and current-window metadata', async () => {
    const initial = await signed({first: 100000000001, last: 100000000016});
    const {signature, ...body} = initial;
    body.roomId = 'r'.repeat(128);
    body.init[0] = 256000;
    for (const descriptor of body.media) descriptor[3] = 100000;
    const head = await signAudioRenditionHead(body, pair.privateKey);
    const view = verifiedRenditionAudioView(head);
    const bytes = value => Buffer.byteLength(JSON.stringify(value));
    const identity = {recordingId: view.recordingId, epochId: view.epochId, profile: view.profile, map: view.map, init: view.init};
    const objects = [view.init, ...view.media];
    // Minimum logical records: each object and its proof, the rolling window,
    // fixed identity and final descriptor. Ordinary JS overhead is additional.
    const minimum = objects.reduce((sum, descriptor) => sum + bytes(descriptor) + bytes(head) + 64, 0) +
        bytes(view.media) + bytes(identity) + bytes(view.media.at(-1)) + 128;
    assert(minimum > 65536 && minimum < 64 * 1024 * 1024, `fixture must exercise an admissible tight limit, got ${minimum}`);
    const ledger = createRetainedProgrammeAudio({roomId: head.roomId, sourceKey: key, maxBytes: minimum - 1,
        maxEntries: 20, maxDurationSeconds: 60, now: () => 100000});
    try {
        assert.throws(() => ledger.acceptHead(head), /capacity|limit|metadata/i);
        assert.equal(ledger.status().entries, 0, 'over-limit admission is atomic');
        assert.equal(ledger.status().metadataUsed, 0);
    } finally {
        ledger.close();
    }
});

test('advancing consumed playback during a future fragment hash preserves the valid ingest', async () => {
    for (const position of [1.5, 2]) {
        const fixture = await loaded();
        const nextHead = await signed({first: 2, last: 3, sequence: 2});
        const subtle = crypto.subtle;
        const original = subtle.digest.bind(subtle);
        let release, entered, pending;
        const started = new Promise(resolve => { entered = resolve; });
        const gate = new Promise(resolve => { release = resolve; });
        try {
            fixture.ledger.acceptHead(nextHead);
            Object.defineProperty(subtle, 'digest', {configurable: true, value: async (...args) => {
                entered();
                await gate;
                return original(...args);
            }});
            pending = fixture.ledger.append(3, payload(3));
            await started;
            fixture.ledger.advance(position);
            release();
            assert.equal(await pending, true);
            assert.equal(fixture.ledger.status().cursor, position);
            assert.equal(fixture.ledger.status().receivedEdge, 3);
            assert.equal(fixture.ledger.read(3).bytes[0], 3);
            assert(fixture.ledger.read(position === 2 ? 2 : 1), 'one consumed decoder pre-roll stays retained');
            if (position === 2) assert.equal(fixture.ledger.read(1), undefined);
        } finally {
            release?.();
            if (pending) await Promise.allSettled([pending]);
            delete subtle.digest;
            fixture.ledger.close();
        }
    }
});

test('reservation acquisition or release during a future hash recomputes capacity without discarding it', async () => {
    for (const action of ['reserve', 'release']) {
        const fixture = await loaded();
        const nextHead = await signed({first: 2, last: 3, sequence: 2});
        const budget = {clipSeconds: 2, maxBytesPerSecond: 100, recoverySeconds: 2, maxFragments: 4};
        let lease;
        if (action === 'release') {
            lease = fixture.ledger.reserve(budget);
            assert.equal(lease.ok, true);
        }
        fixture.ledger.acceptHead(nextHead);
        const subtle = crypto.subtle, original = subtle.digest.bind(subtle);
        let release, entered, pending;
        const started = new Promise(resolve => { entered = resolve; });
        const gate = new Promise(resolve => { release = resolve; });
        try {
            Object.defineProperty(subtle, 'digest', {configurable: true, value: async (...args) => {
                entered();
                await gate;
                return original(...args);
            }});
            pending = fixture.ledger.append(3, payload(3));
            await started;
            if (action === 'reserve') {
                lease = fixture.ledger.reserve(budget);
                assert.equal(lease.ok, true);
            } else {
                assert.equal(fixture.ledger.release(lease.lease), true);
            }
            release();
            assert.equal(await pending, true);
            assert.equal(fixture.ledger.status().cursor, .25);
            assert.equal(fixture.ledger.read(3).bytes[0], 3);
            assert(fixture.ledger.status().bytesUsed + fixture.ledger.status().metadataUsed + fixture.ledger.status().reservedBytes <= 65536);
        } finally {
            release?.();
            if (pending) await Promise.allSettled([pending]);
            delete subtle.digest;
            fixture.ledger.close();
        }
    }
});

test('verified tail is independently immutable with exact negative fractional common time',async()=>{
 const f=setup(),mapping={...map,firstCommonTicks:-123,commonTimescale:44100};
 try{
  f.ledger.acceptHead(await signed({mapping}));
  await f.ledger.append(0,payload(0));await f.ledger.append(1,payload(1));await f.ledger.append(2,payload(2));
  const before=f.ledger.status(),tail=f.ledger.verifiedTail();
  assert(Object.isFrozen(tail));assert(Object.isFrozen(tail.map));assert.equal(tail.endTicks,96000);
  assert.equal(BigInt(tail.sourceNumerator)*44100n,(2n*44100n-123n)*BigInt(tail.sourceDenominator));
  assert.throws(()=>{tail.sequence=99},TypeError);assert.throws(()=>{tail.map.firstCommonTicks=0},TypeError);
  const another=f.ledger.verifiedTail();assert.notEqual(another,tail);assert.notEqual(another.map,tail.map);
  assert.equal(another.sequence,2);assert.equal(another.map.firstCommonTicks,-123);assert.deepEqual(f.ledger.status(),before);
 }finally{f.ledger.close()}
});

test('shared claims reject aggregate overflow atomically and close idempotently',()=>{
 const pool=createSharedRetainedBudget(),a=pool.account(),b=pool.account();
 pool.replace([{account:a,bytes:64*1024*1024-10,entries:4090}]);
 assert.throws(()=>pool.replace([{account:b,bytes:11,entries:1}]),/capacity/);
 assert.throws(()=>pool.replace([{account:b,bytes:1,entries:7}]),/capacity/);
 assert.equal(pool.status().bytes,64*1024*1024-10);assert.equal(pool.status().entries,4090);
 pool.replace([{account:a,bytes:2,entries:1},{account:b,bytes:8,entries:2}]);
 assert.equal(pool.status().bytes,10);pool.close(a);pool.close(a);assert.equal(pool.status().bytes,8);pool.close(b);assert.equal(pool.status().bytes,0);
});
test('two ledgers account retained metadata and close without touching each other',async()=>{
 const sharedBudget=createSharedRetainedBudget(),options={roomId:'room',sourceKey:key,maxBytes:65536,maxEntries:20,maxDurationSeconds:60,sourceEnvelope:envelope,now:()=>100000,sharedBudget};
 const a=createRetainedProgrammeAudio(options),b=createRetainedProgrammeAudio(options),h=await signed();
 try{a.acceptHead(h);b.acceptHead(h);const both=sharedBudget.status();assert.equal(both.entries,6);assert(both.bytes>0);const flight=a.claimIncoming(0);await a.append(0,payload(0),undefined,flight);assert.equal(a.finishIncoming(flight),true);assert(sharedBudget.status().bytes>both.bytes);a.close();assert.equal(sharedBudget.status().entries,3);assert(b.currentHead());b.close();assert.equal(sharedBudget.status().bytes,0)}finally{a.close();b.close()}
});

test('inflight two-copy charge transfers only committed copy and remains through close',async()=>{
 const pool=createSharedRetainedBudget(),options={roomId:'room',sourceKey:key,maxBytes:65536,maxEntries:20,maxDurationSeconds:60,sourceEnvelope:envelope,now:()=>100000,sharedBudget:pool};
 const a=createRetainedProgrammeAudio(options);a.acceptHead(await signed());const base=pool.status().bytes,claim=a.claimIncoming(0),flightBytes=pool.status().bytes-base;assert(flightBytes>200);assert.throws(()=>a.claimIncoming(0),/flight/);
 await assert.rejects(a.append(0,payload(1),undefined,claim),/hash/);assert.equal(pool.status().bytes,base+flightBytes);
 await a.append(0,payload(0),undefined,claim);assert.equal(pool.status().bytes,base+flightBytes);a.close();assert.equal(pool.status().bytes,flightBytes-100);assert.equal(a.finishIncoming(claim),true);assert.equal(a.finishIncoming(claim),false);assert.equal(pool.status().bytes,0);
});
test('shared candidate admission and reservation cannot evict old audio',async()=>{
 const pool=createSharedRetainedBudget(),options={roomId:'room',sourceKey:key,maxBytes:65536,maxEntries:20,maxDurationSeconds:60,sourceEnvelope:envelope,now:()=>100000,sharedBudget:pool};
 const a=createRetainedProgrammeAudio(options),b=createRetainedProgrammeAudio(options);try{
  const h=await signed();a.acceptHead(h);let t=a.claimIncoming(0);await a.append(0,payload(0),undefined,t);a.finishIncoming(t);t=a.claimIncoming(1);await a.append(1,payload(1),undefined,t);a.finishIncoming(t);a.begin(.25);
  const held=pool.account();const current=pool.status();pool.replace([{account:held,bytes:64*1024*1024-current.bytes,entries:4096-current.entries}]);assert.throws(()=>b.acceptHead(h),/capacity/);assert.equal(a.status().cursor,.25);pool.close(held);const read=a.claimRead(1);assert(a.read(1,read));assert.throws(()=>a.read(1,read),/claim/);assert(a.finishIncoming(read));
  const lease=a.reserve(bounded());assert.equal(lease.ok,true);const reserved=pool.status().bytes;t=a.claimIncoming(2);assert(pool.status().bytes>reserved+200);await a.append(2,payload(2),undefined,t);a.finishIncoming(t);assert(pool.status().bytes<=reserved);assert(a.release(lease.lease));
 }finally{a.close();b.close()}
});

test('hash authorization abort retains flight until caller releases after settlement',async()=>{
 const pool=createSharedRetainedBudget(),a=createRetainedProgrammeAudio({roomId:'room',sourceKey:key,maxBytes:65536,maxEntries:20,maxDurationSeconds:60,sourceEnvelope:envelope,now:()=>100000,sharedBudget:pool});
 try{a.acceptHead(await signed());const before=pool.status().bytes,flight=a.claimIncoming(0),flightBytes=pool.status().bytes-before;await assert.rejects(a.append(0,payload(0),()=>{assert.equal(a.finishIncoming(flight),false);return false},flight),/superseded/);assert.equal(pool.status().bytes,before+flightBytes);assert.equal(a.finishIncoming(flight),true);assert.equal(pool.status().bytes,before)}finally{a.close()}
});
test('closing a saved hold while a transfer is pending does not free that transfer',async()=>{
 const pool=createSharedRetainedBudget(),a=createRetainedProgrammeAudio({roomId:'room',sourceKey:key,maxBytes:65536,maxEntries:20,maxDurationSeconds:60,sourceEnvelope:envelope,now:()=>100000,sharedBudget:pool});
 a.acceptHead(await signed());for(const n of [0,1]){const t=a.claimIncoming(n);await a.append(n,payload(n),undefined,t);a.finishIncoming(t)}a.begin(.25);const lease=a.reserve(bounded());assert(lease.ok);const beforeFlight=pool.status().bytes,flight=a.claimIncoming(2),charged=pool.status().bytes,flightBytes=charged-beforeFlight;assert(a.release(lease.lease));assert(pool.status().bytes<charged);a.close();assert.equal(pool.status().bytes,flightBytes);assert(a.finishIncoming(flight));assert.equal(pool.status().bytes,0);
});

test('incoming and init/media reads coexist in either acquisition order and retain exact charges on close',async()=>{
 for(const incomingFirst of [true,false]){
  const pool=createSharedRetainedBudget(),a=createRetainedProgrammeAudio({roomId:'room',sourceKey:key,maxBytes:65536,maxEntries:20,maxDurationSeconds:60,sourceEnvelope:envelope,now:()=>100000,sharedBudget:pool});
  a.acceptHead(await signed());for(const n of [0,1]){const t=a.claimIncoming(n);await a.append(n,payload(n),undefined,t);a.finishIncoming(t)}
  const stored=pool.status().bytes;let incoming,init,media;
  if(incomingFirst){incoming=a.claimIncoming(2);init=a.claimRead(0);media=a.claimRead(1)}else{init=a.claimRead(0);media=a.claimRead(1);incoming=a.claimIncoming(2)}
  const all=pool.status().bytes;assert(all>stored+400,'both copied proofs and descriptors are included');assert(a.read(0,init));assert(a.read(1,media));
  assert.throws(()=>a.claimRead(0),/read already/);assert.throws(()=>a.claimRead(1),/read already/);assert.throws(()=>a.claimIncoming(2),/already in flight/);
  await a.append(2,payload(2),undefined,incoming);assert.equal(pool.status().bytes,all);
  a.close();const afterClose=pool.status().bytes;assert(afterClose>300);assert(a.finishIncoming(init));assert(a.finishIncoming(media));assert(pool.status().bytes>100);assert(a.finishIncoming(incoming));assert.equal(pool.status().bytes,0);assert.equal(a.finishIncoming(incoming),false);
 }
});
test('a denied concurrent read or incoming claim cannot consume or release existing claims',async()=>{
 const pool=createSharedRetainedBudget(),a=createRetainedProgrammeAudio({roomId:'room',sourceKey:key,maxBytes:65536,maxEntries:20,maxDurationSeconds:60,sourceEnvelope:envelope,now:()=>100000,sharedBudget:pool});
 try{a.acceptHead(await signed());let t=a.claimIncoming(0);await a.append(0,payload(0),undefined,t);a.finishIncoming(t);
  const init=a.claimRead(0),held=pool.account(),free=64*1024*1024-pool.status().bytes;pool.replace([{account:held,bytes:free,entries:0}]);const charged=pool.status().bytes;
  assert.throws(()=>a.claimIncoming(1),/capacity/);assert.equal(pool.status().bytes,charged);assert(a.read(0,init));assert.equal(a.finishIncoming({}),false);assert.equal(pool.status().bytes,charged);
  pool.close(held);assert(a.finishIncoming(init));
 }finally{a.close()}
});

test('shared incoming claim fences reentrant clock close and nested claim without leaks',async()=>{
 for(const action of ['close','nested']){
  const pool=createSharedRetainedBudget();let trigger=false,nested=null,a;
  const clock=()=>{if(trigger){trigger=false;if(action==='close')a.close();else nested=a.claimIncoming(0)}return 100000};
  a=createRetainedProgrammeAudio({roomId:'room',sourceKey:key,maxBytes:65536,maxEntries:20,maxDurationSeconds:60,sourceEnvelope:envelope,now:clock,sharedBudget:pool});
  try{a.acceptHead(await signed());trigger=true;assert.throws(()=>a.claimIncoming(0),action==='close'?/closed/:/already in flight/);
   if(action==='close')assert.equal(pool.status().bytes,0);
   else{assert(nested);assert.equal(a.finishIncoming(nested),true);assert.equal(a.finishIncoming(nested),false)}
  }finally{a.close();if(nested)a.finishIncoming(nested)}assert.equal(pool.status().bytes,0);
 }
});
test('shared incoming claim rejects a head refresh performed inside the clock callback',async()=>{
 const pool=createSharedRetainedBudget();let trigger=false,a;const next=await signed({first:1,last:2,sequence:2,now:100001});
 const clock=()=>{if(trigger){trigger=false;a.acceptHead(next)}return 100001};
 a=createRetainedProgrammeAudio({roomId:'room',sourceKey:key,maxBytes:65536,maxEntries:20,maxDurationSeconds:60,sourceEnvelope:envelope,now:clock,sharedBudget:pool});
 try{a.acceptHead(await signed());trigger=true;assert.throws(()=>a.claimIncoming(0),/authorized/);const post=pool.status().bytes;const t=a.claimIncoming(0);assert(pool.status().bytes>post+200);assert(a.finishIncoming(t))}finally{a.close()}assert.equal(pool.status().bytes,0);
});
test('real native adapter keeps its additional copy charged until held append settles',async()=>{
 const previousMedia=globalThis.MediaSource,oldCreate=URL.createObjectURL,oldRevoke=URL.revokeObjectURL;
 class BufferFake extends EventTarget{updating=false;mode='';held=null;buffered={length:0};appendBuffer(v){this.held=v;this.updating=true} finish(){this.updating=false;this.dispatchEvent(new Event('updateend'))} abort(){this.updating=false;this.dispatchEvent(new Event('abort'))}}
 class MediaFake extends EventTarget{static instance;static isTypeSupported(){return true}readyState='open';buffer=new BufferFake();constructor(){super();MediaFake.instance=this}addSourceBuffer(){return this.buffer}}
 class AudioFake extends EventTarget{src='';paused=true;currentTime=0;buffered={length:0};disableRemotePlayback=false;pause(){} removeAttribute(){this.src=''}load(){}}
 globalThis.MediaSource=MediaFake;URL.createObjectURL=()=> 'blob:shared-test';URL.revokeObjectURL=()=>{};
 const pool=createSharedRetainedBudget(),a=createRetainedProgrammeAudio({roomId:'room',sourceKey:key,maxBytes:65536,maxEntries:20,maxDurationSeconds:60,sourceEnvelope:envelope,now:()=>100000,sharedBudget:pool});let native;
 try{a.acceptHead(await signed());const t=a.claimIncoming(0);await a.append(0,payload(0),undefined,t);a.finishIncoming(t);const base=pool.status().bytes,read=a.claimRead(0),charged=pool.status().bytes-base;assert(charged>200);const item=a.read(0,read);native=createExperimentalNativeAudio(new AudioFake(),'audio/mp4; codecs="mp4a.40.2"');const pending=native.append('init',0,item.bytes);for(let i=0;i<20&&!MediaFake.instance?.buffer.held;i++)await new Promise(r=>setTimeout(r,0));const held=MediaFake.instance.buffer.held;assert(held);assert.notEqual(held,item.bytes);assert.equal(pool.status().bytes,base+charged);MediaFake.instance.buffer.finish();await pending;assert.equal(pool.status().bytes,base+charged);await native.close();await native.whenSettled();assert(a.finishIncoming(read));assert.equal(pool.status().bytes,base)}finally{if(native)await native.close();a.close();globalThis.MediaSource=previousMedia;URL.createObjectURL=oldCreate;URL.revokeObjectURL=oldRevoke}
});
