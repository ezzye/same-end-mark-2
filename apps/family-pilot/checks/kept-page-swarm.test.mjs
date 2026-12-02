import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createHash} from 'node:crypto';
import * as auth from '../page-manifest.mjs';
const bundled=await build({stdin:{contents:"export * from './src/kept-page-store';export * from './src/kept-page-replica';",resolveDir:process.cwd()},
 bundle:true,platform:'node',format:'esm',write:false});
const {createMemoryKeptPageStore,createKeptPageReplica}=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(read,ms=8000){const end=Date.now()+ms;while(Date.now()<end){if(await read())return;await sleep(10);}assert.fail('condition timed out');}
const hash=(bytes,algo='sha256')=>createHash(algo).update(bytes).digest('hex');
const PART=256*1024, PART_MS=40;

/** A real page with one 12-part video, a sharer, readers with real replicas, and links that carry one part at a time. */
async function room(t,names,holders,options={}){
  const pair=await crypto.subtle.generateKey('Ed25519',false,['sign','verify']);
  const source=Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url'),roomId=await auth.pageRoomId(source);
  const parts=(options.partSizes??Array(12).fill(PART)).map((size,i)=>new Uint8Array(size).fill(i+1)),hashes=parts.map(p=>hash(p));
  const words=new TextEncoder().encode('the film');
  const order=options.order?.(hashes)??hashes;
  const page=await auth.signPageManifest({entries:[{id:'film',kind:'clip',hash:hash(words),kept:false,sessionId:null,assets:order}],roomId,revision:1,previousHash:null},pair.privateKey);
  const cache=new Map(),replicas={},stores={},served=[],started=[],cancelled=[],headReads={},here=new Set(names),uploads=new Map(),jobs=new Set();
  const later=fn=>{const timer=setTimeout(()=>{jobs.delete(timer);fn();},0);jobs.add(timer);};
  for(const id of names){
    stores[id]=createMemoryKeptPageStore();
    const engine={
      async put(input){const {bytes,...rest}=input,h=hash(bytes,'sha1'),d={...rest,infoHash:h,sha256:hash(bytes),lengthBytes:bytes.length};cache.set(id+h,{descriptor:d,bytes});return d;},
      async fetch(d,[from],signal,_progress,_resume,_observe,keptPage){
        await options.resume?.({id,from,d,renewAfterWait:keptPage?.renewAfterWait,replicas});
        if(d.lengthBytes>PART/2)started.push(from);
        // Each holder uploads one part at a time, as one data channel does.
        const turn=(uploads.get(from)??Promise.resolve()).then(()=>sleep(d.lengthBytes>PART/2?PART_MS:1));
        uploads.set(from,turn);await turn;
        if(signal?.aborted){cancelled.push(from);signal.throwIfAborted();}
        if(!here.has(from)||!replicas[from].canServeHash(d.infoHash,id)||!await replicas[from].authorizeObject(d.infoHash,id))throw Error('Peer left');
        if(d.lengthBytes>PART/2)served.push(from);
        return (await replicas[from].loadObject(d.infoHash,id)).bytes;
      }};
    replicas[id]=createKeptPageReplica({roomId,sourceKey:source,store:stores[id],engine,current:()=>here.has(id),canReceive:()=>true,canServe:()=>true,
      fullReplica:()=>holders.includes(id),automaticAsset:()=>false,copyIdentity:()=>id,holdBackgroundVideo:()=>options.hold?.(id)??false,
      isOwnerPeer:peer=>peer===names[0],readHead:async()=>{headReads[id]=(headReads[id]??0)+1;return {roomId,sourceKey:source,hash:page.hash,revision:page.revision};},
      send(peer,raw){
        if(!here.has(peer))return false;
        if(options.wire?.(id,peer,JSON.parse(raw))===false)return true;
        later(()=>here.has(peer)&&replicas[peer].receive(id,raw));return true;
      },changed(){}});
  }
  t.after(()=>{for(const r of Object.values(replicas))r.close();for(const job of jobs)clearTimeout(job);});
  const sharer=names[0];
  for(const [i,p] of parts.entries())await stores[sharer].putAsset(roomId,hashes[i],p);
  await stores[sharer].commitPage(source,page,[{id:'film',bytes:words}]);
  const meet=(a,b)=>{replicas[a].ready(b);replicas[b].ready(a);};
  const leave=id=>{here.delete(id);for(const other of names)if(other!==id)replicas[other].forget(id);};
  const seed=async(id,indices)=>{
    await stores[id].prepareReplica(source,page,page);
    for(const i of indices)await stores[id].putReplicaContent(roomId,page.hash,hashes[i],parts[i]);
  };
  return {roomId,parts,hashes,order,replicas,stores,started,cancelled,served,headReads,meet,leave,seed,sharer};
}
const whole=parts=>Buffer.concat(parts);

