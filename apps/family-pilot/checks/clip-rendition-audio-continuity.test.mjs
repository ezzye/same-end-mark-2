import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname} from 'node:path';
import {runInNewContext} from 'node:vm';
import {build} from 'esbuild';

// Exercise the actual worker's private continuity checks with deterministic
// demuxed packets. Native conversion and signed publication need browser QA.
const bundle=await build({entryPoints:['src/clip-rendition-experiment-worker.ts'],bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'packet-seam',setup(b){
 b.onLoad({filter:/clip-rendition-experiment-worker\.ts$/},async args=>({contents:(await readFile(args.path,'utf8'))+'\nglobalThis.__continuity={copiedAudio,videoClock};',loader:'ts',resolveDir:dirname(args.path)}));
 b.onResolve({filter:/^mediabunny$/},()=>({path:'fake',namespace:'packet-seam'}));
 b.onLoad({filter:/.*/,namespace:'packet-seam'},()=>({loader:'js',contents:`export class EncodedPacketSink {constructor(track){this.track=track} async *packets(){yield* this.track.packets}}; export class Input{};export class Output{};export class BlobSource{};export class Conversion{};export class Mp4OutputFormat{};export class AppendOnlyStreamTarget{};export class EncodedAudioPacketSource{};export class EncodedVideoPacketSource{};export class AudioSampleSink{};export class VideoSampleSink{};export const MP4={};`}));
}}]});
const context={self:{onmessage:null,postMessage(){}},AbortController,DOMException,Uint8Array,ArrayBuffer,DataView,TextEncoder,TextDecoder,Blob,WritableStream,setTimeout,clearTimeout,setInterval,clearInterval,module:{exports:{}},exports:{}};
runInNewContext(bundle.outputFiles[0].text,context);
const {copiedAudio,videoClock}=context.__continuity;
const config={codec:'mp4a.40.2',sampleRate:44100,numberOfChannels:2,description:new Uint8Array([0x12,0x10])};
const track=packets=>({packets,getDecoderConfig:async()=>config});
const original=()=>[0,1,2].map((i)=>({timestamp:-.04789+i*1024/44100,duration:1024/44100,data:new Uint8Array([i+1,25])}));
const shifted=(packets,origin)=>packets.map(p=>({...p,timestamp:p.timestamp-origin,data:p.data.slice()}));

test('negative AAC pre-roll keeps every encoded packet on a common shifted clock',async()=>{
 const packets=original();await copiedAudio(track(packets),track(shifted(packets,-.04789)),-.04789);
 await assert.rejects(copiedAudio(track(packets),track(shifted(packets.slice(1),-.04789)),-.04789),/Audio packet/);
});
test('packet bytes, count, interior timing and decoder configuration stay protected',async()=>{
 const packets=original();
 for(const change of ['byte','count','timestamp','duration','config']){
  const out=shifted(packets,-.04789),copy=track(out);
  if(change==='byte')out[1].data[0]^=1;
  if(change==='count')out.pop();
  if(change==='timestamp')out[1].timestamp+=.004;
  if(change==='duration')out[1].duration+=.004;
  if(change==='config')copy.getDecoderConfig=async()=>({...config,description:new Uint8Array([0x12,0x11])});
  await assert.rejects(copiedAudio(track(packets),copy,-.04789),/Audio (packet|configuration)/,change);
 }
});
test('nonnegative audio origin stays unshifted and video clock remains bounded',async()=>{
 const packets=original().map(p=>({...p,timestamp:p.timestamp+.2}));await copiedAudio(track(packets),track(shifted(packets,0)),0);
 const video=(start,end)=>({getFirstTimestamp:async()=>start,computeDuration:async()=>end});
 await videoClock(video(.04,30),video(.08789,30.04789),-.04789);
 await assert.rejects(videoClock(video(.04,30),video(.2,30.04789),-.04789),/Video clock changed/);
});
