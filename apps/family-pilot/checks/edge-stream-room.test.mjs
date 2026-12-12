import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto,createHash} from 'node:crypto';
import {build} from 'esbuild';
import Module from 'node:module';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const built=await build({stdin:{contents:"export {createEdgeStreamRoom} from './src/edge-stream-room';export {createSourceIdentity,signHead,randomKey} from './src/authority';export {readStreamingConfig} from './src/streaming-config';export {buildObjectInfo} from './src/object-integrity';export {createWebSourceUploader,createWebSourceFetcher} from './src/web-source'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/edge-room-test.cjs');mod.filename=process.cwd()+'/edge-room-test.cjs';mod.paths=Module._nodeModulePaths(process.cwd());mod._compile(built.outputFiles[0].text,mod.filename);
const {createEdgeStreamRoom,createSourceIdentity,signHead,randomKey,readStreamingConfig,buildObjectInfo}=mod.exports;
const hash=(algo,b)=>createHash(algo).update(b).digest('hex'), sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(f,ms=2500){const end=Date.now()+ms;while(Date.now()<end){if(f())return;await sleep(10)}throw Error('timeout waiting for room state')}
async function fixture({firstCopy}={}){
 const identity=await createSourceIdentity(),config=readStreamingConfig(),nodes=new Map(),deliveries=[],heads=[];config.swarm.askSharerAfterMs=0;config.swarm.retryMs=100;config.swarm.moveAfterMs=100;
 if(firstCopy!==undefined)config.firstCopy.enabled=firstCopy;
 // Explicit scenario timestamps and real elapsed time share the same origin.
 const startedAt=performance.now();
 const now=()=>performance.now()-startedAt;
 // Pass the previous sole-host hint in regression fixtures to reproduce the
 // old scheduling bug even if that override is accidentally restored.
 function node(id,{host=false,forward=true,firstCopy=config.firstCopy.enabled,setPictureBits,webSource,forwards,onlyOriginalSupplier,pictureFactory}={}){
  const cache=new Map(),items=[],state={forward,closed:0,withdrawals:[],revoked:[],heads:[],urgent:[]};let room;
  const engine={
   async put(input){const {info}=await buildObjectInfo(input.bytes);const d={kind:input.kind,track:'muxed',sequence:input.sequence,mediaStartMs:input.mediaStartMs,durationMs:input.durationMs,mime:input.mime,codecConfigId:input.codecConfigId,lengthBytes:input.bytes.length,infoHash:hash('sha1',info),sha256:hash('sha256',input.bytes)};cache.set(d.infoHash,{d,bytes:input.bytes.slice()});return d},
   observeLiveUploads(listener){state.uploaded=listener;return ()=>{delete state.uploaded;}},
   has:key=>cache.has(key),readCached:d=>cache.get(d.infoHash)?.bytes.slice(),liveCompact:peer=>!nodes.get(peer)?.state.legacy,
   async fetch(d,[peer],signal,progress){if(signal?.aborted)throw Error('aborted');const n=nodes.get(peer);if(n?.state.slow)await sleep(n.state.slow);if(signal?.aborted)throw Error('aborted');if(!n||!n.state.forceServe&&!n.room.canServe(d.infoHash,id))throw Error('not served');const value=n.cache.get(d.infoHash);if(!value||hash('sha256',value.bytes)!==d.sha256)throw Error('integrity');const copy=value.bytes.slice();cache.set(d.infoHash,{d,bytes:copy});progress?.({verifiedBytes:copy.length,totalBytes:copy.length,remoteVerifiedBytes:state.localCache?.has(d.sequence)?0:copy.length});deliveries.push([id,peer,d.sequence]);return copy},
   sendLiveHead(peer,head){heads.push({from:id,to:peer,head:structuredClone(head),at:Date.now(),bytes:new TextEncoder().encode(JSON.stringify({op:'LIVE_HEAD',head})).length});queueMicrotask(()=>nodes.get(peer)?.room.message(id,{op:'LIVE_HEAD',head:structuredClone(head)}));return true},
   announceLiveHave(peer,d){if(!cache.has(d.infoHash)||!room.canServe(d.infoHash,peer))return false;queueMicrotask(()=>nodes.get(peer)?.room.message(id,{op:'HAVE',track:'muxed',from:d.sequence,to:d.sequence,infoHash:d.infoHash}));return true},sendLiveDropped(){return true},
   sendLiveWithdraw(peer,epoch,d){state.withdrawals.push({peer,epoch,d});queueMicrotask(()=>nodes.get(peer)?.room.message(id,{op:'LIVE_WITHDRAW',epochId:epoch,sequence:d.sequence,infoHash:d.infoHash}));return true},
   revokeServe(peer,hash){state.revoked.push({peer,hash})},
   sendLiveUrgent(peer,epoch,d){state.urgent.push(d.sequence);if(state.wireUrgency)queueMicrotask(()=>nodes.get(peer)?.room.message(id,{op:'LIVE_URGENT',epochId:epoch,sequence:d.sequence,infoHash:d.infoHash}));return true},
  };
  const sink={async append(d,b,timing){if(state.timings)state.timings.set(d.sequence,timing);if(state.blockInit&&d.sequence===0)await state.blockInit;if(state.failOn===d.sequence)throw Error('decoder failure');assert.equal(hash('sha256',b),d.sha256);if(state.growBuffer&&d.kind==='media')state.buffered=(state.buffered??0)+d.durationMs/1000;items.push(d.sequence)},fail(){state.failed=true},setStreamAvailable(){},setSuppliers(){},setCaughtUp(){},setNetworkPaused(value){state.networkPaused=value},setWaitingForPicture(value){state.waiting=value},pause(){state.paused=true},restoreBreak(mode,chosen){state.restored=[mode,chosen]},snapshot(){return {bufferedSeconds:state.buffered??0,pausedByUser:!!state.paused,state:state.readyAt===undefined?state.readiness:(state.buffered??0)>=state.readyAt?'ready':'filling',bufferTargetSeconds:state.readyAt,qualityAdvice:state.advice??'hold',stalled:!!state.stalled,playing:!!state.playing,presentedFrames:state.frames??0,presentedPlayback:!!state.hadPlayback,startupReason:state.startupReason,away:!!state.away,breakMode:state.breakMode,breakSoundChosen:state.breakSoundChosen}},async close(){state.closed++}};
  room=createEdgeStreamRoom({roomId:'room',sourceKey:identity.publicKey,...(host?{privateKey:identity.privateKey}:{}),selfId:id,engine,config:firstCopy===config.firstCopy.enabled?config:{...config,firstCopy:{...config.firstCopy,enabled:firstCopy}},device:'phone',now:()=>state.now??now(),current:()=>true,isHost:p=>p==='host',forward:()=>state.forward,firstCopyVisible:()=>!state.hidden,setPictureBits,webSource,forwards,onlyOriginalSupplier,openPicture:()=>pictureFactory?pictureFactory(sink):sink});
  const result={room,engine,cache,items,state,sink};nodes.set(id,result);return result;
 }
 function connect(a,b){nodes.get(a).room.readyPeer(b,true);nodes.get(b).room.readyPeer(a,true)}
 return {identity,config,nodes,node,connect,deliveries,heads,now,close(){for(const n of nodes.values())n.room.close()}};
}
const input=(kind,sequence,seed=1)=>({kind,track:'muxed',sequence,mediaStartMs:kind==='init'?0:(sequence-1)*2000,durationMs:kind==='init'?0:2000,mime:'video/mp4; codecs="avc1.42E01E"',codecConfigId:'c',bytes:Uint8Array.from([seed,sequence,3])});
test('a blocked live HAVE retries the exact gap without retransmitting the signed window',async()=>{
 const f=await fixture();try{
  const host=f.node('host',{host:true}),viewer=f.node('viewer');
  f.connect('host','viewer');
  await host.room.publish(input('init',0));
  await until(()=>viewer.items.includes(0));
  let blocked=true;
  const posted=[],announce=host.engine.announceLiveHave;
  host.engine.announceLiveHave=(peer,d)=>{
   if(d.sequence===1&&blocked)return false;
   if(d.sequence>0)posted.push(d.sequence);
   return announce(peer,d);
  };
  await host.room.publish(input('media',1));
  await host.room.publish(input('media',2));
  const signed=()=>f.heads.filter(h=>h.from==='host'&&h.to==='viewer'&&h.head.objects);
  await until(()=>signed().length===3&&viewer.cache.size===2);
  host.room.tick();
  assert.deepEqual(viewer.items,[0],'the later fragment must wait for the exact missing one');
  const haveCount=posted.length;
  blocked=false;
  host.room.tick();
  await until(()=>viewer.items.length===3);
  assert.deepEqual(posted.slice(haveCount),[1]);
  assert.deepEqual(viewer.items,[0,1,2]);
  await sleep(60);
  assert.deepEqual(signed().map(h=>h.head.objects.at(-1).sequence),[0,1,2]);
 }finally{f.close()}
});

test('paused live-head handoff preserves the cursor and rotates a shared sender across peers',async()=>{
 const f=await fixture();try{
  const host=f.node('host',{host:true}),peers=['a','b','c'];
  for(const id of peers){f.node(id);f.connect('host',id);}
  let nextWrite=Infinity;
  const send=host.engine.sendLiveHead;
  host.engine.sendLiveHead=(peer,h)=>{
   if(!h.objects)return send(peer,h);
   if(Date.now()<nextWrite)return false;
   nextWrite=Date.now()+35;
   return send(peer,h);
  };
  await host.room.publish(input('init',0));
  await host.room.publish(input('media',1));
  await host.room.publish(input('media',2));
  await sleep(60);
  assert.equal(f.heads.length,0);
  nextWrite=0;
  const sent=()=>f.heads.filter(h=>h.from==='host'&&h.head.objects);
  await until(()=>sent().length===9);
  for(const id of peers)assert.deepEqual(sent().filter(h=>h.to===id).map(h=>h.head.objects.at(-1).sequence),[0,1,2]);
  assert.equal(new Set(sent().slice(0,3).map(h=>h.to)).size,3,'one available handoff per pass must rotate');
 }finally{f.close()}
});

async function gapFixture(f,mediaSize,initialSequence=1,viewerOptions){
 const host=f.node('host',{host:true}),viewer=f.node('viewer',viewerOptions);
 host.state.forceServe=true;f.connect('host','viewer');
 const media=sequence=>mediaSize?{...input('media',sequence),bytes:new Uint8Array(mediaSize).fill(sequence)}:input('media',sequence);
 const init=await host.engine.put(input('init',0)),first=await host.engine.put(media(initialSequence));
 const now=Date.now(),epoch=randomKey();
 async function head(parts,targets=[viewer]){
  const sequence=parts.at(-1).sequence;
  const signed=await signHead({version:'semk2-pilot/1',roomId:'room',epochId:epoch,sequence,issuedAtMs:now+sequence,expiresAtMs:now+30000,ended:false,objects:[init,...parts]},f.identity.privateKey);
  for(const target of targets)target.room.message('host',{op:'LIVE_HEAD',head:signed});
 }
 function announce(d,targets=[viewer]){
  for(const target of targets)target.room.message('host',{op:'HAVE',track:'muxed',from:d.sequence,to:d.sequence,infoHash:d.infoHash});
 }
 await head([first]);for(const d of [init,first])announce(d);
 await until(()=>viewer.items.includes(initialSequence));
 async function offer(from,to){
  const parts=[];
  for(let seq=from;seq<=to;seq++)parts.push(await host.engine.put(media(seq)));
  await head(parts);for(const d of parts)announce(d);
  await until(()=>parts.every(d=>viewer.cache.has(d.infoHash)));
 }
 return {host,viewer,media,head,offer,announce,init,first,epoch,now};
}

// With salt 14, #13 has an immediate ordinary turn while #11 and #12 wait >2 s.
// The held Mac run verified #13 before #11/#12 and waited at a full, slow opening.
for(const flowing of [false,true])test(`slow host-only opening after a refused helper preserves the peer turn with a ${flowing?'flowing':'queued'} later transfer`,async t=>{
 t.mock.method(Math,'random',()=>14/0x100000000);
 const f=await fixture({firstCopy:false}),later=Promise.withResolvers(),appendEleven=Promise.withResolvers();
 try{
  let sole=true,refused=0;
  const {host,viewer,head,announce,media}=await gapFixture(f,undefined,10,{
   forward:false,onlyOriginalSupplier:id=>sole&&id==='host',
   webSource:{lifetimeSeconds:180,fetch:{async get(d){assert.equal(d.kind,'init');refused++;throw new TypeError('connection refused')},stats:()=>({})}},
  });
  const native=viewer.sink.snapshot;
  Object.assign(viewer.state,{readiness:'slow',buffered:20.014148});
  viewer.sink.snapshot=()=>({...native(),bufferTargetSeconds:20});
  const append=viewer.sink.append;
  viewer.sink.append=async(d,...rest)=>{if(d.sequence===11)await appendEleven.promise;return append(d,...rest);};
  const reads=[],fetch=viewer.engine.fetch;
  viewer.engine.fetch=async(d,peers,signal,progress,...rest)=>{
   reads.push({seq:d.sequence,signal});
   if(d.sequence===13){
    if(flowing)progress({verifiedBytes:1,remoteVerifiedBytes:1,totalBytes:d.lengthBytes});
    await Promise.race([later.promise,new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))]);
   }
   return fetch(d,peers,signal,progress,...rest);
  };
  f.config.swarm.requestsPerPeer=1;f.config.swarm.askSharerAfterMs=3000;
  viewer.state.now=28_820;
  const parts=[];
  for(let seq=11;seq<=14;seq++)parts.push(await host.engine.put(media(seq)));
  await head(parts);
  await until(()=>viewer.room.snapshot().mediaSequence===14);
  viewer.state.now+=50;
  announce(parts[2]);await until(()=>reads.length===1);
  assert.equal(reads[0].seq,13);
  await until(()=>{viewer.room.tick();return refused>0;});
  await new Promise(resolve=>setImmediate(resolve));
  sole=false;announce(parts[0]);announce(parts[1]);announce(parts[3]);
  await until(()=>viewer.room.snapshot().receiveProgress.nextHolders===1);
  const cursor=()=>viewer.room.snapshot().receiveProgress.openingCursor;
  assert.equal(cursor(),null,'a partial or relay-capable roster retains normal scheduling');
  sole=true;
  viewer.state.buffered=18;assert.equal(cursor(),null);viewer.state.buffered=20.014148;
  viewer.state.paused=true;assert.equal(cursor(),null);viewer.state.paused=false;
  viewer.state.hidden=true;assert.equal(cursor(),null);viewer.state.hidden=false;
  viewer.state.breakMode='sound';assert.equal(cursor(),null);viewer.state.breakMode='picture';
  viewer.state.readiness='ready';assert.equal(cursor(),null);viewer.state.readiness='slow';
  viewer.state.forward=true;assert.equal(cursor(),null);viewer.state.forward=false;
  viewer.state.startupReason='ordinary';assert.equal(cursor(),null);viewer.state.startupReason=null;
  assert.equal(cursor(),null,'failed discovery must not promote the sole host over the ordinary peer turn');
  viewer.room.tick();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(reads[0].signal.aborted,false,'refusal must not displace an existing peer attempt');
  assert.deepEqual(reads.map(r=>r.seq),[13]);
  assert.equal(viewer.room.snapshot().receiveProgress.openingPromotions,0);
  viewer.state.now+=3100;later.resolve();viewer.room.tick();
  await until(()=>{viewer.room.tick();return [11,12,14].every(seq=>reads.some(r=>r.seq===seq));},3500);
  assert.equal(viewer.items.includes(13),false);
  appendEleven.resolve();await until(()=>viewer.items.includes(14));
  assert.deepEqual(viewer.items.slice(-4),[11,12,13,14]);
  assert.equal(reads.filter(r=>r.seq===13).length,1);
 }finally{later.resolve();appendEleven.resolve();f.close();}
});

for(const helper of ['off','healthy','awaiting first read','refused']){
 test(`a slow host-only opening retains ordinary peer scheduling with helper ${helper}`,async t=>{
  t.mock.method(Math,'random',()=>14/0x100000000);
  const f=await fixture({firstCopy:false});
  const probe=Promise.withResolvers(),appendEleven=Promise.withResolvers();
  let probes=0,appending=false,sole=false;
  const reads=[];
  try{
   const {host,viewer,media,head,announce}=await gapFixture(f,undefined,10,{
    forward:false,onlyOriginalSupplier:id=>sole&&id==='host',
    webSource:helper==='off'?undefined:{lifetimeSeconds:180,fetch:{async get(d){
     assert.equal(d.kind,'init');probes++;
     if(helper==='awaiting first read')await probe.promise;
     if(helper==='refused')throw new TypeError('connection refused');
     return f.nodes.get('host').engine.readCached(d);
    },stats:()=>({})}},
   });
   const snapshot=viewer.sink.snapshot,append=viewer.sink.append,fetch=viewer.engine.fetch;
   viewer.sink.snapshot=()=>({...snapshot(),state:'slow',bufferedSeconds:20.014148,bufferTargetSeconds:20});
   viewer.sink.append=async(d,...rest)=>{
    if(d.sequence===11){appending=true;await appendEleven.promise;}
    return append(d,...rest);
   };
   viewer.engine.fetch=(d,...rest)=>{reads.push(d.sequence);return fetch(d,...rest);};
   const gap=await host.engine.put(media(11)),following=await host.engine.put(media(12)),later=await host.engine.put(media(13));
   f.config.swarm.askSharerAfterMs=3000;viewer.state.now=28_820;
   await head([gap,following,later]);
   await until(()=>viewer.room.snapshot().mediaSequence===13);
   if(helper!=='off'){
    await until(()=>{viewer.room.tick();return probes>0;});
    await new Promise(resolve=>setImmediate(resolve));
   }
   announce(gap);await until(()=>viewer.room.snapshot().receiveProgress.nextHolders===1);
   sole=true;viewer.room.tick();await new Promise(resolve=>setImmediate(resolve));
   assert.equal(viewer.room.snapshot().receiveProgress.openingCursor,null);
   assert.deepEqual(reads,[],'the missing fragment waits its ordinary peer turn');
   f.config.swarm.askSharerAfterMs=0;announce(gap);
   await until(()=>appending);
   f.config.swarm.askSharerAfterMs=3000;announce(following);
   await new Promise(resolve=>setImmediate(resolve));
   viewer.room.tick();await new Promise(resolve=>setImmediate(resolve));
   assert.deepEqual(reads,[11],'a verified fragment awaiting append does not promote its successor');
  }finally{probe.resolve();appendEleven.resolve();f.close();}
 });
}

// The peer-only player should make the same choice with or without a hint
// that the host is the only supplier. Salt 14 distinguishes the ordinary
// rarity tie-break from forcing a sequential download. Appends stay ordered.
for(const scenario of ['slow', 'append pending', 'unknown suppliers', 'forwarding', 'already playing', 'hidden', 'paused', 'below target', 'sound break']){
 test('peer-only opening retains the ordinary host turn and appends in sequence: '+scenario,async t=>{
  t.mock.method(Math,'random',()=>14/0x100000000);
  const f=await fixture({firstCopy:false}),release=Promise.withResolvers(),appending=Promise.withResolvers();
  try{
   const {host,viewer,media,head,announce}=await gapFixture(f,undefined,9,{
    forward:scenario==='forwarding',onlyOriginalSupplier:id=>id==='host'&&scenario!=='unknown suppliers',
   });
   f.config.swarm.requestsPerPeer=1;
   const pending=scenario==='append pending';
   const snapshot=viewer.sink.snapshot,append=viewer.sink.append,fetch=viewer.engine.fetch;
   const reads=[];
   Object.assign(viewer.state,{readiness:pending?'filling':'slow',buffered:pending?17.97:scenario==='below target'?12:19.97,
    paused:scenario==='paused',hidden:scenario==='hidden',breakMode:scenario==='sound break'?'sound':'picture',
    startupReason:scenario==='already playing'?'reserve':null,playing:scenario==='already playing',hadPlayback:scenario==='already playing'});
   viewer.sink.snapshot=()=>({...snapshot(),bufferTargetSeconds:20});
   viewer.sink.append=async(d,...rest)=>{if(pending&&d.sequence===10)await appending.promise;return append(d,...rest);};
   viewer.engine.fetch=async(d,peers,signal,progress,...rest)=>{
    reads.push(d.sequence);
    if(d.sequence===10){
     progress({verifiedBytes:1,remoteVerifiedBytes:1,totalBytes:d.lengthBytes});
     await release.promise;
     assert.equal(signal.aborted,false);
    }
    return fetch(d,peers,signal,progress,...rest);
   };
   const parts=await Promise.all([10,11,12,13].map(seq=>host.engine.put(media(seq))));
   await head(parts);
   await until(()=>viewer.room.snapshot().mediaSequence===13);
   announce(parts[0]);await until(()=>reads.length===1);
   viewer.state.urgent=[];
   for(const part of parts.slice(1))announce(part);
   await new Promise(resolve=>setImmediate(resolve));
   release.resolve();
   await until(()=>reads.length===4);
   assert.equal(reads[1],13,'a sole-host hint must not reorder the peer-only opening');
   assert.deepEqual(viewer.state.urgent,[]);
   appending.resolve();
   await until(()=>viewer.items.includes(13));
   assert.deepEqual(viewer.items.slice(-4),[10,11,12,13]);
  }finally{release.resolve();appending.resolve();f.close();}
 });
}

// The retained Mac trace reached 17.930792s after #9, with signed coverage to 18.003s.
// Use a real signed room and the production 3s stagger. Salt 52 gives #11 a 374ms
// turn and #10 a 2626ms turn, reproducing a later fragment winning the same host slot.
const openingHostCases=[
  ['both offers','off'],['both offers','refused'],['live edge','off'],['live edge','refused'],
  ['queued successor','refused'],['flowing successor','refused'],
  ['unknown suppliers','refused'],['working helper','healthy'],['forwarding peer','refused'],
];
for(const [scenario,helper] of openingHostCases){
 test(`last opening fragment at the sole host (${scenario}, helper ${helper})`,async t=>{
  t.mock.method(Math,'random',()=>52/0x100000000);
  const f=await fixture({firstCopy:false}),release=Promise.withResolvers(),opening=Promise.withResolvers();
  const source=f.node('host',{host:true}),reads=[],attempts=[];
  const relay=scenario==='forwarding peer'?f.node('relay'):undefined;
  const relayHave=relay?.engine.announceLiveHave;
  if(relay)relay.engine.announceLiveHave=(peer,d)=>peer==='viewer'&&d.sequence>=10?true:relayHave(peer,d);
  const fetch={get:async d=>{
    reads.push(d.kind);
    if(helper==='refused')throw new TypeError('connection refused');
    return source.engine.readCached(d);
  },stats:()=>({})};
  const viewer=f.node('viewer',{forward:false,onlyOriginalSupplier:peer=>!relay&&scenario!=='unknown suppliers'&&peer==='host',
    webSource:helper==='off'?undefined:{fetch,lifetimeSeconds:180}});
  const range=[1.932243,3.929160,5.926076,7.946212,9.943128,11.940044,13.936960,15.933876,17.930792,19.927708,21.947844];
  Object.assign(viewer.state,{readyAt:20,breakMode:'picture',buffered:0});
  let span;
  const snapshot=viewer.sink.snapshot,append=viewer.sink.append;
  viewer.sink.snapshot=()=>({...snapshot(),openingSignedSpan:span});
  viewer.sink.append=async(d,...rest)=>{
    await append(d,...rest);
    if(d.kind==='media'){
      viewer.state.buffered=range[d.sequence-1];
      span={startMs:0,endMs:d.mediaStartMs+d.durationMs,sequence:d.sequence};
    }
  };
  const read=viewer.engine.fetch;
  viewer.engine.fetch=async(d,peers,signal,progress,...rest)=>{
    if(d.sequence===1&&helper!=='off')await opening.promise;
    if(d.sequence>=10){
      attempts.push({sequence:d.sequence,signal,peer:peers[0]});
      if(scenario==='live edge'&&d.sequence===10)await release.promise;
      if(d.sequence===11&&(scenario==='queued successor'||scenario==='flowing successor'||relay)){
        if(scenario==='flowing successor')progress({verifiedBytes:16384,remoteVerifiedBytes:16384,totalBytes:d.lengthBytes});
        await new Promise(resolve=>{signal.addEventListener('abort',resolve,{once:true});void release.promise.then(resolve);});
      }
    }
    return read(d,peers,signal,progress,...rest);
  };
  const announce=source.engine.announceLiveHave;
  source.engine.announceLiveHave=(peer,d)=>peer==='viewer'&&d.sequence>=10?true:announce(peer,d);
  const media=sequence=>({...input('media',sequence),mediaStartMs:sequence===1?0:(sequence-1)*2000+3,
    durationMs:sequence===1?2003:2000,bytes:new Uint8Array(sequence===10?64294:sequence===11?63694:65_000).fill(sequence)});
  const at=time=>{source.state.now=time;viewer.state.now=time;};
  const descriptor=seq=>[...source.cache.values()].find(x=>x.d.sequence===seq).d;
  const offer=seq=>assert.ok(announce('viewer',descriptor(seq)));
  try{
    at(0);f.connect('host','viewer');
    if(relay){relay.state.now=0;f.connect('host','relay');}
    await source.room.publish(input('init',0));
    for(let seq=1;seq<=9;seq++){
      at(seq*2000);await source.room.publish(media(seq));
      if(seq===1&&helper!=='off'){
        await until(()=>{viewer.room.tick();return reads.includes('init');});opening.resolve();
      }
      await until(()=>{viewer.room.tick();return viewer.items.includes(seq);});
    }
    if(relay){await until(()=>relay.items.includes(9));f.connect('relay','viewer');}
    assert.equal(viewer.sink.snapshot().openingSignedSpan.endMs,18003);
    if(helper!=='off')assert.ok(reads.includes('init'),'the viewer has attempted its helper check');
    f.config.swarm.askSharerAfterMs=3000;at(18100);await source.room.publish(media(10));
    if(scenario!=='live edge')await source.room.publish(media(11));
    await until(()=>viewer.room.snapshot().mediaSequence===(scenario==='live edge'?10:11));
    at(18600);
    if(relay){
      // The forwarding room first receives the actual signed successor from the host.
      const later=descriptor(11);
      relay.state.now=22000;announce('relay',later);
      await until(()=>{relay.room.tick();return relay.cache.has(later.infoHash);});
      assert.ok(relayHave('viewer',later));await until(()=>attempts.length===1);
      assert.deepEqual([attempts[0].peer,attempts[0].sequence],['relay',11]);
      at(22000);offer(10);
      // The forwarding room retains its ordinary host stagger (up to three real seconds).
      await until(()=>{viewer.room.tick();return viewer.items.includes(10);},3500);
      assert.ok(!attempts[0].signal.aborted,'the direct cursor may travel beside an active relay on another link');
      assert.equal(viewer.items.includes(11),false);
      release.resolve();
    }else if(scenario==='queued successor'||scenario==='flowing successor'){
      offer(11);await until(()=>attempts.length===1);
      assert.equal(attempts[0].sequence,11,'another fragment can travel while the host has not offered the cursor');
      offer(10);
      await new Promise(resolve=>setImmediate(resolve));viewer.room.tick();
      assert.equal(attempts[0].signal.aborted,false,'the original peer keeps its turn even before payload arrives');
      assert.equal(attempts.length,1);
      at(22000);release.resolve();
    }else{
      offer(10);if(scenario!=='live edge')offer(11);
      if(scenario==='live edge'){
        await until(()=>viewer.room.snapshot().receiveProgress.nextHolders===1);
        assert.equal(viewer.room.snapshot().receiveProgress.openingCursor,null,
          'a refused helper keeps the ordinary peer priority at the live head');
        release.resolve();
      }
      await until(()=>{viewer.room.tick();return attempts.length>0;},3500);
      assert.equal(attempts[0].sequence,scenario==='live edge'?10:11,'the ordinary peer stagger determines the first free turn');
      at(22000);offer(10);
      if(scenario!=='live edge')offer(11);
    }
    await until(()=>{viewer.room.tick();return viewer.items.includes(scenario==='live edge'?10:11);});
    assert.deepEqual(viewer.items.slice(9),scenario==='live edge'?[9,10]:[9,10,11]);
    assert.equal(attempts.filter(a=>a.sequence===10).length,1);
    assert.ok(attempts.every(a=>a.peer===(relay&&a.sequence===11?'relay':'host')));
  }finally{opening.resolve();release.resolve();f.close();}
 });
}

for(const [sequence,seconds,verifiedLater,elected] of [[9,16,true,'a'],[10,18,false,'viewer']]){
 test(`a ${seconds}-second opening reserve elects one relay for the signed cursor`,async()=>{
  const f=await fixture();try{
   const {host,viewer,head,announce,init,first}=await gapFixture(f,undefined,sequence-1);
   const alternate=f.node('a');f.connect('host','a');f.connect('a','viewer');
   await head([first],[alternate]);announce(init,[alternate]);announce(first,[alternate]);
   await until(()=>alternate.items.includes(sequence-1));
   const viewers=[viewer,alternate],attempts=[];
   f.config.swarm.askSharerAfterMs=600;
   for(const [index,{state,engine}] of viewers.entries()){
    Object.assign(state,{buffered:seconds,readyAt:20,now:f.now()+3000});
    const fetch=engine.fetch;
    engine.fetch=(d,peers,signal,...rest)=>{
     if(d.sequence!==sequence)return fetch(d,peers,signal,...rest);
     attempts.push(index===0?'viewer':'a');
     return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));
    };
   }
   const missing=await host.engine.put(input('media',sequence));
   const later=await host.engine.put(input('media',sequence+1));
   const mode=n=>n.room.snapshot().receiveProgress.openingCursor;
   await head([missing],viewers);
   // This advertisement cannot activate the rule while the cursor is still the live edge.
   announce(missing,viewers);
   await until(()=>viewers.every(n=>n.room.snapshot().receiveProgress.nextHolders===1));
   assert.deepEqual(viewers.map(mode),[null,null]);
   for(const n of viewers)n.room.message('host',{op:'DROPPED',below:sequence+1});
   await head([later],viewers);
   if(verifiedLater){announce(later,viewers);await until(()=>viewers.every(n=>n.cache.has(later.infoHash)));}
   else await until(()=>viewers.every(n=>n.room.snapshot().mediaSequence===sequence+1));
   assert.deepEqual(viewers.map(mode),[null,null],'no current signed holder of the cursor');
   announce({...missing,infoHash:'b'.repeat(40)},viewers);
   assert.deepEqual(viewers.map(mode),[null,null],'a mismatched HAVE cannot activate the rule');
   announce(missing,viewers);
   const winner=elected==='viewer'?viewer:alternate,other=winner===viewer?alternate:viewer;
   assert.equal(mode(winner),'prompt');assert.equal(mode(other),'staggered');
   winner.state.paused=true;assert.equal(mode(winner),null);
   await until(()=>attempts.includes(winner===viewer?'a':'viewer'),1500);
   assert.equal(mode(other),'staggered','a paused winner does not block the fallback');
   winner.state.paused=false;winner.state.away=true;assert.equal(mode(winner),null);
   winner.state.away=false;winner.state.hidden=true;assert.equal(mode(winner),null);
   winner.state.hidden=false;winner.state.startupReason='ordinary';assert.equal(mode(winner),null);
   winner.state.startupReason=null;
   f.nodes.get('viewer').room.readyPeer('a',false);
   if(elected==='a')assert.equal(mode(viewer),'prompt','a departed relay is not eligible in the next decision');
  }finally{f.close();}
 });
}