const clipAfterStop=[1142,65543,63436,60045,63340,62551,67156,66343,70248,67723,70291,71274,68056,61851,60208,59825];

test('simultaneous automatic readers seed different signed parts after live video releases the link',async t=>{
  const held=new Set(['r1','r2']),firstGets=new Map();
  const r=await room(t,['sharer','r1','r2'],['r1','r2'],{partSizes:clipAfterStop,hold:id=>held.has(id),
    wire(from,to,m){if(to==='sharer'&&m.op==='get'&&m.t.kind==='asset'&&!firstGets.has(from))firstGets.set(from,m.t.key);}});
  for(const reader of held)r.meet('sharer',reader);
  await until(()=>r.replicas.r1.reachable()&&r.replicas.r2.reachable());
  await Promise.all([r.replicas.r1.refresh(),r.replicas.r2.refresh()]);
  assert.equal(firstGets.size,0,'no automatic video gets while the live link is reserved');
  held.clear();
  for(const reader of ['r1','r2'])r.replicas[reader].choicesChanged();
  await until(()=>firstGets.size===2);
  assert.notEqual(firstGets.get('r1'),firstGets.get('r2'));
  await until(async()=>(await r.stores.r1.heldContent(r.roomId,r.hashes)).size===clipAfterStop.length);
  r.leave('sharer');
  assert.deepEqual(whole(await r.replicas.r1.requestAssets(r.hashes)),whole(r.parts),'local replay keeps the signed part order');
});

test('a newly copied final 59,825-byte part reaches a reader with an unanswered automatic request',async t=>{
  const held=new Set(['reader','relay']),events=[];
  let tail;
  const r=await room(t,['sharer','reader','relay'],['reader','relay'],{partSizes:clipAfterStop,hold:id=>held.has(id),
    wire(from,to,m){
      if(m.op==='have'||m.op==='offer'||m.op==='get'&&m.t.kind==='asset')events.push({from,to,m});
      // A manifest-only response path leaves the reader's first request
      // unanswered while another peer copies this exact part.
      if(from==='reader'&&to==='sharer'&&m.op==='get'&&m.t.key===tail)return false;
    }});
  tail=r.hashes.at(-1);
  const prefix=clipAfterStop.slice(0,-1).map((_,i)=>i);
  await r.seed('reader',prefix);await r.seed('relay',prefix);
  r.meet('sharer','reader');
  await until(()=>r.replicas.reader.reachable());
  r.meet('reader','relay');
  await until(()=>events.some(e=>e.from==='relay'&&e.to==='reader'&&e.m.op==='offer'));
  await r.replicas.reader.refresh();
  assert(!events.some(e=>e.m.op==='get'&&e.m.t.key===tail),'the last part still yields to live video');
  held.delete('reader');r.replicas.reader.choicesChanged();
  await until(()=>events.some(e=>e.from==='reader'&&e.to==='sharer'&&e.m.op==='get'&&e.m.t.key===tail));
  r.meet('sharer','relay');
  held.delete('relay');r.replicas.relay.choicesChanged();
  // The ordinary hedge for the reader would wait four seconds. Let the
  // exact possession hint guide it while the original request is unanswered.
  await until(()=>r.stores.reader.hasContent(r.roomId,tail),3000);
  assert(events.some(e=>e.from==='relay'&&e.to==='reader'&&e.m.op==='have'&&e.m.assets.includes(tail)));
  assert(events.some(e=>e.from==='reader'&&e.to==='relay'&&e.m.op==='get'&&e.m.t.key===tail));
  r.leave('sharer');r.leave('relay');
  assert.deepEqual(await r.stores.reader.readAsset(r.roomId,tail),r.parts.at(-1));
  assert.deepEqual(whole(await r.replicas.reader.requestAssets(r.hashes)),whole(r.parts));
});

