import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';
const bundle=await build({stdin:{contents:`
export {createLiveDuplicateYield} from './src/live-duplicate-yield';
export {createStreamServeGate} from './src/stream-serve-gate';
export {createObjectPeerEngine} from './src/peer-engine';
`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false});
const moduleName=process.cwd()+'/duplicate-yield-test.cjs';
const loaded=new Module(moduleName);
loaded.filename=moduleName;
loaded.paths=Module._nodeModulePaths(process.cwd());
loaded._compile(bundle.outputFiles[0].text,moduleName);
const {createLiveDuplicateYield,createStreamServeGate,createObjectPeerEngine}=loaded.exports;

test('yield only to recent progress on the same hash and release failure or stale authority',()=>{
 let now=0,connected=true;
 const copies=createLiveDuplicateYield(()=>now);
 const first=copies.admit('hash','relay',()=>connected);
 assert.equal(copies.defer('hash','viewer'),true);
 assert.equal(copies.defer('hash','relay'),false);
 assert.equal(copies.defer('different','viewer'),false);
 now=180;assert.equal(copies.defer('hash','viewer'),false);
 now=200;first.progress();
 now=700;assert.equal(copies.defer('hash','viewer'),true);
 now=750;assert.equal(copies.defer('hash','viewer'),false);
 first.release(false);
 assert.equal(copies.defer('hash','viewer'),false);
 const second=copies.admit('hash','relay',()=>connected);
 second.progress();second.release(true);second.release(false);
 assert.equal(copies.defer('hash','viewer'),true);
 connected=false;
 assert.equal(copies.defer('hash','viewer'),false);
});

test('a deferred duplicate leaves a slot for independent work and never blocks an urgent request',async()=>{
 const gate=createStreamServeGate(2);
 const copies=createLiveDuplicateYield(),current=()=>true;
 let first;
 const release=await gate.acquire('relay',current,true,undefined,undefined,()=>{first=copies.admit('hash','relay',current);});
 first.progress();
 let admitted=false;
 const duplicate=gate.acquire('viewer',current,false,()=>false,()=>copies.defer('hash','viewer')).then(done=>{admitted=true;return done;});
 const independent=await gate.acquire('independent',current);
 assert.equal(admitted,false);
 independent();
 const urgent=await gate.acquire('urgent',current,false,()=>true,()=>copies.defer('hash','urgent'));
 assert.equal(admitted,false);
 urgent();
 first.release(false);release();
 (await duplicate)();
 gate.close();
});

for(const mode of ['parallel','advisory','aged duplicate','partial receive','serial with legacy viewer'])test(`real peer slots with ${mode} admission`,async testContext=>{
 const yielding=mode!=='parallel',legacy=mode==='serial with legacy viewer';
 const previous=globalThis.RTCPeerConnection, pcs=[], engines=[];
 let clockShift=0;
 if(mode==='aged duplicate'){
  const clock=Date.now;
  testContext.mock.method(Date,'now',()=>clock()+clockShift);
 }
 const channels=new Map();
 let checkPacket,sawPayload=false,sawMetadata=false;
 class Channel {
  readyState='open';bufferedAmount=0;ordered=true;maxRetransmits=null;maxPacketLifeTime=null;
  constructor(label){this.label=label;this.sent=[];}
  close(){this.readyState='closed';}
  send(data){
   if(legacy&&data instanceof Uint8Array&&data.length===14&&data[4]===0&&data[9]===4)return;
   this.sent.push(data);
   const body=typeof data==='string'?data:data.slice().buffer;
   queueMicrotask(()=>{
    this.partner.onmessage?.({data:body});
    if(checkPacket&&this.label.startsWith('slot-')&&typeof data!=='string'&&data[4]===0)checkPacket(data);
   });
  }
 }
 class PC {
  signalingState='stable';sctp={maxMessageSize:16384};channels=[];
  constructor(){pcs.push(this);}
  createDataChannel(label){const channel=new Channel(label);this.channels.push(channel);return channel;}
  async createOffer(){return {type:'offer',sdp:'x'};}
  async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d};}
  close(){}
 }
 globalThis.RTCPeerConnection=PC;
 try{
  const media=new Set(),pieceProgress=new Map();
  const make=(id,host=false)=>{
   const engine=createObjectPeerEngine({selfId:id,roomId:'room',iceServers:[],sendSignal(){},onState(){},pieceWindow:1,
    ...(host?{liveControl:{yieldDuplicateSourceCopies:yielding,serialServing:()=>legacy,preferredReceiver:id=>id==='a',isStreamHash:h=>media.has(h),allowed:()=>true,onReady(){},onMessage(){}}}:{}),
    ...(!host?{isLiveReceiveHash:h=>media.has(h)}:{})},'muxed');
   engines.push(engine);return engine;
  };
  const source=make('s',true), a=make('a'), b=make('b'), c=make('c');
  source.observeLiveUploadDemand(peer=>{
   // Age the second request immediately after it enters the source queue.
   if(peer==='b'&&mode==='aged duplicate')queueMicrotask(()=>{clockShift=1600;});
   return {piece(){pieceProgress.set(peer,(pieceProgress.get(peer)??0)+1);},end(){}};
  });
  async function connect(viewer,id,provider,peer){
   const viewerStarts=id<peer;
   const listener=viewerStarts?provider:viewer,listenerPeer=viewerStarts?id:peer;
   const initiator=viewerStarts?viewer:provider,initiatorPeer=viewerStarts?peer:id;
   await listener.connect(listenerPeer,false);const remote=pcs.at(-1);
   await initiator.connect(initiatorPeer,true);const local=pcs.at(-1);
   const owned=[];
   for(const ch of local.channels){
    const other=new Channel(ch.label);ch.partner=other;other.partner=ch;owned.push(viewerStarts?other:ch);
    remote.ondatachannel({channel:other});
   }
   channels.set(peer+'-'+id,owned);
  }
  await connect(a,'a',source,'s');await connect(b,'b',source,'s');await connect(c,'c',source,'s');await connect(b,'b',a,'a');
  const bytes=Uint8Array.from({length:100000},(_,i)=>i%251);
  const part=await source.put({kind:'media',track:'muxed',sequence:1,mediaStartMs:0,durationMs:2000,mime:'video/mp4',codecConfigId:'x',bytes});
  const other=await source.put({kind:'media',track:'muxed',sequence:2,mediaStartMs:2000,durationMs:2000,mime:'video/mp4',codecConfigId:'x',bytes:Uint8Array.of(1,2,3)});
  media.add(part.infoHash);media.add(other.infoHash);
  const cancel=new AbortController();
  let awaiting,relayStart,independent,lead;
  const read=new AbortController();
  const foreign=new AbortController();
  const onWire=[];
  if(mode==='partial receive')checkPacket=data=>{
   if(sawPayload)return;
   if(data.length<1024){
    sawMetadata=true;onWire.push(a.partialLivePieceAge?.('s',part.infoHash,read.signal)===undefined);
    return;
   }
   sawPayload=true;
   onWire.push(Number.isFinite(a.partialLivePieceAge?.('s',part.infoHash,read.signal)),
    a.partialLivePieceAge?.('s',part.infoHash,foreign.signal)===undefined,
    a.partialLivePieceAge?.('s',other.infoHash,read.signal)===undefined,
    a.partialLivePieceAge?.('b',part.infoHash,read.signal)===undefined);
  };
  const copy=a.fetch(part,['s'],read.signal,p=>{
   if(!relayStart&&p.remoteVerifiedBytes===16384){
    lead=source.leadingLiveRelay(part.infoHash);
    awaiting=b.fetch(part,['s'],cancel.signal);awaiting.catch(()=>{});
    independent=c.fetch(other,['s']);relayStart=true;
   }
  });
  assert.deepEqual(await copy,bytes);assert(relayStart);
  if(mode==='partial receive'){
   assert(sawMetadata&&sawPayload);assert(onWire.length>4&&onWire.every(Boolean),'metadata, wrong generations and wrong objects cannot count');
   assert.equal(a.partialLivePieceAge('s',part.infoHash,read.signal),undefined,'retired wire is no longer eligible');
  }
  assert.equal(lead,yielding?'a':undefined);
  assert.equal(pieceProgress.get('a'),legacy?3:7,'only distinct acknowledged pieces count, with a bounded legacy fallback');
  assert.deepEqual(await independent,Uint8Array.of(1,2,3));
  if(yielding&&!legacy){
   const control=channels.get('s-b').find(c=>c.label==='control');
   const requested=()=>control.partner.sent.some(frame=>typeof frame==='string'&&JSON.parse(frame).op==='OPEN');
   for(let i=0;i<20&&!requested();i++)await new Promise(resolve=>setTimeout(resolve,5));
   assert.ok(requested(),'the second receiver actually opened a source transfer');
   if(mode==='aged duplicate')assert.equal(clockShift,1600);
   assert.ok(!control.sent.some(frame=>typeof frame==='string'&&JSON.parse(frame).op==='OPEN_ACK'),'the source held the duplicate before admission');
   cancel.abort();await assert.rejects(awaiting,{name:'AbortError'});
   assert.deepEqual(await b.fetch(part,['a']),bytes);
  }else assert.deepEqual(await awaiting,bytes);
  const payload=route=>channels.get(route).flatMap(c=>c.sent)
   .filter(chunk=>chunk instanceof Uint8Array&&chunk[4]===0)
   .reduce((n,chunk)=>n+Math.max(0,chunk.length-5),0);
  const first=payload('s-a'),duplicate=payload('s-b'),relayed=payload('a-b');
  testContext.diagnostic(JSON.stringify({yielding,firstSourceSlot:first,secondSourceSlot:duplicate,relaySlot:relayed}));
  assert(first>=50000);
  if(yielding&&!legacy){
   assert(relayed>=50000);
   assert(duplicate<1024,'the source did not send media payload on the deferred duplicate');
  }else{
   assert(duplicate>=50000,'the feature-off source sent both full copies');
   assert.equal(relayed,0);
  }
 }finally{for(const engine of engines)engine.close();globalThis.RTCPeerConnection=previous;}
});

