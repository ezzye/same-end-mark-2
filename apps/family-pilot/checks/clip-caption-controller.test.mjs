import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const modules={
 './authority':`export const randomKey=()=>globalThis.__clipTest.key();`,
 './clip-audio':`export const decodeClipAudio=(...args)=>globalThis.__clipTest.decode(...args);`,
 './local-transcriber':`export const localTranscriberPrepared=()=>globalThis.__clipTest.prepared;export const acquireLocalSpeechLease=(...args)=>globalThis.__clipTest.acquire(...args);`,
 './clip-caption-room':`export const signClipAudioProof=(...args)=>globalThis.__clipTest.sign(...args);`,
 './commentary-contract':`export const validateCommentaryResult=(...args)=>globalThis.__clipTest.validate(...args);`,
};
const bundle=await build({entryPoints:['src/clip-caption-controller.ts'],bundle:true,platform:'browser',format:'esm',write:false,plugins:[{name:'test-dependencies',setup(b){
 b.onResolve({filter:/^\.\//},args=>modules[args.path]?{path:args.path,namespace:'test-module'}:undefined);
 b.onLoad({filter:/.*/,namespace:'test-module'},args=>({contents:modules[args.path],loader:'js'}));
}}]});
const {createClipCaptionController}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
const makeCard=(id='one')=>({clipId:id,signature:'signed-'+id,manifest:{sha256:'sha-'+id},durationMs:12000,expiresAtMs:Date.now()+60000,objectCount:2,totalBytes:2});
function fixture(){
 const cards=new Map(),calls={read:[],decode:[],submitted:[],sign:[],requests:[],publish:[],statuses:[],released:0};let index=0;
 const h={prepared:true, key:()=>`id-${++index}`};
 h.decode=async(card,parts,signal,focus)=>{calls.decode.push({card,parts,signal,focus});return [{startMs:0,endMs:1000,pcm:new Float32Array(16000).fill(.125)}]};
 h.acquire=()=>({ready:Promise.resolve(),submit(pcm,cb){calls.submitted.push(pcm.slice());cb.result({segments:[{text:' goal ',startMs:0,endMs:1000}],omittedSegments:0,adjustedSegments:0})},release(){calls.released++}});
 h.sign=async(proof,key,card,current)=>{calls.sign.push({proof,card});return current()?{...proof,signature:'valid-proof'}:undefined};
 h.validate=(r,proofs,purpose)=>{assert.equal(purpose,'clip-caption');assert.equal(proofs[0].signature,'valid-proof');return r};
 globalThis.__clipTest=h;
 const c={roomId:'room',sourceKey:'source',privateKey:{},available:true,current:()=>true,card:id=>cards.get(id),
  read:async(id,signal)=>{calls.read.push({id,signal});return {card:cards.get(id),parts:[Uint8Array.of(3),Uint8Array.of(4)]}},
  request:async(body,signal,purpose)=>{calls.requests.push({body,signal,purpose});return {requestId:body.requestId,result:{text:'Goal',evidence:[],model:'deepseek-flash'}}},
  publish:async(card,result,proofs,current)=>{assert(current());calls.publish.push({card,result,proofs})},status:text=>calls.statuses.push(text)};
 const controller=createClipCaptionController();controller.attach(c);controller.enable(true);
 return {h,c,calls,cards,controller,add(id){const card=makeCard(id);cards.set(id,card);return card}};
}

test('decoded samples and signed proof are bound to the completed card and only text reaches the request',async()=>{
 const f=fixture(),card=f.add('one');f.controller.enqueue(card);await tick();
 assert.equal(f.calls.submitted.length,1);assert(f.calls.submitted[0].every(n=>n===.125));
 assert.equal(f.calls.decode[0].card,card);assert.equal(f.calls.released,1);
 const proof=f.calls.sign[0].proof;assert.deepEqual([proof.clipId,proof.manifestSha256,proof.durationMs,proof.sampleStartMs,proof.sampleEndMs,proof.text],['one','sha-one',12000,0,1000,'goal']);
 const {body,purpose}=f.calls.requests[0];assert.equal(purpose,'clip-caption');assert.equal(body.transcripts[0].clipId,'one');
 assert(!JSON.stringify(body).includes('0.125'));assert.equal(f.calls.publish[0].card,card);assert.equal(f.calls.publish[0].proofs[0].signature,'valid-proof');f.controller.detach();
});

test('missing model, bad parts, empty audio and no recognized words never call the API',async()=>{
 for(const mode of ['model','bad-parts','no-audio','no-words']){
  const f=fixture(),card=f.add(mode);
  if(mode==='model')f.h.prepared=false;
  if(mode==='bad-parts')f.h.decode=async()=>{throw Error('bad parts')};
  if(mode==='no-audio')f.h.decode=async()=>[];
  if(mode==='no-words')f.h.acquire=()=>({ready:Promise.resolve(),submit(pcm,cb){cb.result({segments:[{text:'  '}],omittedSegments:0,adjustedSegments:0})},release(){f.calls.released++}});
  f.controller.enqueue(card);await tick();assert.equal(f.calls.requests.length,0,mode);assert.equal(f.calls.publish.length,0,mode);assert(f.cards.has(mode));f.controller.detach();
 }
});

test('changes to consent, source, membership, card identity or expiry during async read suppress further work',async()=>{
 for(const mode of ['consent','source','leave','card','expiry']){
  const f=fixture(),card=f.add(mode),d=deferred();f.c.read=(id,signal)=>{f.calls.read.push({id,signal});return d.promise};
  f.controller.enqueue(card);await tick();
  if(mode==='consent')f.controller.enable(false);
  if(mode==='source')f.controller.resetSource();
  if(mode==='leave')f.controller.detach();
  if(mode==='card')f.cards.set(mode,{...card,signature:'different'});
  if(mode==='expiry')card.expiresAtMs=Date.now()-1;
  d.resolve({card,parts:[Uint8Array.of(3),Uint8Array.of(4)]});await tick();
  assert.equal(f.calls.decode.length,0,mode);assert.equal(f.calls.requests.length,0,mode);assert.equal(f.calls.publish.length,0,mode);f.controller.detach();
 }
});

test('expiry or source change after an API request cannot publish a late response',async()=>{
 for(const mode of ['expiry','source','consent','leave']){
  const f=fixture(),card=f.add(mode),d=deferred();let body;
  f.c.request=(b)=>{body=b;f.calls.requests.push({body:b});return d.promise};
  f.controller.enqueue(card);await tick();assert(body);
  if(mode==='expiry')card.expiresAtMs=Date.now()-1;
  if(mode==='source')f.controller.resetSource();
  if(mode==='consent')f.controller.enable(false);
  if(mode==='leave')f.controller.detach();
  d.resolve({requestId:body.requestId,result:{text:'late',evidence:[],model:'deepseek-flash'}});await tick();
  assert.equal(f.calls.publish.length,0,mode);f.controller.detach();
 }
});

test('at most one pending clip is retained, replacing older pending clips',async()=>{
 const f=fixture(),first=f.add('first'),old=f.add('old'),latest=f.add('latest'),d=deferred();
 f.c.read=(id,signal)=>{f.calls.read.push({id,signal});return id==='first'?d.promise:Promise.resolve({card:f.cards.get(id),parts:[Uint8Array.of(3),Uint8Array.of(4)]})};
 f.controller.enqueue(first);f.controller.enqueue(old);f.controller.enqueue(latest);
 assert.deepEqual(f.calls.read.map(x=>x.id),['first']);d.resolve({card:first,parts:[Uint8Array.of(3),Uint8Array.of(4)]});await tick();await tick();
 assert.deepEqual(f.calls.read.map(x=>x.id),['first','latest']);assert.deepEqual(f.calls.publish.map(x=>x.card.clipId),['first','latest']);f.controller.detach();
});

test('queued focus is snapshotted with its card and stale signed cards are skipped',async()=>{
 const f=fixture(),first=f.add('first'),old=f.add('old'),latest=f.add('latest'),d=deferred();
 f.c.read=(id,signal)=>{f.calls.read.push({id,signal});return id==='first'?d.promise:Promise.resolve({card:f.cards.get(id),parts:[Uint8Array.of(3),Uint8Array.of(4)]})};
 const focus={startMs:4000,endMs:6000};
 f.controller.enqueue(first);f.controller.enqueue(old,{startMs:1000,endMs:2000});f.controller.enqueue(latest,focus);
 focus.startMs=0;focus.endMs=1;
 d.resolve({card:first,parts:[Uint8Array.of(3),Uint8Array.of(4)]});await tick();await tick();
 assert.deepEqual(f.calls.decode.map(x=>[x.card.clipId,x.focus]),[['first',undefined],['latest',{startMs:4000,endMs:6000}]]);
 const hold=deferred(),busy=f.add('busy'),stale=f.add('stale');
 f.c.read=(id,signal)=>{f.calls.read.push({id,signal});return id==='busy'?hold.promise:Promise.resolve({card:f.cards.get(id),parts:[]})};
 f.controller.enqueue(busy);f.controller.enqueue(stale,{startMs:4000,endMs:6000});stale.signature='changed';
 hold.resolve({card:busy,parts:[Uint8Array.of(3),Uint8Array.of(4)]});await tick();await tick();
 assert(!f.calls.decode.some(x=>x.card.clipId==='stale'));assert(!f.calls.publish.some(x=>x.card.clipId==='stale'));f.controller.detach();
});

test('clip speech preemption keeps the original clip ready and never calls AI',async()=>{
 const f=fixture(),card=f.add('clip');
 f.h.acquire=()=>({ready:Promise.resolve(),submit(pcm,cb){cb.error(Error('Clip speech interrupted by live transcription.'))},release(){f.calls.released++}});
 f.controller.enqueue(card);await tick();assert.equal(f.calls.requests.length,0);assert.equal(f.calls.publish.length,0);assert.equal(f.calls.released,1);
 assert(f.calls.statuses.some(s=>s.includes('Original caption and clip are ready.')));assert.equal(f.cards.get('clip'),card);f.controller.detach();
});

test('cancellation across decode, lease readiness, inference and signing boundaries blocks AI',async()=>{
 for(const stage of ['decode','ready','inference','sign']){
  const f=fixture(),card=f.add(stage),d=deferred();let hit=false;
  if(stage==='decode')f.h.decode=()=>{hit=true;return d.promise};
  if(stage==='ready')f.h.acquire=()=>({ready:(hit=true,d.promise),submit(){assert.fail('cancelled inference')},release(){f.calls.released++}});
  if(stage==='inference')f.h.acquire=()=>({ready:Promise.resolve(),submit(pcm,cb){hit=true;d.promise.then(cb.result,cb.error)},release(){f.calls.released++}});
  if(stage==='sign')f.h.sign=()=>{hit=true;return d.promise};
  f.controller.enqueue(card);await tick();assert.equal(hit,true,stage);f.controller.resetSource();
  if(stage==='decode')d.resolve([{startMs:0,endMs:1000,pcm:new Float32Array(16000)}]);
  else if(stage==='inference')d.resolve({segments:[{text:'late',startMs:0,endMs:1000}],omittedSegments:0,adjustedSegments:0});
  else if(stage==='sign')d.resolve({signature:'late'});else d.resolve();
  await tick();assert.equal(f.calls.requests.length,0,stage);assert.equal(f.calls.publish.length,0,stage);
  if(stage!=='decode')assert.equal(f.calls.released,1,stage);f.controller.detach();
 }
});

test('read failure and mismatched returned signed card never reach decoder or AI',async()=>{
 for(const mode of ['error','wrong-signature']){
  const f=fixture(),card=f.add(mode);
  f.c.read=async()=>{if(mode==='error')throw Error('part integrity failed');return {card:{...card,signature:'other'},parts:[Uint8Array.of(3),Uint8Array.of(4)]}};
  f.controller.enqueue(card);await tick();assert.equal(f.calls.decode.length,0);assert.equal(f.calls.requests.length,0);assert.equal(f.calls.publish.length,0);f.controller.detach();
 }
});

test('bad request identity and invalid AI result do not publish',async()=>{
 for(const mode of ['identity','invalid']){
  const f=fixture(),card=f.add(mode);
  if(mode==='identity')f.c.request=async()=>({requestId:'wrong',result:{text:'x'}});
  else f.h.validate=()=>{throw Error('invalid evidence')};
  f.controller.enqueue(card);await tick();assert.equal(f.calls.publish.length,0,mode);f.controller.detach();
 }
});