test('a stalled cursor tries the unadvertised owner once after actual verified later bytes',async()=>{
 const f=await fixture();try{
  const {host,viewer,head,offer}=await gapFixture(f);
  viewer.state.now=1000;viewer.state.stalled=true;
  const missing=await host.engine.put(input('media',2));
  const original=viewer.engine.fetch,attempts=[];
  viewer.engine.fetch=(d,suppliers,...args)=>{
   if(d.infoHash!==missing.infoHash)return original(d,suppliers,...args);
   attempts.push(...suppliers);return Promise.reject(Error('source offer no longer available'));
  };
  await head([missing]);
  await until(()=>viewer.room.snapshot().receiveProgress.hasNext);
  viewer.state.now+=1000;viewer.room.tick();
  assert.deepEqual(attempts,[],'a fresh signed head alone is not recovery');

  await offer(3,3);
  viewer.room.tick();assert.deepEqual(attempts,[],'the recovered viewer waits its stagger');
  viewer.state.now+=1000;viewer.room.tick();
  await until(()=>attempts.length===1);
  assert.deepEqual(attempts,['host']);

  viewer.state.now+=5000;
  await offer(5,5);
  viewer.state.now+=1000;viewer.room.tick();
  await sleep(150);
  assert.deepEqual(attempts,['host'],'fresh recovery evidence must not rearm the same cursor');
  assert.deepEqual(viewer.items,[0,1]);
 }finally{f.close()}
});

test('an eligible forwarding offer suppresses an unadvertised owner request',async()=>{
 const f=await fixture();try{
  const {host,viewer,head,offer}=await gapFixture(f);
  viewer.state.now=1000;viewer.state.stalled=true;
  const relay=f.node('relay');relay.state.forceServe=true;f.connect('relay','viewer');
  const missing=await host.engine.put(input('media',2));
  const relayed=await relay.engine.put(input('media',2));
  const original=viewer.engine.fetch,attempts=[];
  viewer.engine.fetch=(d,suppliers,...args)=>{
   if(d.infoHash===missing.infoHash)attempts.push(...suppliers);
   return original(d,suppliers,...args);
  };
  await head([missing]);await offer(3,3);
  viewer.room.message('relay',{op:'HAVE',track:'muxed',from:2,to:2,infoHash:relayed.infoHash});
  viewer.state.now+=1000;viewer.room.tick();
  await until(()=>viewer.items.includes(3));
  assert.deepEqual(attempts,['relay']);
 }finally{f.close()}
});
test('a delayed compact head fills a hole without rewinding the signed live edge or reopening the player',async()=>{
 const f=await fixture();try{
  const {host,viewer,head,offer,announce}=await gapFixture(f);
  await offer(3,7);
  const two=await host.engine.put(input('media',2));
  announce(two); // HAVE reached this viewer before the descriptor on another path.
  assert.equal(viewer.room.snapshot().receiveProgress.hasNext,false);
  await head([two]);await until(()=>viewer.items.includes(7));
  assert.deepEqual(viewer.items,[0,1,2,3,4,5,6,7]);
  assert.equal(viewer.room.snapshot().headSequence,7);
  assert.equal(viewer.room.snapshot().mediaSequence,7);
  assert.equal(viewer.state.closed,0);
  await head([two]);await sleep(30);
  assert.equal(f.deliveries.filter(([id,,seq])=>id==='viewer'&&seq===2).length,1);
 }finally{f.close()}
});

test('late metadata must belong to this open stream and verify before it can fill a hole',async()=>{
 const f=await fixture();try{
  const {host,viewer,offer,announce,init,epoch,now}=await gapFixture(f);
  await offer(3,7);
  const two=await host.engine.put(input('media',2));announce(two);
  const base={version:'semk2-pilot/1',roomId:'room',epochId:epoch,sequence:2,
   issuedAtMs:now+2,expiresAtMs:now+30000,ended:false,objects:[init,two]};
  const signed=await signHead(base,f.identity.privateKey);
  const send=h=>viewer.room.message('host',{op:'LIVE_HEAD',head:h});
  send({...signed,expiresAtMs:signed.expiresAtMs+1});
  for(const change of [{epochId:randomKey()},{ended:true},
      {issuedAtMs:now-2000,expiresAtMs:now-1000},{sequence:7},
      {objects:[{...init,codecConfigId:'other'},{...two,codecConfigId:'other'}]}]){
   send(await signHead({...base,...change},f.identity.privateKey));
  }
  await sleep(50);
  assert.equal(viewer.room.snapshot().receiveProgress.hasNext,false);
  assert.equal(viewer.room.snapshot().headSequence,7);
  send(await signHead({...base,sequence:8,issuedAtMs:now+8,ended:true,objects:[init]},f.identity.privateKey));
  await until(()=>viewer.room.snapshot().headSequence===8);
  send(signed);await sleep(30);
  assert.deepEqual(viewer.items,[0,1]);
  assert.equal(viewer.room.snapshot().player,null);
 }finally{f.close()}
});

test('a relay replays a repaired compact head to a late joining viewer in sequence order',async()=>{
 const f=await fixture();try{
  const {host,viewer:relay,head,offer,announce}=await gapFixture(f);
  for(let sequence=3;sequence<=7;sequence++)await offer(sequence,sequence);
  const two=await host.engine.put(input('media',2));
  announce(two);await head([two]);await until(()=>relay.items.includes(7));
  relay.room.readyPeer('host',false);host.room.readyPeer('viewer',false);

  const leaf=f.node('leaf');f.connect('viewer','leaf');
  await until(()=>leaf.items.includes(7));
  assert.deepEqual(leaf.items,[0,1,2,3,4,5,6,7]);
  assert.equal(leaf.room.snapshot().headSequence,7);
  const replay=f.heads.filter(h=>h.from==='viewer'&&h.to==='leaf');
  assert.deepEqual(replay.map(h=>h.head.sequence),[1,2,3,4,5,6,7]);
  assert(f.deliveries.some(([to,from,seq])=>to==='leaf'&&from==='viewer'&&seq===2));
 }finally{f.close()}
});
test('late joiner verifies a signed head and fetches ordered init and media',async()=>{
 const f=await fixture();try{const h=f.node('host',{host:true}),v=f.node('viewer');await h.room.publish(input('init',0));await h.room.publish(input('media',1));f.connect('host','viewer');await until(()=>v.items.includes(1));assert.deepEqual(v.items,[0,1]);assert(f.deliveries.some(([a,b])=>a==='viewer'&&b==='host'));}finally{f.close()}
});
test('the source can seed its only relay across the opposite side of the eight-device ring',async()=>{
 const f=await fixture();try{
  const h=f.node('host',{host:true}),relay=f.node('a'),leaf=f.node('b');
  for(const id of ['c','d','w','y','z'])f.node(id);
  // Alphabetically the source is opposite "a". The ordinary six ring neighbours exclude it.
  f.connect('a','host');
  for(const id of ['b','c','d','w','y','z'])f.connect('a',id);
  const targets=new Set(),announce=relay.engine.announceLiveHave;
  relay.engine.announceLiveHave=(id,descriptor)=>{
   const sent=announce(id,descriptor);
   if(sent&&descriptor.sequence===1)targets.add(id);
   return sent;
  };
  await h.room.publish(input('init',0));await h.room.publish(input('media',1));
  await until(()=>relay.items.includes(1)&&leaf.items.includes(1));
  assert.deepEqual(relay.items,[0,1]);
  assert(f.deliveries.some(([to,from,seq])=>to==='a'&&from==='host'&&seq===1));
  assert(f.deliveries.some(([to,from,seq])=>to==='b'&&from==='a'&&seq===1));
  assert(targets.has('host'));
  assert.equal(targets.size,f.config.swarm.maxNeighbours);
 }finally{f.close()}
});
test('untrusted and expired signed heads do not start a viewer',async()=>{
 const f=await fixture();try{const h=f.node('host',{host:true}),v=f.node('viewer');f.connect('host','viewer');const d=await h.engine.put(input('init',0));const now=Date.now();const unsigned={version:'semk2-pilot/1',roomId:'room',epochId:randomKey(),sequence:1,issuedAtMs:now-5000,expiresAtMs:now-1,ended:false,objects:[d]};const expired=await signHead(unsigned,f.identity.privateKey);v.room.message('host',{op:'LIVE_HEAD',head:expired});v.room.message('host',{op:'LIVE_HEAD',head:{...expired,expiresAtMs:now+10000}});await sleep(50);assert.equal(v.room.snapshot().headSequence,0);assert.deepEqual(v.items,[])}finally{f.close()}
});
for(const configured of [false,true]){
 test(`restarting a source reopens both pictures with the room's helper ${configured?'configured':'off'}`,async()=>{
  const f=await fixture();
  function pictures(){
   const openings=[];
   return {openings,pictureFactory:sink=>{
    const calls=[];openings.push(calls);
    return {...sink,
     setWebSourceConfigured(value,ready){calls.push(['helper',value,ready]);},
     setStreamAvailable(value){calls.push(['available',value]);sink.setStreamAvailable(value);},
     append(d,...rest){calls.push(['append',d.sequence]);return sink.append(d,...rest);},
    };
   }};
  }
  const preview=pictures(),playback=pictures();
  const unavailable=async()=>{throw Error('unavailable');};
  try{
   const h=f.node('host',{host:true,pictureFactory:preview.pictureFactory,
    webSource:configured?{lifetimeSeconds:180,upload:mod.exports.createWebSourceUploader({sign:unavailable})}:undefined});
   const v=f.node('viewer',{pictureFactory:playback.pictureFactory,
    webSource:configured?{lifetimeSeconds:180,fetch:{get:unavailable,stats:()=>({})}}:undefined});
   f.connect('host','viewer');
   for(const seed of [1,2]){
    await h.room.publish(input('init',0,seed));await h.room.publish(input('media',1,seed));
    await until(()=>v.items.length===2*seed&&h.items.length===2*seed);
   }
   for(const {openings} of [preview,playback]){
    assert.equal(openings.length,2);
    for(const calls of openings){
     assert.deepEqual(calls.slice(0,2),[['helper',configured,configured&&openings===preview.openings],['available',true]]);
     assert.deepEqual(calls.filter(([event])=>event==='append'),[['append',0],['append',1]]);
    }
   }
   assert(v.state.closed>=1);
   assert.deepEqual(v.items,[0,1,0,1]);
  }finally{f.close();}
 });
}
test('late viewer can bootstrap from a forwarding viewer without a host link',async()=>{
 const f=await fixture();try{const h=f.node('host',{host:true}),relay=f.node('relay'),leaf=f.node('leaf');f.connect('host','relay');await h.room.publish(input('init',0));await h.room.publish(input('media',1));await until(()=>relay.items.includes(1));f.connect('relay','leaf');await until(()=>leaf.items.includes(1));assert.deepEqual(leaf.items,[0,1]);assert(f.deliveries.some(([a,b])=>a==='leaf'&&b==='relay'));}finally{f.close()}
});
test('a viewer that opts out of forwarding does not serve cached fragments',async()=>{
 const f=await fixture();try{const h=f.node('host',{host:true}),leaf=f.node('leaf',{forward:false});f.connect('host','leaf');await h.room.publish(input('init',0));await h.room.publish(input('media',1));await until(()=>leaf.items.includes(1));const cached=[...leaf.cache.keys()];assert(cached.length>=2);assert(cached.every(hash=>!leaf.room.canServe(hash,'host')));}finally{f.close()}
});

test('a slow host does not prevent an available forwarding viewer from supplying',async()=>{
 const f=await fixture();try{const h=f.node('host',{host:true}),relay=f.node('relay'),leaf=f.node('leaf');f.connect('host','relay');await h.room.publish(input('init',0));await h.room.publish(input('media',1));await until(()=>relay.items.includes(1));h.state.slow=1200;f.connect('relay','leaf');f.connect('host','leaf');await until(()=>leaf.items.includes(1),1000);assert(f.deliveries.some(([a,b])=>a==='leaf'&&b==='relay'));}finally{f.close()}
});

test('a validly signed non-contiguous window does not advance the current head',async()=>{
 const f=await fixture();try{const h=f.node('host',{host:true}),v=f.node('viewer');f.connect('host','viewer');await h.room.publish(input('init',0));await h.room.publish(input('media',1));await until(()=>v.items.includes(1));const init=await h.engine.put(input('init',0)),one=await h.engine.put(input('media',1)),three=await h.engine.put(input('media',3));const now=Date.now();const bad=await signHead({version:'semk2-pilot/1',roomId:'room',epochId:randomKey(),sequence:99,issuedAtMs:now+100,expiresAtMs:now+30000,ended:false,objects:[init,one,three]},f.identity.privateKey);const previous=v.room.snapshot().headSequence;v.room.message('host',{op:'LIVE_HEAD',head:bad});await sleep(50);assert.equal(v.room.snapshot().headSequence,previous);assert.deepEqual(v.items,[0,1]);}finally{f.close()}
});
test('a decoder failure is reported and halts picture appends',async()=>{
 const f=await fixture();try{const h=f.node('host',{host:true}),v=f.node('viewer');v.state.failOn=1;f.connect('host','viewer');await h.room.publish(input('init',0));await h.room.publish(input('media',1));await until(()=>v.state.failed);await h.room.publish(input('media',2));await sleep(50);assert.deepEqual(v.items,[0]);assert(v.state.failed);}finally{f.close()}
});
test('later verified fragments must form a playable section before a viewer skips',async()=>{
 const f=await fixture();try{
  const {host,viewer,head,offer}=await gapFixture(f);
  const missing=await host.engine.put(input('media',2));host.cache.delete(missing.infoHash);
  await head([missing]);await offer(3,4);await offer(6,8);
  viewer.state.now=100;viewer.room.tick();assert.equal(viewer.state.waiting,'gap');
  viewer.state.now+=f.config.swarm.strandedAfterSeconds*1000+1;viewer.room.tick();
  assert.equal(viewer.state.closed,0,'scattered fragments do not replace the original buffer');
  assert.deepEqual(viewer.items,[0,1]);
 }finally{f.close()}
});

