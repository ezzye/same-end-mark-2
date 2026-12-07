import nodeTest from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const test=(name,fn)=>nodeTest(name,{timeout:3000},fn);
const stubs={
'./terminal-aac-fragment':`export class TerminalAacFragment { inspect(){return {}} }`,
'./video-mp4-timing':`export class MuxedVideoMp4Timing {hasVideo(b){return b[8]===1} inspect(){return {mapping:{},fragment:{startTicks:0,durationTicks:1},samples:[{}]}} } export function verifyVideoSamplePts(){}`,
'./encoder-preparation':`export async function prepareVideoEncoder(){return {}}`,
'./encoder-profile':`export function sameProgrammeConfig(){return true}`,
'./capture-lifetime':`export class CaptureEndedError extends Error{};export function abortReason(){return Error('abort')};export function selectCaptureTracks(s){return s};export function createCaptureLifetime(_s,signal){return {signal,assertLive(){},dispose(){}}}`,
'mediabunny':`const box=(type,extra=0)=>{let a=new Uint8Array(extra?9:8);new DataView(a.buffer).setUint32(0,a.length);for(let i=0;i<4;i++)a[4+i]=type.charCodeAt(i);if(extra)a[8]=extra;return a};
 export class Mp4OutputFormat{constructor(o){this.o=o}};export class AppendOnlyStreamTarget{constructor(){}};
 export class MediaStreamVideoTrackSource{constructor(t,c){this.c=c;this.errorPromise=new Promise(()=>{})}};export class MediaStreamAudioTrackSource{constructor(t,c){this.c=c;this.errorPromise=new Promise(()=>{})}};
 export class Output {constructor({format}){this.f=format.o;globalThis.mockOutput=this} addVideoTrack(s){this.v=s} addAudioTrack(s){this.a=s} getMimeType(){return Promise.resolve('video/mp4')} async start(){this.v.c.onEncodedPacket({timestamp:0,duration:5,type:'key'});this.f.onFtyp(box('ftyp'));this.f.onMoov(box('moov'))} emit(type,time){this.f.onMoof(box('moof',type),0,time);this.f.onMdat(box('mdat'))} async finalize(){this.emit(2,4);if(globalThis.mockFinalizeError)throw Error('finalize failed')} async cancel(){} }`
};
const built=await build({entryPoints:['src/media-source.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'stub',setup(b){b.onResolve({filter:/^(mediabunny|\.\/(terminal-aac-fragment|video-mp4-timing|encoder-preparation|encoder-profile))$/},a=>({path:a.path,namespace:'stub'}));b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path],loader:'js'}));}}]});
const {startPublisher}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
globalThis.window = {MediaSource: class { static isTypeSupported() { return true; } }};
if(!globalThis.crypto)globalThis.crypto=(await import('node:crypto')).webcrypto;
const tick=()=>new Promise(r=>setTimeout(r,0));class Track extends EventTarget{constructor(kind){super();this.kind=kind;this.readyState='live'}getSettings(){return {width:320,height:180}}};globalThis.MediaStream=class {constructor(tracks){this.tracks=tracks}getVideoTracks(){return this.tracks.filter(x=>x.kind==='video')}getAudioTracks(){return this.tracks.filter(x=>x.kind==='audio')}getTracks(){return this.tracks}};const stream=new MediaStream([new Track('video'),new Track('audio')]);

test('parent abort after stop suppresses deferred terminal work',async()=>{let release,terminal=0,count=0;const ac=new AbortController();const p=await startPublisher(stream,{signal:ac.signal,onObject:async()=>{},onState:()=>{},onMuxedTimingObject:()=>{count++;return count===1?new Promise(resolve=>release=resolve):Promise.resolve()},onMuxedTerminalAudioOnly:async()=>{terminal++},onMuxedTimingError:()=>{}});mockOutput.emit(1,0);mockOutput.emit(1,2);await tick();await p.stop();ac.abort();release();const state=await p.muxedTimingSettled();await tick();assert.equal(state.state,'cancelled','parent cancellation should prevent finished');assert.equal(terminal,0,'no late terminal callback');});
