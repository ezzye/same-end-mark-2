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

for(const mode of ['parallel','advisory','serial with legacy viewer'])test(`real peer slots with ${mode} admission`,async testContext=>{
 const yielding=mode!=='parallel',legacy=mode==='serial with legacy viewer';
 const previous=globalThis.RTCPeerConnection, pcs=[], engines=[];
 const channels=new Map();
 class Channel {
  readyState='open';bufferedAmount=0;ordered=true;maxRetransmits=null;maxPacketLifeTime=null;
  constructor(label){this.label=label;this.sent=[];}
  close(){this.readyState='closed';}
  send(data){
   if(legacy&&data instanceof Uint8Array&&data.length===14&&data[4]===0&&data[9]===4)return;
   this.sent.push(data);
   const body=typeof data==='string'?data:data.slice().buffer;
   queueMicrotask(()=>this.partner.onmessage?.({data:body}));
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
  source.observeLiveUploadDemand(peer=>({piece(){pieceProgress.set(peer,(pieceProgress.get(peer)??0)+1);},end(){}}));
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
  let awaiting,relayStart,independent;
  const copy=a.fetch(part,['s'],undefined,p=>{
   if(!relayStart&&p.remoteVerifiedBytes===16384){
    awaiting=b.fetch(part,['s'],cancel.signal);awaiting.catch(()=>{});
    independent=c.fetch(other,['s']);relayStart=true;
   }
  });
  assert.deepEqual(await copy,bytes);assert(relayStart);
  assert.equal(pieceProgress.get('a'),legacy?3:7,'only distinct acknowledged pieces count, with a bounded legacy fallback');
  assert.deepEqual(await independent,Uint8Array.of(1,2,3));
  if(yielding&&!legacy){
   const control=channels.get('s-b').find(c=>c.label==='control');
   const requested=()=>control.partner.sent.some(frame=>typeof frame==='string'&&JSON.parse(frame).op==='OPEN');
   for(let i=0;i<20&&!requested();i++)await new Promise(resolve=>setTimeout(resolve,5));
   assert.ok(requested(),'the second receiver actually opened a source transfer');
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