test('network cooldown stops picture requests, respects user pause, and a fast probe resumes',async()=>{
 const f=await fixture();try{const h=f.node('host',{host:true}),v=f.node('viewer');v.state.now=1000;f.connect('host','viewer');await h.room.publish(input('init',0));await h.room.publish(input('media',1));await until(()=>v.items.includes(1));v.state.now=1000+f.config.slowPicture.probeSeconds*1000;v.state.advice='lower-quality';v.room.tick();assert.equal(v.room.snapshot().network.state,'normal','slow with picture still playing is not a reason to stop asking');v.state.stalled=true;v.room.tick();assert.equal(v.room.snapshot().network.state,'cooldown');assert.equal(v.state.networkPaused,true);const next={...input('media',2),bytes:new Uint8Array(100000).fill(2)};await h.room.publish(next);await sleep(40);assert(!v.items.includes(2));v.state.now+=f.config.slowPicture.pauseSeconds*1000+1;v.state.paused=true;v.room.tick();assert.equal(v.room.snapshot().network.state,'cooldown');v.state.paused=false;v.room.tick();await until(()=>v.items.includes(2));assert.equal(v.room.snapshot().network.state,'normal');assert.equal(v.state.networkPaused,false);assert.equal(v.room.snapshot().network.recoveries,1);}finally{f.close()}
});

for(const scenario of ['exact successor','locally seeded successor','lookahead']){
 test(`only freshly verified exact cursor pieces reach the player during ${scenario}`,async()=>{
  const f=await fixture();let finish;
  try{
   const {host,viewer,media,head,announce}=await gapFixture(f,85000);
   const received=[];
   viewer.sink.observeRefillProgress=(d,reading)=>received.push({sequence:d.sequence,...reading});
   const first=await host.engine.put(media(2)),later=await host.engine.put(media(3));
   const target=scenario==='lookahead'?later:first;
   const fetch=viewer.engine.fetch;
   let report;
   viewer.engine.fetch=(d,peers,signal,progress,...rest)=>d.infoHash===target.infoHash
    ?new Promise(resolve=>{report=progress;finish=()=>resolve(fetch(d,peers,signal,progress,...rest));})
    :fetch(d,peers,signal,progress,...rest);
   viewer.state.now=10000;
   await head([first,later]);announce(target);
   await until(()=>!!report);
   const seeds=scenario==='locally seeded successor'?16384:0;
   viewer.state.now=10100;
   report({verifiedBytes:16384+seeds,totalBytes:85000,remoteVerifiedBytes:16384});
   viewer.state.now=10250;
   report({verifiedBytes:49152+seeds,totalBytes:85000,remoteVerifiedBytes:49152});
   assert.deepEqual(received,scenario==='exact successor'?
    [{sequence:2,requestedAt:10000,firstPieceAt:10100,observedAt:10100,bytes:16384},
     {sequence:2,requestedAt:10000,firstPieceAt:10100,observedAt:10250,bytes:49152}]:[]);
  }finally{f.close();finish?.();}
 });
}

test('recent playable append defers cooldown until progress has stopped for the probe interval',async()=>{
 const f=await fixture();try{
  const h=f.node('host',{host:true}),v=f.node('viewer');v.state.now=1000;v.state.growBuffer=true;f.connect('host','viewer');
  await h.room.publish(input('init',0));await h.room.publish(input('media',1));await until(()=>v.items.includes(1));
  const interval=f.config.slowPicture.probeSeconds*1000;v.state.stalled=true;v.state.advice='lower-quality';
  v.state.now=1000+interval-1;v.room.tick();assert.equal(v.room.snapshot().network.state,'normal');
  await h.room.publish(input('media',2));await until(()=>v.items.includes(2));
  v.state.now=1000+2*interval-2;v.room.tick();assert.equal(v.room.snapshot().network.state,'normal','new playable data resets the no-progress interval');
  v.state.now++;v.room.tick();assert.equal(v.room.snapshot().network.state,'cooldown','the complete no-progress interval permits cooldown');assert.equal(v.state.networkPaused,true);
 }finally{f.close()}
});

test('compact signed heads are paced and late relay catches up despite slow fetches',async()=>{
 const f=await fixture();try{const h=f.node('host',{host:true}),r=f.node('relay'),v=f.node('leaf');
  await h.room.publish(input('init',0));for(let i=1;i<=5;i++)await h.room.publish(input('media',i));
  h.state.slow=180;f.connect('host','relay');await until(()=>r.items.includes(5),5000);
  assert.deepEqual(r.items,[0,1,2,3,4,5]);
  const sent=f.heads.filter(x=>x.from==='host'&&x.to==='relay');assert(sent.length>=5);assert(sent.every(x=>x.bytes<4096));
  assert(sent.slice(1).every((x,i)=>x.at-sent[i].at>=35));
  r.state.slow=120;f.connect('relay','leaf');await until(()=>v.items.includes(5),5000);
  assert.deepEqual(v.items,[0,1,2,3,4,5]);assert(f.heads.filter(x=>x.from==='relay'&&x.to==='leaf').every(x=>x.bytes<4096));
 }finally{f.close()}
});

test('cache loss withdraws the exact verified claim and opt-out revokes active service',async()=>{
 const f=await fixture();try{const h=f.node('host',{host:true}),v=f.node('viewer');f.connect('host','viewer');await h.room.publish(input('init',0));await h.room.publish(input('media',1));await until(()=>v.items.includes(1));await sleep(150);
 const entry=[...v.cache.values()].find(x=>x.d.sequence===1);assert(entry);v.cache.delete(entry.d.infoHash);v.room.tick();
 assert(v.state.withdrawals.some(x=>x.d.infoHash===entry.d.infoHash&&x.d.sequence===1&&x.epoch));
 v.state.forward=false;v.room.forwardingChanged();assert(v.state.revoked.some(x=>x.peer==='host'));
 }finally{f.close()}
});

test('a legacy leaf receives a source-signed complete window through an upgraded relay',async()=>{
 const f=await fixture();try{const h=f.node('host',{host:true}),r=f.node('relay'),v=f.node('legacy');v.state.legacy=true;
  f.connect('host','relay');await h.room.publish(input('init',0));for(let i=1;i<=5;i++)await h.room.publish(input('media',i));
  await until(()=>r.items.includes(5),4000);f.connect('relay','legacy');
  await until(()=>f.heads.some(x=>x.from==='relay'&&x.to==='legacy'&&x.head.objects?.length===6),4000);
  await until(()=>v.items.includes(5),4000);assert.deepEqual(v.items,[0,1,2,3,4,5]);
  assert(f.heads.filter(x=>x.from==='relay'&&x.to==='legacy').every(x=>!x.head.capability));
 }finally{f.close()}
});

for(const known of [false,true])test(`a gap with ${known?'known':'missing'} metadata rejoins using a verified contiguous section`,async()=>{
 const f=await fixture();try{
  const {host,viewer,head,offer,announce}=await gapFixture(f);
  if(known){
   const missing=await host.engine.put(input('media',2));host.cache.delete(missing.infoHash);
   await head([missing]);announce(missing);
  }
  await offer(3,7);
  viewer.state.now=100;viewer.room.tick();assert.equal(viewer.state.waiting,'gap');
  viewer.state.now+=f.config.swarm.strandedAfterSeconds*1000-1;viewer.room.tick();
  assert.deepEqual(viewer.items,[0,1],'the missing fragment still has time to arrive');
  viewer.state.now++;viewer.room.tick();await until(()=>viewer.items.includes(7));
  assert.equal(viewer.state.closed,1);
  assert.equal(viewer.state.waiting,'refilling');
  assert.deepEqual(viewer.items,[0,1,0,3,4,5,6,7]);
  assert.equal(f.deliveries.filter(([id,,seq])=>id==='viewer'&&seq===0).length,1,'the verified init was reused');
 }finally{f.close()}
});

test('a missing fragment that arrives in time fills the gap without restarting the player',async()=>{
 const f=await fixture();try{
  const {host,viewer,head,offer,announce}=await gapFixture(f);
  const two=await host.engine.put(input('media',2));await head([two]);await offer(3,7);
  viewer.state.now=100;viewer.room.tick();assert.equal(viewer.state.waiting,'gap');
  announce(two);await until(()=>viewer.items.includes(7));viewer.room.tick();
  assert.equal(viewer.state.closed,0);
  assert.equal(viewer.state.waiting,null);
  assert.deepEqual(viewer.items,[0,1,2,3,4,5,6,7]);
 }finally{f.close()}
});

test('a gap never discards picture that is advancing or explicitly paused',async()=>{
 const f=await fixture();try{
  const {viewer,offer}=await gapFixture(f);await offer(3,7);
  viewer.state.now=100;viewer.room.tick();
  viewer.state.now+=f.config.swarm.strandedAfterSeconds*1000+1;viewer.state.playing=true;viewer.room.tick();
  assert.equal(viewer.state.closed,0);assert.equal(viewer.state.waiting,null);
  viewer.state.playing=false;viewer.state.paused=true;viewer.room.tick();
  viewer.state.now+=f.config.swarm.strandedAfterSeconds*1000;viewer.room.tick();
  assert.equal(viewer.state.closed,0);
  viewer.state.paused=false;viewer.room.tick();
  viewer.state.now+=f.config.swarm.strandedAfterSeconds*1000;viewer.room.tick();
  await until(()=>viewer.items.includes(7));assert.equal(viewer.state.closed,1);
 }finally{f.close()}
});

test('an advancing viewer gives the missing fragment time and rejoins locally on stall without cooldown',async()=>{
 const f=await fixture();try{
  const {viewer,offer}=await gapFixture(f);await offer(3,7);
  viewer.state.now=30_000;viewer.state.advice='lower-quality';viewer.state.playing=true;
  viewer.room.tick();viewer.state.now+=f.config.swarm.strandedAfterSeconds*1000;viewer.room.tick();
  assert.deepEqual(viewer.items,[0,1]);assert.equal(viewer.state.closed,0);
  viewer.state.playing=false;viewer.state.stalled=true;viewer.room.tick();
  await until(()=>viewer.items.includes(7));
  assert.deepEqual(viewer.items,[0,1,0,3,4,5,6,7]);
  assert.equal(viewer.room.snapshot().network.pauses,0);
 }finally{f.close()}
});

test('a fresh gap with a verified replacement completes its grace without entering cooldown',async()=>{
 const f=await fixture();try{
  const {viewer,offer}=await gapFixture(f);await offer(3,7);
  viewer.state.now=30_000;viewer.state.advice='lower-quality';viewer.state.stalled=true;
  viewer.room.tick();assert.equal(viewer.state.waiting,'gap');
  assert.equal(viewer.room.snapshot().network.state,'normal');
  assert.equal(viewer.state.closed,0);
  viewer.state.now+=f.config.swarm.strandedAfterSeconds*1000;viewer.room.tick();
  await until(()=>viewer.items.includes(7));assert.equal(viewer.room.snapshot().network.pauses,0);
 }finally{f.close()}
});

for(const choice of ['sound','words'])test(`verified picture repairs during network cooldown while preserving a choice of ${choice}`,async()=>{
 const f=await fixture();try{
  const {viewer,offer}=await gapFixture(f);await offer(3,5);
  viewer.state.now=30_000;viewer.state.advice='lower-quality';viewer.state.stalled=true;
  viewer.room.tick();assert.equal(viewer.room.snapshot().network.state,'cooldown');
  viewer.state.breakMode=choice;viewer.state.breakSoundChosen=choice==='sound';viewer.state.paused=true;
  viewer.state.now+=f.config.swarm.strandedAfterSeconds*1000;viewer.room.tick();
  assert.equal(viewer.state.closed,0,'manual picture pause keeps its current position');
  assert.equal(viewer.state.networkPaused,true);
  viewer.state.paused=false;viewer.room.tick();
  viewer.state.now+=f.config.swarm.strandedAfterSeconds*1000;viewer.room.tick();
  await until(()=>viewer.items.includes(5));
  assert.deepEqual(viewer.items,[0,1,0,3,4,5]);
  assert.deepEqual(viewer.state.restored,[choice,choice==='sound']);
  assert.equal(viewer.state.networkPaused,false);
  assert.equal(viewer.room.snapshot().network.state,'normal');
  assert.equal(viewer.room.snapshot().network.probes,0);
 }finally{f.close()}
});

test('a verified next fragment that refills the existing picture during a slow probe restores playback without reopening',async()=>{
 const f=await fixture();try{
  const {host,viewer,head,announce}=await gapFixture(f);
  viewer.state.now=30_000;viewer.state.advice='lower-quality';viewer.state.stalled=true;
  viewer.room.tick();assert.equal(viewer.room.snapshot().network.state,'cooldown');
  const two=await host.engine.put(input('media',2));host.state.slow=40;
  await head([two]);announce(two);await until(()=>viewer.room.snapshot().mediaSequence===2);
  viewer.state.growBuffer=true;viewer.state.readiness='ready';
  viewer.state.now+=f.config.slowPicture.pauseSeconds*1000;viewer.room.tick();
  await until(()=>viewer.items.includes(2)&&viewer.room.snapshot().network.state==='normal');
  assert.deepEqual(viewer.items,[0,1,2]);assert.equal(viewer.state.closed,0);
  assert.equal(viewer.state.networkPaused,false);
  assert.equal(viewer.room.snapshot().network.pauses,1,'a verified refill does not enter another cooldown');
  assert.equal(viewer.room.snapshot().network.probes,1);
  assert.equal(viewer.room.snapshot().network.recoveries,0,'the probe rate itself remained slow');
 }finally{f.close()}
});

test('a recovery from an explicit break waits for the configured refill target and preserves the choice',async()=>{
 const f=await fixture();try{
  f.config.ready.bufferFraction=0.5;
  const {viewer,offer}=await gapFixture(f);
  viewer.state.breakMode='sound';viewer.state.breakSoundChosen=true;
  await offer(3,4);
  viewer.state.now=100;viewer.room.tick();
  viewer.state.now+=f.config.swarm.strandedAfterSeconds*1000;viewer.room.tick();
  assert.equal(viewer.state.closed,0,'four verified seconds cannot replace a six-second refill');
  await offer(5,5);viewer.room.tick();await until(()=>viewer.items.includes(5));
  assert.deepEqual(viewer.state.restored,['sound',true]);
  assert.deepEqual(viewer.items,[0,1,0,3,4,5]);
 }finally{f.close()}
});

test('gap recovery pins the obtainable section with the most verified fragments',async()=>{
 const f=await fixture();try{
  const {host,viewer,head,offer,announce}=await gapFixture(f);
  await offer(3,4);
  viewer.state.now=100;viewer.room.tick();
  const later=[];
  for(let sequence=5;sequence<=8;sequence++)later.push(await host.engine.put(input('media',sequence)));
  host.state.slow=250;await head(later);for(const part of later)announce(part);
  await until(()=>viewer.room.snapshot().mediaSequence===8);
  viewer.state.now+=f.config.swarm.strandedAfterSeconds*1000;viewer.room.tick();
  assert.deepEqual(viewer.room.snapshot().receiveProgress.replacement,{first:3,last:7});
  assert.equal(viewer.state.closed,0,'partial verified section stays queued');
  await until(()=>[5,6,7].every(seq=>viewer.room.snapshot().receiveProgress.ready.includes(seq)));
  viewer.room.tick();await until(()=>viewer.items.includes(7));
  assert.deepEqual(viewer.items.slice(0,8),[0,1,0,3,4,5,6,7]);
 }finally{f.close()}
});

test('source defers only for a live alternate and accepts urgency only for its current signed identity',async()=>{
 const f=await fixture();try{const h=f.node('host',{host:true}),relay=f.node('relay'),leaf=f.node('leaf');f.connect('host','relay');f.connect('host','leaf');
 await h.room.publish(input('init',0));await h.room.publish(input('media',1));await until(()=>relay.items.includes(1));await sleep(100);
 const d=[...h.cache.values()].find(x=>x.d.sequence===1).d,head=f.heads.find(x=>x.from==='host'&&x.head.objects?.some(y=>y.infoHash===d.infoHash))?.head;assert(head);
 assert.equal(h.room.defer(d.infoHash,'leaf'),true);
 h.room.message('leaf',{op:'LIVE_URGENT',epochId:'a'.repeat(43),sequence:1,infoHash:d.infoHash});assert.equal(h.room.urgent(d.infoHash,'leaf'),false);
 h.room.message('leaf',{op:'LIVE_URGENT',epochId:head.epochId,sequence:2,infoHash:d.infoHash});assert.equal(h.room.urgent(d.infoHash,'leaf'),false);
 h.room.message('leaf',{op:'LIVE_URGENT',epochId:head.epochId,sequence:1,infoHash:d.infoHash});assert.equal(h.room.urgent(d.infoHash,'leaf'),true);
 h.room.readyPeer('relay',false);assert.equal(h.room.defer(d.infoHash,'leaf'),false,'a departed alternate cannot delay the last holder');
 }finally{f.close()}
});

test('the sharer sees its own picture, in order, in the same player',async()=>{
 const f=await fixture();try{const h=f.node('host',{host:true});await h.room.publish(input('init',0));for(let i=1;i<=4;i++)await h.room.publish(input('media',i));await until(()=>h.items.includes(4));assert.deepEqual(h.items,[0,1,2,3,4]);assert.equal(h.room.snapshot().delivered,5);}finally{f.close()}
});

test('host queue drains after buffer space returns and closes when source stops',async()=>{
 const f=await fixture();try{const h=f.node('host',{host:true});h.state.buffered=100;await h.room.publish(input('init',0));await h.room.publish(input('media',1));assert.deepEqual(h.items,[]);h.state.buffered=0;h.room.tick();await until(()=>h.items.includes(1));assert.deepEqual(h.items,[0,1]);h.room.stop();assert.equal(h.state.closed,1);assert.equal(h.room.snapshot().player,null);}finally{f.close()}
});
test('host keeps the first media when init append is still in flight',async()=>{
 const f=await fixture();try{const h=f.node('host',{host:true});let release;h.state.blockInit=new Promise(r=>release=r);await h.room.publish(input('init',0));await h.room.publish(input('media',1));release();await until(()=>h.items.includes(1));assert.deepEqual(h.items,[0,1]);}finally{f.close()}
});

test('host bounds queued media and rejoins retained fragments after falling behind',async()=>{
 const f=await fixture();try{f.config.devices.phone.cacheBytes=12;const h=f.node('host',{host:true});h.state.buffered=100;await h.room.publish(input('init',0));for(let i=1;i<=6;i++)await h.room.publish(input('media',i));h.state.buffered=0;h.room.tick();await until(()=>h.items.length===1);h.room.tick();await until(()=>h.items.includes(6));assert.deepEqual(h.items,[0,0,4,5,6]);assert.equal(h.state.closed,1);}finally{f.close()}
});

test('the next missing media is urgent even when the buffer is empty',async()=>{
 const f=await fixture();try{const h=f.node('host',{host:true}),v=f.node('viewer');f.connect('host','viewer');await h.room.publish(input('init',0));await h.room.publish(input('media',1));await until(()=>v.items.includes(1));assert(v.state.urgent.includes(1));}finally{f.close()}
});

test('a viewer whose page is out of sight asks for no more picture, and rejoins when it is back',async()=>{
 const f=await fixture();try{const h=f.node('host',{host:true}),v=f.node('viewer');f.connect('host','viewer');
  await h.room.publish(input('init',0));await h.room.publish(input('media',1));await until(()=>v.items.includes(1));
  v.state.away=true;const before=v.room.snapshot().wanted;
  for(let i=2;i<=4;i++)await h.room.publish(input('media',i));await new Promise(r=>setTimeout(r,150));
  assert.equal(v.items.includes(4),false,'nothing fetched while away');assert.equal(v.room.snapshot().wanted,before);
  v.room.tick();v.state.away=false;v.room.tick();
  await h.room.publish(input('media',5));await until(()=>v.items.includes(5));
 }finally{f.close()}
});
test('the sharer does not decode its own picture while its page is out of sight',async()=>{
 const f=await fixture();try{const h=f.node('host',{host:true});await h.room.publish(input('init',0));await h.room.publish(input('media',1));await until(()=>h.items.includes(1));
  h.state.away=true;await h.room.publish(input('media',2));await h.room.publish(input('media',3));await new Promise(r=>setTimeout(r,50));
  assert.equal(h.items.includes(3),false);
 }finally{f.close()}
});

test('hiding cancels in-flight viewer transfers and resumes using the same peer links',async()=>{
 const f=await fixture();try{const h=f.node('host',{host:true}),v=f.node('viewer');f.connect('host','viewer');
  await h.room.publish(input('init',0));await h.room.publish(input('media',1));await until(()=>v.items.includes(1));
  h.state.slow=300;await h.room.publish(input('media',2));await until(()=>v.room.snapshot().wanted>0);
  v.state.away=true;v.room.tick();assert.equal(v.room.snapshot().wanted,0);
  await sleep(350);assert.equal(v.items.includes(2),false);assert.equal(f.deliveries.some(([id,,seq])=>id==='viewer'&&seq===2),false);
  h.state.slow=0;v.state.away=false;v.room.tick();await until(()=>v.items.includes(2));assert.equal(v.room.snapshot().peers,1);
 }finally{f.close()}
});
test('host stays suspended past its retained window and resumes at the latest fragment',async()=>{
 const f=await fixture();try{const h=f.node('host',{host:true}),v=f.node('viewer');f.connect('host','viewer');
  await h.room.publish(input('init',0));await h.room.publish(input('media',1));await until(()=>h.items.includes(1));
  h.state.breakMode='words';h.state.breakSoundChosen=true;h.state.paused=true;h.state.away=true;h.room.tick();const before=h.items.length;
  for(let i=2;i<=32;i++){await h.room.publish(input('media',i));h.room.tick()}
  assert.equal(h.items.length,before);assert.equal(h.state.closed,0);assert.equal(h.room.snapshot().published,33);
  h.state.away=false;h.room.tick();await until(()=>h.items.includes(32));await until(()=>v.room.snapshot().headSequence>=33);
  const window=Math.min(24,Math.ceil(f.config.delayLadderSeconds[f.config.devices.phone.startRung-1]/f.config.fragmentSeconds)+3);
  await until(()=>h.items.includes(32));const resumed=h.items.slice(before);
  assert.deepEqual(resumed,[0,...Array.from({length:window},(_,i)=>33-window+i)]);
  assert.equal(h.room.snapshot().peers,1);
 }finally{f.close()}
});

test('return preserves an explicit break and user pause',async()=>{
 const f=await fixture();try{const h=f.node('host',{host:true}),v=f.node('viewer');f.connect('host','viewer');
  await h.room.publish(input('init',0));await h.room.publish(input('media',1));await until(()=>v.items.includes(1));
  v.state.breakMode='words';v.state.breakSoundChosen=true;v.state.paused=true;v.state.away=true;v.room.tick();
  await h.room.publish(input('media',2));v.state.away=false;v.room.tick();
  assert.deepEqual(v.state.restored,['words',true]);assert.equal(v.room.snapshot().player.pausedByUser,true);
 }finally{f.close()}
});

const recoveryPart=(sequence,size=1000)=>({...input('media',sequence),bytes:new Uint8Array(size).fill(sequence)});

