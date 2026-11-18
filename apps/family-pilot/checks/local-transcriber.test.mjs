import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';

// Small pinned bytes test policy/lifetime behavior. Real recognition has a
// separate browser gate using the actual model and shared generated speech.
const bytes=Uint8Array.of(1,2,3,4,5,6,7,8),hash=createHash('sha256').update(bytes).digest('hex');
let version=0;
async function fixture(config={}){
 const restore=[],workers=[],contexts=[],nodes=[],clones=[],requests=[],states=[];
 const replace=(key,value)=>{const previous=Object.getOwnPropertyDescriptor(globalThis,key);restore.push(()=>previous?Object.defineProperty(globalThis,key,previous):delete globalThis[key]);Object.defineProperty(globalThis,key,{configurable:true,writable:true,value})};
 const nativeTimeout=setTimeout,nativeInterval=setInterval;
 replace('setTimeout',(fn,ms,...args)=>nativeTimeout(fn,ms>=2000?50:ms,...args));
 replace('setInterval',(fn,ms,...args)=>nativeInterval(fn,ms===500?10:ms,...args));
 class Track extends EventTarget{kind='audio';readyState='live';clone(){const t=new Track();clones.push(t);return t}stop(){this.readyState='ended'}}
 class Stream{constructor(tracks){this.tracks=tracks}getTracks(){return this.tracks}}
 class Context{sampleRate=16000;state='suspended';destination={};constructor(){contexts.push(this);this.audioWorklet={addModule:()=>config.hangWorklet?new Promise(()=>{}):Promise.resolve()}}createMediaStreamSource(){return {connect(){},disconnect(){}}}resume(){if(config.hangResume)return new Promise(()=>{});this.state='running';return Promise.resolve()}close(){this.state='closed';return Promise.resolve()}}
 class Worklet{constructor(){nodes.push(this);this.port={onmessage:null,postMessage(){},close(){}}}connect(){}disconnect(){}}
 class FakeWorker{
  onmessage=null;onerror=null;onmessageerror=null;terminated=false;messages=[];
  constructor(){workers.push(this)}
  postMessage(message,transfer=[]){const copy=structuredClone(message,{transfer});this.messages.push({type:copy.type,id:copy.id,bytes:copy.pcm?.byteLength,...(copy.hints?{hints:copy.hints}:{})});if(copy.type==='init'&&!config.holdInit)queueMicrotask(()=>this.onmessage?.({data:{type:'ready',memoryBytes:268435456}}))}
  emit(data){this.onmessage?.({data})}terminate(){this.terminated=true}
 }
 replace('Worker',FakeWorker);replace('AudioContext',Context);replace('AudioWorkletNode',Worklet);replace('MediaStream',Stream);replace('isSecureContext',true);replace('location',{href:'https://asr.local.test/'});replace('caches',config.caches);
 replace('fetch',async(path,options)=>{requests.push(path);assert.equal(path,'/asr/test-model.bin');assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');return config.fetch?config.fetch(path,options):new Response(bytes.slice())});
 const bundle=await build({entryPoints:['src/local-transcriber.ts'],bundle:true,format:'esm',platform:'browser',write:false,plugins:[{name:'small-public-model',setup(b){b.onLoad({filter:/asr-assets\.mjs$/},()=>({contents:`export const ASR_MODEL=${JSON.stringify({bytes:bytes.length,sha256:hash,parts:[{path:'/asr/test-model.bin',bytes:bytes.length,sha256:hash}]})};export const ASR_RUNTIME={worker:'/asr/test-worker.js',worklet:'/asr/test-worklet.js'};`,loader:'js'}))}}]});
 const module=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text+'\n// fixture '+(++version)).toString('base64'));
 const original=new Track(),controller=new AbortController();
 const start=extra=>module.createLocalTranscriber({track:original,sourceStartedAt:performance.now(),signal:controller.signal,onSegment(){},onState:s=>states.push(s),...extra});
 return {module,original,controller,start,workers,contexts,nodes,clones,requests,states,async close(){controller.abort();await new Promise(r=>nativeTimeout(r,0));for(const undo of restore.reverse())undo()}};
}

