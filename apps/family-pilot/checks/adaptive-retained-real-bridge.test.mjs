// Real signed contracts, ledger, receiver, bridge and coordinator. Native/MP4 are modeled.
import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {build} from 'esbuild';
globalThis.crypto ??= webcrypto;
const timing=`export class AudioMp4Timing {inspect(b){return {mapping:{timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000},fragment:{startTicks:(b[0]-1)*48000,durationTicks:48000}}}}`;
const native=`export function createExperimentalNativeAudio(el,mime,onState){let closed=false,playing=false;const seq=[];const source='fake:'+ ++globalThis.__adaptiveNative.created;const snap=()=>({state:closed?'closed':el.failNative?'error':el.ended?'ended':playing?'playing':'ready',currentTime:el.currentTime,buffered:seq.length?[[seq[0]-1,seq.at(-1)]]:[]});return {async append(kind,n){if(kind==='init'){el.src=source;el.ended=false}else seq.push(n);onState(snap())},async play(){playing=true;el.paused=false;onState(snap())},pause(){playing=false;el.paused=true;onState(snap())},end(){globalThis.__adaptiveNative.ends++},async close(){closed=true;el.paused=true;el.src=''},async whenSettled(){return {verified:true}},snapshot:snap,ownsElement:()=>!closed&&el.src===source}}`;
const bundle=await build({stdin:{contents:"export {createAdaptiveRetainedAudio} from './src/adaptive-retained-audio';export {createRetainedProgrammeAudioBridge} from './src/retained-programme-audio-bridge';export {signAudioRenditionHead} from './src/live-audio-rendition-contract';export {signHistoryGrant} from './src/live-audio-history-contract';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'native-model',setup(b){b.onResolve({filter:/\.\/(audio-mp4-timing|experimental-native-audio)$/},a=>({path:a.path,namespace:'fake'}));b.onLoad({filter:/.*/,namespace:'fake'},a=>({contents:a.path.includes('timing')?timing:native,loader:'js'}))}}]});
const {createAdaptiveRetainedAudio,createRetainedProgrammeAudioBridge,signAudioRenditionHead,signHistoryGrant}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const pair=await crypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']);
const sourceKey=Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url');
const map={timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000};
const bytes=n=>new Uint8Array(100).fill(n%256),id=n=>n.toString(16).padStart(40,'0');
const digest=async b=>Buffer.from(await crypto.subtle.digest('SHA-256',b)).toString('hex');
async function descriptors(first,last){const a=[];for(let n=first;n<=last;n++)a.push([n,(n-1)*48000,48000,100,id(n+1),await digest(bytes(n))]);return a}
async function signed(profile,epoch,last){return signAudioRenditionHead({type:'live-audio-rendition-head',version:2,roomId:'room',sourceKey,recordingId:'R'.repeat(43),epochId:epoch.repeat(43),profile,sequence:1,issuedAtMs:100000,expiresAtMs:115000,state:'running',map,init:[100,id(1),await digest(bytes(0))],media:await descriptors(1,last)},pair.privateKey)}
const element=()=>({currentTime:0,paused:true,ended:false,seeking:false,muted:true,volume:1,playbackRate:1,src:''});
test('real retained receivers keep the old cursor through a signed 96 to 48 handoff',async()=>{
 globalThis.__adaptiveNative={created:0,ends:0};let mono=0,grant=true;const primary=element(),alternate=element(),bridges=[];
 const c=createAdaptiveRetainedAudio({roomId:'room',sourceKey,initialProfile:'aac96',primaryElement:primary,alternateElement:()=>alternate,
  makeBridge:o=>{const b=createRetainedProgrammeAudioBridge({...o,setHeartbeat:()=>1,clearHeartbeat:()=>{}});bridges.push(b);return b},ownerCurrent:()=>true,canConsumeProgramme:()=>grant,
  now:()=>100000,monotonicNow:()=>mono,sourceEnvelope:{maxBytesPerSecond:100,burstBytes:0,minFragmentSeconds:1},onReservationExhausted(){},
  transport:{current:()=>true,requester:'viewer',fetch:async(_profile,d)=>bytes(d.sequence),fetchHistory:async(_g,d)=>bytes(d.sequence),
   request:async query=>signHistoryGrant({type:'live-audio-history-grant',version:1,roomId:'room',sourceKey,requester:'viewer',nonce:'N'.repeat(43),query,issuedAtMs:100000,expiresAtMs:115000,map,init:[100,id(1),await digest(bytes(0))],media:await descriptors(5,12)},pair.privateKey)}});
 async function settle(){for(let i=0;i<12;i++){c.tick();await c.whenSettled();await new Promise(r=>setImmediate(r))}}
 try{
  c.updateHead('aac96',await signed('aac96','A',6));c.updateHead('aac48mono',await signed('aac48mono','B',12));await settle();
  assert.equal(c.status().receiver.ledger.cursor,0);c.setMuted(false);await c.play();
  assert(c.requestProfile('aac48mono'));await settle();assert.equal(c.qualityStatus().stage,'draining',JSON.stringify(bridges.map(b=>b.status())));
  assert.equal(c.status().receiver.ledger.cursor,0);assert.equal(c.status().receiver.ledger.receivedEdge,6);assert.equal(c.programmeReceivedEdge(),12);assert.equal(alternate.muted,true);assert.equal(primary.muted,false);
  mono=6000;primary.currentTime=6;primary.ended=true;primary.paused=true;await settle();
  assert.equal(c.qualityStatus().profile,'aac48mono');assert.equal(primary.muted,true);assert.equal(alternate.muted,false);
  assert.equal(c.status().receiver.ledger.cursor,6);assert.equal(alternate.currentTime,6);
 }finally{grant=false;await c.close();delete globalThis.__adaptiveNative}
});

function realFixture(){
 globalThis.__adaptiveNative={created:0,ends:0};let mono=0;const primary=element(),alternate=element(),bridges=[];
 const c=createAdaptiveRetainedAudio({roomId:'room',sourceKey,initialProfile:'aac96',primaryElement:primary,alternateElement:()=>alternate,
  makeBridge:o=>{const b=createRetainedProgrammeAudioBridge({...o,setHeartbeat:()=>1,clearHeartbeat:()=>{}});bridges.push(b);return b},ownerCurrent:()=>true,canConsumeProgramme:()=>true,
  now:()=>100000,monotonicNow:()=>mono,sourceEnvelope:{maxBytesPerSecond:100,burstBytes:0,minFragmentSeconds:1},onReservationExhausted(){},
  transport:{current:()=>true,requester:'viewer',fetch:async(_profile,d)=>bytes(d.sequence),fetchHistory:async(_g,d)=>bytes(d.sequence),
   request:async query=>signHistoryGrant({type:'live-audio-history-grant',version:1,roomId:'room',sourceKey,requester:'viewer',nonce:'N'.repeat(43),query,issuedAtMs:100000,expiresAtMs:115000,map,init:[100,id(1),await digest(bytes(0))],media:await descriptors(query.sourceTimeSeconds<5?1:5,query.sourceTimeSeconds<5?8:12)},pair.privateKey)}});
 return {c,primary,alternate,bridges,setMono:value=>{mono=value},async settle(){for(let i=0;i<12;i++){c.tick();await c.whenSettled();await new Promise(r=>setImmediate(r))}},async close(){await c.close();delete globalThis.__adaptiveNative}};
}
for(const action of ['pause','mute'])test(`real bridge ${action} commits clock progress before grant revocation`,async()=>{
 const f=realFixture();try{f.c.updateHead('aac96',await signed('aac96','A',6));await f.settle();f.c.setMuted(false);await f.c.play();
  f.setMono(500);f.primary.currentTime=.5;if(action==='pause')f.c.pause();else f.c.setMuted(true);
  assert.equal(f.c.status().receiver.ledger.cursor,.5);assert.equal(f.c.status().failed,null);assert.equal(f.primary.paused,true);
 }finally{await f.close()}
});
test('real failed old bridge recovers target at saved C and preserves old bytes',async()=>{
 const f=realFixture();try{f.c.updateHead('aac96',await signed('aac96','A',6));f.c.updateHead('aac48mono',await signed('aac48mono','B',12));await f.settle();
  f.c.setMuted(false);await f.c.play();f.setMono(500);f.primary.currentTime=.5;f.c.tick();await f.c.whenSettled();assert.equal(f.c.status().receiver.ledger.cursor,.5);
  f.primary.failNative=true;await f.settle();assert(f.c.status().failed);
  assert(f.c.requestProfile('aac48mono'));await f.settle();assert.equal(f.c.qualityStatus().profile,'aac48mono',JSON.stringify({quality:f.c.qualityStatus(),bridges:f.bridges.map(b=>b.status())}));
  assert.equal(f.c.status().receiver.ledger.cursor,.5);assert.equal(f.c.qualityStatus().parked,'aac96');assert.equal(f.c.qualityStatus().parkedEdge,6);
  assert.equal(f.alternate.currentTime,.5);assert.equal(f.primary.muted,true);assert.equal(f.alternate.muted,false);
  f.setMono(6100);f.alternate.currentTime=6.1;await f.settle();assert.equal(f.c.qualityStatus().parked,null);
 }finally{await f.close()}
});
