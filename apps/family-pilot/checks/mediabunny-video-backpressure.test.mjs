// The real pinned source, encoder wrapper and transform promise path; native surfaces are fake.
import test from 'node:test';
import {build} from 'esbuild';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {setMaxListeners} from 'node:events';
import {pathToFileURL} from 'node:url';
import {resolve,dirname} from 'node:path';
const modulePath=resolve('node_modules/mediabunny/dist/modules/src/media-source.js');
const source=await readFile(modulePath,'utf8'),patch=await readFile('scripts/patch-mediabunny.mjs','utf8');
const edits=new Function(patch.slice(patch.indexOf('function edits('),patch.indexOf('const targets ='))+';return edits;')();
const videoEditCount=edits('    ',false,3000,true).length-edits('    ',false).length;
let previous=source;
for(const [before,after] of edits('    ',false,3000,true).slice(0,videoEditCount).reverse()){
 assert.equal(previous.split(after).length,2,'installed video patch must match');previous=previous.replace(after,before);
}
// The released comparison state had the 256-buffer sound queue; only the video edits differ from it here.
assert.equal(previous.split('maxBufferSize: 3000').length,2);const released=previous.replace('maxBufferSize: 3000','maxBufferSize: 256');
assert.equal(createHash('sha256').update(released).digest('hex'),'71a3dc03152d9dfffefdf283c3e327a74901bd17642b3ebff97c11a47a5b37cb');
const load=async code=>{
 code=code.replace(/(from\s+['"])(\.{1,2}\/[^'"]+)(['"])/g,(_,a,p,b)=>a+pathToFileURL(resolve(dirname(modulePath),p)).href+b);
 return (await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))).MediaStreamVideoTrackSource;
};
const Current=await load(source),Previous=await load(previous);
const {VideoSample,registerVideoSampleTransformer}=await import(pathToFileURL(resolve('node_modules/mediabunny/dist/modules/src/sample.js')));
let transformer;
registerVideoSampleTransformer((sample,description)=>transformer(sample,description));
const saved=new Map();
function install(name,value){if(!saved.has(name))saved.set(name,Object.getOwnPropertyDescriptor(globalThis,name));Object.defineProperty(globalThis,name,{value,writable:true,configurable:true})}
function restore(){for(const [name,d]of saved){if(d)Object.defineProperty(globalThis,name,d);else delete globalThis[name]}saved.clear()}
const settle=async()=>{for(let i=0;i<35;i++)await Promise.resolve()};
function setup(Class=Current,{defer=false,frameRate=25,process}={}){
 let clock=0,tick,input,live=0,peak=0,transforms=0,closed=false;
 const frames=[],gates=[],accepted=[];
 class Frame{
  constructor(data={},init={}){this.timestamp=init.timestamp??data.timestamp??0;this.duration=init.duration??data.duration??40000;this.codedWidth=init.codedWidth??data.codedWidth??640;this.codedHeight=init.codedHeight??data.codedHeight??360;this.displayWidth=this.codedWidth;this.displayHeight=this.codedHeight;this.visibleRect={x:0,y:0,width:this.codedWidth,height:this.codedHeight};this.format='I420';this.colorSpace={primaries:'bt709',transfer:'bt709',matrix:'bt709',fullRange:false};this.picture=init.picture??data.picture??'old';this.closeCalls=0;frames.push(this);live++;peak=Math.max(peak,live)}
  clone(){return new Frame(this)}
  close(){this.closeCalls++;assert.equal(this.closeCalls,1,'each native frame handle closes once');live--}
 }
 class Track{kind='video';getSettings(){return{frameRate:25,width:1280,height:720}}}
 class Encoder extends EventTarget{
  encodeQueueSize=0;state='configured';
  constructor(){super();setMaxListeners(0,this)}
  encode(frame){assert.equal(closed,false,'no late native encode');accepted.push({timestamp:frame.timestamp,duration:frame.duration,picture:frame.picture});this.encodeQueueSize++}
  drain(){this.encodeQueueSize=0;this.dispatchEvent(new Event('dequeue'))}
  async flush(){this.drain()}
  close(){closed=true;this.state='closed';this.drain()}
 }
 install('VideoFrame',Frame);install('MediaStreamTrack',Track);install('performance',{now:()=>clock});install('setInterval',fn=>{tick=fn;return 1});install('clearInterval',()=>{});
 install('MediaStreamTrackProcessor',class{constructor(){this.readable=new ReadableStream({start(c){input=c}})}});
 transformer=(sample,d)=>{
  transforms++;
  const make=()=>new VideoSample(new Frame({}, {codedWidth:d.width,codedHeight:d.height,timestamp:sample.timestamp*1e6,duration:sample.duration*1e6,picture:sample._data.picture}));
  return defer?new Promise((resolve,reject)=>gates.push({resolve:()=>resolve(make()),reject})):make();
 };
 const encoder=new Encoder(),instance=new Class(new Track(),{codec:'avc',bitrate:420000,keyFrameInterval:2,sizeChangeBehavior:'contain',transform:{width:640,height:360,fit:'contain',...(process?{process}:{})}},{frameRate,timestampBase:'synced-zero'});
 instance._connectedTrack={output:{state:'started',_firstMediaStreamTimestamp:null}};instance._encoder.encoderInitialized=true;instance._encoder.encoder=encoder;
 const error=instance.errorPromise;error.catch(()=>{});
 return{instance,error,encoder,gates,accepted,frames,get live(){return live},get peak(){return peak},get transforms(){return transforms},
  advance(ms){clock=ms;tick()},feed(timestamp=clock*1000,picture='old'){input.enqueue(new Frame({}, {codedWidth:1280,codedHeight:720,timestamp,picture}))},
  release(){for(const g of gates.splice(0))g.resolve()},async close(){await instance._flushOrWaitForOngoingClose(true);await settle()},
 };
}

