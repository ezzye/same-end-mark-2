import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';

const fake=`
export class BlobSource { constructor(blob){this.blob=blob} }
export const MP4={};
export class Input {
 constructor(){globalThis.fixture.inputs++}
 async getVideoTracks(){return globalThis.fixture.videos}
 async getAudioTracks(){return globalThis.fixture.audios}
 async getTracks(){return [...globalThis.fixture.videos,...globalThis.fixture.audios]}
 dispose(){globalThis.fixture.disposals++}
}
function sink(kind){return class {samples(){let i=0;return {[Symbol.asyncIterator](){return this},async next(){const f=globalThis.fixture;if(f.wait&&kind==='video')await f.wait;if(f.error===kind)throw Error('corrupt');const values=kind==='video'?f.frames:f.samples;if(i>=values.length)return {done:true};const sample=values[i++];return {done:false,value:{...sample,close(){f.closed++}}}},async return(){globalThis.fixture.returned++;return {done:true}}}}}}
export const VideoSampleSink=sink('video');export const AudioSampleSink=sink('audio');
`;
const bundle=await build({entryPoints:['src/clip-decode-qualification.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'fake-media',setup(b){b.onResolve({filter:/^mediabunny$/},()=>({path:'media',namespace:'fake'}));b.onLoad({filter:/.*/,namespace:'fake'},()=>({contents:fake,loader:'js'}))}}]});
const {qualifyClipDecode}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const track=codec=>({getCodec:async()=>codec,getFirstTimestamp:async()=>0,canDecode:async()=>true});
const frame=timestamp=>({timestamp,duration:0.04,codedWidth:640,codedHeight:360,displayWidth:640,displayHeight:360});
const objects=audio=>[{bytes:Uint8Array.of(1),mime:`video/mp4; codecs="avc1.42001f${audio?', mp4a.40.2':''}"`},{bytes:Uint8Array.of(2)}];
function fixture(audio=true){globalThis.fixture={videos:[track('avc')],audios:audio?[track('aac')]:[],frames:[frame(0),frame(.04)],samples:[{timestamp:0,numberOfFrames:1024,numberOfChannels:2,sampleRate:48000}],inputs:0,disposals:0,closed:0,returned:0};return globalThis.fixture}
const run=audio=>qualifyClipDecode(objects(audio),new AbortController().signal);
test('requires advancing frames and real decoded audio while allowing silent video',async()=>{
 let f=fixture();await run(true);assert.equal(f.closed,3);assert.equal(f.returned,2);
 f=fixture(false);await run(false);assert.equal(f.closed,2);
 f=fixture(false);await assert.rejects(run(true),/declared media/);
 f=fixture();f.samples=[];await assert.rejects(run(true),/no decoded samples/);assert.equal(f.closed,2);
 f=fixture(false);f.frames=[frame(0),frame(0)];await assert.rejects(run(false),/Invalid decoded/);assert.equal(f.closed,2);
 f=fixture();f.error='audio';await assert.rejects(run(true),/corrupt/);assert.equal(f.closed,2);
 f=fixture();f.audios[0].canDecode=async()=>false;await assert.rejects(run(true),/cannot be decoded/);
 f=fixture();f.samples[0].numberOfFrames=0;await assert.rejects(run(true),/Invalid decoded clip audio/);assert.equal(f.closed,3);
 f=fixture(false);f.frames=[frame(0)];await assert.rejects(run(false),/advancing/);assert.equal(f.closed,1);
});
test('abort disposes input and retains the bounded decoder slot until work settles',async()=>{
 const f=fixture(false);let release;f.wait=new Promise(resolve=>{release=resolve});const abort=new AbortController();const pending=qualifyClipDecode(objects(false),abort.signal);await new Promise(resolve=>setTimeout(resolve,0));abort.abort();await assert.rejects(pending,{name:'AbortError'});assert(f.disposals>0);await assert.rejects(run(false),/still settling/);release();await new Promise(resolve=>setTimeout(resolve,0));f.wait=undefined;await run(false);
});
test('both capture publishers and smaller copy check their bytes before publication',async()=>{
 const app=await readFile('src/app.ts','utf8'),worker=await readFile('src/clip-rendition-experiment-worker.ts','utf8');
 const host=app.slice(app.indexOf('async function publishClip('),app.indexOf('// Test mode only:'));
 const extra=app.slice(app.indexOf('async function publishAdditionalPost('),app.indexOf('async function publishAdditionalAudio('));
 for(const [body,publish] of [[host,'await clips.publish('],[extra,'await hub.publish(']]){const check=body.indexOf('await qualifyClipDecode(objects,signal)'),commit=body.indexOf(publish);assert(check>=0&&commit>check)}
 assert(worker.includes('await qualifyClipDecode(verified.objects,abort.signal)'));
});
