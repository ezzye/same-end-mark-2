import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const fake=`export const MP4={};export class BlobSource{constructor(blob){globalThis.__audioTest.blob=blob}}export class Input{constructor(){globalThis.__audioTest.inputs++}getPrimaryAudioTrack(){return globalThis.__audioTest.track()}dispose(){globalThis.__audioTest.disposed++}}export class AudioSampleSink{constructor(track){}samples(start,end){return globalThis.__audioTest.samples(start,end)}}`;
const bundle=await build({entryPoints:['src/clip-audio.ts'],bundle:true,platform:'browser',format:'esm',write:false,plugins:[{name:'fake-bunny',setup(b){b.onResolve({filter:/^mediabunny$/},()=>({path:'mediabunny',namespace:'stub'}));b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:fake,loader:'js'}))}}]});
const {decodeClipAudio,clipAudioRanges}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const card=(durationMs=25000)=>({durationMs,objectCount:2,totalBytes:3});
const parts=()=>[Uint8Array.of(1),Uint8Array.of(2,3)];
const deferred=()=>{let resolve;const promise=new Promise(a=>resolve=a);return {promise,resolve}};
function fixture(){
 const h={inputs:0,disposed:0,closed:0,ranges:[],track:async()=>({canDecode:async()=>true})};
 h.sample=(start,end,changes={})=>({timestamp:start,sampleRate:16000,numberOfChannels:1,numberOfFrames:Math.round((end-start)*16000),copyTo(dst){dst.fill(.25)},close(){h.closed++},...changes});
 h.samples=async function*(start,end){h.ranges.push([start,end]);const total=Math.round((end-start)*16000);for(let i=0;i<total;i+=1024){const length=Math.min(1024,total-i);yield h.sample(start+i/16000,start+(i+length)/16000)}};
 globalThis.__audioTest=h;return h;
}

test('fixed first and last non-overlapping ranges and bounded PCM come from decoded samples',async()=>{
 const h=fixture(),windows=await decodeClipAudio(card(),parts(),new AbortController().signal);
 assert.deepEqual(clipAudioRanges(25000),[{startMs:0,endMs:10000},{startMs:15000,endMs:25000}]);
 assert.deepEqual(clipAudioRanges(12000),[{startMs:0,endMs:10000},{startMs:10000,endMs:12000}]);
 assert.deepEqual(h.ranges,[[0,10],[15,25]]);assert.deepEqual(windows.map(w=>[w.startMs,w.endMs,w.pcm.length]),[[0,10000,160000],[15000,25000,160000]]);
 assert(windows.every(w=>w.pcm.every(x=>x===.25||x===0)&&w.pcm.filter(x=>x===.25).length>w.pcm.length*.999));assert.equal(h.blob.size,3);assert.equal(h.closed,314);assert.equal(h.disposed,1);
});

test('focus samples central events and clip edges within two ten-second windows',async()=>{
 const h=fixture(),focus={startMs:44500,endMs:45500};
 const windows=await decodeClipAudio(card(90000),parts(),new AbortController().signal,focus);
 assert.deepEqual(h.ranges,[[35,45],[45,55]]);
 assert.deepEqual(windows.map(({startMs,endMs})=>({startMs,endMs})),clipAudioRanges(90000,focus));
 assert.deepEqual(clipAudioRanges(90000,{startMs:0,endMs:1000}),[{startMs:0,endMs:10000},{startMs:10000,endMs:20000}]);
 assert.deepEqual(clipAudioRanges(90000,{startMs:89000,endMs:90000}),[{startMs:70000,endMs:80000},{startMs:80000,endMs:90000}]);
 assert.deepEqual(clipAudioRanges(90000,{startMs:20000,endMs:60000}),[{startMs:20000,endMs:30000},{startMs:50000,endMs:60000}]);
 assert.deepEqual(clipAudioRanges(8000,{startMs:3000,endMs:4000}),[{startMs:0,endMs:8000}]);
});

test('invalid focus falls back to the default samples',()=>{
 const fallback=clipAudioRanges(90000);
 for(const focus of [{startMs:NaN,endMs:10},{startMs:0,endMs:Infinity},{startMs:-1,endMs:10},{startMs:10,endMs:10},{startMs:11,endMs:10},{startMs:0,endMs:90001},{startMs:1.5,endMs:10},{}])
  assert.deepEqual(clipAudioRanges(90000,focus),fallback);
});

test('subsecond and silent decoded ranges are skipped, not offered for inference',async()=>{
 const h=fixture();assert.deepEqual(await decodeClipAudio(card(999),parts(),new AbortController().signal),[]);assert.equal(h.closed,16);
 h.samples=async function*(start,end){for(let i=0;i<16000;i+=1024)yield h.sample(start+i/16000,start+Math.min(i+1024,16000)/16000,{copyTo(dst){dst.fill(0)}})};
 assert.deepEqual(await decodeClipAudio(card(1000),parts(),new AbortController().signal),[]);assert.equal(h.disposed,2);
});

test('rejects missing bytes and excessive sizes before constructing a decoder',async()=>{
 const h=fixture(),signal=new AbortController().signal;
 await assert.rejects(decodeClipAudio(card(),[Uint8Array.of(1)],signal),/Incomplete/);
 await assert.rejects(decodeClipAudio({...card(),totalBytes:4},parts(),signal),/Incomplete/);
 await assert.rejects(decodeClipAudio({...card(),objectCount:1,totalBytes:33*1024*1024},[new Uint8Array(33*1024*1024)],signal),/Incomplete/);
 assert.equal(h.inputs,0);assert.equal(h.disposed,0);
});

