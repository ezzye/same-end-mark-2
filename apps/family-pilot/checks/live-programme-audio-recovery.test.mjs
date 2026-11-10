// Exercise the real receiver retry state machine through its programme controller.
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const timing=`export class AudioMp4Timing {constructor(b,first,rate){} inspect(b){return {mapping:{timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000},fragment:{startTicks:(b[0]-1)*48000,durationTicks:48000}}}}`;
const native=`export function createExperimentalNativeAudio(el,mime,onState,rolling){globalThis.__retryCreated++;let playing=false;const b=[];return {async append(kind,seq){if(kind==='media')b.push(seq);onState({state:'ready',intent:playing,currentTime:el.currentTime,buffered:[[0,b.length]],queuedBytes:0})},async play(){playing=true;globalThis.__retryPlays++},async whenSettled(){},pause(){playing=false},end(){},async close(){},snapshot(){return {state:playing?'playing':'ready',intent:playing,currentTime:el.currentTime,buffered:[[0,b.length]],queuedBytes:0}}}}`;
const built=await build({stdin:{contents:"export {createLiveProgrammeAudio} from './src/live-programme-audio'; export {PeerFetchUnavailable} from './src/peer-fetch-errors';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'fakes',setup(b){b.onResolve({filter:/\.\/(audio-mp4-timing|experimental-native-audio)$/},a=>({path:a.path,namespace:'fake'}));b.onLoad({filter:/.*/,namespace:'fake'},a=>({contents:a.path.includes('timing')?timing:native,loader:'js'}))}}]});
const {createLiveProgrammeAudio,PeerFetchUnavailable}=await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString('base64')}`);
const flush=()=>new Promise(r=>setTimeout(r,10));
const hash=(n,w)=>n.toString(16).padStart(w,'0');
const map={timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000};
const head={recordingId:'r',epochId:'r',profile:'aac96',map,init:[10,hash(1,40),hash(1,64)],media:[1,2,3,4].map(n=>[n,(n-1)*48000,48000,500,hash(n+1,40),hash(n+1,64)]),state:'running',expiresAtMs:200000};
const graph=()=>({setMuted(){},setVolume(){},status(){return {phase:'idle',reserved:null,gains:[1,0],automationKnown:true,contextState:'running'}},close(){}});
test('controller ticks retry real viewer availability failure without a new head or playback intent',async()=>{
 const realNow=Date.now;let clock=100000;Date.now=()=>clock;globalThis.__retryCreated=0;globalThis.__retryPlays=0;let c;
 try {
  const seen=[];let failed=false;
  c=createLiveProgrammeAudio({initialProfile:'aac96',context:{currentTime:0,state:'running',resume:async()=>{}},elements:[{currentTime:0},{currentTime:0}],subscribe(){},ports:{graph},fetch:async(view,d)=>{seen.push(d.sequence);if(d.sequence===2&&!failed){failed=true;throw new PeerFetchUnavailable('temporarily unavailable')}return Uint8Array.of(d.sequence)}});
  c.updateRendition(head);await flush();
  assert.deepEqual(seen,[0,1,2]);assert.equal(c.status().failureClass,'availability');assert.equal(c.status().bufferSeconds,1);assert.equal(c.status().verifiedMediaObjects,1);assert.equal(globalThis.__retryCreated,1);assert.equal(globalThis.__retryPlays,0);
  for(let i=0;i<5;i++){c.tick();await flush()}
  assert.deepEqual(seen,[0,1,2]);clock+=2999;c.tick();await flush();assert.deepEqual(seen,[0,1,2]);
  clock++;c.tick();await flush();
  assert.deepEqual(seen,[0,1,2,2,3,4]);assert.equal(c.status().failureClass,null);assert.equal(c.status().bufferSeconds,4);assert.equal(c.status().verifiedMediaObjects,4);assert.equal(c.status().verifiedPayloadBytesPerSecond,500);assert.equal(c.status().lastVerifiedAtMs,clock);assert.equal(globalThis.__retryCreated,1);assert.equal(globalThis.__retryPlays,0);assert.equal(c.status().native.intent,false);
 } finally {c?.close();if(c)assert.equal((await c.whenSettled()).verified,true);Date.now=realNow;delete globalThis.__retryCreated;delete globalThis.__retryPlays;}
});
test('real viewer depleted despite fresh progress can recover its current healthy profile',async()=>{const realNow=Date.now;let clock=100000;Date.now=()=>clock;globalThis.__retryCreated=0;globalThis.__retryPlays=0;let c;try{const elements=[{currentTime:0,paused:true,seeking:false,readyState:4},{currentTime:0,paused:true,seeking:false,readyState:4}],fetches=[];c=createLiveProgrammeAudio({initialProfile:'aac96',context:{currentTime:0,state:'running',resume:async()=>{}},elements,now:()=>clock-100000,wallNow:()=>clock,setInterval:()=>1,clearInterval(){},fetch:async(view,d)=>{fetches.push(d.sequence);return Uint8Array.of(d.sequence)},subscribe(){},ports:{graph}});c.updateRendition(head);await flush();await c.play();c.setProgrammeIntent('live');elements[0].currentTime=5;elements[0].readyState=2;clock+=10;assert.equal(c.status().stalled,false,'head and receive progress are still fresh');assert.equal(c.status().bufferSeconds,0);assert(c.requestProfile('aac96'));c.tick();await flush();assert.equal(c.status().transition,'recovering');assert(globalThis.__retryCreated>=2);c.setProgrammeIntent('paused');c.tick();assert.notEqual(c.status().transition,'recovering')}finally{c?.close();if(c)assert.equal((await c.whenSettled()).verified,true);Date.now=realNow;delete globalThis.__retryCreated;delete globalThis.__retryPlays}});
