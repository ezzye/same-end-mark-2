import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {build} from 'esbuild';
globalThis.crypto ??= webcrypto;
const fake=`export function isCleanPeerFetchAbort(){return false}
export function createObjectPeerEngine(o){return {async connect(id){o.onState(id,'connected')},async handleSignal(){},async put(x){const d=await crypto.subtle.digest('SHA-256',x.bytes);return {...Object.fromEntries(Object.entries(x).filter(([k])=>k!=='bytes')),lengthBytes:x.bytes.length,infoHash:x.sequence.toString(16).padStart(40,'0'),sha256:Array.from(new Uint8Array(d),v=>v.toString(16).padStart(2,'0')).join('')}},async fetch(){throw Error('unexpected remote fetch')},drop(){},closePeer(){},stats(){return {}},close(){}}}`;
const built=await build({stdin:{contents:"export {createLiveAudioRoom} from './src/live-audio-room';export {createRetainedAudioReceiver} from './src/retained-audio-receiver'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'peer',setup(b){b.onResolve({filter:/\.\/peer-engine$/},()=>({path:'peer',namespace:'fake'}));b.onLoad({filter:/.*/,namespace:'fake'},()=>({contents:fake,loader:'js'}))}}]});
const {createLiveAudioRoom,createRetainedAudioReceiver}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const pair=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
const key=Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url');
const id=n=>Buffer.from(new Uint8Array(32).fill(n)).toString('base64url');
const map={timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000};
const bytes=n=>new Uint8Array([1,n+1]);
const settle=()=>new Promise(r=>setTimeout(r,20));
async function fixture(){
 const rooms={},requests=[];let current=true;
 for(const name of ['source','viewer'])rooms[name]=createLiveAudioRoom({selfId:name,roomId:'room',sourceKey:key,privateKey:name==='source'?pair.privateKey:undefined,iceServers:[],enableRenditions:true,current:()=>current,canForward:()=>false,send:(to,raw)=>{const m=JSON.parse(raw);if(m.type==='live-audio-history-request')requests.push(performance.now());queueMicrotask(()=>rooms[to].receive(name,raw));return true}});
 rooms.source.attach('viewer');rooms.viewer.attach('source');await settle();
 rooms.source.beginCapture(id(1));await rooms.source.publish({kind:'init',sequence:0,bytes:bytes(0),mapping:map});
 for(let n=1;n<=32;n++)await rooms.source.publish({kind:'media',sequence:n,bytes:bytes(n),mapping:map,fragment:{startTicks:(n-1)*48000,durationTicks:48000}});
 for(let n=0;n<100&&rooms.source.currentRenditionHead('aac96')?.media.at(-1)?.[0]!==32;n++)await settle();
 assert.equal(rooms.source.currentRenditionHead('aac96')?.media.at(-1)?.[0],32);
 return {rooms,requests,stop(){current=false;rooms.source.close();rooms.viewer.close()}};
}
test('real rooms and receiver pace successive cached history batches without timeout',async()=>{
 const f=await fixture();let localReads=0;
 const r=createRetainedAudioReceiver({ledger:{roomId:'room',sourceKey:key,expectedProfile:'aac96',maxBytes:4194304,maxEntries:128,maxDurationSeconds:60},startAtSourceSeconds:.25,
 history:{requester:'viewer',request:f.rooms.viewer.requestAudioHistory,fetch:async()=>{throw Error('unexpected history fetch')}},fetch:async()=>{throw Error('unexpected remote fetch')},
 loadVerifiedArchive:async(_g,_m,d)=>{localReads++;return {bytes:bytes(d.sequence),current:()=>true,confirm:async()=>true}}});
 try{r.updateHead(f.rooms.source.currentRenditionHead('aac96'));r.tick();await r.whenSettled();
  await r.suspend();r.rebind({fetch:async()=>{throw Error('unexpected remote fetch')},history:{requester:'viewer',request:f.rooms.viewer.requestAudioHistory,fetch:async()=>{throw Error('unexpected history fetch')}}});
  for(let n=0;n<6&&r.status().ledger.receivedEdge!==32;n++){r.tick();await r.whenSettled()}
  assert.equal(r.status().ledger.receivedEdge,32,JSON.stringify(r.status()));assert.equal(r.status().failures,0);assert(localReads>=33);assert(f.requests.length>=2);
  for(let i=1;i<f.requests.length;i++)assert(f.requests[i]-f.requests[i-1]>=240,`requests ${f.requests[i]-f.requests[i-1]}ms apart`);
 }finally{r.close();await r.whenSettled();f.stop()}
});


test('abort during paced wait sends nothing and a subsequent request can proceed',async()=>{
 const f=await fixture();const a=new AbortController();
 const query={profile:'aac96',recordingId:id(1),epochId:id(1),fromSequence:1};
 try{
  const cancelled=f.rooms.viewer.requestAudioHistory(query,a.signal);a.abort();await assert.rejects(cancelled,/cancelled/);
  await new Promise(r=>setTimeout(r,300));assert.equal(f.requests.length,0);
  const grant=await f.rooms.viewer.requestAudioHistory(query,new AbortController().signal);assert.equal(grant.media.length,8);assert.equal(f.requests.length,1);
 }finally{f.stop()}
});

test('invalid dispatch clock fails closed without sending and clears the existing room slot',async()=>{
 let now=100000, sent=0;
 const room=createLiveAudioRoom({selfId:'viewer',roomId:'room',sourceKey:key,iceServers:[],now:()=>now,current:()=>true,canForward:()=>false,send:(_id,raw)=>{if(JSON.parse(raw).type==='live-audio-history-request')sent++;return true}});
 try{
  room.attach('source');room.receive('source',JSON.stringify({type:'live-audio-hello',version:1}));await settle();
  const q={profile:'aac96',recordingId:id(1),epochId:id(1),fromSequence:1};
  const result=room.requestAudioHistory(q,new AbortController().signal);now=NaN;await assert.rejects(result,/unavailable/);assert.equal(sent,0);
  now=100000;const a=new AbortController(),next=room.requestAudioHistory(q,a.signal);a.abort();await assert.rejects(next,/cancelled/);
 }finally{room.close()}
});