test('fixed 25fps delayed tick bounds transform owners before native queue changes; previous code bursts',async()=>{
 try{for(const [Class,max]of[[Previous,49],[Current,1]]){
  const f=setup(Class);await f.instance._start();f.feed(0);await settle();f.encoder.drain();await settle();
  f.advance(2000);assert.equal(f.transforms-1,max);assert.equal(f.encoder.encodeQueueSize,0);
  await settle();assert.equal(f.encoder.encodeQueueSize,max);assert(f.peak<=(Class===Current?3:100));
  f.encoder.drain();await settle();await f.close();assert.equal(f.live,0);
 }}finally{restore()}
});

test('bounded catch-up keeps every 40ms source slot and elapsed duration without >250ms gaps',async()=>{
 try{
  const f=setup();await f.instance._start();f.feed(0);await settle();f.encoder.drain();await settle();
  f.advance(2000);f.feed(2000000,'new');await settle();f.encoder.drain();await settle();
  for(let i=0;i<70&&f.accepted.length<50;i++){f.advance(2000);await settle();assert(f.encoder.encodeQueueSize<=1);f.encoder.drain();await settle()}
  assert.equal(f.accepted.length,50);assert.equal(f.accepted.at(-1).timestamp+f.accepted.at(-1).duration,2000000);
  assert(f.accepted.every(frame=>frame.picture==='old'),'new picture must not be backdated into catch-up');
  for(let i=0;i<f.accepted.length;i++){assert.equal(f.accepted[i].timestamp,i*40000);assert.equal(f.accepted[i].duration,40000)}
  f.feed(2000000,'new');await settle();f.advance(2080);await settle();f.encoder.drain();await settle();
  assert(f.accepted.at(-1).timestamp>=2000000);assert.equal(f.accepted.at(-1).picture,'new');assert(f.peak<=4);await f.close();assert.equal(f.live,0);
 }finally{restore()}
});

test('deferred transforms remain bounded across ticks; Stop closes late results without new allocation or encode',async()=>{
 try{
  const f=setup(Current,{defer:true});await f.instance._start();f.feed(0);await settle();
  for(let i=1;i<=4;i++)f.advance(i*1000);
  assert.equal(f.gates.length,1);assert.equal(f.transforms,1);const before=f.frames.length;
  await f.close();for(let i=0;i<20;i++)f.advance(60000+i*1000);assert.equal(f.frames.length,before);
  f.release();await settle();assert.equal(f.accepted.length,0);assert.equal(f.live,0);
 }finally{restore()}
});

test('transform rejection aborts source, stops further catch-up and closes every remaining result',async()=>{
 try{
  const f=setup(Current,{defer:true});await f.instance._start();f.feed(0);await settle();f.advance(2000);
  const fault=Error('controlled transform failure');f.gates.shift().reject(fault);await assert.rejects(f.error,e=>e===fault);await settle();
  const before=f.frames.length;f.advance(50000);assert.equal(f.frames.length,before);await f.close();f.release();await settle();assert.equal(f.live,0);
 }finally{restore()}
});