test('a newcomer gets a video from the sharer and every reader who holds it, faster than one part at a time',async t=>{
  const r=await room(t,['sharer','r1','r2','r3','new','old'],['r1','r2','r3']);
  for(const id of ['r1','r2','r3']){r.meet('sharer',id);await until(async()=>(await r.stores[id].heldContent(r.roomId,r.hashes)).size===12);}
  for(const holder of ['sharer','r1','r2','r3']){r.meet(holder,'new');r.meet(holder,'old');}
  await until(()=>r.replicas.new.reachable()&&r.replicas.old.reachable());
  await sleep(50);
  // The previous behaviour: one requestAsset after another.
  r.served.length=0;let began=performance.now();
  const one=[];for(const h of r.hashes)one.push(await r.replicas.old.requestAsset(h));
  const oldMs=performance.now()-began,oldFrom=new Set(r.served);
  assert.deepEqual(whole(one),whole(r.parts));
  r.served.length=0;began=performance.now();
  const together=await r.replicas.new.requestAssets(r.hashes);
  const newMs=performance.now()-began,newFrom=new Set(r.served);
  assert.deepEqual(whole(together),whole(r.parts),'every byte is the sharer\'s, in order');
  console.log(`\n  12-part video, four holders, ${PART_MS} ms per part per holder: one at a time ${oldMs.toFixed(0)} ms from ${oldFrom.size} holder, together ${newMs.toFixed(0)} ms from ${newFrom.size} holders`);
  assert.equal(oldFrom.size,1);assert.equal(newFrom.size,4);
  assert.equal(newMs<oldMs*0.55,true,`together ${newMs} one at a time ${oldMs}`);
  assert.equal((await r.stores.new.heldContent(r.roomId,r.hashes)).size,12,'the newcomer now holds the video and can supply it');
});

test('holders leaving in the middle do not stop the video arriving, and a newcomer then supplies it too',async t=>{
  const r=await room(t,['sharer','r1','r2','new','later'],['r1','r2']);
  for(const id of ['r1','r2']){r.meet('sharer',id);await until(async()=>(await r.stores[id].heldContent(r.roomId,r.hashes)).size===12);}
  for(const holder of ['sharer','r1','r2'])r.meet(holder,'new');
  await until(()=>r.replicas.new.reachable());await sleep(50);
  r.served.length=0;
  const work=r.replicas.new.requestAssets(r.hashes);
  await until(()=>r.served.length>=3);r.leave('sharer');
  await until(()=>r.served.length>=6);r.leave('r1');
  assert.deepEqual(whole(await work),whole(r.parts));
  // The sharer and one reader are gone. Someone arriving now is served by the reader who stayed and the newcomer.
  r.meet('r2','later');r.meet('new','later');
  await until(()=>r.replicas.later.reachable());await sleep(50);r.served.length=0;
  assert.deepEqual(whole(await r.replicas.later.requestAssets(r.hashes)),whole(r.parts));
  assert.deepEqual([...new Set(r.served)].sort(),['new','r2']);
});

test('when nobody left holds a part the answer is no, and what did arrive is kept for next time',async t=>{
  const r=await room(t,['sharer','new'],[]);
  r.meet('sharer','new');await until(()=>r.replicas.new.reachable());await sleep(50);
  const work=r.replicas.new.requestAssets(r.hashes);
  // Disconnect once the reader has verified and stored four parts. Serving a part starts earlier.
  await until(async () => (await r.stores.new.heldContent(r.roomId, r.hashes)).size >= 4);
  r.leave('sharer');
  assert.equal(await work,null);
  const kept=(await r.stores.new.heldContent(r.roomId,r.hashes)).size;
  assert.equal(kept>=4&&kept<12,true,String(kept));
});

test('cancel stops active video reads and a later Play can fetch all verified parts',async t=>{
  const r=await room(t,['sharer','new'],[]);
  r.meet('sharer','new');await until(()=>r.replicas.new.reachable());
  const choice=new AbortController();
  const work=r.replicas.new.requestAssets(r.hashes,choice.signal);
  await until(()=>r.started.length>0);
  choice.abort();
  assert.equal(await work,null);
  await until(()=>r.cancelled.length>0);
  assert.equal(r.started.length,1);
  assert.equal((await r.stores.new.heldContent(r.roomId,r.hashes)).size,0);
  assert.deepEqual(whole(await r.replicas.new.requestAssets(r.hashes)),whole(r.parts));
  const reads=r.headReads.new;
  r.leave('sharer');
  assert.deepEqual(whole(await r.replicas.new.requestAssets(r.hashes)),whole(r.parts));
  assert.equal(r.headReads.new,reads,'a verified local file requires no coordinator read');
});

test('only the signed file may be requested and repetitions count towards the byte limit',async t=>{
  const r=await room(t,['sharer','new'],[],{order:([first])=>Array(129).fill(first)});
  r.meet('sharer','new');await until(()=>r.replicas.new.reachable());
  assert.equal(await r.replicas.new.requestAssets(r.hashes.slice(0,1)),null,'cannot request an unsigned file');
  assert.equal(await r.replicas.new.requestAssets(r.order),null);
  assert.deepEqual(r.started,[],'the descriptor is checked before the data transfer');
});