for(const mode of ['known next part','no holder','too slow for the deadline'])test(`a slow probe with four of six refill seconds applies the bounded follow-up policy (${mode})`,async()=>{
 const f=await fixture();try{
  const {host,viewer,head,offer,announce}=await gapFixture(f,65_000);
  await offer(3,3);
  viewer.state.now=30_000;viewer.state.advice='lower-quality';viewer.state.stalled=true;
  viewer.state.breakMode='sound';viewer.state.breakSoundChosen=true;
  viewer.room.tick();assert.equal(viewer.room.snapshot().network.state,'cooldown');
  const missing=await host.engine.put(recoveryPart(2)),last=await host.engine.put(recoveryPart(4,mode==='too slow for the deadline'?400_000:1000));
  host.state.slow=80;
  await head([missing]);announce(missing);
  await head([last]);if(mode!=='no holder')announce(last);
  await until(()=>viewer.room.snapshot().mediaSequence===4);
  viewer.state.growBuffer=true;viewer.state.readyAt=6;
  viewer.state.now+=f.config.slowPicture.pauseSeconds*1000;viewer.room.tick();
  await until(()=>viewer.items.includes(3));
  if(mode==='known next part'){
   await until(()=>viewer.items.includes(4));
   assert.equal(viewer.room.snapshot().network.state,'normal');
   assert.equal(viewer.room.snapshot().network.pauses,1);
   assert.equal(viewer.state.buffered,6);
  }else{
   await until(()=>viewer.room.snapshot().network.pauses===2);
   assert.equal(viewer.room.snapshot().network.state,'cooldown');
   assert.equal(viewer.state.buffered,4);
   assert(!viewer.items.includes(4));
  }
  assert.equal(viewer.room.snapshot().network.probes,1);
  assert.equal(viewer.state.closed,0);
  assert.equal(viewer.state.breakMode,'sound');assert.equal(viewer.state.breakSoundChosen,true);
 }finally{f.close()}
});

for(const mode of ['verified adjacent piece','advertisements only'])test(`the first cooldown admits one immediate cursor probe only if payload already returned (${mode})`,async()=>{
 const f=await fixture();try{
  const {host,viewer,head,offer,announce}=await gapFixture(f,65_000);
  viewer.state.now=25_000;
  if(mode==='verified adjacent piece')await offer(3,3);
  const next=await host.engine.put(recoveryPart(2));host.state.slow=80;
  await head([next]);
  await until(()=>viewer.room.snapshot().receiveProgress.hasNext);
  viewer.state.advice='lower-quality';viewer.state.stalled=true;viewer.state.readyAt=4;viewer.state.growBuffer=true;
  announce(next); // The advert alone must not count as a running exact request.
  assert.equal(viewer.room.snapshot().receiveProgress.nextHolders,1);
  viewer.room.tick();
  if(mode==='verified adjacent piece'){
   assert.equal(viewer.room.snapshot().network.state,'probing');
   await until(()=>viewer.items.includes(3));
   assert.deepEqual(viewer.room.snapshot().network,{state:'normal',pauses:0,probes:1,recoveries:0});
  }else{
   assert.deepEqual(viewer.room.snapshot().network,{state:'cooldown',pauses:1,probes:0,recoveries:0});
   await sleep(100);assert(!viewer.items.includes(2),'the unreachable probe settles without payload');
  }
 }finally{f.close()}
});

test('verified replacement bytes can qualify a first probe for the single remaining signed part',async()=>{
 const f=await fixture();try{
  const {host,viewer,head,offer,announce}=await gapFixture(f,65_000);
  viewer.state.now=25_000;viewer.state.breakMode='words';
  await offer(3,4);
  const remaining=await host.engine.put(recoveryPart(5));host.state.slow=55;
  await head([remaining]);announce(remaining);
  await until(()=>viewer.room.snapshot().mediaSequence===5);
  viewer.state.advice='lower-quality';viewer.state.stalled=true;
  viewer.room.tick();
  assert.deepEqual(viewer.room.snapshot().network,{state:'probing',pauses:0,probes:1,recoveries:0});
  await until(()=>viewer.cache.has(remaining.infoHash));
  viewer.state.now+=f.config.swarm.strandedAfterSeconds*1000;
  viewer.room.tick();
  await until(()=>viewer.items.includes(5));
  assert.deepEqual(viewer.items,[0,1,0,3,4,5]);
  assert.equal(viewer.room.snapshot().network.pauses,0);
  assert.deepEqual(viewer.state.restored,['words',false]);
 }finally{f.close()}
});

for(const proof of ['verified remote','active owner request','cached'])test(`a targeted early probe can recover the signed cursor without a HAVE (${proof})`,async()=>{
 const f=await fixture();try{
  const {host,viewer,head,offer}=await gapFixture(f,65_000);
  viewer.state.now=25_000;viewer.state.stalled=true;
  if(proof==='cached')viewer.state.localCache=new Set([3]);
  const cursor=await host.engine.put(recoveryPart(2));
  const original=viewer.engine.fetch,asks=[];
  viewer.engine.fetch=(descriptor,peers,...rest)=>{
   if(descriptor.infoHash===cursor.infoHash)asks.push(...peers);
   return original(descriptor,peers,...rest);
  };
  await head([cursor]);
  await until(()=>viewer.room.snapshot().receiveProgress.hasNext);
  assert.deepEqual(asks,[],'the signed descriptor alone is insufficient');
  await offer(3,3);
  assert.equal(viewer.room.snapshot().receiveProgress.nextHolders,0);
  host.state.slow=80;viewer.state.now+=1000;
  if(proof==='active owner request'){
   viewer.room.tick();await until(()=>asks.length===1);
  }
  viewer.state.advice='lower-quality';
  viewer.state.growBuffer=true;viewer.state.buffered=2;viewer.state.readyAt=6;
  viewer.room.tick();
  if(proof==='cached'){
   assert.equal(viewer.room.snapshot().network.state,'cooldown');
   await sleep(100);
   assert.deepEqual(asks,[]);
   assert.deepEqual(viewer.items,[0,1]);
  }else{
   assert.equal(viewer.room.snapshot().network.state,'probing');
   await until(()=>viewer.items.includes(3));
   assert.deepEqual(viewer.items,[0,1,2,3]);
   assert.deepEqual(asks,['host'],'the once-only owner request continues across the transition');
   assert.deepEqual(viewer.room.snapshot().network,{state:'normal',pauses:0,probes:1,recoveries:0});
  }
 }finally{f.close()}
});

for(const proof of ['nearby live bytes','distant live bytes','nearby cached bytes','unavailable owner'])test(
 `an unseeded signed cursor only keeps a bounded refill after nearby remote progress (${proof})`,async()=>{
 const f=await fixture();try{
  const {host,viewer,head,offer}=await gapFixture(f,65_000,20);
  const near=proof!=='distant live bytes',proofSequence=near?24:25;
  const cursor=await host.engine.put(recoveryPart(21,65_000)),attempts=[];
  const fetch=viewer.engine.fetch;
  viewer.engine.fetch=async(d,peers,...args)=>{
   if(d.infoHash===cursor.infoHash){
    attempts.push(...peers);
    if(proof==='unavailable owner')throw Error('Source copy unavailable');
    viewer.state.now+=3000;
   }
   const bytes=await fetch(d,peers,...args);
   if(d.sequence===proofSequence)viewer.state.now+=1000;
   return bytes;
  };
  viewer.state.now=25_000;viewer.state.stalled=true;
  viewer.state.advice='lower-quality';viewer.state.breakMode='sound';
  viewer.state.growBuffer=true;viewer.state.buffered=2;viewer.state.readyAt=6;
  if(proof==='nearby cached bytes')viewer.state.localCache=new Set([proofSequence]);
  await head([cursor]);
  await until(()=>viewer.room.snapshot().receiveProgress.hasNext);
  assert.equal(viewer.room.snapshot().receiveProgress.nextHolders,0);
  assert.deepEqual(attempts,[],'the signed cursor alone does not ask the owner');
  await offer(proofSequence,proofSequence);
  assert.deepEqual(viewer.items,[0,20],'the newer signed bytes cannot play across the gap');
  assert.deepEqual(attempts,[],'the owner repair still waits for its assigned stagger');
  viewer.state.now+=1000;
  viewer.room.tick();
  if(proof==='nearby live bytes'){
   assert.equal(viewer.room.snapshot().network.state,'probing');
   await until(()=>viewer.items.includes(21)&&viewer.room.snapshot().network.state==='normal');
   assert.equal(viewer.state.buffered,4,'the exact missing fragment improves the refill without reaching six seconds');
   assert.equal(viewer.room.snapshot().network.pauses,0);
   // No current or replacement part becomes fetchable. The partial refill
   // has one ordinary no-progress interval and then an ordinary cooldown.
   viewer.state.now+=f.config.slowPicture.probeSeconds*1000-1;
   viewer.room.tick();assert.equal(viewer.room.snapshot().network.state,'normal');
   viewer.state.now++;
  }else if(proof==='unavailable owner'){
   assert.equal(viewer.room.snapshot().network.state,'probing');
   await until(()=>attempts.length===1);
   viewer.state.now+=f.config.slowPicture.probeSeconds*1000;
  }
  viewer.room.tick();
  assert.equal(viewer.room.snapshot().network.state,'cooldown');
  assert.equal(viewer.room.snapshot().network.pauses,1);
  viewer.state.now+=20_000;
  viewer.room.tick();assert.equal(viewer.room.snapshot().network.state,'cooldown');
  assert.deepEqual(attempts,proof==='nearby live bytes'||proof==='unavailable owner'?['host']:[]);
 }finally{f.close()}
});

for(const situation of ['already requesting','scheduled probe','silent supplier','withdrawn offer','cached object','explicit pause']){
 test(`one bounded probe protects a confirmed exact cursor and useful verified refill (${situation})`,async()=>{
  const f=await fixture(),release=Promise.withResolvers();
  try{
   const {host,viewer,head,announce,epoch}=await gapFixture(f,65_000,19);
   viewer.state.now=71_000;
   viewer.state.buffered=0.1;viewer.state.growBuffer=true;viewer.state.readyAt=6;
   viewer.state.stalled=true;viewer.state.breakMode='sound';
   const cursor=await host.engine.put(recoveryPart(20,1000));
   const original=viewer.engine.fetch,attempts=[];
   viewer.engine.fetch=async(d,peers,signal,progress)=>{
    if(d.infoHash===cursor.infoHash){
     attempts.push({peer:peers[0],signal});
     await new Promise((resolve,reject)=>{
      const aborted=()=>reject(Error('aborted'));
      signal.addEventListener('abort',aborted,{once:true});
      release.promise.then(()=>{signal.removeEventListener('abort',aborted);resolve();});
     });
     if(signal.aborted)throw Error('aborted');
    }
    return original(d,peers,signal,progress);
   };
   if(situation==='cached object')viewer.state.localCache=new Set([20]);
   await head([cursor]);await until(()=>viewer.room.snapshot().receiveProgress.hasNext);
   if(situation!=='scheduled probe'){
    announce(cursor);await until(()=>attempts.length===1);
    assert.equal(viewer.room.snapshot().receiveProgress.nextHolders,1);
   }
   if(situation==='withdrawn offer')viewer.room.message('host',{
    op:'LIVE_WITHDRAW',epochId:epoch,sequence:20,infoHash:cursor.infoHash,
   });
   viewer.state.now=79_000;viewer.state.advice='lower-quality';
   if(situation==='explicit pause'){
    viewer.state.paused=true;viewer.room.tick();
    assert.deepEqual(viewer.room.snapshot().network,{state:'normal',pauses:0,probes:0,recoveries:0});
    assert.equal(viewer.room.snapshot().player.pausedByUser,true);
    assert.equal(attempts.length,1);
    return;
   }
   viewer.room.tick();
   if(situation==='withdrawn offer'){
    assert.equal(viewer.room.snapshot().network.state,'cooldown');
    assert(attempts[0].signal.aborted);
    return;
   }
   const scheduled=situation==='scheduled probe';
   if(scheduled){
    assert.equal(viewer.room.snapshot().network.state,'cooldown');
    announce(cursor);
    assert.deepEqual(attempts,[]);
    viewer.state.now+=f.config.slowPicture.pauseSeconds*1000;
    viewer.room.tick();await until(()=>attempts.length===1);
   }
   assert.deepEqual(viewer.room.snapshot().network,{state:'probing',pauses:scheduled?1:0,probes:1,recoveries:0});
   assert.equal(attempts[0].peer,'host');
   assert.equal(attempts[0].signal.aborted,false,'the old exact wire continues into the probe');
   assert.deepEqual(viewer.items,[0,19]);
   if(situation==='silent supplier'){
    viewer.state.now+=f.config.slowPicture.probeSeconds*1000-1;viewer.room.tick();
    assert.equal(viewer.room.snapshot().network.state,'probing');
    assert.equal(attempts[0].signal.aborted,false);
    viewer.state.now++;viewer.room.tick();
    assert.equal(viewer.room.snapshot().network.state,'cooldown');
    assert(attempts[0].signal.aborted,'the probe has the original finite deadline');
   }else{
    await sleep(60); // A 1 KB wire payload is below the configured picture rate.
    viewer.state.now+=3000;release.resolve();
    await until(()=>viewer.items.includes(20));
    assert.equal(viewer.state.buffered,2.1);
    assert.equal(viewer.room.snapshot().network.recoveries,0,'this is a slow append rather than a fast probe');
    if(situation==='cached object'){
     assert.equal(viewer.room.snapshot().network.state,'cooldown','cached bytes do not confirm that the path is carrying picture');
    }else{
     assert.equal(viewer.room.snapshot().network.state,'normal','the exact verified append extends the contiguous buffer');
     assert.equal(viewer.room.snapshot().network.pauses,scheduled?1:0);
     viewer.state.now+=f.config.slowPicture.probeSeconds*1000-1;viewer.room.tick();
     assert.equal(viewer.room.snapshot().network.state,'normal');
     viewer.state.now++;viewer.room.tick();
     assert.equal(viewer.room.snapshot().network.state,'cooldown','absent further bytes, the normal refill deadline still applies');
    }
   }
   assert.equal(attempts.length,1,'no duplicate probe or second request for the same work');
  }finally{f.close();release.resolve();}
 });
}

for(const accepted of [true,false])test(`a lookahead already in flight receives a bounded urgency claim when it becomes the current gap (send ${accepted})`,async()=>{
 const f=await fixture();try{
  f.config.swarm.startRequests=1;f.config.swarm.maxRequests=1;
  const {host,viewer,head,announce}=await gapFixture(f);
  const send=viewer.engine.sendLiveUrgent;viewer.engine.sendLiveUrgent=(...args)=>{send(...args);return accepted};
  const cursor=await host.engine.put(input('media',2));const original=viewer.engine.fetch,asked=[];
  viewer.engine.fetch=(d,peers,signal,progress)=>{
   if(d.infoHash!==cursor.infoHash)return original(d,peers,signal,progress);
   asked.push(d.sequence);return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));
  };
  viewer.state.now=1000;viewer.state.buffered=10;viewer.state.playing=true;viewer.state.urgent=[];
  await head([cursor]);announce(cursor);await until(()=>asked.length===1);
  assert.deepEqual(viewer.state.urgent,[],'ordinary lookahead is not urgent yet');
  viewer.state.buffered=3;viewer.room.tick();assert.deepEqual(viewer.state.urgent,[],'opening preserves the ordinary send schedule');
  viewer.state.startupReason='ordinary';viewer.room.tick();assert.deepEqual(viewer.state.urgent,[2]);
  viewer.state.now=3499;viewer.room.tick();assert.deepEqual(viewer.state.urgent,[2]);
  viewer.state.now=3500;viewer.room.tick();assert.deepEqual(viewer.state.urgent,[2,2]);
  viewer.state.paused=true;viewer.room.tick();viewer.state.paused=false;viewer.room.tick();
  assert.deepEqual(viewer.state.urgent,[2,2,2],'pause clears the claim identity');
  viewer.room.message('host',{op:'DROPPED',track:'muxed',below:3});viewer.room.tick();
  viewer.room.tick();assert.deepEqual(viewer.state.urgent,[2,2,2],'withdrawn offer is never promoted');
  announce(cursor);viewer.room.tick();assert.deepEqual(viewer.state.urgent,[2,2,2,2]);
  assert.deepEqual(asked,[2],'promotion issues no additional fetch');
 }finally{f.close()}
});

test('a forwarding viewer keeps only the advertised first gap after playback supply stops',async()=>{
 const f=await fixture();try{
  const {host,viewer,head,announce}=await gapFixture(f);
  const relay=f.node('relay');f.connect('relay','viewer');
  const missing=await host.engine.put(input('media',2));
  const later=await host.engine.put(input('media',3));
  const fetch=viewer.engine.fetch;
  viewer.engine.fetch=(d,peers,signal,progress)=>d.sequence===2
   ?new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}))
   :fetch(d,peers,signal,progress);
  viewer.state.now=f.now()+6001;viewer.state.buffered=9;viewer.state.playing=true;
  await head([missing,later]);announce(missing);
  await until(()=>viewer.room.snapshot().receiveProgress.nextHolders===1);
  assert.equal(viewer.room.keepLiveRelayRequest(missing.infoHash,'host'),false,'no prior frame');
  viewer.state.hadPlayback=true;viewer.state.frames=1;viewer.state.startupReason='ordinary';viewer.room.tick();
  assert.equal(viewer.room.keepLiveRelayRequest(later.infoHash,'host'),false);
  assert.equal(viewer.room.keepLiveRelayRequest(missing.infoHash,'relay'),false);
  viewer.state.buffered=12;
  assert.equal(viewer.room.keepLiveRelayRequest(missing.infoHash,'host'),false);
  viewer.state.buffered=9;viewer.state.forward=false;
  assert.equal(viewer.room.keepLiveRelayRequest(missing.infoHash,'host'),false);
  viewer.state.forward=true;
  assert.equal(viewer.room.keepLiveRelayRequest(missing.infoHash,'host'),true);
  assert.deepEqual(viewer.room.snapshot().receiveProgress.keptRelaySequences,[2]);
  viewer.state.paused=true;
  assert.equal(viewer.room.keepLiveRelayRequest(missing.infoHash,'host'),false);
  viewer.state.paused=false;
  viewer.room.message('relay',{op:'HAVE',track:'muxed',from:2,to:2,infoHash:missing.infoHash});
  assert.equal(viewer.room.keepLiveRelayRequest(missing.infoHash,'host'),false,'the relay can now supply the gap');
 }finally{f.close()}
});

test('a signed return after head silence restarts the quiet cursor when the viewer wants picture',async()=>{
 const f=await fixture();try{
  const {host,viewer,head,announce}=await gapFixture(f);
  viewer.state.now=1000;viewer.state.hadPlayback=true;viewer.state.startupReason='ordinary';
  viewer.state.stalled=true;viewer.state.readyAt=6;
  const fetch=viewer.engine.fetch,attempts=[];
  viewer.engine.fetch=(d,peers,signal,...rest)=>{
   if(d.sequence!==2)return fetch(d,peers,signal,...rest);
   attempts.push(signal);
   if(attempts.length>1)return fetch(d,peers,signal,...rest);
   return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));
  };
  const missing=await host.engine.put(input('media',2));
  await head([missing]);announce(missing);await until(()=>attempts.length===1);
  await sleep(3050);

  async function advance(seq,time){
   viewer.state.now=time;
   await head([await host.engine.put(input('media',seq))]);
   await until(()=>viewer.room.snapshot().mediaSequence===seq);
  }
  await advance(5,3000);
  assert.equal(attempts[0].aborted,false,'a compact sequence jump alone is ordinary delivery');
  viewer.state.breakSoundChosen=true;
  await advance(6,10000);
  assert.equal(attempts[0].aborted,false,'a deliberate sound break does not renew picture requests');
  viewer.state.breakSoundChosen=false;
  await advance(7,17000);
  await until(()=>viewer.items.includes(2));
  assert.equal(attempts[0].aborted,true);
  assert.equal(attempts.length,2);
 }finally{f.close()}
});

test('protected refill waits for prior presented picture, fills only the target and ends on renewed frames',async()=>{
 const f=await fixture();try{
  f.config.swarm.startRequests=1;f.config.swarm.maxRequests=1;
  const {host,viewer,head,announce}=await gapFixture(f);
  viewer.state.startupReason='ordinary';viewer.state.playing=false;viewer.state.stalled=true;viewer.state.readyAt=6;viewer.state.buffered=0;
  viewer.room.tick();assert.equal(viewer.room.snapshot().receiveProgress.protectedRefill.active,false,'a play promise without frames is not prior playback');
  viewer.state.playing=true;viewer.state.stalled=false;viewer.state.frames=4;viewer.state.hadPlayback=true;viewer.room.tick();
  viewer.state.playing=false;viewer.state.stalled=true;viewer.state.growBuffer=true;viewer.room.tick();
  assert.equal(viewer.room.snapshot().receiveProgress.protectedRefill.active,true);
  for(let seq=2;seq<=4;seq++){
   const d=await host.engine.put(input('media',seq));await head([d]);announce(d);await until(()=>viewer.items.includes(seq));
  }
  const before=viewer.room.snapshot().receiveProgress.protectedRefill;
  assert.deepEqual(before.requestedSequences,[2,3,4]);assert.deepEqual(before.verifiedSequences,[2,3,4]);assert.deepEqual(before.appendedSequences,[2,3,4]);
  viewer.state.stalled=false;viewer.state.playing=true;viewer.room.tick();
  assert.equal(viewer.room.snapshot().receiveProgress.protectedRefill.active,true,'a play promise alone is not resumed movement');
  viewer.state.frames=5;viewer.room.tick();
  const after=viewer.room.snapshot().receiveProgress.protectedRefill;
  assert.equal(after.active,false);assert.equal(after.activations,1);assert.equal(after.resumptions,1);
 }finally{f.close()}
});

test('protected refill stops at missing metadata and accounts for playable reserve already buffered',async()=>{
 const f=await fixture();try{
  f.config.swarm.startRequests=1;f.config.swarm.maxRequests=1;
  const {host,viewer,head,announce}=await gapFixture(f);const original=viewer.engine.fetch,asked=[];
  viewer.engine.fetch=(d,peers,signal,progress)=>{
   if(d.sequence===2){asked.push(2);return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));}
   return original(d,peers,signal,progress);
  };
  viewer.state.startupReason='ordinary';viewer.state.frames=4;viewer.state.hadPlayback=true;viewer.state.playing=true;viewer.room.tick();
  viewer.state.playing=false;viewer.state.stalled=true;viewer.state.readyAt=6;viewer.state.buffered=0;viewer.room.tick();
  const parts={};for(const seq of [2,4,5,3])parts[seq]=await host.engine.put(input('media',seq));
  await head([parts[2]]);announce(parts[2]);await until(()=>asked.length===1);
  await head([parts[4]]);announce(parts[4]);await head([parts[5]]);announce(parts[5]);
  assert.deepEqual(viewer.room.snapshot().receiveProgress.protectedRefill.eligibleSequences,[2]);
  await head([parts[3]]);announce(parts[3]);
  assert.deepEqual(viewer.room.snapshot().receiveProgress.protectedRefill.eligibleSequences,[2,3,4]);
  viewer.state.buffered=3;
  assert.deepEqual(viewer.room.snapshot().receiveProgress.protectedRefill.eligibleSequences,[2,3]);
  viewer.state.buffered=6;
  assert.deepEqual(viewer.room.snapshot().receiveProgress.protectedRefill.eligibleSequences,[]);
  viewer.state.buffered=0;viewer.state.stalled=false;viewer.state.playing=true;viewer.state.frames=5;
  assert.deepEqual(viewer.room.snapshot().receiveProgress.protectedRefill.eligibleSequences,[],'movement stops new protected work before the next timer tick');
 }finally{f.close()}
});