for(const [name,config]of [['worklet loading',{hangWorklet:true}],['audio context resume',{hangResume:true}]])test(`stalled ${name} is bounded and releases only recognizer resources`,async()=>{
 const f=await fixture(config);try{await f.module.prepareLocalTranscriber();await assert.rejects(f.start(),/timed out/);assert.equal(f.original.readyState,'live');assert(f.clones.every(t=>t.readyState==='ended'));assert(f.workers.every(w=>w.terminated));assert(f.contexts.every(c=>c.state==='closed'))}finally{await f.close()}
});
test('abort during worker preparation immediately releases clone and ignores late readiness',async()=>{
 const f=await fixture({holdInit:true});try{await f.module.prepareLocalTranscriber();const pending=f.start();await Promise.resolve();assert.equal(f.clones.length,1);const worker=f.workers[0],late=worker.onmessage;f.controller.abort();assert.equal(f.clones[0].readyState,'ended');assert.equal(worker.terminated,true);await assert.rejects(pending,e=>e.name==='AbortError');late({data:{type:'ready',memoryBytes:268435456}});assert.equal(f.original.readyState,'live')}finally{await f.close()}
});
test('a stalled cached-model reader is cancelled and cannot block explicit network preparation',async()=>{
 let cancelled=false;const stream=new ReadableStream({cancel(){cancelled=true;return new Promise(()=>{})}});
 const f=await fixture({caches:{open:async()=>({match:async()=>new Response(stream),delete:async()=>true})}});try{const result=await f.module.prepareLocalTranscriber();assert(cancelled);assert.equal(result.fromCache,false);assert.equal(f.requests.length,1);assert.equal(f.module.localTranscriberPrepared(),true)}finally{await f.close()}
});
test('silence uses no inference; backlog retains only the newest pending window',async()=>{
 const f=await fixture();try{
  await f.module.prepareLocalTranscriber();const run=await f.start(),worker=f.workers[0],node=f.nodes[0];let frame=0;
  const blocks=(value,count)=>{for(let n=0;n<count;n++){const pcm=new Float32Array(2048).fill(value);node.port.onmessage({data:{type:'pcm',frame,pcm:pcm.buffer}});frame+=2048}};
  blocks(0,80);assert.equal(worker.messages.filter(m=>m.type==='chunk').length,0);
  blocks(.1,80);blocks(.1,80);blocks(.1,80);
  assert.deepEqual(worker.messages.filter(m=>m.type==='chunk').map(m=>m.id),[1]);assert(f.states.includes('behind'));
  worker.emit({type:'result',id:1,segments:[],memoryBytes:681902080});assert.deepEqual(worker.messages.filter(m=>m.type==='chunk').map(m=>m.id),[1,3]);
  await run.stop();assert.equal(f.original.readyState,'live');assert(f.clones.every(t=>t.readyState==='ended'));assert(worker.terminated);
 }finally{await f.close()}
});
test('worker failure stops transcription independently and callback exceptions do not escape',async()=>{
 const f=await fixture();try{await f.module.prepareLocalTranscriber();let errors=0;await f.start({onError(){errors++;throw Error('observer failure')}});f.workers[0].emit({type:'error'});assert.equal(errors,1);assert.equal(f.original.readyState,'live');assert(f.clones.every(t=>t.readyState==='ended'));assert(f.workers[0].terminated)}finally{await f.close()}
});
test('incomplete or adjusted timing is disclosed while later audio continues',async()=>{
 const f=await fixture();try{
  await f.module.prepareLocalTranscriber();const segments=[],errors=[];
  const run=await f.start({onSegment:s=>segments.push(s),onError:e=>errors.push(e)}),worker=f.workers[0],node=f.nodes[0];let frame=0;
  const window=()=>{for(let n=0;n<80;n++){const pcm=new Float32Array(2048).fill(.1);node.port.onmessage({data:{type:'pcm',frame,pcm:pcm.buffer}});frame+=2048}};
  window();worker.emit({type:'result',id:1,segments:[{text:'usable words',startMs:0,endMs:10000}],omittedSegments:1,adjustedSegments:0,memoryBytes:681902080});
  assert.equal(f.states.at(-1),'incomplete');assert.equal(segments.length,1);assert.equal(worker.terminated,false);
  window();worker.emit({type:'result',id:2,segments:[{text:'boundary words',startMs:9720,endMs:10000}],omittedSegments:0,adjustedSegments:1,memoryBytes:681902080});
  assert.equal(f.states.at(-1),'timing-adjusted');assert.equal(segments.length,2);
  window();worker.emit({type:'result',id:3,segments:[{text:'later words',startMs:0,endMs:1000}],memoryBytes:681902080});
  assert.equal(f.states.at(-1),'listening');assert.equal(segments.length,3);assert.deepEqual(errors,[]);assert.equal(f.original.readyState,'live');await run.stop();
 }finally{await f.close()}
});
test('invalid omission counts fail closed without ending the shared source',async()=>{
 const f=await fixture();try{
  await f.module.prepareLocalTranscriber();let errors=0;await f.start({onError(){errors++}});let frame=0;
  for(let n=0;n<80;n++){const pcm=new Float32Array(2048).fill(.1);f.nodes[0].port.onmessage({data:{type:'pcm',frame,pcm:pcm.buffer}});frame+=2048}
  f.workers[0].emit({type:'result',id:1,segments:[],omittedSegments:65,memoryBytes:681902080});
  assert.equal(errors,1);assert.equal(f.workers[0].terminated,true);assert.equal(f.original.readyState,'live');
 }finally{await f.close()}
});