test('active relay follows the existing grant, payload and confirmation windows only',()=>{
 let t=0,valid=true;
 const hints=createLiveDuplicateYield(()=>t);
 const first=hints.admit('x','a',()=>valid);
 assert.equal(hints.leading('x'),'a');
 assert.equal(hints.leading('z'),undefined);
 t=180;assert.equal(hints.leading('x'),undefined);
 first.progress();t+=549;assert.equal(hints.leading('x'),'a');
 t++;assert.equal(hints.leading('x'),undefined);
 first.progress();first.release(true);
 t+=249;assert.equal(hints.leading('x'),'a');
 t++;assert.equal(hints.leading('x'),undefined);
 const next=hints.admit('x','b',()=>valid);next.progress();
 valid=false;assert.equal(hints.leading('x'),undefined);
 valid=true;assert.equal(hints.leading('x'),undefined);
 const last=hints.admit('x','c',()=>true);last.release(false);
 assert.equal(hints.leading('x'),undefined);
});

for(const reason of ['urgent','stalled','withdrawn','finished','aborted','time limit','shutdown'])test('aged active copy yields only until '+reason,async t=>{
 let now=10000,standing=true,urgent=false,admitted=false;
 t.mock.method(Date,'now',()=>now);
 const copies=createLiveDuplicateYield(()=>now),upload=copies.admit('one','relay',()=>standing);
 const gate=createStreamServeGate(2);
 try{
  upload.progress();
  const pending=gate.acquire('viewer',()=>true,false,()=>urgent,
   ()=>copies.defer('one','viewer')?'forwarding':true,()=>{admitted=true;},1);
  // Keep the relay moving through the ordinary 1.5-second deferral limit.
  for(let i=0;i<4;i++){
   now+=400;
   upload.progress();gate.wake();
   assert.equal(admitted,false,'same fragment was still flowing to the relay');
  }
  const other=await gate.acquire('next',()=>true,false,()=>false,()=>false,undefined,2);
  assert.equal(typeof other,'function');other();
  if(reason==='urgent')urgent=true;
  if(reason==='stalled'){now+=549;gate.wake();assert.equal(admitted,false);now++;}
  if(reason==='withdrawn')standing=false;
  if(reason==='finished'){upload.release(true);now+=249;gate.wake();assert.equal(admitted,false);now++;}
  if(reason==='aborted')upload.release(false);
  if(reason==='time limit'){
   now+=450;upload.progress();now+=449;gate.wake();assert.equal(admitted,false);now++;
  }
  if(reason==='shutdown'){gate.close();assert.equal(await pending,null);return;}
  gate.wake();assert.equal(admitted,true);
  (await pending)();
 }finally{gate.close();}
});

test('ordinary hints, a revocation and an expired OPEN keep their original limits',async t=>{
 let now=10000,current=true;
 t.mock.method(Date,'now',()=>now);
 const gate=createStreamServeGate(1);
 try{
  const ordinary=gate.acquire('slow',()=>true,false,()=>false,()=>true);
  const revoked=gate.acquire('gone',()=>current,false,()=>false,()=>'forwarding');
  const expired=gate.acquire('expired',()=>true,false,()=>false,()=>'forwarding');
  now+=1500;current=false;gate.wake();
  assert.equal(await revoked,null);
  const done=await ordinary;
  assert.equal(typeof done,'function');
  now+=1500;done();
  assert.equal(await expired,null);
  const fallback=await gate.acquire('ordinary',()=>true,false,()=>false,()=>{throw Error('advisory failed')});
  assert.equal(typeof fallback,'function');fallback();
 }finally{gate.close();}
});
