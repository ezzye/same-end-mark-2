import nodeTest from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const test=(name,fn)=>nodeTest(name,{timeout:3000},fn);
const stubs={
'./terminal-aac-fragment':`export class TerminalAacFragment { inspect(){return {}} }`,
'./video-mp4-timing':`export class MuxedVideoMp4Timing {hasVideo(b){return b[8]===1} inspect(){return {mapping:{},fragment:{startTicks:0,durationTicks:1},samples:[{}]}} } export function verifyVideoSamplePts(){}`,
'./encoder-preparation':`export async function prepareVideoEncoder(){return {codec:globalThis.testPreparedCodec||'avc1.64001f'}}`,
'./encoder-profile':`export function sameProgrammeConfig(expected,actual){return expected.codec===actual.codec}`,
'./capture-lifetime':`export class CaptureEndedError extends Error{};export function abortReason(){return Error('abort')};export function selectCaptureTracks(s){return s};export function createCaptureLifetime(_s,signal){return {signal,assertLive(){},dispose(){}}}`,
'mediabunny':`const box=(type,extra=0)=>{let a=new Uint8Array(extra?9:8);new DataView(a.buffer).setUint32(0,a.length);for(let i=0;i<4;i++)a[4+i]=type.charCodeAt(i);if(extra)a[8]=extra;return a};
 export class Mp4OutputFormat{constructor(o){this.o=o}};export class AppendOnlyStreamTarget{constructor(){}};
 export class MediaStreamVideoTrackSource{constructor(t,c){this.c=c;this.errorPromise=new Promise(()=>{})}};export class MediaStreamAudioTrackSource{constructor(t,c){this.c=c;this.errorPromise=new Promise(()=>{})}};
 export class Output {constructor({format}){this.f=format.o;globalThis.mockOutput=this} addVideoTrack(s){this.v=s} addAudioTrack(s){this.a=s} getMimeType(){return Promise.resolve('video/mp4')} async start(){this.v.c.onEncodedPacket({timestamp:0,duration:5,type:'key'});this.f.onFtyp(box('ftyp'));this.f.onMoov(box('moov'))} emit(type,time){this.f.onMoof(box('moof',type),0,time);this.f.onMdat(box('mdat'))} async finalize(){this.emit(2,4);if(globalThis.mockFinalizeError)throw Error('finalize failed')} async cancel(){} }`
};
const built=await build({entryPoints:['src/media-source.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'stub',setup(b){b.onResolve({filter:/^(mediabunny|\.\/(terminal-aac-fragment|video-mp4-timing|encoder-preparation|encoder-profile|capture-lifetime))$/},a=>({path:a.path,namespace:'stub'}));b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path],loader:'js'}));}}]});
const {startPublisher}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
globalThis.window = {MediaSource: class { static isTypeSupported() { return true; } }};
if(!globalThis.crypto)globalThis.crypto=(await import('node:crypto')).webcrypto;
const tick=()=>new Promise(r=>setTimeout(r,0));const video={readyState:'live',getSettings:()=>({width:320,height:180})},audio={readyState:'live'};const stream={getVideoTracks:()=>[video],getAudioTracks:()=>[audio]};
test('failed earlier timing consumer must not trigger terminal consumer',async()=>{let rejectTiming,terminal=0,errors=[];const p=await startPublisher(stream,{signal:new AbortController().signal,onObject:async()=>{},onState:()=>{},onMuxedTimingObject:()=>new Promise((_,reject)=>rejectTiming=reject),onMuxedTerminalAudioOnly:async()=>{terminal++},onMuxedTimingError:e=>errors.push(e.message)});mockOutput.emit(1,0);mockOutput.emit(1,2);await tick();assert.ok(rejectTiming);await p.stop();rejectTiming(Error('prior timing failed'));const state=await p.muxedTimingSettled();await tick();assert.equal(state.state,'failed');assert.equal(terminal,0,'no terminal callback after earlier timing failure');assert.deepEqual(errors,['prior timing failed']);});
test('abort while earlier timing is held must not call terminal consumer',async()=>{let release,terminal=0;const ac=new AbortController();const p=await startPublisher(stream,{signal:ac.signal,onObject:async()=>{},onState:()=>{},onMuxedTimingObject:()=>new Promise(resolve=>release=resolve),onMuxedTerminalAudioOnly:async()=>{terminal++},onMuxedTimingError:()=>{}});mockOutput.emit(1,0);mockOutput.emit(1,2);await tick();await p.stop();ac.abort();release();const state=await p.muxedTimingSettled();await tick();assert.equal(state.state,'cancelled');assert.equal(terminal,0,'no terminal callback after abort');});
test('held prior timing success precedes terminal and settled finish',async()=>{let release,terminal=0;const p=await startPublisher(stream,{signal:new AbortController().signal,onObject:async()=>{},onState:()=>{},onMuxedTimingObject:()=>new Promise(resolve=>release=resolve),onMuxedTerminalAudioOnly:async()=>terminal++,onMuxedTimingError:()=>{}});mockOutput.emit(1,0);mockOutput.emit(1,2);await tick();await p.stop();assert.equal(terminal,0);release();await tick();release();const s=await p.muxedTimingSettled();assert.equal(s.state,'finished');assert.equal(terminal,1);});
test('finalize failure cannot call terminal and cannot mark timing finished',async()=>{globalThis.mockFinalizeError=true;let terminal=0;try{const p=await startPublisher(stream,{signal:new AbortController().signal,onObject:async()=>{},onState:()=>{},onMuxedTimingObject:async()=>{},onMuxedTerminalAudioOnly:async()=>terminal++,onMuxedTimingError:()=>{}});mockOutput.emit(1,0);mockOutput.emit(1,2);await assert.rejects(p.stop(),/finalize failed/);assert.equal((await p.muxedTimingSettled()).state,'failed');assert.equal(terminal,0);}finally{globalThis.mockFinalizeError=false}});
test('terminal consumer failure is surfaced as timing failure',async()=>{let terminal=0;const p=await startPublisher(stream,{signal:new AbortController().signal,onObject:async()=>{},onState:()=>{},onMuxedTimingObject:async()=>{},onMuxedTerminalAudioOnly:async()=>{terminal++;throw Error('terminal failed')},onMuxedTimingError:()=>{}});mockOutput.emit(1,0);mockOutput.emit(1,2);await p.stop();const s=await p.muxedTimingSettled();assert.equal(s.state,'failed');assert.match(s.detail,/terminal failed/);assert.equal(terminal,1);});


test('publisher passes the prepared AVC codec to the live video source',async()=>{
  globalThis.testPreparedCodec='avc1.64001e';
  try {
    const p=await startPublisher(stream,{signal:new AbortController().signal,width:640,height:360,frameRate:30,videoBitrate:700000,onObject:async()=>{},onState:()=>{}});
    assert.equal(mockOutput.v.c.fullCodecString,'avc1.64001e');
    assert.doesNotThrow(()=>mockOutput.v.c.onEncoderConfig({codec:'avc1.64001e'}));
    assert.throws(()=>mockOutput.v.c.onEncoderConfig({codec:'avc1.640016'}),/differs from preparation/);
    await p.stop();
  } finally { delete globalThis.testPreparedCodec; }
});


test('optional PCM observer receives an isolated borrowed clone, cannot change primary lifetime, and stops at shutdown',async()=>{
 let seen=0,borrowed;const primary={timestamp:1.25,closed:false,clone(){return {timestamp:this.timestamp,closed:false,close(){this.closed=true}}}};
 const ac=new AbortController();const p=await startPublisher(stream,{signal:ac.signal,onObject:async()=>{},onState:()=>{},onAudioSample:sample=>{seen++;borrowed=sample;assert.notEqual(sample,primary);sample.timestamp=99;sample.close();throw Error('optional observer failed')}});
 assert.doesNotThrow(()=>mockOutput.a.c.onEncodedSample(primary));assert.equal(seen,1);assert.equal(primary.timestamp,1.25);assert.equal(primary.closed,false);assert.equal(borrowed.closed,true);
 await p.stop();mockOutput.a.c.onEncodedSample(primary);assert.equal(seen,1,'stop suppresses late samples');
});
test('PCM observation adds no transform or additional capture and is absent unless requested',async()=>{
 const p=await startPublisher(stream,{signal:new AbortController().signal,onObject:async()=>{},onState:()=>{}});
 assert.equal(mockOutput.a.c.onEncodedSample,undefined);assert.equal(mockOutput.a.c.transform,undefined);await p.stop();
});

test('pinned encoder contains changed input sizes in the original prepared output box',async()=>{
 const {VideoSampleSource}=await import('mediabunny');const publisher=await startPublisher(stream,{signal:new AbortController().signal,width:640,height:360,frameRate:25,videoBitrate:420000,onObject:async()=>{},onState:()=>{}});
 try{
  const config=mockOutput.v.c;assert.equal(config.sizeChangeBehavior,'contain');assert.deepEqual(config.transform,{width:640,height:360,fit:'contain'});
  const source=new VideoSampleSource(config);source._ensureValidAdd=()=>{};const encoder=source._encoder,outputs=[],transforms=[];
  encoder.processAndEncode=async frame=>outputs.push([frame.displayWidth,frame.displayHeight]);
  const frame=(width,height)=>({codedWidth:width,codedHeight:height,async transform(opts){transforms.push(opts);return {displayWidth:opts.width,displayHeight:opts.height,close(){}}}});
  await encoder.add(frame(1200,652),false);await encoder.add(frame(1200,642),false);await encoder.add(frame(900,900),false);
  assert.deepEqual(outputs,[[640,360],[640,360],[640,360]]);assert(transforms.every(x=>x.width===640&&x.height===360&&x.fit==='contain'));
  const deny=new VideoSampleSource({...config,sizeChangeBehavior:'deny'});deny._ensureValidAdd=()=>{};deny._encoder.processAndEncode=async()=>{};await deny._encoder.add(frame(1200,652),false);await assert.rejects(deny._encoder.add(frame(1200,642),false),/Video sample size must remain constant/);
 }finally{await publisher.stop()}
});