test('protected refill does not cross a signed timeline discontinuity',async()=>{
 const f=await fixture();try{
  f.config.swarm.startRequests=1;f.config.swarm.maxRequests=1;
  const {host,viewer,head,announce}=await gapFixture(f);const original=viewer.engine.fetch;
  viewer.engine.fetch=(d,peers,signal,progress)=>d.sequence===2
   ?new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}))
   :original(d,peers,signal,progress);
  viewer.state.frames=4;viewer.state.hadPlayback=true;viewer.state.playing=true;viewer.room.tick();
  viewer.state.playing=false;viewer.state.stalled=true;viewer.state.readyAt=6;viewer.room.tick();
  for(const seq of [2,3,4]){
   const d=await host.engine.put({...input('media',seq),...(seq===4?{mediaStartMs:9000}:{})});await head([d]);announce(d);
  }
  assert.deepEqual(viewer.room.snapshot().receiveProgress.protectedRefill.eligibleSequences,[2,3]);
 }finally{f.close()}
});

test('protected refill keeps verified later bytes and appends them after the missing cursor',async()=>{
 const f=await fixture();try{
  f.config.swarm.startRequests=1;f.config.swarm.maxRequests=1;
  const {host,viewer,head,announce}=await gapFixture(f);const original=viewer.engine.fetch,asked=[];let release;
  viewer.engine.fetch=(d,peers,signal,progress)=>{
   asked.push(d.sequence);
   if(d.sequence===2)return new Promise((resolve,reject)=>{release=()=>resolve(host.cache.get(d.infoHash).bytes.slice());signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true})});
   return original(d,peers,signal,progress);
  };
  viewer.state.frames=4;viewer.state.hadPlayback=true;viewer.state.playing=true;viewer.state.buffered=10;viewer.room.tick();
  const parts={};for(const seq of [2,3,4])parts[seq]=await host.engine.put(input('media',seq));
  await head([parts[3]]);announce(parts[3]);await until(()=>viewer.cache.has(parts[3].infoHash));
  await head([parts[2]]);announce(parts[2]);await until(()=>!!release);
  await head([parts[4]]);announce(parts[4]);
  viewer.state.playing=false;viewer.state.stalled=true;viewer.state.readyAt=6;viewer.state.buffered=0;viewer.state.growBuffer=true;viewer.room.tick();
  const progress=viewer.room.snapshot().receiveProgress;
  assert(progress.ready.includes(3));assert.deepEqual(progress.protectedRefill.eligibleSequences,[2,4]);
  release();await until(()=>viewer.items.includes(3));
  assert.equal(asked.filter(seq=>seq===3).length,1,'the verified part is reused, not fetched again');
  assert.deepEqual(viewer.items.slice(0,4),[0,1,2,3]);
 }finally{f.close()}
});

test('protected refill evidence is reset with the verified source epoch',async()=>{
 const f=await fixture();try{
  const {viewer,init}=await gapFixture(f);viewer.state.frames=4;viewer.state.hadPlayback=true;viewer.state.playing=true;viewer.room.tick();
  viewer.state.playing=false;viewer.state.stalled=true;viewer.state.readyAt=6;viewer.room.tick();
  assert.equal(viewer.room.snapshot().receiveProgress.protectedRefill.activations,1);
  const now=Date.now(),nextEpoch=randomKey();
  const signed=await signHead({version:'semk2-pilot/1',roomId:'room',epochId:nextEpoch,sequence:0,issuedAtMs:now+100,
   expiresAtMs:now+30000,ended:false,objects:[init]},f.identity.privateKey);
  viewer.room.message('host',{op:'LIVE_HEAD',head:signed});
  await until(()=>viewer.room.snapshot().receiveProgress?.protectedRefill.activations===0);
  const data=viewer.room.snapshot().receiveProgress.protectedRefill;
  assert.equal(data.active,false);assert.deepEqual(data.requestedSequences,[]);assert.equal(data.resumptions,0);
 }finally{f.close()}
});

for(const choice of ['pause','away','sound','words'])test(`protected refill respects ${choice}`,async()=>{
 const f=await fixture();try{
  const {viewer}=await gapFixture(f);viewer.state.frames=4;viewer.state.hadPlayback=true;viewer.state.playing=true;viewer.room.tick();
  viewer.state.playing=false;viewer.state.stalled=true;viewer.state.readyAt=6;
  if(choice==='pause')viewer.state.paused=true;
  if(choice==='away')viewer.state.away=true;
  if(choice==='sound'){viewer.state.breakMode='sound';viewer.state.breakSoundChosen=true;}
  if(choice==='words')viewer.state.breakMode='words';
  viewer.room.tick();assert.equal(viewer.room.snapshot().receiveProgress.protectedRefill.active,false);
 }finally{f.close()}
});

for(const scenario of ['opening','recovery','playing','user paused','chosen sound','words'])test(`extra playable cursor priority is confined to recovery (${scenario})`,async()=>{
 const f=await fixture();try{
  f.config.swarm.startRequests=1;f.config.swarm.maxRequests=1;
  const {host,viewer,head,announce}=await gapFixture(f);
  const cursor=await host.engine.put(input('media',2)),later=await host.engine.put(input('media',4));
  const original=viewer.engine.fetch,asked=[];let cancelled=false;
  viewer.engine.fetch=(d,peers,signal,progress)=>{
   asked.push(d.sequence);
   if(d.infoHash===later.infoHash)return new Promise((_,reject)=>signal.addEventListener('abort',()=>{cancelled=true;reject(Error('aborted'))},{once:true}));
   return original(d,peers,signal,progress);
  };
  viewer.state.buffered=10;viewer.state.playing=scenario==='playing';viewer.state.stalled=false;
  viewer.state.startupReason=scenario==='opening'?null:'ordinary';
  viewer.state.paused=scenario==='user paused';viewer.state.away=scenario==='away';
  viewer.state.breakSoundChosen=scenario==='chosen sound';viewer.state.breakMode=scenario==='words'?'words':scenario==='recovery'?'waiting':'picture';
  await head([later]);announce(later);await until(()=>asked.includes(4));
  await head([cursor]);await until(()=>viewer.room.snapshot().receiveProgress.hasNext);
  assert.equal(viewer.room.snapshot().receiveProgress.priorityCursor,null,'signed metadata alone is not an eligible offer');
  announce(cursor);
  if(scenario==='recovery'){
   await until(()=>viewer.items.includes(2));
   assert.deepEqual(asked.slice(0,2),[4,2]);assert(cancelled);
   assert(!viewer.state.urgent.includes(2),'priority is local and does not create urgent wire claims');
  }else{
   await sleep(70);assert.deepEqual(asked,[4]);assert.equal(cancelled,false);
   assert.equal(viewer.room.snapshot().receiveProgress.priorityCursor,null);
  }
 }finally{f.close()}
});

for(const scenario of ['sole holder near the cursor','ample buffer','another holder','transfer cannot fit'])test(`verified lookahead prefers the exact cursor only within the bounded lead (${scenario})`,async()=>{
 const f=await fixture();try{
  f.config.swarm.startRequests=1;f.config.swarm.maxRequests=1;
  const {host,viewer,head,offer,announce}=await gapFixture(f,65_000);
  host.state.slow=600;
  await offer(3,3); // Finite real receipt supplies the rate and verified lookahead.
  host.state.slow=0;
  const size=scenario==='transfer cannot fit'?2_000_000:420_000;
  const cursor=await host.engine.put(recoveryPart(2,size)),later=await host.engine.put(recoveryPart(4));
  const relay=scenario==='another holder'?f.node('relay'):undefined;
  if(relay){relay.state.forceServe=true;await relay.engine.put(recoveryPart(2,size));f.connect('relay','viewer');}
  const fetch=viewer.engine.fetch,asked=[];
  let laterAborted=false;
  viewer.engine.fetch=(d,peers,signal,progress)=>{
   asked.push(d.sequence);
   if(d.infoHash===later.infoHash)return new Promise((_,reject)=>signal.addEventListener('abort',()=>{
     laterAborted=true;reject(Error('aborted'));
   },{once:true}));
   return fetch(d,peers,signal,progress);
  };
  viewer.state.playing=true;viewer.state.buffered=scenario==='ample buffer'?6.2:5.4;
  await head([later]);announce(later);
  await until(()=>asked.includes(4));
  await head([cursor]);await until(()=>viewer.room.snapshot().receiveProgress.hasNext);
  announce(cursor);
  if(relay)viewer.room.message('relay',{op:'HAVE',track:'muxed',from:2,to:2,infoHash:cursor.infoHash});
  await until(()=>viewer.room.snapshot().receiveProgress.nextHolders===(relay?2:1));
  if(scenario==='sole holder near the cursor'){
   await until(()=>viewer.items.includes(3));
   assert.deepEqual(asked,[4,2]);
   assert.equal(laterAborted,true,'the queued lookahead makes room within the existing recipient limit');
   assert(!viewer.state.urgent.includes(2),'early receiver preference does not send wire urgency');
  }else{
   await sleep(40);
   assert.deepEqual(asked,[4]);
   assert.equal(laterAborted,false);
   viewer.state.buffered=3.8;announce(cursor);
   await until(()=>viewer.items.includes(3));
   assert.deepEqual(asked,[4,2]);
   assert(viewer.state.urgent.includes(2),'the existing true-urgency path still takes over');
  }
 }finally{f.close()}
});
const FIRST_COPY='edge-stream/first-copy';
const FIRST_COPY_READY='edge-stream/first-copy-ready';
async function openingMesh(f,mode='mixed'){
 const ids=mode==='mixed-one'?['relay','other','phone']:['phone','relay','other','tablet'];
 const forwards=id=>mode==='all-forward'||(mode!=='all-receive'&&(id==='relay'||id==='other'));
 const host=f.node('host',{host:true,forwards,webSource:mode==='helper'?{lifetimeSeconds:30}:undefined});
 for(const id of ids){
  const viewer=f.node(id,{forward:forwards(id),forwards});
  if(mode==='hidden')viewer.state.hidden=true;
  if(mode==='cached')viewer.state.localCache=new Set([0]);
  if(mode==='legacy')viewer.state.legacy=true;
  viewer.state.wireUrgency=true;
  f.connect('host',id);
 }
 for(const [i,a] of ids.entries())for(const b of ids.slice(i+1))f.connect(a,b);
 await host.room.publish(input('init',0));
 await until(()=>ids.every(id=>f.nodes.get(id).items.includes(0)));
 const grants=()=>f.heads.filter(h=>h.head.capability===FIRST_COPY);
 const start=()=>host.room.publish(input('media',1));
 const complete=seq=>until(()=>ids.every(id=>f.nodes.get(id).items.includes(seq)));
 return {host,ids,forwards,grants,start,complete};
}

for(const mode of ['mixed-one','mixed-two']){
 test(`default ${mode} offers the first fragment to every neighbour before any relay delivers it`,async()=>{
  const f=await fixture();
  try{
   const {host,ids,grants,start,complete}=await openingMesh(f,mode);
   // Hold every download at the first media fragment so a rapid completion
   // cannot disguise a reservation by triggering a second round of adverts.
   const announced=new Set(),announce=host.engine.announceLiveHave;
   host.engine.announceLiveHave=(peer,d)=>{
    if(d.sequence===1)announced.add(peer);
    return announce(peer,d);
   };
   let resume;
   const blocked=new Promise(resolve=>{resume=resolve});
   for(const id of ids){
    const viewer=f.nodes.get(id),fetch=viewer.engine.fetch;
    viewer.engine.fetch=async(d,...args)=>{
     if(d.sequence===1)await blocked;
     return fetch(d,...args);
    };
   }
   try{
    await start();
    assert.deepEqual(announced,new Set(ids));
    assert.deepEqual(grants(),[]);
    assert.equal(host.room.snapshot().openingOffer,null);
    assert.equal(host.room.snapshot().firstCopies.waiting,0);
    assert.ok(!f.heads.some(h=>h.head.capability===FIRST_COPY_READY));
   }finally{resume()}
   await complete(1);
   await host.room.publish(input('media',2));await complete(2);
   for(const id of ids)assert.deepEqual(f.nodes.get(id).items,[0,1,2]);
  }finally{f.close()}
 });
}

test('an explicit mixed opening experiment gives just fragment one to a ready relay before the phones',async()=>{
 const f=await fixture();try{
  f.config.firstCopy.mixedOpeningMs=1500;
  const {host,forwards,grants,start,complete}=await openingMesh(f);
  host.state.slow=60;
  await start();
  assert.equal(grants().length,1);
  assert.equal(host.room.snapshot().openingOffer,'waiting');
  const chosen=grants()[0].to;
  assert.ok(forwards(chosen));
  await complete(1);
  assert.equal(host.room.snapshot().openingOffer,'holder');
  assert.deepEqual(f.deliveries.find(([,from,seq])=>from==='host'&&seq===1),[chosen,'host',1]);
  assert.equal(host.room.snapshot().firstCopies.waiting,0);
  await host.room.publish(input('media',2));await complete(2);
  assert.deepEqual(grants().map(x=>x.head.sequence),[1]);
  assert.ok(!f.heads.some(h=>h.head.capability===FIRST_COPY_READY&&h.head.sequence>0));
  assert.ok(!f.heads.some(h=>['edge-stream/relay-upload','edge-stream/relay-download'].includes(h.head.capability)));
 }finally{f.close()}
});

test('no opening reservation in ordinary rooms, helper rooms, or without current remote init evidence',async()=>{
 for(const mode of ['all-forward','all-receive','helper','disabled','hidden','cached','legacy','expired']){
  const f=await fixture();try{
   f.config.firstCopy.mixedOpeningMs=mode==='disabled'?0:1500;
   const {host,grants,start,complete}=await openingMesh(f,mode);
   if(mode==='expired')host.state.now=f.now()+10000;
   await start();await complete(1);
   assert.deepEqual(grants(),[],mode);
   assert.equal(host.room.snapshot().openingOffer,null,mode);
   if(['all-forward','all-receive','disabled'].includes(mode))assert.ok(!f.heads.some(h=>h.head.capability===FIRST_COPY_READY),mode);
  }finally{f.close()}
 }
});

test('mixed opening releases a failed, withdrawn, disconnected or silent relay without a second reservation',async()=>{
 for(const reason of ['send','withdraw','disconnect','silent']){
  const f=await fixture();try{
   f.config.firstCopy.mixedOpeningMs=200;
   const {host,grants,start}=await openingMesh(f);
   const announced=new Set(),original=host.engine.announceLiveHave,send=host.engine.sendLiveHead;
   host.engine.announceLiveHave=(peer,d)=>{if(d.sequence===1)announced.add(peer);return original(peer,d)};
   host.engine.sendLiveHead=(peer,h)=>reason==='send'&&h.capability===FIRST_COPY?false:send(peer,h);
   host.state.slow=400;
   await start();
   if(reason!=='send'){
    const chosen=grants()[0].to;
    assert.deepEqual([...announced],[chosen]);
    if(reason==='disconnect')host.room.readyPeer(chosen,false);
    if(reason==='withdraw'){
     const relay=f.nodes.get(chosen);relay.state.hidden=true;relay.room.forwardingChanged();await sleep(0);
    }
    if(reason==='silent')await until(()=>announced.has('phone'),600);
   }
   assert.ok(announced.has('phone')&&announced.has('tablet'),reason);
   assert.equal(host.room.snapshot().firstCopies.waiting,0);
   assert.equal(host.room.snapshot().openingOffer,'fallback',reason);
   assert.equal(grants().length,reason==='send'?0:1);
  }finally{f.close()}
 }
});

test('a superseded opening cannot release a fragment into a new epoch',async()=>{
 const f=await fixture();try{
  f.config.firstCopy.mixedOpeningMs=200;
  const {host,start}=await openingMesh(f);
  host.state.slow=400;
  await start();
  assert.equal(host.room.snapshot().openingOffer,'waiting');
  const offers=[],announce=host.engine.announceLiveHave;
  host.engine.announceLiveHave=(peer,d)=>{if(d.sequence===1)offers.push(peer);return announce(peer,d)};
  await host.room.publish(input('init',0,4));
  await sleep(280);
  assert.deepEqual(offers,[]);
  assert.equal(host.room.snapshot().openingOffer,null);
 }finally{f.close()}
});

/** A sharer and viewers who are all neighbours of each other. */
async function meshFixture(f,ids,options={}){
 const host=f.node('host',{host:true});
 // Viewers are playing with picture in hand, so nothing they ask for is urgent.
 for(const id of ids){f.node(id,options[id]).state.buffered=12;f.connect('host',id);}
 for(const [i,a] of ids.entries())for(const b of ids.slice(i+1))f.connect(a,b);
 await host.room.publish(input('init',0));
 const reached=seq=>ids.every(id=>f.deliveries.some(([to,,s])=>to===id&&s===seq));
 async function publish(seq){await host.room.publish(input('media',seq));await until(()=>reached(seq));}
 const fromHost=seq=>f.deliveries.filter(([,from,s])=>from==='host'&&s===seq).map(([to])=>to);
 const keptFor=seq=>f.heads.filter(h=>h.from==='host'&&h.head.capability===FIRST_COPY&&h.head.sequence===seq).map(h=>h.to);
 return {host,publish,fromHost,keptFor};
}
test('once viewers pass the stream on, the sharer sends each new fragment once and they take it from each other',async()=>{
 const f=await fixture({firstCopy:true});try{
  const ids=['a','b','c'],{host,publish,fromHost,keptFor}=await meshFixture(f,ids);
  await until(()=>f.heads.some(h=>h.head.capability===FIRST_COPY_READY&&h.head.sequence===0));
  for(let seq=1;seq<=8;seq++)await publish(seq);
  assert.equal(keptFor(1).length,1,'a verified remote initialization can seed the first fragment');
  const chosen=[];
  for(const seq of [4,5,6,7,8]){
   assert.equal(keptFor(seq).length,1,`fragment ${seq} is kept for one neighbour`);
   assert.deepEqual(fromHost(seq),keptFor(seq),`fragment ${seq} leaves the sharer once, to that neighbour`);
   chosen.push(keptFor(seq)[0]);
  }
  assert(new Set(chosen).size>1,'equal neighbours take turns: '+chosen);
  const s=host.room.snapshot().firstCopies;
  assert(s.started>=5&&s.gaveUp===0&&s.offeredAgain===0,JSON.stringify(s));
  for(const id of ids)assert.deepEqual(f.nodes.get(id).items,[0,1,2,3,4,5,6,7,8]);
 }finally{f.close()}
});

test('startup credit survives neither use nor reconnect, and fresh media can qualify the viewer normally',async()=>{
 const f=await fixture({firstCopy:true});try{
  const {host,publish,keptFor}=await meshFixture(f,['a']),viewer=f.nodes.get('a');
  const send=viewer.engine.sendLiveHead;
  let sendMedia=false;
  viewer.engine.sendLiveHead=(id,h)=>h.capability===FIRST_COPY_READY&&h.sequence>0&&!sendMedia?true:send(id,h);
  await until(()=>f.heads.some(h=>h.head.capability===FIRST_COPY_READY&&h.head.sequence===0));
  const initial=f.heads.find(h=>h.head.capability===FIRST_COPY_READY&&h.head.sequence===0).head;
  await publish(1);assert.deepEqual(keptFor(1),['a']);
  host.room.readyPeer('a',false);host.room.readyPeer('a',true);
  host.room.message('a',{op:'LIVE_HEAD',head:initial});
  sendMedia=true;
  await publish(2);assert.deepEqual(keptFor(2),[],'an ordinary HAVE still allows delivery after the credit is spent');
  await publish(3);assert.deepEqual(keptFor(3),['a']);
 }finally{f.close()}
});

test('an expired, replayed startup credit leaves the first fragment unrestricted',async()=>{
 const f=await fixture({firstCopy:true});try{
  const {host,publish,keptFor}=await meshFixture(f,['a']);
  await until(()=>f.heads.some(h=>h.head.capability===FIRST_COPY_READY&&h.head.sequence===0));
  const initial=f.heads.find(h=>h.head.capability===FIRST_COPY_READY&&h.head.sequence===0).head;
  host.state.now=f.now()+10_000;
  host.room.message('a',{op:'LIVE_HEAD',head:initial});
  await publish(1);assert.deepEqual(keptFor(1),[]);
 }finally{f.close()}
});

test('a cached initialization, mismatched control or withdrawn readiness cannot seed the first fragment',async()=>{
 const f=await fixture({firstCopy:true});try{
  const host=f.node('host',{host:true}),a=f.node('a'),b=f.node('b');
  a.state.localCache=new Set([0]);f.connect('host','a');f.connect('host','b');
  await host.room.publish(input('init',0));await until(()=>a.items.includes(0)&&b.items.includes(0));
  const initial=f.heads.find(h=>h.from==='b'&&h.head.capability===FIRST_COPY_READY&&h.head.sequence===0).head;
  assert(!f.heads.some(h=>h.from==='a'&&h.head.capability===FIRST_COPY_READY&&h.head.sequence===0));
  for(const change of [{epochId:randomKey()},{infoHash:'f'.repeat(40)},{sequence:1}])
   host.room.message('a',{op:'LIVE_HEAD',head:{...initial,...change}});
  b.state.hidden=true;b.room.forwardingChanged();await sleep(0);
  await host.room.publish(input('media',1));await until(()=>a.items.includes(1)&&b.items.includes(1));
  assert(!f.heads.some(h=>h.head.capability===FIRST_COPY&&h.head.sequence===1));
 }finally{f.close()}
});
test('with first copies switched off the sharer tells everyone at once, as before',async()=>{
 const f=await fixture();try{
  f.config.firstCopy.enabled=false;
  const ids=['a','b','c'],{host,publish,keptFor}=await meshFixture(f,ids);
  for(let seq=1;seq<=5;seq++)await publish(seq);
  for(let seq=1;seq<=5;seq++)assert.deepEqual(keptFor(seq),[]);
  assert.equal(host.room.snapshot().firstCopies.started,0);
 }finally{f.close()}
});
test('a viewer who only receives is never chosen for a first copy',async()=>{
 const f=await fixture({firstCopy:true});try{
  const ids=['a','phone'],{publish,keptFor}=await meshFixture(f,ids,{phone:{forward:false}});
  for(let seq=1;seq<=6;seq++)await publish(seq);
  const chosen=[4,5,6].flatMap(keptFor);
  assert.deepEqual(chosen,['a','a','a']);
 }finally{f.close()}
});