test('no audio or unsupported decoder disposes input without producing a sample',async()=>{
 for(const track of [null,{canDecode:async()=>false}]){
  const h=fixture();h.track=async()=>track;
  await assert.rejects(decodeClipAudio(card(),parts(),new AbortController().signal),/no locally decodable audio/);assert.equal(h.disposed,1);assert.equal(h.closed,0);
 }
});

test('malformed metadata, invalid samples and missing coverage close frames and dispose',async()=>{
 for(const changes of [{sampleRate:7999},{numberOfChannels:3},{timestamp:NaN},{numberOfFrames:192001},{copyTo(dst){dst.fill(NaN)}}]){
  const h=fixture();h.samples=async function*(start,end){yield h.sample(start,start+1024/16000,changes)};
  await assert.rejects(decodeClipAudio(card(1000),parts(),new AbortController().signal));assert.equal(h.closed,1);assert.equal(h.disposed,1);
 }
 const h=fixture();h.samples=async function*(start,end){yield h.sample(start,start+.5)};
 await assert.rejects(decodeClipAudio(card(1000),parts(),new AbortController().signal),/unsupported gap/);assert.equal(h.closed,1);assert.equal(h.disposed,1);
});

test('aborting a pending track lookup disposes promptly and prevents audio output',async()=>{
 const h=fixture(),d=deferred(),controller=new AbortController();h.track=()=>d.promise;
 const decoding=decodeClipAudio(card(),parts(),controller.signal);controller.abort();await assert.rejects(decoding,{name:'AbortError'});
 assert(h.disposed>=1);d.resolve(null);await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(h.ranges,[]);
});

test('already aborted and invalid duration fail closed',async()=>{
 const h=fixture(),controller=new AbortController();controller.abort();await assert.rejects(decodeClipAudio(card(),parts(),controller.signal),{name:'AbortError'});assert.equal(h.inputs,0);
 assert.throws(()=>clipAudioRanges(0));assert.throws(()=>clipAudioRanges(180001));assert.throws(()=>clipAudioRanges(NaN));
});

test('rejects oversized, repeated and overlapping AAC frames before accepting their work',async()=>{
 for(const mode of ['oversized','repeated','overlap']){
  const h=fixture();h.samples=async function*(start){
   if(mode==='oversized'){yield h.sample(start,start+8193/16000);return}
   yield h.sample(start,start+1024/16000);
   yield h.sample(mode==='repeated'?start:start+1020/16000,start+2044/16000);
  };
  await assert.rejects(decodeClipAudio(card(1000),parts(),new AbortController().signal),mode==='oversized'?/decode limits/:/overlap/);
  assert.equal(h.closed,mode==='oversized'?1:2);assert.equal(h.disposed,1);
 }
});

test('source duration budget rejects excessive decoded work even with bounded frames',async()=>{
 const h=fixture();h.samples=async function*(start){
  yield h.sample(start-.12,start-.12+8192/8000,{sampleRate:8000,numberOfFrames:8192});
  yield h.sample(start-.12+8192/8000,start+1.254,{sampleRate:8000,numberOfFrames:2800});
 };
 await assert.rejects(decodeClipAudio(card(1000),parts(),new AbortController().signal),/sample work limit/);
 assert.equal(h.closed,2);assert.equal(h.disposed,1);
});

test('long decode yields so an abort can stop remaining work',async()=>{
 const h=fixture(),controller=new AbortController();let emitted=0;
 h.samples=async function*(start,end){const total=Math.round((end-start)*16000);for(let i=0;i<total;i+=1024){emitted++;yield h.sample(start+i/16000,start+(i+Math.min(1024,total-i))/16000)}};
 const decoding=decodeClipAudio(card(10000),parts(),controller.signal);setTimeout(()=>controller.abort(),0);
 await assert.rejects(decoding,{name:'AbortError'});await new Promise(resolve=>setTimeout(resolve,5));
 assert(emitted>=32&&emitted<157,`decoded ${emitted} frames`);assert.equal(h.closed,emitted);assert(h.disposed>=1);
});

test('AAC overshoot is clamped while implausible samples are rejected',async()=>{
 for(const [value,expected] of [[1.5,1],[-1.5,-1]]){
  const h=fixture();h.samples=async function*(start,end){for(let i=0;i<16000;i+=1024)yield h.sample(start+i/16000,start+Math.min(i+1024,16000)/16000,{copyTo(dst){dst.fill(value)}})};
  const windows=await decodeClipAudio(card(1000),parts(),new AbortController().signal);assert(windows[0].pcm.every(x=>x===expected));
 }
 const h=fixture();h.samples=async function*(start){yield h.sample(start,start+1024/16000,{copyTo(dst){dst.fill(2.1)}})};
 await assert.rejects(decodeClipAudio(card(1000),parts(),new AbortController().signal),/Invalid clip audio sample/);assert.equal(h.closed,1);
});

test('resampling budget bounds many individually permitted two-sample overlaps',async()=>{
 const h=fixture();let yielded=0;
 h.samples=async function*(start,end){for(let frame=0;frame<163840;frame+=98){yielded++;yield h.sample(start+frame/16384,start+(frame+100)/16384,{sampleRate:16384,numberOfFrames:100})}};
 await assert.rejects(decodeClipAudio(card(10000),parts(),new AbortController().signal),/resampling work limit/);
 assert(yielded<1672);assert.equal(h.closed,yielded);assert.equal(h.disposed,1);
});
