import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const bundle=await build({entryPoints:['src/shared-speech-worker.ts'],bundle:true,format:'esm',platform:'browser',write:false});
const {createSharedSpeechWorker}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
class FakeWorker {
  static all=[]; onmessage=null; onerror=null; onmessageerror=null; terminated=false; messages=[];
  constructor(){FakeWorker.all.push(this)}
  postMessage(data,transfer=[]){this.messages.push(structuredClone(data,{transfer}))}
  emit(data){this.onmessage?.({data})}
  terminate(){this.terminated=true}
}
const original=globalThis.Worker;globalThis.Worker=FakeWorker;
const pcm=()=>new Float32Array(16000);
const result=id=>({type:'result',id,memoryBytes:1,segments:[{text:'local',startMs:0,endMs:1000}]});
const request=(lease,events,label)=>lease.submit(pcm(),{result:r=>events.push([label,r.segments[0]?.text]),error:e=>events.push([label,e.message])});

test('one worker alternates waiting priorities and bounds pending work',async()=>{
 const service=createSharedSpeechWorker(Uint8Array.of(1)),events=[];
 const live=service.acquire('live'),clip=service.acquire('clip'),worker=FakeWorker.all.at(-1);
 worker.emit({type:'ready',memoryBytes:1});await Promise.all([live.ready,clip.ready]);
 request(live,events,'live running');request(clip,events,'clip pending');request(clip,events,'clip overflow');
 request(live,events,'live old');request(live,events,'live newest');
 assert.deepEqual(worker.messages.map(m=>m.type),['init','chunk']);
 assert.deepEqual(events,[['clip overflow','Clip speech queue is full.'],['live old','Speech window superseded.']]);
 worker.emit(result(1));assert.equal(worker.messages.at(-1).id,2);
 worker.emit(result(2));assert.equal(worker.messages.at(-1).id,5);
 worker.emit(result(5));assert.deepEqual(events.slice(2),[['live running','local'],['clip pending','local'],['live newest','local']]);
 live.release();assert.equal(worker.terminated,false);clip.release();assert.equal(worker.terminated,true);assert.equal(service.closed,true);
});

test('abort while initializing rejects only that lease and last release terminates',async()=>{
 const service=createSharedSpeechWorker(Uint8Array.of(1)),controller=new AbortController();
 const live=service.acquire('live',{signal:controller.signal}),clip=service.acquire('clip'),worker=FakeWorker.all.at(-1);
 controller.abort();await assert.rejects(live.ready,{name:'AbortError'});assert.equal(worker.terminated,false);
 worker.emit({type:'ready',memoryBytes:1});await clip.ready;clip.release();assert.equal(worker.terminated,true);
});

test('live waits for the running clip without replacing the worker',async()=>{
 const service=createSharedSpeechWorker(Uint8Array.of(1)),events=[];
 const clip=service.acquire('clip'),worker=FakeWorker.all.at(-1);worker.emit({type:'ready',memoryBytes:1});await clip.ready;
 request(clip,events,'clip');const live=service.acquire('live');await live.ready;request(live,events,'live');
 assert.equal(FakeWorker.all.at(-1),worker);assert.equal(worker.terminated,false);assert.equal(worker.messages.length,2);
 worker.emit(result(1));assert.equal(worker.messages.at(-1).id,2);worker.emit(result(2));
 assert.deepEqual(events,[['clip','local'],['live','local']]);clip.release();live.release();
});

test('a cancelled running job keeps the worker until it actually returns',async()=>{
 const service=createSharedSpeechWorker(Uint8Array.of(1)),events=[],controller=new AbortController();
 const clip=service.acquire('clip',{signal:controller.signal}),live=service.acquire('live'),worker=FakeWorker.all.at(-1);worker.emit({type:'ready',memoryBytes:1});await clip.ready;
 request(clip,events,'clip');controller.abort();request(live,events,'live');assert.equal(worker.messages.length,2);assert.equal(worker.terminated,false);
 worker.emit(result(1));assert.equal(worker.messages.at(-1).id,2);worker.emit(result(2));
 assert.equal(events[0][0],'clip');assert.equal(events[1][0],'live');assert.equal(events[1][1],'local');live.release();assert.equal(worker.terminated,true);
});