test('compact viewers need current readiness and an opted-out, hidden or paused viewer gets ordinary offers',async()=>{
 const f=await fixture({firstCopy:true});try{
  const {publish,keptFor,host}=await meshFixture(f,['a','old'],{old:{firstCopy:false}});
  const viewer=f.nodes.get('a');
  for(let i=1;i<=3;i++)await publish(i);
  assert.deepEqual(keptFor(3),['a']);
  // Replay of already advertised media (or another ordinary HAVE) cannot renew withdrawn readiness.
  const previous=f.heads.filter(h=>h.from==='a'&&h.head.capability===FIRST_COPY_READY&&h.head.ready).at(-1).head;
  viewer.state.hidden=true;viewer.room.forwardingChanged();
  await sleep(0);
  host.room.message('a',{op:'LIVE_HEAD',head:previous});
  host.room.message('a',{op:'HAVE',track:'muxed',from:previous.sequence,to:previous.sequence,infoHash:previous.infoHash});
  await publish(4);assert.deepEqual(keptFor(4),[]);
  viewer.state.hidden=false;viewer.state.paused=true;viewer.room.tick();
  await publish(5);assert.deepEqual(keptFor(5),[]);
  viewer.state.paused=false;await publish(6);await publish(7);
  assert.deepEqual(keptFor(7),['a']);
  assert(!f.heads.some(h=>h.from==='old'&&h.head.capability===FIRST_COPY_READY));
 }finally{f.close()}
});

test('a stalled viewer with no offers requests discovery once and receives the reserved fragment',async()=>{
 const f=await fixture({firstCopy:true});let resume;
 try{
  f.config.firstCopy.waitMs=60_000;
  const {publish,keptFor,host}=await meshFixture(f,['a','b','old'],{old:{firstCopy:false}});
  for(let i=1;i<=3;i++)await publish(i);
  const blocked=new Promise(resolve=>{resume=resolve;});
  const offer=host.engine.announceLiveHave,offers=[],send=host.engine.sendLiveHead;
  host.engine.announceLiveHave=(peer,d)=>{if(d.sequence===4)offers.push(peer);return offer(peer,d);};
  host.engine.sendLiveHead=(peer,h)=>{
   if(h.capability===FIRST_COPY&&h.sequence===4){
    const n=f.nodes.get(peer),fetch=n.engine.fetch;
    n.engine.fetch=async(d,...rest)=>{if(d.sequence===4)await blocked;return fetch(d,...rest);};
   }
   return send(peer,h);
  };
  await host.room.publish(input('media',4));
  await until(()=>f.nodes.get('a').room.snapshot().mediaSequence===4&&f.nodes.get('b').room.snapshot().mediaSequence===4);
  const [chosen]=keptFor(4),waiting=chosen==='a'?'b':'a',v=f.nodes.get(waiting);
  assert.deepEqual([...new Set(offers)],[chosen],'relayed heads did not leak the source offer');
  v.state.wireUrgency=true;v.state.stalled=true;v.state.buffered=0;v.state.now=1000;v.room.tick();
  assert(!v.state.urgent.includes(4));
  v.state.now+=1000;v.room.tick();v.room.tick();
  assert.equal(v.state.urgent.filter(n=>n===4).length,1);
  await until(()=>v.items.includes(4));
  assert(f.deliveries.some(([to,from,seq])=>to===waiting&&from==='host'&&seq===4));
  resume();
 }finally{resume?.();f.close()}
});
test('a first copy the chosen neighbour does not take goes to another, and the room still gets every fragment',async()=>{
 const f=await fixture({firstCopy:true});try{
  f.config.firstCopy.waitMs=300;f.config.firstCopy.judgeMs=300;
  const ids=['a','b'],{host,publish,keptFor}=await meshFixture(f,ids);
  for(let seq=1;seq<=3;seq++)await publish(seq);
  // Whoever is chosen next stops passing the stream on just then, so the sharer never hears that they hold it.
  const lost=new Set(),send=host.engine.sendLiveHead;
  host.engine.sendLiveHead=(peer,head)=>{if(head.capability===FIRST_COPY&&head.sequence===4&&!lost.size){lost.add(peer);const viewer=f.nodes.get(peer);viewer.state.forward=false;viewer.room.forwardingChanged();}return send(peer,head)};
  await publish(4);
  const [first]=[...lost];
  assert(first,'someone was chosen');
  assert(f.nodes.get('a').items.includes(4)&&f.nodes.get('b').items.includes(4));
  const other=first==='a'?'b':'a';
  assert.deepEqual(keptFor(4),[first,other],'offered to the other neighbour when the first said nothing');
  assert.equal(host.room.snapshot().firstCopies.offeredAgain,1);
  await publish(5);
  assert.equal(keptFor(5).at(-1),other);
  // A neighbour who has said nothing for a while is no longer taken to pass the stream on.
  host.state.now=f.now()+60_000;f.nodes.get(other).state.forward=false;
  await publish(6);
  assert.deepEqual(keptFor(6),[],'with nobody known to pass it on, everyone is told at once');
 }finally{f.close()}
});

test('an older viewer can signal urgent need and a departing first recipient releases its assignment immediately',async()=>{
 const f=await fixture({firstCopy:true});try{
  f.config.firstCopy.waitMs=60_000;
  const {host,publish,keptFor}=await meshFixture(f,['a','b','old'],{old:{firstCopy:false}});
  for(let i=1;i<=3;i++)await publish(i);
  const offered=[],send=host.engine.announceLiveHave;
  host.engine.announceLiveHave=(peer,d)=>{
   if(d.sequence!==4)return send(peer,d);
   offered.push(peer);return true; // Hold transfers while inspecting assignment and recovery.
  };
  await host.room.publish(input('media',4));
  const [chosen]=keptFor(4),other=chosen==='a'?'b':'a';
  const head=f.heads.find(h=>h.from==='host'&&h.head.capability===FIRST_COPY&&h.head.sequence===4).head;
  const urgency={op:'LIVE_URGENT',epochId:head.epochId,sequence:4,infoHash:head.infoHash};
  host.room.message('old',urgency);
  host.room.message('old',urgency);
  host.room.message(other,urgency);
  assert.deepEqual(offered,[chosen,'old']);
  host.room.readyPeer(chosen,false);
  assert.deepEqual(keptFor(4),[chosen,other]);
  assert.equal(host.room.urgent(head.infoHash,chosen),false);
  assert.equal(host.room.urgent(head.infoHash,other),true);
  assert.equal(host.room.snapshot().firstCopies.waiting,1);
 }finally{f.close()}
});
test('a fragment the sharer is keeping for one neighbour waits behind it for the others, and is sent to that neighbour first',async()=>{
 const f=await fixture({firstCopy:true});try{
  f.config.firstCopy.waitMs=60_000;
  const ids=['a','b'],{host,publish,keptFor}=await meshFixture(f,ids);
  for(let seq=1;seq<=3;seq++)await publish(seq);
  // Hold the chosen neighbour's fetch so the fragment stays kept while the sharer is asked about it.
  host.state.slow=400;
  await host.room.publish(input('media',4));
  await until(()=>keptFor(4).length===1);
  const [chosen]=keptFor(4),other=chosen==='a'?'b':'a',d=[...host.cache.values()].find(x=>x.d.sequence===4).d;
  assert.equal(host.room.urgent(d.infoHash,chosen),true);
  assert.equal(host.room.urgent(d.infoHash,other),false);
  assert.equal(host.room.defer(d.infoHash,other),true);
  assert.equal(host.room.defer(d.infoHash,chosen),false);
  await until(()=>f.nodes.get(other).items.includes(4));
  assert.equal(host.room.urgent(d.infoHash,chosen),false,'once it has landed it is an ordinary fragment again');
 }finally{f.close()}
});
test('only the sharer can say a fragment is being kept, and a viewer ignores a malformed message',async()=>{
 const f=await fixture();try{
  const {viewer}=await gapFixture(f);
  for(const head of [{capability:FIRST_COPY},{capability:FIRST_COPY,epochId:'x',sequence:2,infoHash:'0'.repeat(40)},{capability:FIRST_COPY,epochId:'a'.repeat(43),sequence:-1,infoHash:'0'.repeat(40)},{capability:FIRST_COPY,epochId:'a'.repeat(43),sequence:2,infoHash:'nope'}])
   viewer.room.message('host',{op:'LIVE_HEAD',head});
  f.node('other');f.connect('viewer','other');
  viewer.room.message('other',{op:'LIVE_HEAD',head:{capability:FIRST_COPY,epochId:'a'.repeat(43),sequence:2,infoHash:'0'.repeat(40)}});
  await sleep(50);
  assert.deepEqual(viewer.items,[0,1]);
  assert.equal(viewer.room.snapshot().headSequence,1);
 }finally{f.close()}
});

test('a validated receiver report needs the matching current supplier upload before the host favours that relay',async()=>{
  const f=await fixture({firstCopy:true});try{
    const {host,publish,keptFor}=await meshFixture(f,['a','b','c']);
    await until(()=>f.heads.some(h=>h.head.capability===FIRST_COPY_READY&&h.head.sequence===0));
    await publish(1);
    const receipt=f.heads.find(h=>h.to==='host'&&h.head.capability===FIRST_COPY_READY&&h.head.supplier);
    assert(receipt);const {supplier,sequence,infoHash,epochId}=receipt.head;
    assert(f.deliveries.some(([to,from,seq])=>to===receipt.from&&from===supplier&&seq===sequence));
    const upload={capability:'edge-stream/relay-upload',receiver:receipt.from,sequence,infoHash,epochId,elapsedMs:250};
    for(const [peer,changes] of [[receipt.from,{}],[supplier,{epochId:randomKey()}],[supplier,{infoHash:'0'.repeat(40)}],[supplier,{sequence:2}],[supplier,{receiver:'outside'}]]){
      host.room.message(peer,{op:'LIVE_HEAD',head:{...upload,...changes}});
    }
    assert.deepEqual(Object.keys(host.room.snapshot().firstCopies.relayCapacity),[]);
    f.nodes.get(supplier).state.uploaded(receipt.from,infoHash,250);
    await until(()=>host.room.snapshot().firstCopies.relayCapacity[supplier]>=2);
    await publish(2);assert.deepEqual(keptFor(2),[supplier]);
    f.nodes.get(supplier).state.forward=false;f.nodes.get(supplier).room.forwardingChanged();
    await until(()=>host.room.snapshot().firstCopies.relayCapacity[supplier]===undefined);
  }finally{f.close();}
});

test('a visible receive-only viewer corroborates a relay upload without becoming eligible to seed',async()=>{
 const f=await fixture({firstCopy:true});try{
  const {host,publish,keptFor}=await meshFixture(f,['relay','leaf'],{leaf:{forward:false}});
  await until(()=>f.heads.some(h=>h.head.capability===FIRST_COPY_READY&&h.head.sequence===0));
  await publish(1);
  const receipt=f.heads.find(h=>h.from==='leaf'&&h.head.capability==='edge-stream/relay-download');
  assert(receipt);assert.equal(receipt.head.supplier,'relay');
  assert.equal(receipt.head.ready,undefined);
  assert(f.deliveries.some(([to,from,n])=>to==='leaf'&&from==='relay'&&n===1));
  f.nodes.get('relay').state.uploaded('leaf',receipt.head.infoHash,250);
  await until(()=>host.room.snapshot().firstCopies.relayCapacity.relay>=1);
  const leaf=f.nodes.get('leaf');
  leaf.state.hidden=true;await publish(2);
  assert.deepEqual(keptFor(2),['relay']);
  assert(!f.heads.some(h=>h.from==='leaf'&&h.head.capability===FIRST_COPY_READY&&h.head.ready));
  assert(!f.heads.some(h=>h.from==='leaf'&&h.head.capability==='edge-stream/relay-download'&&h.head.sequence===2));
 }finally{f.close()}
});

test('a reordered verified delivery can match its supplier after later media refreshed the recipient',async()=>{
 const f=await fixture({firstCopy:true});try{
  const {host,publish}=await meshFixture(f,['a','b','c']);
  let held;
  for(const [peer,n] of f.nodes){
   if(peer==='host')continue;
   const send=n.engine.sendLiveHead;
   n.engine.sendLiveHead=(to,h)=>{
    if(!held&&to==='host'&&h.capability===FIRST_COPY_READY&&h.supplier&&h.sequence===1){
     held={peer,head:h,release:()=>send(to,h)};return true;
    }
    return send(to,h);
   };
  }
  await until(()=>f.heads.some(h=>h.head.capability===FIRST_COPY_READY&&h.head.sequence===0));
  await publish(1);assert(held);
  await publish(2);
  assert(f.heads.some(h=>h.from===held.peer&&h.head.capability===FIRST_COPY_READY&&h.head.sequence===2));
  const supplier=held.head.supplier;
  f.nodes.get(supplier).state.uploaded(held.peer,held.head.infoHash,250);
  assert.equal(host.room.snapshot().firstCopies.relayCapacity[supplier],undefined);
  held.release();await until(()=>host.room.snapshot().firstCopies.relayCapacity[supplier]>=2);
  const before=host.room.snapshot().firstCopies.relayCapacity[supplier];
  held.release();await sleep(10);
  assert.equal(host.room.snapshot().firstCopies.relayCapacity[supplier],before);
 }finally{f.close()}
});

test('a matched transfer during expired readiness cannot admit its supplier to the next reservation',async()=>{
 const f=await fixture({firstCopy:true});try{
  const {host,publish,keptFor}=await meshFixture(f,['a','b','c']);
  await until(()=>f.heads.some(h=>h.head.capability===FIRST_COPY_READY&&h.head.sequence===0));
  await publish(1);
  const receipt=f.heads.find(h=>h.head.capability===FIRST_COPY_READY&&h.head.supplier);
  assert(receipt);const supplier=receipt.head.supplier;
  // Readiness expires after nine seconds. Paired transfer reports remain fresh for twelve.
  host.state.now=f.now()+9500;
  f.nodes.get(supplier).state.uploaded(receipt.from,receipt.head.infoHash,250);
  await until(()=>host.room.snapshot().firstCopies.relayCapacity[supplier]>=2);
  await publish(2);assert.deepEqual(keptFor(2),[],'only an independent current readiness report can admit a seed');
 }finally{f.close()}
});

test('source offers the next startup fragment to all when only the first unmeasured relay is media-ready',async()=>{
 const f=await fixture({firstCopy:true});let unblock;const firstPart=new Promise(resolve=>{unblock=resolve});
 try{
  const {host,keptFor}=await meshFixture(f,['a','b','c']);
  await until(()=>['a','b','c'].every(id=>f.heads.some(h=>h.from===id&&h.head.capability===FIRST_COPY_READY&&h.head.sequence===0)));
  for(const id of ['b','c']){
   const e=f.nodes.get(id).engine,read=e.fetch;
   e.fetch=async(d,...args)=>{if(d.sequence===1)await firstPart;return read(d,...args)};
  }
  const offers=[],offer=host.engine.announceLiveHave;
  host.engine.announceLiveHave=(peer,d)=>{const sent=offer(peer,d);if(sent)offers.push([peer,d.sequence]);return sent};
  await host.room.publish(input('media',1));
  await until(()=>f.heads.some(h=>h.from==='a'&&h.head.capability===FIRST_COPY_READY&&h.head.sequence===1));
  assert.deepEqual(keptFor(1),['a']);
  host.state.now=f.now()+3500; // The unused 3-second init credits expired, the 9-second media readiness is current.
  await host.room.publish(input('media',2));
  assert.deepEqual(keptFor(2),[]);
  assert.deepEqual(offers.filter(([,seq])=>seq===2).map(([id])=>id).sort(),['a','b','c']);
  unblock();await until(()=>['a','b','c'].every(id=>f.nodes.get(id).items.includes(2)));
 }finally{unblock();f.close()}
});


test('a resumed cursor adds only new wire bytes and sends no full-fragment timing sample to playback',async()=>{
 const f=await fixture({firstCopy:false});
 try{
  const {host,viewer,head,announce}=await gapFixture(f,50000);
  viewer.state.timings=new Map();
  const base=viewer.room.snapshot().receivedFromHost;
  const target=await host.engine.put({...input('media',2),bytes:new Uint8Array(50000).fill(2)});
  const original=viewer.engine.fetch;
  let calls=0;
  viewer.engine.fetch=async(d,suppliers,signal,progress,lease)=>{
   if(d.infoHash!==target.infoHash)return original(d,suppliers,signal,progress,lease);
   calls++;
   assert.ok(lease);
   const bytes=host.cache.get(d.infoHash).bytes;
   if(calls===1){
    assert.equal(lease.get(0),undefined);
    assert.equal(lease.put(0,bytes.slice(0,16384)),true);
    progress({verifiedBytes:16384,remoteVerifiedBytes:16384,totalBytes:d.lengthBytes});
    throw Object.assign(new Error('interrupted'),{name:'AbortError'});
   }
   assert.deepEqual(lease.get(0),bytes.slice(0,16384));
   progress({verifiedBytes:16384,remoteVerifiedBytes:0,totalBytes:d.lengthBytes});
   progress({verifiedBytes:d.lengthBytes,remoteVerifiedBytes:d.lengthBytes-16384,totalBytes:d.lengthBytes});
   return bytes.slice();
  };
  await head([target]);announce(target);
  await until(()=>viewer.items.includes(2));
  assert.equal(calls,2);
  assert.equal(viewer.room.snapshot().receivedFromHost-base,33616);
  assert.equal(viewer.state.timings.has(2),true);
  assert.equal(viewer.state.timings.get(2),undefined,'a resumed object does not masquerade as a full wire rate sample');
 }finally{f.close()}
});


test('sender holds through silence and lowers on distinct late originals under measured pressure',async()=>{
 const f=await fixture();
 try {
  const requests=[];
  const host=f.node('host',{host:true,setPictureBits:rate=>{requests.push(rate);return true}});
  f.node('viewer');host.state.now=0;f.connect('host','viewer');
  await host.room.publish(input('init',0));host.room.tick();
  for(let n=1;n<=6;n++){host.state.now=n*2000;await host.room.publish(input('media',n));}
  host.state.now=30000;host.room.tick();
  assert.equal(requests.at(-1),400000,'no delivery during an outage supplies no new rate');
  await host.room.publish(input('init',0,2));
  const receipts=new Map([[6000,1],[10000,2],[14400,4],[18400,5],[22400,7]]);
  const times=new Set([...Array.from({length:11},(_,i)=>(i+1)*2000),...receipts.keys()]);
  for(const time of [...times].sort((a,b)=>a-b)){
   host.state.now=30000+time;
   if(time%2000===0){
    const n=time/2000;
    await host.room.publish({...input('media',n,2),bytes:new Uint8Array(90000).fill(n)});
   }
   if(receipts.has(time)){
    const n=receipts.get(time),part=[...host.cache.values()].find(x=>x.d.sequence===n&&x.d.lengthBytes===90000);
    host.state.uploaded('viewer',part.d.infoHash,3500);
   }
   host.room.tick();
  }
  const pic=host.room.snapshot().controller.picture;
  assert.equal(pic.requestedTargetBitsPerSecond,150000);
  assert.equal(pic.appliedTargetBitsPerSecond,150000);
  host.state.now+=60000;host.room.tick();
  assert.equal(requests.at(-1),150000,'hold the working rate if the link drops again');
 } finally {f.close();}
});

test('a signed stream with no peer offer uses the verified init probe once and can relay its helper copy',async()=>{
 const f=await fixture({firstCopy:false});
 try{
  const recorded=new Map(),reads=[];
  const upload={offer(d){recorded.set(d.sha256,performance.now());},lastUpload:hash=>recorded.get(hash),reset(){recorded.clear();},close(){},stats:()=>({})};
  const host=f.node('host',{host:true,setPictureBits:()=>true,forwards:()=>false,webSource:{lifetimeSeconds:180,upload}});
  const viewer=f.node('viewer',{webSource:{lifetimeSeconds:180,fetch:{
    get:async d=>{reads.push(d.sequence);return host.cache.get(d.infoHash).bytes.slice();},
    stats:()=>({}),
  }}});
  host.engine.announceLiveHave=()=>false;
  f.connect('host','viewer');f.node('other',{forward:false});f.connect('host','other');
  viewer.state.now=0;
  await host.room.publish(input('init',0));
  await host.room.publish(input('media',1));
  await until(()=>viewer.room.snapshot().mediaSequence===1);
  viewer.state.now=2000;viewer.room.tick();
  await until(()=>f.heads.some(row=>row.head?.capability==='edge-stream/web-want'));
  host.room.tick();
  await until(()=>viewer.items.length===2);
  assert.deepEqual(viewer.items,[0,1]);
  assert.deepEqual(reads,[0,1]);
  assert.equal(viewer.room.snapshot().receivedFromWeb,6);
  assert.equal(viewer.room.snapshot().receivedFromViewers,0);
  assert.equal(viewer.room.canServe([...viewer.cache.keys()].at(-1),'host'),true);
 }finally{f.close();}
});

test('a host alone leaves the web source idle; the peer head can advance while helper uploads are stalled',async()=>{
 const f=await fixture({firstCopy:false});
 const offered=[];
 const upload={offer:(d,b,again,permitted)=>{offered.push({sequence:d.sequence,permitted});},lastUpload:()=>undefined,reset(){},close(){},stats:()=>({})};
 try{
  const host=f.node('host',{host:true,setPictureBits:()=>true,forwards:()=>false,webSource:{lifetimeSeconds:180,upload}});
  host.state.now=0;
  await host.room.publish(input('init',0));await host.room.publish(input('media',1));
  host.state.now=20_000;await host.room.publish(input('media',2));assert.deepEqual(offered,[]);
  for(const id of ['a','b']){f.node(id);f.connect('host',id);}
  await host.room.publish(input('media',3));
  assert.deepEqual(offered.map(x=>x.sequence),[0], 'only an initialisation probe is seeded without a request');
  assert.equal(offered[0].permitted(),true);
  await until(()=>f.nodes.get('b').room.snapshot().mediaSequence===3);
  host.room.stop();
  assert.equal(offered[0].permitted(),false);
 }finally{f.close();}
});

function demandStore({beforePut = async () => {}, beforeSign = async () => {}} = {}) {
  const bytesByHash = new Map();
  const puts = [];
  const upload = mod.exports.createWebSourceUploader({
    sign: async hash => {
      await beforeSign(hash);
      return {url:'https://fixture.invalid/' + hash, contentType:'application/octet-stream',
        checksumSha256:Buffer.from(hash,'hex').toString('base64')};
    },
    fetchImpl: async (url, request) => {
      const hash = new URL(url).pathname.slice(1);
      puts.push(hash);
      await beforePut(hash, request.signal);
      if (request.signal.aborted) throw Error('aborted');
      bytesByHash.set(hash, Uint8Array.from(request.body));
      return new Response(null, {status:201});
    },
  });
  return {bytesByHash, puts, upload};
}