test('a delayed pre-gap result keeps its own window continuity and omission evidence',async()=>{
 const f=await fixture();try{
  await f.module.prepareLocalTranscriber();const seen=[];
  const run=await f.start({onSegment:(segment,evidence)=>seen.push({segment,evidence})});
  const worker=f.workers[0],node=f.nodes[0];let frame=0;
  const blocks=count=>{for(let n=0;n<count;n++){node.port.onmessage({data:{type:'pcm',frame,pcm:new Float32Array(2048).fill(.1).buffer}});frame+=2048}};
  blocks(79);frame+=512;blocks(79); // 32ms missing; discard the partial old window.
  worker.emit({type:'result',id:1,segments:[{text:'Green now lead blue.',startMs:9000,endMs:10000}],memoryBytes:681902080});
  worker.emit({type:'result',id:2,segments:[{text:'city by two goals to one.',startMs:0,endMs:1000}],omittedSegments:1,memoryBytes:681902080});
  assert.equal(seen.length,2);assert(seen[0].evidence,'window evidence is required');
  assert.notEqual(seen[0].evidence.continuity,seen[1].evidence.continuity);
  assert.equal(seen[0].evidence.omittedSegments,0);assert.equal(seen[1].evidence.omittedSegments,1);
  assert(seen.every(x=>Object.isFrozen(x.evidence)));
  const gap=seen[1].evidence.startMs-seen[0].evidence.endMs;
  assert(gap>0&&gap<250,'this small missing interval would otherwise satisfy adjacent-cue timing');
  await run.stop();assert.equal(f.original.readyState,'live');
 }finally{await f.close()}
});