test('rejects short and non-finite or out-of-range PCM before the worker',async()=>{
 const service=createSharedSpeechWorker(Uint8Array.of(1)),events=[];
 const clip=service.acquire('clip'),worker=FakeWorker.all.at(-1);worker.emit({type:'ready',memoryBytes:1});await clip.ready;
 for(const audio of [new Float32Array(15999),new Float32Array(16000).fill(NaN),new Float32Array(16000).fill(1.01)]){
   clip.submit(audio,{result:()=>assert.fail(),error:e=>events.push(e.message)});
 }
 assert.deepEqual(events,Array(3).fill('Invalid speech audio window.'));assert.deepEqual(worker.messages.map(m=>m.type),['init']);
 request(clip,events,'valid');assert.equal(worker.messages.at(-1).id,1);worker.emit(result(1));
 assert.deepEqual(events.at(-1),['valid','local']);clip.release();
});

test('fatal malformed result rejects jobs and informs every lease once',async()=>{
 const service=createSharedSpeechWorker(Uint8Array.of(1)),events=[];
 const live=service.acquire('live',{onFatal:e=>events.push(['fatal live',e.message])}),clip=service.acquire('clip',{onFatal:e=>events.push(['fatal clip',e.message])}),worker=FakeWorker.all.at(-1);
 worker.emit({type:'ready',memoryBytes:1});await live.ready;request(live,events,'running');request(clip,events,'pending');
 worker.emit({type:'result',id:1,memoryBytes:1,segments:[{text:'outside',startMs:0,endMs:1001}]});
 assert.equal(worker.terminated,true);assert.equal(service.closed,true);
 assert.deepEqual(events.map(e=>e[0]),['running','pending','fatal live','fatal clip']);
 assert(events.every(e=>e[1]==='Invalid local speech timing.'));
 live.release();clip.release();
});
process.on('exit',()=>{globalThis.Worker=original});

test('continuous live requests allow a waiting clip after at most one running live job',async()=>{
 const service=createSharedSpeechWorker(Uint8Array.of(1)),events=[],live=service.acquire('live'),clip=service.acquire('clip'),worker=FakeWorker.all.at(-1);worker.emit({type:'ready',memoryBytes:1});await live.ready;
 request(live,events,'live 1');request(live,events,'live old');request(live,events,'live newer');request(clip,events,'clip');
 assert.deepEqual(events,[['live old','Speech window superseded.']]);worker.emit(result(1));assert.equal(worker.messages.at(-1).id,4);request(live,events,'live newest');worker.emit(result(4));assert.equal(worker.messages.at(-1).id,5);worker.emit(result(5));
 assert.deepEqual(events,[['live old','Speech window superseded.'],['live 1','local'],['live newer','Speech window superseded.'],['clip','local'],['live newest','local']]);
 live.release();clip.release();
});

test('a cancelled hung job with another lease still reaches the fatal deadline',async()=>{
 const native=setTimeout;globalThis.setTimeout=(fn,ms,...args)=>native(fn,ms===45000?20:ms,...args);try{const service=createSharedSpeechWorker(Uint8Array.of(1)),events=[],abort=new AbortController(),clip=service.acquire('clip',{signal:abort.signal}),live=service.acquire('live',{onFatal:e=>events.push(['fatal',e.message])}),worker=FakeWorker.all.at(-1);worker.emit({type:'ready',memoryBytes:1});await clip.ready;request(clip,events,'clip');abort.abort();request(live,events,'live');await new Promise(r=>native(r,40));assert.equal(worker.terminated,true);assert.equal(service.closed,true);assert.deepEqual(events.map(e=>e[0]),['clip','live','fatal']);assert.equal(events.at(-1)[1],'Local transcription could not keep up.')}finally{globalThis.setTimeout=native}
});

test('a queued live window owns its names and the next clip inherits none',async()=>{
 const service=createSharedSpeechWorker(Uint8Array.of(1)),events=[];
 const live=service.acquire('live'),clip=service.acquire('clip'),worker=FakeWorker.all.at(-1);
 worker.emit({type:'ready',memoryBytes:1});await live.ready;
 request(clip,events,'clip');const names=['Spain','England','Ben White'];
 live.submit(pcm(),{result(){},error:assert.fail},names);
 names[2]='Other player';
 worker.emit(result(1));assert.deepEqual(worker.messages.at(-1).hints,['Spain','England','Ben White']);
 request(clip,events,'next clip');worker.emit(result(2));assert.equal(Object.hasOwn(worker.messages.at(-1),'hints'),false);
 live.release();clip.release();
});