test('automatic copy completes parallel parts when the last two parts exactly fit the disk budget',async t=>{
  const holders=[];
  const r=await room(t,['sharer','helper','new'],holders,{order:hashes=>hashes.slice(0,2)});
  r.meet('sharer','helper');
  r.meet('sharer','new');
  r.meet('helper','new');
  const [first,last]=r.order;
  await until(async()=>r.stores.new.readPost(r.roomId,'film'));
  await r.replicas.helper.requestAssets(r.order);
  const used=(await r.stores.new.status()).usedBytes;
  await r.stores.new.setBudget(used+2*PART);
  holders.push('new');
  await r.replicas.new.refresh();
  await until(async()=>(await r.stores.new.heldContent(r.roomId,[first,last])).size===2);
  assert.equal((await r.stores.new.status()).freeBytes,0);
});


test('an object request paused beyond its old grant obtains a fresh grant for the same part',async t=>{
 const realNow=Date.now;
 let wallOffset=0,expectedHash,renewed=false,selectedGets=0;
 Date.now=()=>realNow()+wallOffset;
 t.after(()=>{Date.now=realNow;});
 const r=await room(t,['sharer','reader'],[],{partSizes:clipAfterStop,
  wire(from,to,m){if(from==='reader'&&to==='sharer'&&m.op==='get'&&m.t.kind==='asset'&&m.t.key===expectedHash)selectedGets++;},
  async resume({id,from,d,renewAfterWait,replicas}){
   if(id!=='reader'||!expectedHash||d.lengthBytes<59_825||renewed)return;
   assert(replicas[from].canServeHash(d.infoHash,id));
   wallOffset+=31_000;
   assert.equal(replicas[from].canServeHash(d.infoHash,id),false,'the old capability really expires');
   await renewAfterWait();
   assert(replicas[from].canServeHash(d.infoHash,id),'ordinary same-object Get grants a new bounded capability');
   renewed=true;
  }});
 r.meet('sharer','reader');
 await until(()=>r.replicas.reader.reachable());
 expectedHash=r.hashes.at(-1);
 assert.deepEqual(await r.replicas.reader.requestAsset(expectedHash),r.parts.at(-1));
 assert.equal(renewed,true);
 assert.equal(selectedGets,2);
});

test('background unavailable is bounded per peer and object; an explicit request and another holder still work',async t=>{
  const gets=[],pending=new Set();let unavailableSeen=false;
  const r=await room(t,['sharer','relay','reader'],['reader'],{partSizes:[1024],wire(from,to,m){
    if(from==='reader'&&to==='relay'&&m.op==='get'&&m.t.kind==='asset'){gets.push(m.t.key);pending.add(m.id);}
    if(from==='relay'&&to==='reader'&&m.op==='unavailable'&&pending.has(m.id))unavailableSeen=true;
  }});
  await r.seed('relay',[]);r.meet('relay','reader');
  await until(()=>r.replicas.reader.reachable());
  await until(()=>unavailableSeen);
  // The wire observer sees the reply before its queued delivery. Allow that
  // delivery and its rejection handler to complete before aborting background work.
  await sleep(20);
  assert.equal(gets.length,1,'one initial request received an unavailable reply');
  for(let i=0;i<5;i++){r.replicas.reader.choicesChanged();await sleep(180)}
  assert.equal(gets.length,1,'automatic retries do not repeatedly ask a peer that explicitly lacks this asset');
  assert.equal(await r.replicas.reader.requestAsset(r.hashes[0]),null,'a deliberate user request still tries the peer');
  assert.equal(gets.length,2,'foreground requests are not held by background negative hints');
  r.meet('sharer','reader');
  await until(()=>r.stores.reader.hasContent(r.roomId,r.hashes[0]));
  assert.deepEqual(await r.stores.reader.readAsset(r.roomId,r.hashes[0]),r.parts[0],'another actual holder still makes progress');
});

test('a peer that newly copies an unavailable asset can announce it and be retried',async t=>{
  const events=[];
  const r=await room(t,['sharer','relay','reader'],['relay','reader'],{partSizes:[1024],wire(from,to,m){
    if((m.op==='get'&&m.t.kind==='asset')||m.op==='have')events.push({from,to,m});
  }});
  await r.seed('relay',[]);r.meet('relay','reader');
  await until(()=>events.some(e=>e.from==='reader'&&e.to==='relay'&&e.m.op==='get'));
  r.meet('sharer','relay');
  await until(()=>r.stores.relay.hasContent(r.roomId,r.hashes[0]));
  await until(()=>events.some(e=>e.from==='relay'&&e.to==='reader'&&e.m.op==='have'&&e.m.assets.includes(r.hashes[0])));
  await until(()=>r.stores.reader.hasContent(r.roomId,r.hashes[0]),8000);
  assert.deepEqual(await r.stores.reader.readAsset(r.roomId,r.hashes[0]),r.parts[0]);
  assert.equal(events.filter(e=>e.from==='reader'&&e.to==='relay'&&e.m.op==='get').length,2,'one unavailable response followed by one fresh retry');
});