test('native variable-rate path also closes overload inputs while transforms are pending',async()=>{
 try{
  const f=setup(Current,{defer:true,frameRate:null});await f.instance._start();for(let i=0;i<25;i++){f.feed(i*40000);await settle()}
  assert.equal(f.gates.length,1);assert.equal(f.transforms,1);assert.equal(f.live,1);await f.close();f.release();await settle();assert.equal(f.live,0);
 }finally{restore()}
});


test('20-second event-loop gap fails honestly before allocation; held transform overload has a bounded lag',async()=>{
 try{for(const defer of [false,true]){
  const f=setup(Current,{defer});await f.instance._start();f.feed(0);await settle();f.encoder.drain();await settle();
  const before=f.frames.length;f.advance(20000);await assert.rejects(f.error,/more than 5 seconds behind/);await settle();
  assert.equal(f.frames.length,before);f.advance(40000);assert.equal(f.frames.length,before);
  await f.close();f.release();await settle();assert.equal(f.live,0);
 }}finally{restore()}
});

test('deferred transform ordering admits one owner at a time and resumes source slots in order',async()=>{
 try{
  const f=setup(Current,{defer:true});await f.instance._start();f.feed(0);await settle();f.advance(2000);assert.equal(f.gates.length,1);
  for(let i=0;i<5;i++){f.release();await settle();f.encoder.drain();await settle();f.advance(2000);await settle();assert.equal(f.gates.length,1)}
  assert.deepEqual(f.accepted.map(x=>x.timestamp),[0,40000,80000,120000,160000]);
  await f.close();f.release();await settle();assert.equal(f.live,0);
 }finally{restore()}
});

test('five-second lag boundary preserves slots; a sustained held add then fails beyond that boundary',async()=>{
 try{
  const f=setup(Current,{defer:true});await f.instance._start();f.feed(0);await settle();
  f.advance(5000);assert.equal(f.gates.length,1);const before=f.frames.length;
  f.advance(5001);await assert.rejects(f.error,/more than 5 seconds behind/);assert.equal(f.frames.length,before);
  await f.close();f.release();await settle();assert.equal(f.live,0);
 }finally{restore()}
});

test('native encoder rejection stops catch-up and closes its owned transformed frame',async()=>{
 try{
  const f=setup();const fault=Error('controlled encoder failure');f.encoder.encode=()=>{throw fault};
  await f.instance._start();f.feed(0);await assert.rejects(f.error,e=>e===fault);await settle();
  const before=f.frames.length;f.advance(2000);assert.equal(f.frames.length,before);await f.close();assert.equal(f.live,0);
 }finally{restore()}
});

test('native timing retains irregular input timestamps without fabricating missing frames',async()=>{
 try{
  const f=setup(Current,{frameRate:null});await f.instance._start();
  for(const [time,picture] of [[1000000,'a'],[1080000,'b'],[7000000,'c']]){f.feed(time,picture);await settle();f.encoder.drain();await settle()}
  assert.deepEqual(f.accepted.map(x=>x.picture),['a','b','c']);
  assert.deepEqual(f.accepted.map(x=>x.timestamp),[0,80000,6000000]);
  await f.close();assert.equal(f.live,0);
 }finally{restore()}
});

test('real pinned wrapper applies native cadence before encoding 60fps frames',async()=>{
 const {createNativeFrameCadence}=await import('data:text/javascript;base64,'+Buffer.from((await build({entryPoints:['src/native-frame-cadence.ts'],bundle:true,platform:'node',format:'esm',write:false})).outputFiles[0].contents).toString('base64'));
 try{const f=setup(Current,{frameRate:null,process:createNativeFrameCadence(25)});await f.instance._start();for(let i=0;i<60;i++){f.feed(Math.round(i*1e6/60));await settle();f.encoder.drain();await settle()}assert(f.accepted.length<=25);assert(f.accepted.length>15);for(let i=1;i<f.accepted.length;i++)assert(f.accepted[i].timestamp-f.accepted[i-1].timestamp>=40000);await f.close();assert.equal(f.live,0)}finally{restore()}
});
