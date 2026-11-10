// Real signed ledger and receiver; only native rendering and MP4 inspection are faked.
import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {build} from 'esbuild';
globalThis.crypto ??= webcrypto;
const timing=`export class AudioMp4Timing {inspect(b){return {mapping:(globalThis.__retainedFake.mapping??{timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000}),fragment:{startTicks:(globalThis.__retainedFake.mapping?.firstPtsTicks??0)+(b[0]-1)*(globalThis.__retainedFake.mapping?.timescale??48000),durationTicks:globalThis.__retainedFake.mapping?.timescale??48000}}}}`;
const native=`export function createExperimentalNativeAudio(el,mime,onState,rolling){const ctl=globalThis.__retainedFake;const src='fake:'+ ++ctl.created;let playing=false,closed=false;const seq=[];const jobs=new Set();const track=p=>{jobs.add(p);void p.then(()=>jobs.delete(p),()=>jobs.delete(p));return p};const snap=()=>({state:closed?'closed':playing?'playing':'ready',intent:playing,currentTime:el.currentTime,buffered:ctl.bufferOverride??(seq.length?[[seq[0]-1+(ctl.mapping?.firstPtsTicks??0)/(ctl.mapping?.timescale??48000),seq.at(-1)+(ctl.mapping?.firstPtsTicks??0)/(ctl.mapping?.timescale??48000)]]:[]),queuedBytes:0});return {append(kind,n){return track((async()=>{if(kind==='init')el.src=src;else{ctl.attempted.push(n);if(ctl.holdAppend===n)await ctl.appendGate;if(closed||el.src!==src)throw Error('closed');seq.push(n);ctl.appended.push(n);if(seq.length===1&&el.currentTime<seq[0]-1)el.currentTime=seq[0]-1}onState(snap())})())},play(){ctl.plays++;return track((async()=>{if(ctl.playGate)await ctl.playGate;if(!closed&&el.src===src){playing=true;el.paused=false;onState(snap())}})())},pause(){if(el.src===src){if(playing&&ctl.pauseAdvance)el.currentTime+=ctl.pauseAdvance;playing=false;el.paused=true;onState(snap())}},end(){},async close(){closed=true;if(ctl.closeGate)await ctl.closeGate;if(el.src===src){el.paused=true;el.src=''}},async whenSettled(){while(jobs.size)await Promise.allSettled([...jobs]);return {verified:!ctl.closeFails}},snapshot:snap,ownsElement:()=>!closed&&el.src===src}}`;
const bundle=await build({stdin:{contents:`export {createRetainedProgrammeAudioBridge} from './src/retained-programme-audio-bridge';export {signAudioRenditionHead} from './src/live-audio-rendition-contract';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'renderer-boundaries',setup(b){b.onResolve({filter:/\.\/(audio-mp4-timing|experimental-native-audio)$/},a=>({path:a.path,namespace:'fake'}));b.onLoad({filter:/.*/,namespace:'fake'},a=>({contents:a.path.includes('timing')?timing:native,loader:'js'}))}}]});
const {createRetainedProgrammeAudioBridge,signAudioRenditionHead}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const pair=await crypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']);
const key=Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url');
const map={timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000};
const bytes=n=>new Uint8Array(100).fill(n%256),hash=n=>n.toString(16).padStart(40,'0');
const digest=async b=>Buffer.from(await crypto.subtle.digest('SHA-256',b)).toString('hex');
async function head(first,last,sequence,{profile='aac48mono',epoch='E'.repeat(43),state='running',mapping=map}={}){const media=[];for(let n=first;n<=last;n++)media.push([n,mapping.firstPtsTicks+(n-1)*mapping.timescale,mapping.timescale,100,hash(n+1),await digest(bytes(n))]);return signAudioRenditionHead({type:'live-audio-rendition-head',version:2,roomId:'room',sourceKey:key,recordingId:'R'.repeat(43),epochId:epoch,profile,sequence,issuedAtMs:100000,expiresAtMs:115000,state,map:mapping,init:[100,hash(1),await digest(bytes(0))],media},pair.privateKey)}
function setup(extra={}){
 let mono=0,grant=true,current=true,heartbeat,cleared=0,fetches=0;const element={currentTime:0,paused:true,seeking:false,muted:true,volume:1,playbackRate:1,src:''};globalThis.__retainedFake={created:0,appended:[],attempted:[],plays:0};
 const bridge=createRetainedProgrammeAudioBridge({roomId:'room',sourceKey:key,profile:'aac48mono',element,fetch:async d=>{fetches++;return bytes(d.sequence)},current:()=>current,canConsume:()=>grant,maxBytes:4*1024*1024,maxEntries:256,maxDurationSeconds:180,sourceEnvelope:{maxBytesPerSecond:100,burstBytes:0,minFragmentSeconds:1},now:()=>100000,monotonicNow:()=>mono,setHeartbeat:(fn,ms)=>{assert.equal(ms,200);heartbeat=fn;return 1},clearHeartbeat:()=>cleared++,...extra});
 return {bridge,element,tick:()=>heartbeat(),setMono:n=>mono=n,grant:v=>grant=v,stale:()=>current=false,get fetches(){return fetches},get cleared(){return cleared},async drain(){await bridge.whenSettled();bridge.tick();await bridge.whenSettled();},async close(){await bridge.close();await bridge.whenSettled();delete globalThis.__retainedFake}};
}

// Native and MP4 parsing are modeled; signed source, ledger and playback are real.
const mkmap=(rate,pts,common=pts)=>({timescale:rate,movieTimescale:57600,editMediaTimeTicks:0,firstPtsTicks:pts,firstCommonTicks:common,commonTimescale:rate});
async function position(f,mapping,{readbackOffset=0,bufferOverride}={}){
 let time=0;Object.defineProperty(f.element,'currentTime',{get:()=>time,set:value=>{time=Math.round(value*1e6)/1e6+readbackOffset}});
 globalThis.__retainedFake.mapping=mapping;if(bufferOverride!==undefined)globalThis.__retainedFake.bufferOverride=bufferOverride;f.grant(false);
 f.bridge.updateHead(await head(1,6,1,{mapping}));f.bridge.tick();await f.drain();f.bridge.tick();await f.drain();
 assert.equal(f.bridge.status().begun,true);return f.bridge.status().receiver.ledger.cursor;
}
for(const [label,mapping,offset] of [
 ['44.1 kHz rounds up',mkmap(44100,4291),undefined],
 ['44.1 kHz rounds down',mkmap(44100,4292),undefined],
 ['48 kHz rounds down',mkmap(48000,4),undefined],
 ['48 kHz rounds up',mkmap(48000,1),undefined],
 ['negative common time',mkmap(44100,4291,-4410),undefined],
 ['explicit saved cursor',mkmap(44100,4291),4291/44100+.123456789],
])test(`authenticated ${label} keeps exact cursor through pre-grant pause`,async()=>{
 const f=setup(offset===undefined?{}:{startAtSourceSeconds:offset});
 try{
  const cursor=await position(f,mapping);assert.equal(cursor,offset??mapping.firstCommonTicks/mapping.commonTimescale);
  assert.equal(globalThis.__retainedFake.plays,0);
  f.element.muted=false;f.bridge.setMuted(true);
  assert.equal(f.bridge.pauseCommitted(),true);assert.equal(f.bridge.status().failed,null);
  assert.equal(f.bridge.status().receiver.ledger.cursor,cursor);
  assert.equal(f.bridge.status().playback.sourceCurrentTime,cursor);
  await assert.rejects(f.bridge.play(),/grant/);assert.equal(globalThis.__retainedFake.plays,0);
 }finally{await f.close()}
});
test('ungranted native movement cannot be mistaken for initial seek readback',async()=>{
 const f=setup(),mapping=mkmap(44100,4291);try{
  const cursor=await position(f,mapping);f.element.currentTime+=.001;f.element.muted=false;
  assert.throws(()=>f.bridge.setMuted(true),/pause could not be committed/);
  assert(f.bridge.status().failed);assert.equal(f.bridge.status().receiver.ledger.cursor,cursor);assert.equal(globalThis.__retainedFake.plays,0);
 }finally{await f.close()}
});
test('audible normal-clock progress advances ledger and is not snapped back',async()=>{
 const f=setup(),mapping=mkmap(44100,4291);try{
  const cursor=await position(f,mapping);f.grant(true);f.bridge.setMuted(false);await f.bridge.play();
  f.setMono(500);f.element.currentTime+=.5;f.bridge.tick();await f.drain();
  assert(f.bridge.status().receiver.ledger.cursor>cursor+.49);
  f.bridge.pause();assert.equal(f.bridge.pauseCommitted(),true);assert(f.bridge.status().receiver.ledger.cursor>cursor+.49);
 }finally{await f.close()}
});

test('out-of-bound native seek readback cannot commit or advance unheard cursor',async()=>{
 const f=setup(),mapping=mkmap(44100,4291);try{
  const cursor=await position(f,mapping,{readbackOffset:2/mapping.timescale});f.element.muted=false;
  assert.throws(()=>f.bridge.setMuted(true),/pause could not be committed/);
  assert.equal(f.bridge.status().receiver.ledger.cursor,cursor);assert.equal(globalThis.__retainedFake.plays,0);assert(f.bridge.status().failed);
 }finally{await f.close()}
});
for(const [label,bufferOverride] of [['no buffer',[]],['target beyond buffer',[[0,.01]]]])test(`${label} cannot position authenticated seek`,async()=>{
 const f=setup(),mapping=mkmap(44100,4291);try{
  const cursor=await position(f,mapping,{bufferOverride});const state=f.bridge.status();
  assert.equal(state.playback.positioned,false);assert.equal(f.bridge.pauseCommitted(),false);
  assert.equal(state.receiver.ledger.cursor,cursor);await assert.rejects(f.bridge.play());assert.equal(globalThis.__retainedFake.plays,0);
 }finally{await f.close()}
});
test('one signed tick of subsequent ungranted movement cannot use seek alias',async()=>{
 const f=setup(),mapping=mkmap(44100,4291);try{
  const cursor=await position(f,mapping);f.element.currentTime+=1/mapping.timescale;f.element.muted=false;
  assert.throws(()=>f.bridge.setMuted(true),/pause could not be committed/);
  assert.equal(f.bridge.status().receiver.ledger.cursor,cursor);assert.equal(globalThis.__retainedFake.plays,0);
 }finally{await f.close()}
});
test('replaced native element ownership cannot reuse the seek alias',async()=>{
 const f=setup(),mapping=mkmap(44100,4291);try{
  const cursor=await position(f,mapping);f.element.src='replacement';f.bridge.pause();
  assert.equal(f.bridge.pauseCommitted(),false);await assert.rejects(f.bridge.play());
  assert.equal(f.bridge.status().receiver.ledger.cursor,cursor);assert.equal(globalThis.__retainedFake.plays,0);
 }finally{await f.close()}
});