test('a refusing pull zone consumes only the init upload and peers keep serving the picture', async () => {
  const f = await fixture({firstCopy:false});
  const store = demandStore(), probes = [];
  const openPeer = Promise.withResolvers();
  try {
    const source = f.node('host', {host:true, forwards:() => false, webSource:{lifetimeSeconds:180,upload:store.upload}});
    const viewer = f.node('viewer', {forward:false, webSource:{lifetimeSeconds:180, fetch:{
      get:async d => { probes.push(d.sequence); throw Error('offline'); }, stats:() => ({}),
    }}});
    f.node('second', {forward:false});
    f.connect('host','viewer');
    f.connect('host','second');
    const read = viewer.engine.fetch;
    viewer.engine.fetch = async (d,...args) => {
      if (d.sequence === 1) await openPeer.promise;
      return read(d,...args);
    };
    await source.room.publish(input('init',0));
    for (let sequence=1; sequence<=3; sequence++) await source.room.publish(input('media',sequence));
    await until(() => {viewer.room.tick(); return probes.length > 0 && f.nodes.get('second').items.includes(3);});
    openPeer.resolve();
    await until(() => viewer.items.includes(3));
    const init = [...source.cache.values()].find(item => item.d.kind === 'init').d;
    assert.deepEqual(store.puts,[init.sha256]);
    assert.ok(probes.every(sequence => sequence === 0));
    assert.ok(!f.heads.some(message => message.head.capability === 'edge-stream/web-want'));
    assert.deepEqual(viewer.items,[0,1,2,3]);
  } finally { openPeer.resolve(); f.close(); }
});

test('a failed init stays peer-only through backoff and only a verified retry enables helper timing',async()=>{
  const f=await fixture({firstCopy:false}),release=Promise.withResolvers(),states=[],probes=[];
  try{
    const source=f.node('host',{host:true});
    const viewer=f.node('viewer',{forward:false,
      pictureFactory:sink=>({...sink,setWebSourceConfigured(configured,ready){states.push([configured,ready]);}}),
      webSource:{lifetimeSeconds:180,fetch:{async get(d){
        assert.equal(d.kind,'init');probes.push(viewer.state.now);
        if(probes.length<3)throw new TypeError('connection refused');
        return source.engine.readCached(d);
      },stats:()=>({})}}});
    const read=viewer.engine.fetch;
    viewer.engine.fetch=async(d,...args)=>{if(d.sequence===1)await release.promise;return read(d,...args);};
    source.state.now=viewer.state.now=0;f.connect('host','viewer');
    await source.room.publish(input('init',0));await source.room.publish(input('media',1));
    await until(()=>{viewer.room.tick();return probes.length===1&&viewer.items.includes(0);});
    const tick=async t=>{viewer.state.now=t;viewer.room.tick();await new Promise(resolve=>setImmediate(resolve));};
    await tick(1999);assert.deepEqual(probes,[0]);
    await tick(2000);await tick(5999);
    assert.deepEqual(probes,[0,2000]);
    assert.deepEqual(states,[[true,false]]);
    assert.ok(!f.heads.some(m=>m.head.capability==='edge-stream/web-join'));
    await tick(6000);assert.deepEqual(probes,[0,2000,6000]);
    assert.deepEqual(states,[[true,false],[true,true]]);
    assert.ok(f.heads.some(m=>m.head.capability==='edge-stream/web-join'&&m.head.ready));
    release.resolve();await until(()=>viewer.items.includes(1));
    assert.deepEqual(viewer.items,[0,1]);
  }finally{release.resolve();f.close();}
});

test('a reordered shared READY waits for the matching signed head and an old higher hint cannot hide it',async()=>{
  const f=await fixture({firstCopy:false}),store=demandStore(),first=Promise.withResolvers();
  const target=input('media',2),reads=[];
  try{
    const source=f.node('host',{host:true,forwards:()=>false,webSource:{upload:store.upload,lifetimeSeconds:180}});
    const viewers=['view','second'].map(id=>{
      const viewer=f.node(id,{forward:false,webSource:{lifetimeSeconds:180,fetch:{
        get:async d=>{reads.push([id,d.sequence]);const bytes=store.bytesByHash.get(d.sha256);if(!bytes)throw Error('missing');return bytes.slice();},
        stats:()=>({}),
      }}});
      const read=viewer.engine.fetch;
      viewer.engine.fetch=async(d,...args)=>{if(d.sequence===1)await first.promise;return read(d,...args);};
      viewer.state.now=0;f.connect('host',id);return viewer;
    });
    await source.room.publish(input('init',0));await source.room.publish(input('media',1));
    await until(()=>{
      for(const viewer of viewers)viewer.room.tick();
      return f.heads.filter(x=>x.head.capability==='edge-stream/web-group'&&x.head.enabled).length===2;
    });
    const group=f.heads.find(x=>x.to==='view'&&x.head.capability==='edge-stream/web-group').head;
    const viewer=viewers[0],deliver=(h)=>viewer.room.message('host',{op:'LIVE_HEAD',head:h});
    const ready=(sequence,infoHash)=>({capability:'edge-stream/web-ready',epochId:group.epochId,sequence,infoHash,shared:true});
    for(const v of viewers)Object.assign(v.state,{hadPlayback:true,playing:true,buffered:18});
    const higher=ready(3,'a'.repeat(40));
    deliver(higher);deliver({...higher,capability:'edge-stream/web-sending',remainingMs:4000});
    for(const v of viewers)v.state.now=4100;
    const d=await source.engine.put(target);store.bytesByHash.set(d.sha256,target.bytes);
    deliver(ready(2,d.infoHash));viewer.room.tick();
    assert.equal(reads.some(([,seq])=>seq>0),false,'unverified controls cannot fetch media');
    await source.room.publish(target);
    await until(()=>viewer.room.snapshot().receivedFromWeb===target.bytes.length);
    first.resolve();await until(()=>viewer.items.includes(2));
    assert.deepEqual(reads.filter(([,seq])=>seq>0),[['view',2]]);
    assert.equal(viewer.room.snapshot().appendedWebMediaBytes,target.bytes.length);
  }finally{first.resolve();f.close();}
});

test('an exact helper request waits for the host PUT while an independently served peer keeps playing', async () => {
  const f = await fixture({firstCopy:false});
  const completePut = Promise.withResolvers();
  const targetBytes = input('media',1).bytes;
  const targetHash = hash('sha256',targetBytes);
  const store = demandStore({beforePut:hash => hash === targetHash ? completePut.promise : Promise.resolve()});
  const reads = [];
  try {
    const source = f.node('host',{host:true, forwards:() => false, webSource:{lifetimeSeconds:180,upload:store.upload}});
    const viewer = f.node('viewer',{forward:false, webSource:{lifetimeSeconds:180,fetch:{
      get:async d => {
        reads.push(d.sequence);
        const bytes = store.bytesByHash.get(d.sha256);
        if (!bytes) throw Error('unavailable');
        return bytes.slice();
      }, stats:() => ({}),
    }}});
    const second = f.node('second',{forward:false});
    const announce = source.engine.announceLiveHave;
    source.engine.announceLiveHave = (id,d) => id !== 'viewer' || d.kind === 'init' ? announce(id,d) : false;
    f.connect('host','viewer');
    f.connect('host','second');
    viewer.state.now = 0;
    await source.room.publish(input('init',0));
    await source.room.publish(input('media',1));
    await until(() => viewer.room.snapshot().mediaSequence === 1 && store.bytesByHash.size > 0);
    viewer.state.now = 2500;
    await until(() => {viewer.room.tick();return store.puts.includes(targetHash);});
    await until(() => second.items.includes(1));
    assert.ok(f.heads.some(message => message.from === 'viewer' && message.head.capability === 'edge-stream/web-want'));
    assert.equal(reads.filter(sequence => sequence === 1).length,0, 'an in-flight PUT must not trigger an early GET');
    assert.ok(!f.heads.some(message => message.head.capability === 'edge-stream/web-ready' && message.head.sequence === 1));
    await source.room.publish(input('media',2));
    await until(() => second.items.includes(2));
    completePut.resolve();
    await until(() => {viewer.room.tick();source.room.tick();return viewer.items.includes(1);});
    assert.ok(f.heads.some(message => message.from === 'host' && message.to === 'viewer' &&
      message.head.capability === 'edge-stream/web-ready' && message.head.sequence === 1));
    assert.equal(store.puts.filter(hash => hash === targetHash).length,1);
    assert.equal(reads.filter(sequence => sequence === 1).length,1);
    assert.ok(viewer.room.snapshot().receivedFromWeb >= targetBytes.length);
  } finally { completePut.resolve(); f.close(); }
});

test('a delayed helper request cannot publish a matching hash from a retired epoch or departed viewer', async () => {
  const f = await fixture({firstCopy:false});
  const store = demandStore();
  try {
    const source = f.node('host',{host:true, forwards:() => false, webSource:{lifetimeSeconds:180,upload:store.upload}});
    for (const id of ['viewer','second']) {
      f.node(id,{forward:false});
      f.connect('host',id);
    }
    await source.room.publish(input('init',0));
    await source.room.publish(input('media',1));
    const epochOfSource = () => f.heads.findLast(message => message.from === 'host' && message.head.objects)?.head.epochId;
    await until(() => !!epochOfSource());
    const retired = epochOfSource();
    await source.room.publish(input('init',0,4));
    // This source intentionally repeats identical bytes and sequence in its new epoch.
    await source.room.publish(input('media',1));
    await until(() => epochOfSource() && epochOfSource() !== retired);
    const current = epochOfSource();
    const part = [...source.cache.values()].find(item => item.d.sequence === 1).d;
    const want = epochId => ({op:'LIVE_HEAD',head:{capability:'edge-stream/web-want',epochId,sequence:part.sequence,infoHash:part.infoHash}});
    source.room.message('viewer',want(retired));
    source.room.message('not-in-room',want(current));
    source.room.readyPeer('viewer',false);
    source.room.message('viewer',want(current));
    await sleep(35);
    assert.equal(store.puts.includes(part.sha256),false);
    assert.ok(!f.heads.some(message => message.head.capability === 'edge-stream/web-ready' && message.head.infoHash === part.infoHash));
  } finally {f.close();}
});

async function receiveOnlyHelperRoom({stallHelper=false,revokeHelper=false,recoverReserve=false}={}){
  const f=await fixture({firstCopy:false});
  const store=demandStore(),fetches=new Map(),guests=[],target=input('media',2),targetHash=hash('sha256',target.bytes);
  const readyToRead=Promise.withResolvers(),began=new Map(),peerBegan=new Map(),aborted=new Set();
  const source=f.node('host',{host:true,forwards:()=>false,webSource:{lifetimeSeconds:180,upload:store.upload}});
  try{
    // The source advertises every object normally and can always deliver it. Its one live slot per viewer
    // is currently occupied by an earlier fragment. Four viewers can use a single copy of the lookahead.
    source.state.slow=350;
    for(let i=0;i<4;i++){
      const id='leaf-'+i;
      const reader=mod.exports.createWebSourceFetcher({place:{pullBase:'https://fixture.invalid',prefix:'live',lifetimeSeconds:180},
        fetchImpl:async (url,options)=>{
          const hash=new URL(url).pathname.split('/').at(-1).slice(0,-4);
          fetches.set(id+hash,(fetches.get(id+hash)??0)+1);
          if(hash===targetHash){
            began.set(id,Date.now());
            if(revokeHelper||recoverReserve){
              options.signal.addEventListener('abort',()=>aborted.add(id),{once:true});
              await readyToRead.promise;
            }
            if(stallHelper)return new Response(new ReadableStream({}));
          }
          return new Response(store.bytesByHash.get(hash)??null,{status:store.bytesByHash.has(hash)?200:404});
        }});
      const guest=f.node(id,{forward:false,webSource:{lifetimeSeconds:180,fetch:reader}});
      const read=guest.engine.fetch;
      guest.engine.fetch=(d,ids,...rest)=>{
        if(ids.includes('host')&&d.sha256===targetHash)peerBegan.set(id,Date.now());
        return read(d,ids,...rest);
      };
      guest.state.now=0;
      guests.push(guest);f.connect('host',id);
    }
    await source.room.publish(input('init',0));
    await source.room.publish(input('media',1));
    await until(()=>{
      for(const g of guests)g.room.tick();
      return new Set(f.heads.filter(x=>x.from==='host'&&x.head?.capability==='edge-stream/web-group'&&x.head.enabled).map(x=>x.to)).size===4;
    });
    function recovered(guests){
      for(const g of guests){
        Object.assign(g.state,{hadPlayback:true,playing:true,buffered:18,frames:100});
        g.room.tick();
      }
    }
    // Two viewers have just filled their playback reserves. The other two still need a shared copy.
    if(recoverReserve)recovered(guests.slice(0,2));
    // Let a small earlier fragment use the host first. The target is still lookahead at every viewer.
    await source.room.publish(target);
    await until(()=>{
      for(const g of guests)g.room.tick();
      source.room.tick();
      return guests.every((_,i)=>fetches.has('leaf-'+i+targetHash));
    },3000);
    if(revokeHelper){
      for(const [index,g] of guests.entries()){
        const to='leaf-'+index;
        const enabled=f.heads.find(x=>x.to===to&&x.head.capability==='edge-stream/web-group'&&x.head.enabled).head;
        const ready=f.heads.find(x=>x.to===to&&x.head.capability==='edge-stream/web-ready'&&x.head.shared&&x.head.sequence===2).head;
        g.room.message('host',{op:'LIVE_HEAD',head:{...enabled,enabled:false}});
        g.room.message('host',{op:'LIVE_HEAD',head:ready});
      }
      readyToRead.resolve();
      await until(()=>guests.every(g=>g.items.includes(2)));
      assert.equal(aborted.size,4,'withdrawal cancels each in-flight body');
      assert.ok(!f.heads.some(x=>x.head.capability==='edge-stream/web-join'&&x.head.ready===false),
        'a locally aborted read must not report a programme outage or deregister the viewer');
      for(const [index,guest] of guests.entries()){
        assert.equal(fetches.get('leaf-'+index+targetHash),1,'a stale READY must not reopen a withdrawn grant');
        assert.equal(guest.room.snapshot().appendedWebMediaBytes,0);
        assert.ok(f.deliveries.some(([id,peer,seq])=>id==='leaf-'+index&&peer==='host'&&seq===2));
      }
    }else if(stallHelper){
      const recoverAt=Date.now();
      await until(()=>guests.every(g=>g.items.includes(2)),3300);
      assert.ok(Date.now()-recoverAt<3300,'a stalled confirmed CDN GET must return promptly to the advertised host');
      for(let i=0;i<guests.length;i++){
        const leaf='leaf-'+i;
        assert.ok(peerBegan.get(leaf)-began.get(leaf)<1200,'the host must be contacted before the full CDN read timeout');
        assert.ok(f.deliveries.some(([id,peer,sequence])=>id===leaf&&peer==='host'&&sequence===2));
      }
    }else{
      if(recoverReserve){
        assert.ok(!f.heads.some(x=>['leaf-0','leaf-1'].includes(x.from)&&
          x.head.capability==='edge-stream/web-want'&&x.head.sequence===2),
          'buffered viewers must not ask the host to pay for the target');
        recovered(guests.slice(2));
        readyToRead.resolve();
        assert.equal(aborted.size,0,'a recovered reserve must not cancel an already confirmed GET');
      }
      await until(()=>guests.every(g=>g.items.includes(2)),3500);
      assert.equal(store.puts.filter(k=>k===targetHash).length,1);
      for(const guest of guests)assert.ok(guest.room.snapshot().appendedWebMediaBytes>=target.bytes.length);
      assert.ok(!f.deliveries.some(([,peer,seq])=>peer==='host'&&seq===2),'the successful shared copy displaces four host copies');
      if(recoverReserve){
        const next=input('media',3);
        await source.room.publish(next);
        await until(()=>{for(const g of guests)g.room.tick();return guests.every(g=>g.items.includes(3));});
        assert.ok(!f.heads.some(x=>x.head.capability==='edge-stream/web-want'&&x.head.sequence===3));
        assert.ok(!store.puts.includes(hash('sha256',next.bytes)),'four healthy viewers create no fresh paid media upload');
      }
    }
  }finally{readyToRead.resolve();f.close();}
}

test('a working init cannot re-enrol viewers during a programme outage, and an already-paid programme copy can prove recovery',async()=>{
  const f=await fixture({firstCopy:false}),store=demandStore(),viewers=[],reads=[],holds=new Map();
  const lifetimeSeconds=300,source=f.node('host',{host:true,forwards:()=>false,webSource:{lifetimeSeconds,upload:store.upload}});
  const media=seq=>({...input('media',seq),bytes:new Uint8Array(40_000).fill(seq)});
  const mediaHash=seq=>hash('sha256',media(seq).bytes),initHash=hash('sha256',input('init',0).bytes);
  let now=0,refusing=false;
  function at(t){now=t;source.state.now=t;for(const v of viewers)v.state.now=t;}
  function tick(){for(const v of viewers)v.room.tick();source.room.tick();}
  const wait=condition=>until(()=>{tick();return condition();});
  const members=ready=>f.heads.filter(x=>x.head.capability==='edge-stream/web-join'&&x.head.ready===ready);
  async function peerPair(first,t){
    const hold=Promise.withResolvers();holds.set(first,hold);
    at(t);await source.room.publish(media(first));await source.room.publish(media(first+1));
    await wait(()=>viewers.every(v=>v.room.snapshot().mediaSequence===first+1));
    hold.resolve();await wait(()=>viewers.every(v=>v.items.includes(first+1)));
    assert.ok([first,first+1].every(seq=>f.deliveries.filter(([,peer,n])=>peer==='host'&&n===seq).length===viewers.length));
  }
  try{
    for(const id of ['connection-a','connection-b','http-a','http-b']){
      const reader=mod.exports.createWebSourceFetcher({place:{pullBase:'https://fixture.invalid',prefix:'live',lifetimeSeconds},
        fetchImpl:async url=>{
          const sha=new URL(url).pathname.split('/').at(-1).slice(0,-4);
          if(refusing&&sha!==initHash){
            if(id.startsWith('connection-'))throw new TypeError('connection refused');
            return new Response(null,{status:503});
          }
          const bytes=store.bytesByHash.get(sha);
          return new Response(bytes??null,{status:bytes?200:404});
        }});
      const fetch={...reader,get:async(d,...args)=>{
        const read={id,seq:d.sequence,at:now};reads.push(read);
        try{const bytes=await reader.get(d,...args);read.ok=true;return bytes;}
        catch(error){read.ok=false;throw error;}
      }};
      const v=f.node(id,{forward:false,webSource:{lifetimeSeconds,fetch},
        pictureFactory:sink=>({...sink,setWebSourceConfigured(configured,ready){v.state.webReady=configured&&ready;}})}),fromPeer=v.engine.fetch;
      v.engine.fetch=async(d,...args)=>{if(holds.has(d.sequence))await holds.get(d.sequence).promise;return fromPeer(d,...args);};
      viewers.push(v);f.connect('host',id);
    }
    const opening=Promise.withResolvers();holds.set(1,opening);
    at(0);await source.room.publish(input('init',0));await source.room.publish(media(1));
    await wait(()=>members(true).length===viewers.length);
    at(100);await source.room.publish(media(2));
    await wait(()=>reads.filter(r=>r.seq===2&&r.ok).length===viewers.length);
    opening.resolve();await wait(()=>viewers.every(v=>v.items.includes(2)));
    for(const v of viewers)assert.equal(v.room.snapshot().appendedWebMediaBytes,media(2).bytes.length);

    const earlier=Promise.withResolvers();holds.set(3,earlier);refusing=true;
    at(2200);await source.room.publish(media(3));at(2300);await source.room.publish(media(4));
    await wait(()=>members(false).length===viewers.length);
    assert.ok(viewers.every(v=>v.state.webReady===false),'a failed programme read restores peer timing');
    assert.equal(reads.filter(r=>r.seq===4&&r.ok===false).length,viewers.length);
    earlier.resolve();await wait(()=>viewers.every(v=>v.items.includes(4)));
    const joinsAtFailure=members(true).length,paid=store.puts.slice();
    assert.deepEqual(paid,[initHash,mediaHash(2),mediaHash(4)]);
    for(const [first,t] of [[5,4500],[7,6500],[9,10500]])await peerPair(first,t);
    assert.equal(members(true).length,joinsAtFailure,'healthy init bytes cannot re-enrol failed programme readers');
    assert.ok(!f.heads.some(x=>x.head.capability==='edge-stream/web-want'&&x.head.sequence>4));
    assert.deepEqual(store.puts,paid,'the programme outage must not keep spending host uploads');
    assert.equal(reads.filter(r=>r.seq===4).length,viewers.length,'no media reprobe during the initial cooldown');

    await peerPair(11,32500);
    await wait(()=>reads.filter(r=>r.seq===4&&r.at===32500&&r.ok===false).length===viewers.length);
    assert.equal(members(true).length,joinsAtFailure);
    refusing=false;
    await peerPair(13,62500);
    assert.ok(!reads.some(r=>r.seq===4&&r.at===62500),'another failed proof doubles the interval');
    assert.deepEqual(store.puts,paid);

    const recovering=Promise.withResolvers();holds.set(15,recovering);
    at(93000);await source.room.publish(media(15));
    await wait(()=>reads.filter(r=>r.seq===4&&r.at===93000&&r.ok).length===viewers.length&&members(true).length>=joinsAtFailure+viewers.length);
    assert.ok(viewers.every(v=>v.state.webReady===true),'verified programme bytes restore helper timing');
    assert.deepEqual(store.puts,paid,'proof of recovery consumed only already-paid bytes');
    await source.room.publish(media(16));
    await wait(()=>reads.filter(r=>r.seq===16&&r.ok).length===viewers.length);
    recovering.resolve();await wait(()=>viewers.every(v=>v.items.includes(16)));
    assert.deepEqual(store.puts,[...paid,mediaHash(16)]);
  }finally{for(const hold of holds.values())hold.resolve();f.close();}
});

test('four receive-only viewers play an advertised programme fragment from one confirmed helper PUT',async()=>{
  await receiveOnlyHelperRoom();
});
test('receive-only viewers reuse a paid shared upload across buffer recovery without requesting the next upload',async()=>{
  await receiveOnlyHelperRoom({recoverReserve:true});
});

test('four receive-only viewers return to the same live host if the confirmed programme GET hangs',async()=>{
  await receiveOnlyHelperRoom({stallHelper:true});
});

test('withdrawing a shared grant cancels in-flight CDN reads and ignores a replayed READY',async()=>{
  await receiveOnlyHelperRoom({revokeHelper:true});
});