const cueBundle=await build({stdin:{contents:"export {createTranscriptCueContext} from './src/transcript-cue-context';export {createAdjacentScoreCue} from './src/adjacent-score-cue';export {createLiveTranscriptPublisher} from './src/live-transcript-publisher';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createTranscriptCueContext,createAdjacentScoreCue,createLiveTranscriptPublisher}=await import('data:text/javascript;base64,'+Buffer.from(cueBundle.outputFiles[0].text).toString('base64'));
test('real producer evidence preserves both transcripts but prevents a late result joining across missing audio',async()=>{
 for(const gap of [false,true]){
  const f=await fixture();let publisher;try{
   await f.module.prepareLocalTranscriber();const scope=createTranscriptCueContext(),adjacent=createAdjacentScoreCue(),seen=[],published=[];let cues=0;
   publisher=createLiveTranscriptPublisher();publisher.start({current:()=>true,publish:async text=>{published.push(text)},status(){}});
   const run=await f.start({onState:state=>{if(state==='behind'||state==='incomplete'){scope.reset();adjacent.reset()}},onSegment:(segment,evidence)=>{
    seen.push({segment,evidence});const decision=scope.observe(evidence);if(decision.reset)adjacent.reset();if(decision.usable&&adjacent.observe({id:String(seen.length),...segment},30000,false))cues++;publisher.enqueue(segment);
   }});
   const worker=f.workers[0],node=f.nodes[0];let frame=0;
   const blocks=count=>{for(let n=0;n<count;n++){node.port.onmessage({data:{type:'pcm',frame,pcm:new Float32Array(2048).fill(.1).buffer}});frame+=2048}};
   blocks(79);if(gap)frame+=512;blocks(79);
   worker.emit({type:'result',id:1,segments:[{text:'Green now lead blue.',startMs:9000,endMs:10000}],memoryBytes:681902080});
   worker.emit({type:'result',id:2,segments:[{text:'city by two goals to one.',startMs:0,endMs:1000}],memoryBytes:681902080});
   for(let i=0;i<60&&!published.join(' ').includes('city by two');i++)await new Promise(r=>setTimeout(r,10));
   assert.equal(seen.length,2);assert(seen.every(x=>x.evidence.omittedSegments===0));assert.equal(cues,gap?0:1);
   const unprotected=createAdjacentScoreCue();unprotected.observe({id:'a',...seen[0].segment},30000,false);assert(unprotected.observe({id:'b',...seen[1].segment},30000,false),'the original small-gap timing rule alone accepts this pair');
   assert(published.join(' ').includes('Green now lead blue.'));assert(published.join(' ').includes('city by two goals to one.'));
   await run.stop();assert.equal(f.original.readyState,'live');
  }finally{publisher?.stop();await f.close()}
 }
});
test('backward PCM frames start independent evidence rather than reusing the old continuity',async()=>{
 const f=await fixture();try{
  await f.module.prepareLocalTranscriber();const seen=[];const run=await f.start({onSegment:(s,e)=>seen.push(e)}),worker=f.workers[0],node=f.nodes[0];let frame=0;
  const blocks=()=>{for(let n=0;n<79;n++){node.port.onmessage({data:{type:'pcm',frame,pcm:new Float32Array(2048).fill(.1).buffer}});frame+=2048}};
  blocks();frame=0;blocks();worker.emit({type:'result',id:1,segments:[{text:'before',startMs:0,endMs:1000}],memoryBytes:681902080});worker.emit({type:'result',id:2,segments:[{text:'after',startMs:0,endMs:1000}],memoryBytes:681902080});
  assert.equal(seen.length,2);assert.notEqual(seen[0].continuity,seen[1].continuity);assert(f.states.includes('behind'));await run.stop();
 }finally{await f.close()}
});
test('a zero-segment omitted batch still reports incomplete before later speech',async()=>{
 const f=await fixture();try{
  await f.module.prepareLocalTranscriber();const seen=[];const run=await f.start({onSegment:(s,e)=>seen.push({s,e})}),worker=f.workers[0],node=f.nodes[0];let frame=0;
  const blocks=()=>{for(let n=0;n<79;n++){node.port.onmessage({data:{type:'pcm',frame,pcm:new Float32Array(2048).fill(.1).buffer}});frame+=2048}};
  blocks();worker.emit({type:'result',id:1,segments:[],omittedSegments:1,memoryBytes:681902080});assert.equal(seen.length,0);assert.equal(f.states.at(-1),'incomplete');
  blocks();worker.emit({type:'result',id:2,segments:[{text:'later valid text',startMs:0,endMs:1000}],memoryBytes:681902080});assert.equal(seen.length,1);assert.equal(seen[0].e.omittedSegments,0);await run.stop();
 }finally{await f.close()}
});
test('stalled cache write remains single-flight across aborted source and retry',async()=>{
 let writes=0,release;const pending=new Promise(resolve=>{release=resolve}),cache={match:async()=>undefined,put:()=>{writes++;return pending}};
 const f=await fixture({caches:{open:async()=>cache}});try{const abort=new AbortController(),first=f.module.prepareLocalTranscriber({signal:abort.signal});while(!writes)await new Promise(r=>setImmediate(r));abort.abort();await assert.rejects(first,e=>e.name==='AbortError');const second=await f.module.prepareLocalTranscriber();assert.equal(second.modelBytes,bytes.length);assert.equal(writes,1,'a cancelled source must not create another unsettled cache write');assert(f.module.localTranscriberPrepared())}finally{release();await f.close()}
});
test('reselection stays usable while one cancelled cache write is indefinitely stalled',async()=>{
 let writes=0,reads=0,release;const blocked=new Promise(resolve=>{release=resolve}),cache={match:()=>++reads===1?Promise.resolve(undefined):new Promise(()=>{}),put:()=>{writes++;return blocked}};
 const f=await fixture({caches:{open:async()=>cache}});try{let oldStarts=0;const abort=new AbortController(),old=f.module.prepareLocalTranscriber({signal:abort.signal}).then(()=>{oldStarts++});while(!writes)await new Promise(r=>setImmediate(r));abort.abort();await assert.rejects(old,{name:'AbortError'});assert.equal(f.module.localTranscriberPrepared(),false);
  const current=await f.module.prepareLocalTranscriber();assert.equal(current.modelBytes,bytes.length);for(let i=0;i<4;i++)await f.module.prepareLocalTranscriber();assert.equal(writes,1);assert.equal(reads,1,'retry must not wait on cache access while the old write is unsettled');assert.equal(oldStarts,0);assert.equal(f.workers.length,0);
 }finally{release();await f.close()}
});
for(const outcome of ['resolve','reject'])test(`settled ${outcome} releases write slot for a later source`,async()=>{
 let writes=0,settle;const pending=new Promise((resolve,reject)=>{settle=outcome==='resolve'?resolve:reject}),unhandled=[];const onUnhandled=e=>unhandled.push(e);process.on('unhandledRejection',onUnhandled);
 const cache={match:async()=>undefined,put:()=>++writes===1?pending:Promise.resolve()};const f=await fixture({caches:{open:async()=>cache}});try{const abort=new AbortController(),first=f.module.prepareLocalTranscriber({signal:abort.signal});while(!writes)await new Promise(r=>setImmediate(r));abort.abort();await assert.rejects(first,{name:'AbortError'});settle(outcome==='reject'?Error('late write failure'):undefined);await new Promise(r=>setImmediate(r));assert.equal((await f.module.prepareLocalTranscriber()).modelBytes,bytes.length);assert.equal(writes,2);await new Promise(r=>setImmediate(r));assert.deepEqual(unhandled,[])}finally{process.off('unhandledRejection',onUnhandled);await f.close()}
});
test('stalled cache write timeout still prepares model and late rejection is observed',async()=>{
 let rejectWrite,writes=0;const unhandled=[],onUnhandled=e=>unhandled.push(e);process.on('unhandledRejection',onUnhandled);const cache={match:async()=>undefined,put:()=>{writes++;return new Promise((_,reject)=>{rejectWrite=reject})}};const f=await fixture({caches:{open:async()=>cache}});try{const ready=await f.module.prepareLocalTranscriber();assert.equal(ready.modelBytes,bytes.length);assert.equal(writes,1);rejectWrite(Error('late failure'));await new Promise(r=>setImmediate(r));assert.deepEqual(unhandled,[])}finally{process.off('unhandledRejection',onUnhandled);await f.close()}
});
test('valid cached model bypasses network and writes; unavailable cache falls back',async()=>{
 let writes=0;const f=await fixture({caches:{open:async()=>({match:async()=>new Response(bytes.slice()),put:async()=>{writes++}})}});try{assert.equal((await f.module.prepareLocalTranscriber()).fromCache,true);assert.equal(f.requests.length,0);assert.equal(writes,0)}finally{await f.close()}
 const g=await fixture({caches:{open:async()=>{throw Error('unavailable')}}});try{assert.equal((await g.module.prepareLocalTranscriber()).fromCache,false);assert.equal(g.requests.length,1)}finally{await g.close()}
});
test('repeated cancelled reselections before any success keep one unresolved cache write',async()=>{
 let writes=0,reads=0,fetchCount=0,releaseWrite;const releases=[];
 const write=new Promise(resolve=>{releaseWrite=resolve}),cache={match:async()=>{reads++;return undefined},put:()=>{writes++;return write}};
 const f=await fixture({caches:{open:async()=>cache},fetch:()=>{fetchCount++;if(fetchCount===1||fetchCount===5)return new Response(bytes.slice());return new Promise(resolve=>releases.push(()=>resolve(new Response(bytes.slice()))))}});
 try{const firstAbort=new AbortController(),first=f.module.prepareLocalTranscriber({signal:firstAbort.signal});while(!writes)await new Promise(r=>setImmediate(r));firstAbort.abort();await assert.rejects(first,{name:'AbortError'});
  for(let i=0;i<3;i++){const abort=new AbortController(),pending=f.module.prepareLocalTranscriber({signal:abort.signal});while(fetchCount<i+2)await new Promise(r=>setImmediate(r));abort.abort();await assert.rejects(pending,{name:'AbortError'});assert.equal(f.module.localTranscriberPrepared(),false);assert.equal(writes,1);assert.equal(reads,1);assert.equal(f.workers.length,0)}
  assert.equal((await f.module.prepareLocalTranscriber()).modelBytes,bytes.length);assert.equal(writes,1);assert.equal(reads,1);
 }finally{for(const release of releases)release();releaseWrite();await f.close()}
});
test('synchronous cache put failure does not occupy the slot or prevent preparation',async()=>{
 let writes=0;const firstAbort=new AbortController(),cache={match:async()=>undefined,put:()=>{if(++writes===1){firstAbort.abort();throw Error('synchronous cache failure')}return Promise.resolve()}};
 const f=await fixture({caches:{open:async()=>cache}});try{await assert.rejects(f.module.prepareLocalTranscriber({signal:firstAbort.signal}),{name:'AbortError'});assert.equal(f.module.localTranscriberPrepared(),false);assert.equal((await f.module.prepareLocalTranscriber()).modelBytes,bytes.length);assert.equal(writes,2);assert.equal(f.workers.length,0)}finally{await f.close()}
});
test('synchronous cache put failure without cancellation leaves model ready',async()=>{const f=await fixture({caches:{open:async()=>({match:async()=>undefined,put(){throw Error('cache failure')}})}});try{const result=await f.module.prepareLocalTranscriber();assert.equal(result.modelBytes,bytes.length);assert(f.module.localTranscriberPrepared())}finally{await f.close()}});
test('complete worker result is assessed before the first segment and shares one window concern',async()=>{
 const f=await fixture();try{await f.module.prepareLocalTranscriber();const seen=[];const run=await f.start({onSegment:(segment,evidence)=>seen.push({segment,evidence})});let frame=0;
 for(let n=0;n<80;n++){f.nodes[0].port.onmessage({data:{type:'pcm',frame,pcm:new Float32Array(2048).fill(.1).buffer}});frame+=2048}
 const {readFile}=await import('node:fs/promises');const {segments}=JSON.parse(await readFile('checks/fixtures/speech-review-observed.json','utf8'));
 f.workers[0].emit({type:'result',id:1,segments,omittedSegments:0,adjustedSegments:0,memoryBytes:681902080});
 assert.equal(seen.length,10);assert.deepEqual(seen.map(x=>x.segment.text),segments.map(x=>x.text));assert(seen.every(x=>x.evidence===seen[0].evidence&&x.evidence.concern==='repetitive-speech'));await run.stop();
 }finally{await f.close()}
});

test('stop discards the unfinished boundary and ignores late audio and worker callbacks',async()=>{
 const f=await fixture();try{
  await f.module.prepareLocalTranscriber();const seen=[];const run=await f.start({onSegment:s=>seen.push(s)});
  const node=f.nodes[0],worker=f.workers[0],lateAudio=node.port.onmessage,lateWorker=worker.onmessage;
  let frame=0;for(let i=0;i<80;i++){lateAudio({data:{type:'pcm',frame,pcm:new Float32Array(2048).fill(.1).buffer}});frame+=2048}
  assert.equal(worker.messages.filter(x=>x.type==='chunk').length,1);
  await run.stop();lateAudio({data:{type:'pcm',frame,pcm:new Float32Array(2048).fill(.1).buffer}});
  lateWorker({data:{type:'result',id:1,segments:[{text:'late',startMs:0,endMs:1000}],memoryBytes:1}});
  assert.deepEqual(seen,[]);assert.equal(worker.messages.filter(x=>x.type==='chunk').length,1);assert.equal(f.original.readyState,'live');
 }finally{await f.close()}
});

test('changing the team sheet discards the partial window and late results before new words are published',async()=>{
 const f=await fixture();
 try{
  await f.module.prepareLocalTranscriber();
  let hints=[],frame=0;
  const seen=[],run=await f.start({speechHints:()=>hints,onSegment:(s,e)=>seen.push([s.text,e.continuity])});
  const worker=f.workers[0],port=f.nodes[0].port;
  function blocks(count){
   for(let i=0;i<count;i++){
    port.onmessage({data:{type:'pcm',frame,pcm:new Float32Array(2048).fill(.1).buffer}});frame+=2048;
   }
  }
  const reply=(id,text)=>worker.emit({type:'result',id,segments:[{text,startMs:0,endMs:1000}],memoryBytes:268435456});
  blocks(110);assert.equal(worker.messages[1].hints,undefined);
  hints=Object.freeze(['Team A','Team B','Actor One']);
  reply(1,'old listing');assert.deepEqual(seen,[]);
  blocks(48);assert.equal(worker.messages.length,2,'a partial old window must not become new evidence');
  blocks(31);assert.deepEqual(worker.messages[2].hints,hints);reply(2,'current listing');
  hints=[];blocks(79);assert.equal(worker.messages[3].hints,undefined);reply(3,'current without names');
  assert.deepEqual(seen,[['current listing',1],['current without names',2]]);
  await run.stop();
 }finally{await f.close()}
});
