import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

// Real viewer, with deterministic parser and native buffer boundaries. The
// first two-second fragment can play before the lookup anchor is appended.
const timing=`export class AudioMp4Timing {inspect(b){return {mapping:{timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000},fragment:{startTicks:(b[0]-1)*96000,durationTicks:96000}}}}`;
const native=`export function createExperimentalNativeAudio(el,mime,onState){const seq=[];let playing=false;const snapshot=()=>({state:playing?'playing':'ready',intent:playing,currentTime:el.currentTime,buffered:seq.length?[[0,seq.length*2]]:[],queuedBytes:0});return {async append(kind,n){if(kind==='media')seq.push(n);onState(snapshot())},async play(){playing=true;onState(snapshot())},pause(){playing=false},end(){},async close(){},async whenSettled(){},snapshot}}`;
const built=await build({entryPoints:['src/live-audio-viewer.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'native-boundaries',setup(b){b.onResolve({filter:/\.\/(audio-mp4-timing|experimental-native-audio)$/},a=>({path:a.path,namespace:'fake'}));b.onLoad({filter:/.*/,namespace:'fake'},a=>({contents:a.path.includes('timing')?timing:native,loader:'js'}))}}]});
const {createLiveAudioViewer}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const map={timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000};
const descriptor=n=>({kind:n?'media':'init',track:'audio',sequence:n,startTicks:n?(n-1)*96000:0,durationTicks:n?96000:0});
const head={type:'live-audio-head',version:1,recordingId:'r',epochId:'low',profile:'aac48mono',sequence:1,issuedAtMs:100000,expiresAtMs:200000,state:'running',map,init:descriptor(0),media:[descriptor(1),descriptor(2),descriptor(3)]};
const flush=()=>new Promise(resolve=>setImmediate(resolve));
async function setup(){let release;const gate=new Promise(resolve=>release=resolve);const el={currentTime:0};const viewer=createLiveAudioViewer({element:el,now:()=>100000,startSourceSeconds:()=>2.5,fetch:async d=>{if(d.sequence===2)await gate;return Uint8Array.of(d.sequence)}});viewer.updateView(head);await flush();await flush();return {el,viewer,release,async close(){viewer.close();release();await viewer.whenSettled()}}}

test('explicit buffered seek supersedes the pending start anchor before later fragments arrive',async()=>{const f=await setup();try{assert.equal(f.viewer.status().requestedSourcePending,true);assert.equal(f.viewer.status().verifiedMediaObjects,1);assert.equal(f.viewer.seekSource(.25),true);await f.viewer.play();assert.equal(f.viewer.status().requestedSourcePending,false);f.el.currentTime=.5;f.release();await flush();await flush();assert.equal(f.el.currentTime,.5,'subsequent verified append must not jump back to the obsolete anchor');assert.equal(f.viewer.status().requestedSourcePending,false)}finally{await f.close()}});

test('rejected or throwing explicit seeks preserve the pending start',async()=>{const f=await setup();try{assert.equal(f.viewer.seekSource(NaN),false);assert.equal(f.viewer.seekSource(10),false);assert.equal(f.viewer.status().requestedSourcePending,true);Object.defineProperty(f.el,'currentTime',{configurable:true,get(){return 0},set(){throw Error('seek rejected')}});assert.throws(()=>f.viewer.seekSource(.25),/seek rejected/);assert.equal(f.viewer.status().requestedSourcePending,true);Object.defineProperty(f.el,'currentTime',{configurable:true,writable:true,value:0});f.release();await flush();await flush();assert.equal(f.el.currentTime,2.5);assert.equal(f.viewer.status().requestedSourcePending,false)}finally{await f.close()}});

test('explicit seekLatest supersedes the pending start only after a successful position',async()=>{const f=await setup();try{assert.equal(f.viewer.status().requestedSourcePending,true);assert.equal(f.viewer.seekLatest(),true);assert.equal(f.viewer.status().requestedSourcePending,false);f.el.currentTime=.5;f.release();await flush();await flush();assert.equal(f.el.currentTime,.5)}finally{await f.close()}});

test('reentrant replacement during explicit position cannot clear the new session request',async()=>{
 let releaseOld,releaseNew,initCalls=0,anchor=2.5,value=0,replaced=false,viewer;
 const oldGate=new Promise(r=>releaseOld=r),newGate=new Promise(r=>releaseNew=r);
 const el={get currentTime(){return value},set currentTime(v){value=v;if(!replaced){replaced=true;anchor=3;viewer.updateView({...head,recordingId:'new',epochId:'new-low'})}}};
 viewer=createLiveAudioViewer({element:el,now:()=>100000,startSourceSeconds:()=>anchor,fetch:async d=>{if(d.sequence===0&&++initCalls===2)await newGate;if(d.sequence===2&&!replaced)await oldGate;return Uint8Array.of(d.sequence)}});
 try{viewer.updateView(head);await flush();await flush();assert.equal(viewer.status().verifiedMediaObjects,1);assert.equal(viewer.seekSource(.25),false,'the replaced session must not report a completed seek');releaseOld();await flush();await flush();assert.equal(initCalls,2);assert.equal(viewer.status().requestedSourcePending,true,'new session lookup remains pending while its init is held');releaseNew();await flush();await flush();assert.equal(el.currentTime,3);assert.equal(viewer.status().requestedSourcePending,false)}finally{viewer.close();releaseOld();releaseNew();await viewer.whenSettled()}
});