// Two viewers request a common lookahead. The other two already have a request queued at the
// host before it can announce the completed PUT. Exercise both sources through the real room.
async function paidCopyWithQueuedHost({outage=false,progressing=false}={}){
  const f=await fixture({firstCopy:false});
  const finishPut=Promise.withResolvers(),openQueue=Promise.withResolvers(),openEarlier=Promise.withResolvers(),warmup=Promise.withResolvers();
  const target={...input('media',2),bytes:new Uint8Array(65_000).fill(7)},targetHash=hash('sha256',target.bytes);
  const store=demandStore({beforePut:h=>h===targetHash?finishPut.promise:undefined});
  const source=f.node('host',{host:true,forwards:()=>false,webSource:{lifetimeSeconds:180,upload:store.upload}});
  const pay=['pay-a','pay-b'],queued=['queued-a','queued-b'],all=[...pay,...queued];
  const guests=new Map(),hostReads=new Map(),edgeReads=new Map(),abortSignals=new Map();
  // A missed in-flight announcement must not prevent the later READY from reaching a queued leaf.
  const send=source.engine.sendLiveHead;
  source.engine.sendLiveHead=(to,h)=>queued.includes(to)&&h.capability==='edge-stream/web-sending'?true:send(to,h);
  const tick=()=>{for(const g of guests.values())g.room.tick();source.room.tick();};
  const at=ms=>{source.state.now=ms;for(const g of guests.values())g.state.now=ms;};
  try{
    for(const id of all){
      const fetch=mod.exports.createWebSourceFetcher({place:{pullBase:'https://fixture.invalid',prefix:'live',lifetimeSeconds:180},
        fetchImpl:async url=>{
          const sha=new URL(url).pathname.split('/').at(-1).slice(0,-4);
          if(sha===targetHash){
            edgeReads.set(id,(edgeReads.get(id)??0)+1);
            if(outage&&queued.includes(id))return new Response(null,{status:503});
          }
          const bytes=store.bytesByHash.get(sha);
          return new Response(bytes??null,{status:bytes?200:404});
        }});
      const g=f.node(id,{forward:false,webSource:{lifetimeSeconds:180,fetch}});
      const read=g.engine.fetch;
      g.engine.fetch=async(d,peers,signal,progress,...rest)=>{
        if(d.sequence===1)await (pay.includes(id)?openEarlier:warmup).promise;
        if(queued.includes(id)&&d.sha256===targetHash&&peers.includes('host')){
          hostReads.set(id,(hostReads.get(id)??0)+1);abortSignals.set(id,signal);
          if(progressing&&id==='queued-b')progress({verifiedBytes:16384,remoteVerifiedBytes:16384,totalBytes:d.lengthBytes});
          // Preserve receive cancellation as the native peer engine would when dequeuing a request.
          if(!signal.aborted)await new Promise(resolve=>{
            signal.addEventListener('abort',resolve,{once:true});
            void openQueue.promise.then(resolve);
          });
        }
        return read(d,peers,signal,progress,...rest);
      };
      guests.set(id,g);f.connect('host',id);
    }
    at(0);await source.room.publish(input('init',0));await source.room.publish(input('media',1));
    await until(()=>{tick();return f.heads.filter(x=>x.head.capability==='edge-stream/web-group'&&x.head.enabled).length>=4;});
    warmup.resolve();
    await until(()=>queued.every(id=>guests.get(id).items.includes(1)));
    for(const id of queued)Object.assign(guests.get(id).state,{hadPlayback:true,playing:true,buffered:18,frames:100});
    at(100);tick();await source.room.publish(target);
    await until(()=>{tick();return queued.every(id=>hostReads.get(id)===1)&&store.puts.includes(targetHash);});
    assert.equal(edgeReads.size,0,'a queued host GET is preserved until the shared copy exists');
    at(2300);finishPut.resolve();
    const promoted=progressing?['queued-a']:queued;
    await until(()=>{tick();return promoted.every(id=>edgeReads.has(id));});
    await until(()=>pay.every(id=>edgeReads.has(id)));
    openEarlier.resolve();
    await until(()=>pay.every(id=>guests.get(id).items.includes(2)));
    for(const id of pay)assert.equal(guests.get(id).room.snapshot().appendedWebMediaBytes,target.bytes.length);
    assert.equal(store.puts.filter(h=>h===targetHash).length,1);
    if(outage){
      await until(()=>queued.every(id=>f.heads.some(x=>x.from===id&&x.head.capability==='edge-stream/web-join'&&x.head.ready===false)));
      assert.ok(queued.every(id=>!abortSignals.get(id).aborted),'a terminal CDN failure preserves both original RTC requests');
      openQueue.resolve();at(2400);
      await until(()=>{tick();return queued.every(id=>guests.get(id).items.includes(2));});
      for(const id of queued){
        assert.equal(hostReads.get(id),1,'a failed alternate must preserve the queued host request');
        assert.ok(f.deliveries.some(([receiver,peer,seq])=>receiver===id&&peer==='host'&&seq===2));
      }
    }else{
      await until(()=>promoted.every(id=>guests.get(id).items.includes(2)));
      for(const id of promoted){
        assert.ok(abortSignals.get(id).aborted,'once the shared copy is verified the host can discard its queued transfer');
        assert.equal(guests.get(id).room.snapshot().appendedWebMediaBytes,target.bytes.length);
        assert.ok(!f.deliveries.some(([receiver,peer,seq])=>receiver===id&&peer==='host'&&seq===2));
      }
      if(progressing){
        assert.ok(!edgeReads.has('queued-b'),'a progressing host transfer does not spend a duplicate GET');
        assert.ok(!abortSignals.get('queued-b').aborted);
        openQueue.resolve();
        await until(()=>guests.get('queued-b').items.includes(2));
      }
    }
    const hostCopies=f.deliveries.filter(([,peer,seq])=>peer==='host'&&seq===2).length;
    assert.equal(hostCopies,outage?2:progressing?1:0);
    const appendedBytes=[...guests.values()].reduce((sum,g)=>sum+g.room.snapshot().appendedWebMediaBytes,0);
    assert.equal(appendedBytes,(all.length-hostCopies)*target.bytes.length);
    assert.ok([...edgeReads.values()].every(count=>count===1),'at most one alternate per confirmed copy and viewer');
  }finally{finishPut.resolve();openQueue.resolve();openEarlier.resolve();warmup.resolve();f.close();}
}

test('four leaves reuse one paid copy while two host requests are queued',async()=>{
  await paidCopyWithQueuedHost();
});
test('a paid copy can replace queued host work while progressing host pieces stay on their source',async()=>{
  await paidCopyWithQueuedHost({progressing:true});
});
test('a failed confirmed alternate leaves queued host requests live without restarting them',async()=>{
  await paidCopyWithQueuedHost({outage:true});
});

const cursorProfiles=[
  {condition:'opening with ten of twenty seconds buffered',outcome:'ready',defer:true,player:{buffered:10}},
  {condition:'playing with a verified reserve',outcome:'failed',defer:true,player:{buffered:22,playing:true,hadPlayback:true,frames:100,hasPlaybackReserve:true}},
  {condition:'losing its verified reserve while the upload is in flight',outcome:'pending',defer:true,player:{buffered:22,playing:true,hadPlayback:true,frames:100,hasPlaybackReserve:true}},
  {condition:'opening with eight of twenty seconds buffered',outcome:'expired',defer:true,player:{buffered:8}},
  {condition:'opening one fragment from first picture',outcome:'ready',defer:false,player:{buffered:18}},
  {condition:'playing with a depleted buffer',outcome:'failed',defer:false,player:{buffered:0.3,playing:true,hadPlayback:true,frames:100}},
  {condition:'stalled during protected refill',outcome:'ready',defer:false,player:{buffered:2,stalled:true,hadPlayback:true,frames:100}},
  {condition:'playing without recent frame progress',outcome:'expired',defer:false,player:{buffered:22,playing:true,hadPlayback:true,frames:100,hasPlaybackReserve:false}},
];
for(const {condition,outcome,defer,player} of cursorProfiles){
  test(`shared PUT ${outcome} with a queued append cursor ${condition}`,async()=>{
    const f=await fixture({firstCopy:false});
    const sign=Promise.withResolvers(),put=Promise.withResolvers(),first=Promise.withResolvers(),cursorFirst=Promise.withResolvers(),queue=Promise.withResolvers();
    const target={...input('media',2),bytes:new Uint8Array(65_000).fill(11)},sha=hash('sha256',target.bytes);
    const store=demandStore({beforeSign:h=>h===sha?sign.promise:undefined,beforePut:h=>h===sha?put.promise:undefined});
    const source=f.node('host',{host:true,forwards:()=>false,webSource:{lifetimeSeconds:180,upload:store.upload}});
    const payers=['pay-a','pay-b'],buffered=['healthy','lost-hint','flowing','cursor'];
    const viewers=new Map(),requests=new Map(),webReads=[];
    const send=source.engine.sendLiveHead,have=source.engine.announceLiveHave;
    source.engine.sendLiveHead=(to,h)=>to==='lost-hint'&&h.capability==='edge-stream/web-sending'?true:send(to,h);
    // Keep the playback cursor one fragment behind the target except at the viewer testing the append cursor.
    source.engine.announceLiveHave=(to,d)=>buffered.includes(to)&&to!=='cursor'&&d.sequence===1?true:have(to,d);
    function at(ms){source.state.now=ms;for(const v of viewers.values())v.state.now=ms;}
    function tick(){for(const v of viewers.values())v.room.tick();source.room.tick();}
    const heads=kind=>f.heads.filter(x=>x.head.capability==='edge-stream/web-'+kind&&x.head.sequence===2);
    try{
      for(const id of [...payers,...buffered]){
        const fetch={get:async d=>{
          if(d.sequence===2)webReads.push(id);
          return store.bytesByHash.get(d.sha256).slice();
        },stats:()=>({})};
        const v=f.node(id,{forward:false,webSource:{lifetimeSeconds:180,fetch}});
        const read=v.engine.fetch;
        v.engine.fetch=async(d,peers,signal,progress,...rest)=>{
          if(d.sequence===1)await (id==='cursor'?cursorFirst:first).promise;
          if(d.sequence===2&&buffered.includes(id)){
            const attempts=requests.get(id)??[];attempts.push(signal);requests.set(id,attempts);
            if(id==='flowing')progress({verifiedBytes:16384,remoteVerifiedBytes:16384,totalBytes:d.lengthBytes});
            if(attempts.length===1&&!signal.aborted)await new Promise(resolve=>{
              signal.addEventListener('abort',resolve,{once:true});void queue.promise.then(resolve);
            });
          }
          return read(d,peers,signal,progress,...rest);
        };
        viewers.set(id,v);f.connect('host',id);
      }
      at(0);await source.room.publish(input('init',0));await source.room.publish(input('media',1));
      await until(()=>{tick();return f.heads.filter(x=>x.head.capability==='edge-stream/web-group'&&x.head.enabled).length===viewers.size;});
      cursorFirst.resolve();await until(()=>viewers.get('cursor').items.includes(1));
      for(const id of buffered.filter(id=>id!=='cursor'))Object.assign(viewers.get(id).state,{hadPlayback:true,playing:true,buffered:18,frames:100});
      const cursor=viewers.get('cursor');
      Object.assign(cursor.state,{readyAt:20,breakMode:'picture',buffered:0.1,startupReason:null});
      const snapshot=cursor.sink.snapshot;
      cursor.sink.snapshot=()=>({...snapshot(),hasPlaybackReserve:cursor.state.hasPlaybackReserve===true});
      at(100);tick();await source.room.publish(target);
      await until(()=>{tick();return buffered.every(id=>requests.get(id)?.length===1)&&heads('want').length===2;});
      assert.deepEqual(heads('want').map(x=>x.from).sort(),payers);
      assert.equal(heads('sending').length,0,'signing has not finished');
      Object.assign(cursor.state,player);tick();
      sign.resolve();
      await until(()=>{tick();return store.puts.includes(sha);});
      const notice=heads('sending').find(x=>x.to==='healthy')?.head;
      assert.ok(notice,'the non-requesting group member receives the in-flight shared PUT announcement');
      assert.ok(requests.get('healthy')[0].aborted,'a nonurgent queued host request releases its slot on the actual PUT');
      for(const id of ['lost-hint','flowing'])assert.ok(!requests.get(id)[0].aborted,id+' retains its original peer request');
      assert.equal(requests.get('cursor')[0].aborted,defer,'deferral must follow the displayed player reserve at the append cursor');
      assert.deepEqual(webReads,[],'the in-flight notice never starts a speculative GET');
      const deferred=defer?['healthy','cursor']:['healthy'];
      if(outcome==='pending'){
        at(200);Object.assign(cursor.state,{buffered:0.3,playing:false,stalled:true,hasPlaybackReserve:false});
        await until(()=>{tick();return cursor.items.includes(2);});
        assert.ok(f.deliveries.some(([to,peer,seq])=>to==='cursor'&&peer==='host'&&seq===2));
        assert.equal(requests.get('cursor').length,2,'a playback stall returns to the host before the upload deadline');
        assert.deepEqual(webReads,[]);
      }else if(outcome==='ready'){
        put.resolve();
        await until(()=>{tick();return deferred.every(id=>webReads.includes(id));});
        for(const id of deferred)assert.equal(requests.get(id).length,1,'READY avoids restarting the deferred host request');
      }else{
        if(outcome==='failed'){
          at(150);put.reject(Error('signed PUT failed'));
          await until(()=>heads('cancel').some(x=>x.to==='healthy'&&x.head.shared));
        }else{
          at(3950);viewers.get('healthy').room.message('host',{op:'LIVE_HEAD',head:notice});tick();
          assert.equal(requests.get('healthy').length,1);
          at(4200);
        }
        await until(()=>{tick();return deferred.every(id=>f.deliveries.some(([to,peer,seq])=>to===id&&peer==='host'&&seq===2));});
        for(const id of deferred)assert.equal(requests.get(id).length,2,'the host immediately resumes the deferred transfer');
        assert.deepEqual(webReads,[],'return to the host needs no speculative CDN read');
      }
      assert.deepEqual(heads('want').map(x=>x.from).sort(),payers,'buffered leaves never requested a paid copy');
      assert.equal(store.puts.filter(h=>h===sha).length,1);
    }finally{sign.resolve();put.resolve();cursorFirst.resolve();first.resolve();queue.resolve();f.close();}
  });
}

test('a confirmed shared PUT survives a new head, releases a depleted cursor and cannot renew its deadline',async()=>{
  const f=await fixture({firstCopy:false});
  const finishSign=Promise.withResolvers(),finishPut=Promise.withResolvers();
  const target=hash('sha256',input('media',2).bytes);
  const store=demandStore({beforeSign:h=>h===target?finishSign.promise:undefined,
    beforePut:h=>h===target?finishPut.promise:undefined});
  const source=f.node('host',{host:true,forwards:()=>false,webSource:{lifetimeSeconds:180,upload:store.upload}});
  const viewers=new Map(),earlier=new Map(),fetches=[];
  const ids=['cursor','deadline','without-hint'];
  const send=source.engine.sendLiveHead;
  source.engine.sendLiveHead=(to,h)=>to==='without-hint'&&h.capability==='edge-stream/web-sending'?true:send(to,h);
  function at(ms){source.state.now=ms;for(const v of viewers.values())v.state.now=ms;}
  function tick(){for(const v of viewers.values())v.room.tick();source.room.tick();}
  const signalled=(cap,seq)=>f.heads.filter(x=>x.head.capability==='edge-stream/web-'+cap&&x.head.sequence===seq);
  try{
    for(const id of ids){
      const hold=Promise.withResolvers();earlier.set(id,hold);
      const fetch={get:async d=>{
        fetches.push({id,seq:d.sequence});
        const bytes=store.bytesByHash.get(d.sha256);
        if(!bytes)throw Error('object missing');
        return bytes.slice();
      },stats:()=>({})};
      const v=f.node(id,{forward:false,webSource:{lifetimeSeconds:180,fetch}});
      const read=v.engine.fetch;
      v.engine.fetch=async(d,...args)=>{if(d.sequence===1)await hold.promise;return read(d,...args);};
      viewers.set(id,v);f.connect('host',id);
    }
    at(0);await source.room.publish(input('init',0));await source.room.publish(input('media',1));
    await until(()=>{tick();return f.heads.filter(x=>x.head.capability==='edge-stream/web-group'&&x.head.enabled).length>=3;});
    await source.room.publish(input('media',2));
    await until(()=>{tick();return signalled('want',2).length===3;});
    assert.equal(signalled('sending',2).length,0,'signing alone never promises an in-flight PUT');
    finishSign.resolve();
    await until(()=>signalled('sending',2).length===2&&store.puts.includes(target));
    at(2100);await source.room.publish(input('media',3));
    await until(()=>{tick();return signalled('cancel',2).some(x=>x.from==='without-hint');});
    assert.deepEqual(signalled('cancel',2).map(x=>x.from),['without-hint'],
      'only a viewer that heard the actual PUT start reserves the original lookahead for longer');
    assert.equal(signalled('want',3).length,0,'an expired reservation grants the host one fragment interval');
    assert.equal(fetches.some(x=>x.seq===2),false,'the sending hint cannot start a CDN GET');
    earlier.get('cursor').resolve();
    await until(()=>{tick();return viewers.get('cursor').items.includes(2);});
    assert.ok(f.deliveries.some(([id,peer,seq])=>id==='cursor'&&peer==='host'&&seq===2),
      'an urgent cursor can use the host before the PUT finishes');
    const lateHint=signalled('sending',2).find(x=>x.to==='deadline').head;
    at(3950);viewers.get('deadline').room.message('host',{op:'LIVE_HEAD',head:lateHint});
    at(4100);tick();
    await until(()=>signalled('cancel',2).some(x=>x.from==='deadline'));
    assert.ok(!signalled('want',3).some(x=>x.from==='deadline'),'a replay cannot renew the deadline or skip the host interval');
    at(4200);
    await until(()=>{tick();return signalled('want',3).some(x=>x.from==='without-hint');});
    assert.ok(!signalled('want',3).some(x=>x.from==='deadline'),'the later timeout still gives the host its interval');
    at(6200);
    await until(()=>{tick();return signalled('want',3).some(x=>x.from==='deadline');});
    assert.equal(signalled('cancel',2).filter(x=>x.from==='deadline').length,1);
    assert.equal(fetches.some(x=>x.seq===2),false);
  }finally{for(const hold of earlier.values())hold.resolve();finishSign.resolve();finishPut.resolve();f.close();}
});

test('a full-rate picture on a busy uplink shares a media PUT only while two distinct viewers need it',{timeout:12_000},async()=>{
  const f=await fixture({firstCopy:false}),signing=Promise.withResolvers(),finishSign=Promise.withResolvers();
  const media=n=>({...input('media',n),bytes:new Uint8Array(65_000).fill(n)});
  const lastHash=hash('sha256',media(10).bytes);
  const store=demandStore({beforeSign:async h=>{if(h===lastHash){signing.resolve();await finishSign.promise;}}});
  try{
    const source=f.node('host',{host:true,setPictureBits:()=>true,forwards:()=>false,
      webSource:{lifetimeSeconds:180,upload:store.upload}});
    source.state.slow=30;
    const names=['a','b','direct'],viewers=[],wants=new Map();
    for(const name of names){
      const reader=mod.exports.createWebSourceFetcher({place:{pullBase:'https://fixture.invalid',prefix:'live',lifetimeSeconds:180},
        fetchImpl:async url=>{
          const sha=new URL(url).pathname.split('/').at(-1).slice(0,-4),bytes=store.bytesByHash.get(sha);
          return new Response(bytes??null,{status:bytes?200:404});
        }});
      const guest=f.node(name,{forward:false,webSource:name==='direct'?undefined:{lifetimeSeconds:180,fetch:reader}});
      const send=guest.engine.sendLiveHead;
      guest.engine.sendLiveHead=(to,h)=>{
        // Hold actual viewer hints so the trace can deliver them independently, including a cancellation during signing.
        if(h.capability==='edge-stream/web-want'){wants.set(name+h.sequence,h);return true;}
        return send(to,h);
      };
      viewers.push(guest);f.connect('host',name);
    }
    const descriptor=n=>[...source.cache.values()].find(item=>item.d.sequence===n).d;
    const at=t=>{source.state.now=t;for(const guest of viewers)guest.state.now=t;};
    const tick=()=>{source.room.tick();for(const g of viewers)g.room.tick();};
    const control=(name,h)=>source.room.message(name,{op:'LIVE_HEAD',head:h});
    const send=(name,n)=>control(name,wants.get(name+n));
    at(0);await source.room.publish(input('init',0));
    for(let n=1;n<=8;n++){
      const t=(n-1)*2000;at(t);await source.room.publish(media(n));
      if(n===1)await until(()=>{tick();return f.heads.filter(x=>x.head.capability==='edge-stream/web-group'&&x.head.enabled).length===2;});
      await until(()=>viewers.every(v=>v.items.includes(n)));
      if(n===2){
        const group=f.heads.find(x=>x.head.capability==='edge-stream/web-group').head;
        const hint={capability:'edge-stream/web-want',epochId:group.epochId,infoHash:descriptor(n).infoHash,sequence:n,ahead:true};
        control('a',hint);tick();await sleep(10);
        assert.equal(store.puts.includes(descriptor(n).sha256),false,'two group members do not imply two matching demands during opening');
        control('a',{...hint,capability:'edge-stream/web-cancel'});
      }
      // London reported two-second originals of about 65 kB and a busy uplink at the 400 kbit/s picture rate.
      at(t+1800);for(const name of names)source.state.uploaded(name,descriptor(n).infoHash,1700);
    }
    const pressure=source.room.snapshot().controller.picture;
    assert.equal(pressure.level,0);assert.equal(pressure.upload.pressed,true);
    assert.equal(pressure.videoBitsPerSecond,400000);
    const announce=source.engine.announceLiveHave;
    source.engine.announceLiveHave=(id,d)=>id==='direct'||d.sequence<9?announce(id,d):false;
    for(const n of [9,10]){
      const t=(n-1)*2000;at(t);await source.room.publish(media(n));
      await until(()=>viewers.every(v=>v.room.snapshot().mediaSequence===n));
      at(t+1800);
      await until(()=>{tick();return wants.has('a'+n)&&wants.has('b'+n)&&viewers[2].items.includes(n);});
      const d=descriptor(n);
      assert.ok(f.deliveries.some(([who,from,seq])=>who==='direct'&&from==='host'&&seq===n));
      source.state.uploaded('direct',d.infoHash,1700);
      assert.equal(source.room.snapshot().controller.picture.upload.pressed,true);
      send('a',n);send('a',n);tick();await sleep(10);
      assert.equal(store.puts.includes(d.sha256),false,'one current viewer or a replay cannot spend the pressured uplink');
      send('b',n);
      if(n===9){
        await until(()=>viewers.every(v=>v.items.includes(n)));
        assert.equal(store.puts.filter(h=>h===d.sha256).length,1);
        for(const guest of viewers.slice(0,2))assert.equal(guest.room.snapshot().appendedWebMediaBytes,d.lengthBytes);
      }else{
        await signing.promise;
        control('b',{...wants.get('b'+n),capability:'edge-stream/web-cancel'});
        finishSign.resolve();
        await until(()=>store.upload.stats().skipped===1);
        assert.equal(store.puts.includes(d.sha256),false,'remaining singleton demand must not PUT an already signed object');
        for(const name of names)announce(name,d);
        await until(()=>viewers.every(v=>v.items.includes(n)));
      }
    }
  }finally{finishSign.resolve();f.close();}
});
