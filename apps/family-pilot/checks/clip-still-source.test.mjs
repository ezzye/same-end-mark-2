import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const fake=`export const MP4={};export class BlobSource{} export class Input{constructor(){globalThis.__still.inputs++}getPrimaryVideoTrack(){return globalThis.__still.track()}dispose(){globalThis.__still.disposed++}}export class VideoSampleSink{getSample(t){globalThis.__still.at=t;return globalThis.__still.sample()}}`;
const bundle=await build({entryPoints:['src/clip-still-source.ts'],bundle:true,format:'esm',write:false,plugins:[{name:'fake',setup(b){b.onResolve({filter:/^mediabunny$/},()=>({path:'fake',namespace:'fake'}));b.onLoad({filter:/.*/,namespace:'fake'},()=>({contents:fake,loader:'js'}))}}]});
const {extractClipStill,clipStillTargetMs}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const card={durationMs:12000,objectCount:2,totalBytes:3},parts=[Uint8Array.of(1),Uint8Array.of(2,3)];
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
function fixture(){
 const h={inputs:0,disposed:0,closed:0,encodes:0};globalThis.__still=h;globalThis.VideoDecoder=class{};
 h.track=async()=>({getCodedWidth:async()=>640,getCodedHeight:async()=>360,getDisplayWidth:async()=>640,getDisplayHeight:async()=>360,canDecode:async()=>true});
 h.frame=()=>({codedWidth:640,codedHeight:360,displayWidth:640,displayHeight:360,timestamp:4.9,draw(){},close(){h.closed++}});h.sample=async()=>h.frame();
 globalThis.OffscreenCanvas=class{getContext(){return {}}async convertToBlob(){h.encodes++;return new Blob([new Uint8Array(49153)])}};
 return h;
}
test('focus targets a valid cue midpoint and rejects malformed or out-of-bounds intervals',()=>{
 assert.equal(clipStillTargetMs(60000,{startMs:24000,endMs:36000}),30000);
 assert.equal(clipStillTargetMs(10000,{startMs:9999,endMs:10000}),9999.5);
 for(const focus of [null,{}, {startMs:-1,endMs:10},{startMs:2,endMs:2},{startMs:5,endMs:4},{startMs:0,endMs:10001},{startMs:1.5,endMs:4},{startMs:NaN,endMs:4}])assert.throws(()=>clipStillTargetMs(10000,focus),/Invalid clip focus/);
 assert.equal(clipStillTargetMs(10000),5000);
 assert.equal(clipStillTargetMs(4000),2000);assert.equal(clipStillTargetMs(1),.5);
 for(const duration of [0,180001,NaN,1.5])assert.throws(()=>clipStillTargetMs(duration));
});
test('rejects incomplete and oversized inputs before decoding',async()=>{const h=fixture();await assert.rejects(extractClipStill(card,[parts[0]],new AbortController().signal));await assert.rejects(extractClipStill({...card,totalBytes:4},parts,new AbortController().signal));assert.equal(h.inputs,0)});
test('limits encoding to three attempts and closes the frame',async()=>{const h=fixture();await assert.rejects(extractClipStill(card,parts,new AbortController().signal),/size limit/);assert.equal(h.at,5);assert.equal(h.encodes,3);assert.equal(h.closed,1);assert.equal(h.disposed,1)});
test('rejects oversized track metadata before decoding',async()=>{const h=fixture();const old=h.track;h.track=async()=>({...await old(),getCodedWidth:async()=>1281});await assert.rejects(extractClipStill(card,parts,new AbortController().signal),/too large/);assert.equal(h.closed,0)});
test('abort disposes promptly and closes a late frame',async()=>{const h=fixture(),d=deferred(),c=new AbortController();h.sample=()=>d.promise;const pending=extractClipStill(card,parts,c.signal);await new Promise(r=>setImmediate(r));c.abort();await assert.rejects(pending,{name:'AbortError'});d.resolve(h.frame());await new Promise(r=>setImmediate(r));assert.equal(h.closed,1);assert(h.disposed>=1);assert.equal(h.encodes,0)});
test('unsupported decoder fails without constructing input',async()=>{const h=fixture();delete globalThis.VideoDecoder;await assert.rejects(extractClipStill(card,parts,new AbortController().signal),/decoder unavailable/);assert.equal(h.inputs,0)});
test('returns the actual sample timestamp and encoded dimensions',async()=>{
 const h=fixture();
 const seg=(m,d)=>[255,m,(d.length+2)>>8,(d.length+2)&255,...d], table=[0,1,...Array(15).fill(0),0];
 const bytes=Uint8Array.from([255,216,...seg(0xdb,[0,...Array(64).fill(1)]),...seg(0xc4,[...table,16,...table.slice(1)]),...seg(0xc0,[8,1,104,2,128,1,1,17,0]),...seg(0xda,[1,1,0,0,63,0]),1,255,217]);
 globalThis.OffscreenCanvas=class{constructor(w,h){assert.equal(w,640);assert.equal(h,360)}getContext(){return {}}async convertToBlob(options){assert.deepEqual(options,{type:'image/jpeg',quality:.65});return new Blob([bytes])}};
 const result=await extractClipStill(card,parts,new AbortController().signal,{startMs:8000,endMs:10000});assert.equal(h.at,9);assert.deepEqual([result.width,result.height,result.atMs],[640,360,4900]);assert.deepEqual(result.bytes,bytes);assert.equal(h.closed,1);assert.equal(h.disposed,1);
});
test('rejects a sample at or rounded to the clip end and releases resources',async()=>{
 for(const timestamp of [11.9996,12]){const h=fixture(),frame=h.frame;h.frame=()=>({...frame(),timestamp});await assert.rejects(extractClipStill(card,parts,new AbortController().signal),/Invalid clip frame time/);assert.equal(h.encodes,0);assert.equal(h.closed,1);assert(h.disposed>=1)}
});
test('abort during encoding closes the frame after late completion',async()=>{
 const h=fixture(),d=deferred(),c=new AbortController();globalThis.OffscreenCanvas=class{getContext(){return {}}convertToBlob(){return d.promise}};
 const pending=extractClipStill(card,parts,c.signal);await new Promise(r=>setImmediate(r));c.abort();await assert.rejects(pending,{name:'AbortError'});assert.equal(h.closed,1);d.resolve(new Blob([1]));await new Promise(r=>setImmediate(r));assert.equal(h.closed,1);assert(h.disposed>=1);
});
test('deadline interrupts a stalled decode and closes a late frame',async()=>{
 const h=fixture(),d=deferred(),realSet=globalThis.setTimeout,realClear=globalThis.clearTimeout;let fire;h.sample=()=>d.promise;
 globalThis.setTimeout=(fn,ms)=>{assert.equal(ms,10000);fire=fn;return 42};globalThis.clearTimeout=()=>{};
 try {const pending=extractClipStill(card,parts,new AbortController().signal);await new Promise(r=>setImmediate(r));fire();await assert.rejects(pending,/timed out/);d.resolve(h.frame());await new Promise(r=>setImmediate(r));assert.equal(h.closed,1);assert(h.disposed>=1)} finally {globalThis.setTimeout=realSet;globalThis.clearTimeout=realClear}
});
test('a cancelled but unsettled extraction holds the one-operation slot',async()=>{
 const h=fixture(),d=deferred(),c=new AbortController();h.sample=()=>d.promise;
 const first=extractClipStill(card,parts,c.signal);await new Promise(r=>setImmediate(r));c.abort();await assert.rejects(first,{name:'AbortError'});
 await assert.rejects(extractClipStill(card,parts,new AbortController().signal),/already settling/);assert.equal(h.inputs,1);
 d.resolve(h.frame());await new Promise(r=>setImmediate(r));assert.equal(h.closed,1);
 h.sample=async()=>h.frame();await assert.rejects(extractClipStill(card,parts,new AbortController().signal),/size limit/);assert.equal(h.inputs,2);
});
