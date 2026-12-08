import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const stubs={
 './encoder-preparation':`export async function prepareVideoEncoder(){return {codec:'avc1.640016'}}`,
 './encoder-profile':`export function sameProgrammeConfig(){return true}`,
 './capture-lifetime':`export class CaptureEndedError extends Error{};export function abortReason(){return Error('abort')};export function selectCaptureTracks(s){return s};export function createCaptureLifetime(_s,signal){return {signal,assertLive(){},dispose(){}}}`,
 mediabunny:`const box=t=>{const a=new Uint8Array(8);new DataView(a.buffer).setUint32(0,8);for(let i=0;i<4;i++)a[4+i]=t.charCodeAt(i);return a};
 export class Mp4OutputFormat{constructor(o){this.o=o}};export class AppendOnlyStreamTarget{};
 export class MediaStreamVideoTrackSource{constructor(){let reject;this.errorPromise=new Promise((_,r)=>reject=r);this.fail=reject;this._encoder={encoderConfig:{codec:'avc1.640016',bitrate:400000},encoder:{state:'configured',configure(c){if(globalThis.throwConfig)throw Error('refused');globalThis.configs.push(c.bitrate)}}};globalThis.source=this}};
 export class MediaStreamAudioTrackSource{constructor(){this.errorPromise=new Promise(()=>{})}};
 export class Output{constructor({format}){this.f=format.o}addVideoTrack(){}addAudioTrack(){}getMimeType(){return Promise.resolve('video/mp4')}async start(){this.f.onFtyp(box('ftyp'));this.f.onMoov(box('moov'))}async finalize(){}async cancel(){globalThis.cancelled=true}}`
};
const built=await build({entryPoints:['src/media-source.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'stub',setup(b){b.onResolve({filter:/^(mediabunny|\.\/(encoder-preparation|encoder-profile|capture-lifetime))$/},a=>({path:a.path,namespace:'stub'}));b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path],loader:'js'}))}}]});
const {startPublisher}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));globalThis.MediaSource=class {static isTypeSupported(){return true}};globalThis.window={MediaSource:globalThis.MediaSource};globalThis.crypto??=(await import('node:crypto')).webcrypto;
const track={readyState:'live',getSettings:()=>({width:640,height:360})},stream={getVideoTracks:()=>[track],getAudioTracks:()=>[]};
const wait=()=>new Promise(r=>setTimeout(r,0));
const make=async()=>{globalThis.configs=[];globalThis.cancelled=false;const states=[];const p=await startPublisher(stream,{signal:new AbortController().signal,videoBitrate:400000,onObject:async()=>{},onState:(...s)=>states.push(s)});return {p,states}};
test('supported configuration is checked before use; sync and async errors are surfaced',async()=>{
 globalThis.VideoEncoder={isConfigSupported:async config=>({supported:true,config})};const {p,states}=await make();
 assert.equal(p.setVideoBitrate(220000),false);assert.equal(p.setVideoBitrate(220000),false);assert.deepEqual(configs,[]);await wait();
 globalThis.throwConfig=true;assert.equal(p.setVideoBitrate(220000),false);delete globalThis.throwConfig;assert.equal(source._encoder.encoderConfig.bitrate,400000);assert.equal(p.setVideoBitrate(220000),true);assert.deepEqual(configs,[220000]);
 source.fail(Error('asynchronous encoder failure'));await wait();assert.equal(p.setVideoBitrate(150000),false);assert(states.some(s=>s[0]==='error'&&s[1].includes('asynchronous encoder failure')));await assert.rejects(p.stop(),/asynchronous encoder failure/);assert.equal(globalThis.cancelled,true);
});
test('unsupported and altered configs never reach the live encoder',async()=>{
 let probes=0;globalThis.VideoEncoder={isConfigSupported:async config=>{probes++;return config.bitrate===220000?{supported:false,config}:{supported:true,config:{...config,codec:'different'}}}};const {p}=await make();
 assert.equal(p.setVideoBitrate(220000),false);assert.equal(p.setVideoBitrate(220000),false);await wait();assert.equal(p.setVideoBitrate(220000),false);assert.equal(probes,1);
 assert.equal(p.setVideoBitrate(150000),false);await wait();assert.equal(p.setVideoBitrate(150000),false);assert.deepEqual(configs,[]);await p.stop();
});
test('superseded or stopped probes never configure an encoder',async()=>{
 const pending=[];globalThis.VideoEncoder={isConfigSupported:config=>new Promise(resolve=>pending.push(()=>resolve({supported:true,config})))};const {p}=await make();
 assert.equal(p.setVideoBitrate(220000),false);await wait();assert.equal(p.setVideoBitrate(150000),false);await wait();pending[0]();await wait();assert.deepEqual(configs,[]);pending[1]();await wait();assert.equal(p.setVideoBitrate(150000),true);assert.deepEqual(configs,[150000]);
 assert.equal(p.setVideoBitrate(300000),false);await wait();await p.stop();pending[2]();await wait();assert.equal(p.setVideoBitrate(300000),false);assert.deepEqual(configs,[150000]);
});
test('missing private encoder handle leaves the live target untouched',async()=>{
 let probes=0;globalThis.VideoEncoder={isConfigSupported:async config=>{probes++;return {supported:true,config}}};const {p}=await make();source._encoder=undefined;assert.equal(p.setVideoBitrate(220000),false);await wait();assert.equal(probes,0);assert.deepEqual(configs,[]);await p.stop();
});
