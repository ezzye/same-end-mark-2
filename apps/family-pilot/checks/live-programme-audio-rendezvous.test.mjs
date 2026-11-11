// Real viewer and controller; only timing parser and native media output are faked.
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const timing=`export class AudioMp4Timing {inspect(b){return {mapping:{timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000},fragment:{startTicks:(b[0]-1)*48000,durationTicks:48000}}}}`;
const native=`export function createExperimentalNativeAudio(el,mime,onState){const seq=[];let playing=false;const snapshot=()=>({state:playing?'playing':'ready',intent:playing,currentTime:el.currentTime,buffered:seq.length?[[seq[0]-1,seq.at(-1)]]:[],queuedBytes:0});return {async append(kind,n){if(kind==='media')seq.push(n);onState(snapshot())},async play(){playing=true;el.paused=false;onState(snapshot())},async whenSettled(){},pause(){playing=false;el.paused=true},end(){},async close(){},snapshot}}`;
const built=await build({entryPoints:['src/live-programme-audio.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'rendezvous-native-boundary',setup(b){b.onResolve({filter:/\.\/(audio-mp4-timing|experimental-native-audio)$/},a=>({path:a.path,namespace:'fake'}));b.onLoad({filter:/.*/,namespace:'fake'},a=>({contents:a.path.includes('timing')?timing:native,loader:'js'}))}}]});
const {createLiveProgrammeAudio}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const hash=(n,w)=>n.toString(16).padStart(w,'0'),map={timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000};
const head=(profile,count=8)=>({recordingId:'r',epochId:profile==='aac96'?'r':'low',profile,map,init:[10,hash(1,40),hash(1,64)],media:Array.from({length:count},(_,i)=>[i+1,i*48000,48000,500,hash(i+2,40),hash(i+2,64)]),state:'running',expiresAtMs:200000});
const flush=()=>new Promise(r=>setImmediate(r));
test('real candidate viewer waits more than three ticks for old playhead to enter its future buffer',async()=>{
 const realNow=Date.now;let clock=100000;Date.now=()=>clock;let c;const timers=new Set(),fetches=[];
 const elements=[{currentTime:4,paused:true,seeking:false,readyState:4},{currentTime:0,paused:true,seeking:false,readyState:4}],context={currentTime:0,state:'running',resume:async()=>{}};
 const graph=()=>({setMuted(){},setVolume(){},status(){return {phase:'idle',reserved:null,gains:[1,0],automationKnown:true,contextState:'running'}},close(){}});
 try{c=createLiveProgrammeAudio({initialProfile:'aac96',context,elements,wallNow:()=>clock,now:()=>clock-100000,setInterval:f=>(timers.add(f),f),clearInterval:f=>timers.delete(f),ports:{graph},subscribe(){},fetch:async(view,d)=>{fetches.push({profile:view.profile,sequence:d.sequence});return Uint8Array.of(d.sequence)}});c.updateRendition(head('aac96'));await flush();await c.play();assert(c.requestProfile('aac48mono'));c.updateRendition(head('aac48mono'));c.tick();await flush();assert(fetches.some(x=>x.profile==='aac48mono'&&x.sequence===6),'future source uses the prior fragment');assert.equal(elements[1].paused,true);
  for(let i=1;i<=5;i++){clock+=100;elements[0].currentTime=4+i*.1;c.tick();await flush();assert.equal(elements[1].paused,true);assert.equal(elements[0].currentTime,4+i*.1)}
  clock+=600;elements[0].currentTime=5.1;c.tick();await flush();assert.equal(elements[0].currentTime,5.1,'controller never seeks old lane');assert.equal(elements[1].paused,false,'candidate starts once the actual old source is inside its buffer');assert(Math.abs(elements[1].currentTime-5.1)<.001);assert.equal(c.status().transition,'preparing');
 }finally{c?.close();if(c)assert.equal((await c.whenSettled()).verified,true);Date.now=realNow}
});


test('real playing candidate retains alignment attempts while old source is beyond its current buffer',async()=>{
 const realNow=Date.now;let clock=100000;Date.now=()=>clock;let c;const timers=new Set();
 const elements=[{currentTime:4,paused:true,seeking:false,readyState:4},{currentTime:0,paused:true,seeking:false,readyState:4}],context={currentTime:0,state:'running',resume:async()=>{}};
 const graph=()=>({setMuted(){},setVolume(){},status(){return {phase:'idle',reserved:null,gains:[1,0],automationKnown:true,contextState:'running'}},close(){}});
 try{c=createLiveProgrammeAudio({initialProfile:'aac96',context,elements,wallNow:()=>clock,now:()=>clock-100000,setInterval:f=>(timers.add(f),f),clearInterval:f=>timers.delete(f),ports:{graph},subscribe(){},fetch:async(view,d)=>Uint8Array.of(d.sequence)});c.updateRendition(head('aac96',10));await flush();await c.play();assert(c.requestProfile('aac48mono'));c.updateRendition(head('aac48mono'));c.tick();await flush();clock+=1100;elements[0].currentTime=5.1;c.tick();await flush();assert.equal(elements[1].paused,false,'candidate must be playing before re-alignment');assert(Math.abs(elements[1].currentTime-5.1)<.001);
  c.updateRendition(head('aac96',12));await flush();elements[0].currentTime=8.2;for(let i=0;i<5;i++){clock+=100;c.tick();await flush();assert.equal(elements[0].currentTime,8.2);assert(Math.abs(elements[1].currentTime-5.1)<.001,'candidate cannot seek outside received target data')}
  c.updateRendition(head('aac48mono',12));await flush();clock+=100;c.tick();await flush();assert.equal(elements[0].currentTime,8.2,'old playhead is never sought');assert.equal(elements[1].paused,false);assert(Math.abs(elements[1].currentTime-8.2)<.001,'candidate re-aligns once verified target data covers the old position');assert.equal(c.status().transition,'preparing');
 }finally{c?.close();if(c)assert.equal((await c.whenSettled()).verified,true);Date.now=realNow}
});
