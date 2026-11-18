import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const modules={
 './authority':`export const randomKey=()=>globalThis.__clipTest.key();`,
 './clip-audio':`export const decodeClipAudio=(...args)=>globalThis.__clipTest.decode(...args);`,
 './local-transcriber':`export const localTranscriberPrepared=()=>globalThis.__clipTest.prepared;export const acquireLocalSpeechLease=(...args)=>globalThis.__clipTest.acquire(...args);`,
 './clip-caption-room':`export const signClipAudioProof=(...args)=>globalThis.__clipTest.sign(...args);export const completeRecognition=text=>/^[A-Z].*[.!?]$/.test(text)&&text.split(/\\s+/).length>=5;`,
 './commentary-contract':`export const validateCommentaryResult=(...args)=>globalThis.__clipTest.validate(...args);`,
};
const bundle=await build({stdin:{contents:"export {createClipCaptionController} from './src/clip-caption-controller';export {createCaptionStartupHandoff} from './src/caption-startup-handoff';export * from './src/clip-focus';export {boundedRequest,CommentaryRetryableError,CommentaryRateLimitError} from './src/ai-request';export {createAiRequestQueue} from './src/ai-request-queue';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'browser',format:'esm',write:false,plugins:[{name:'test-dependencies',setup(b){
 b.onResolve({filter:/^\.\//},args=>modules[args.path]?{path:args.path,namespace:'test-module'}:undefined);
 b.onLoad({filter:/.*/,namespace:'test-module'},args=>({contents:modules[args.path],loader:'js'}));
}}]});
const {createClipCaptionController,createCaptionStartupHandoff,captureClipFocus,boundedRequest,CommentaryRetryableError,CommentaryRateLimitError,createAiRequestQueue}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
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
  request:async(body,signal,purpose)=>{calls.requests.push({body,signal,purpose});return {requestId:body.requestId,result:{text:'A chance',evidence:[],model:'deepseek-flash'}}},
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
 const focus={startMs:1000,endMs:2000};
 f.controller.enqueue(first);f.controller.enqueue(old,focus);f.controller.enqueue(latest,{startMs:4000,endMs:6000});
 focus.startMs=0;focus.endMs=1;
 d.resolve({card:first,parts:[Uint8Array.of(3),Uint8Array.of(4)]});await tick();await tick();
 assert.deepEqual(f.calls.decode.map(x=>[x.card.clipId,x.focus]),[['first',undefined],['old',{startMs:1000,endMs:2000}]]);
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

test('duplicate active caption jobs are ignored at read, inference and API boundaries',async()=>{
 for(const stage of ['read','inference','api']){const f=fixture(),card=f.add(stage),gate=deferred();let apiBody,submissions=0;
  if(stage==='read')f.c.read=(id,signal)=>{f.calls.read.push({id,signal});return gate.promise};
  if(stage==='inference')f.h.acquire=()=>({ready:Promise.resolve(),submit(_pcm,cb){submissions++;f.calls.submitted.push(true);gate.promise.then(cb.result,cb.error)},release(){f.calls.released++}});
  if(stage==='api')f.c.request=(body,signal,purpose)=>{apiBody=body;f.calls.requests.push({body,signal,purpose});return gate.promise};
  f.controller.enqueue(card,{startMs:1000,endMs:3000});await tick();f.controller.enqueue(card,{startMs:1000,endMs:3000});
  if(stage==='read')gate.resolve({card,parts:[Uint8Array.of(3),Uint8Array.of(4)]});
  else if(stage==='inference')gate.resolve({segments:[{text:'goal',startMs:0,endMs:1000}],omittedSegments:0,adjustedSegments:0});
  else gate.resolve({requestId:apiBody.requestId,result:{text:'A chance',evidence:[],model:'deepseek-flash'}});
  await tick();await tick();assert.equal(f.calls.read.length,1,stage);assert.equal(f.calls.decode.length,1,stage);assert.equal(f.calls.requests.length,1,stage);assert.equal(f.calls.publish.length,1,stage);if(stage==='inference')assert.equal(submissions,1);f.controller.detach();
 }
});
test('an active duplicate never displaces a newer pending clip',async()=>{
 const f=fixture(),a=f.add('a'),b=f.add('b'),gate=deferred();f.c.read=(id,signal)=>{f.calls.read.push({id,signal});return id==='a'?gate.promise:Promise.resolve({card:f.cards.get(id),parts:[Uint8Array.of(3),Uint8Array.of(4)]})};
 f.controller.enqueue(a);f.controller.enqueue(b);f.controller.enqueue(a);gate.resolve({card:a,parts:[Uint8Array.of(3),Uint8Array.of(4)]});await tick();await tick();assert.deepEqual(f.calls.read.map(x=>x.id),['a','b']);assert.deepEqual(f.calls.publish.map(x=>x.card.clipId),['a','b']);f.controller.detach();
});
test('pending duplicate stays single but changed focus or signature is a distinct latest job',async()=>{
 const f=fixture(),a=f.add('a'),b=f.add('b'),gate=deferred();f.c.read=(id,signal)=>{f.calls.read.push({id,signal});return id==='a'?gate.promise:Promise.resolve({card:f.cards.get(id),parts:[Uint8Array.of(3),Uint8Array.of(4)]})};
 const firstFocus={startMs:1000,endMs:2000};f.controller.enqueue(a);f.controller.enqueue(b,firstFocus);f.controller.enqueue(b,{...firstFocus});f.controller.enqueue(b,{startMs:3000,endMs:4000});const replacement={...b,signature:'signed-new-b'};f.cards.set('b',replacement);f.controller.enqueue(replacement,{startMs:5000,endMs:6000});gate.resolve({card:a,parts:[Uint8Array.of(3),Uint8Array.of(4)]});await tick();await tick();assert.deepEqual(f.calls.read.map(x=>x.id),['a','b']);assert.equal(f.calls.decode[1].card.signature,'signed-new-b');assert.deepEqual(f.calls.decode[1].focus,{startMs:5000,endMs:6000});f.controller.detach();
});
test('reset generation and late old completion cannot clear or duplicate the new owner',async()=>{
 const f=fixture(),a=f.add('a'),b=f.add('b'),old=deferred(),current=deferred();f.c.read=(id,signal)=>{f.calls.read.push({id,signal});return id==='a'?old.promise:current.promise};f.controller.enqueue(a);await tick();f.controller.resetSource();f.controller.enqueue(b);await tick();old.resolve({card:a,parts:[Uint8Array.of(3),Uint8Array.of(4)]});await tick();f.controller.enqueue(b);current.resolve({card:b,parts:[Uint8Array.of(3),Uint8Array.of(4)]});await tick();await tick();assert.deepEqual(f.calls.read.map(x=>x.id),['a','b']);assert.deepEqual(f.calls.publish.map(x=>x.card.clipId),['b']);f.controller.detach();
});
test('a terminal failed job can be explicitly enqueued again',async()=>{
 const f=fixture(),card=f.add('retry');let tries=0;f.c.read=async(id,signal)=>{f.calls.read.push({id,signal});if(++tries===1)throw Error('temporary');return {card,parts:[Uint8Array.of(3),Uint8Array.of(4)]}};f.controller.enqueue(card);await tick();assert.equal(f.calls.publish.length,0);f.controller.enqueue(card);await tick();assert.equal(f.calls.read.length,2);assert.equal(f.calls.publish.length,1);f.controller.detach();
});
test('different active focus or signature remains eligible as a new job',async()=>{
 for(const mode of ['focus','signature']){const f=fixture(),a=f.add('a'),gate=deferred();let reads=0;f.c.read=(id,signal)=>{f.calls.read.push({id,signal});return ++reads===1?gate.promise:Promise.resolve({card:f.cards.get(id),parts:[Uint8Array.of(3),Uint8Array.of(4)]})};f.controller.enqueue(a,{startMs:1000,endMs:2000});if(mode==='focus')f.controller.enqueue(a,{startMs:3000,endMs:4000});else{const next={...a,signature:'new-signature'};f.cards.set('a',next);f.controller.enqueue(next,{startMs:1000,endMs:2000})}gate.resolve({card:a,parts:[Uint8Array.of(3),Uint8Array.of(4)]});await tick();await tick();assert.equal(reads,2,mode);assert.equal(f.calls.publish.length,mode==='focus'?2:1,mode);if(mode==='focus')assert.deepEqual(f.calls.decode.map(x=>x.focus),[{startMs:1000,endMs:2000},{startMs:3000,endMs:4000}]);else assert.equal(f.calls.publish[0].card.signature,'new-signature');f.controller.detach()}
});
test('cancelled job can be explicitly retried in a new generation while its old read settles',async()=>{
 const f=fixture(),card=f.add('same'),old=deferred(),fresh=deferred();let reads=0;f.c.read=(id,signal)=>{f.calls.read.push({id,signal});return ++reads===1?old.promise:fresh.promise};f.controller.enqueue(card);await tick();f.controller.resetSource();f.controller.enqueue(card);await tick();assert.equal(reads,2);old.resolve({card,parts:[Uint8Array.of(3),Uint8Array.of(4)]});await tick();f.controller.enqueue(card);fresh.resolve({card,parts:[Uint8Array.of(3),Uint8Array.of(4)]});await tick();await tick();assert.equal(reads,2);assert.equal(f.calls.publish.length,1);f.controller.detach();
});
test('duplicate of pending clip runs exactly once after the active clip',async()=>{
 const f=fixture(),a=f.add('a'),b=f.add('b'),gate=deferred();f.c.read=(id,signal)=>{f.calls.read.push({id,signal});return id==='a'?gate.promise:Promise.resolve({card:f.cards.get(id),parts:[Uint8Array.of(3),Uint8Array.of(4)]})};f.controller.enqueue(a);f.controller.enqueue(b,{startMs:1000,endMs:2000});f.controller.enqueue(b,{startMs:1000,endMs:2000});gate.resolve({card:a,parts:[Uint8Array.of(3),Uint8Array.of(4)]});await tick();await tick();assert.deepEqual(f.calls.read.map(x=>x.id),['a','b']);assert.deepEqual(f.calls.publish.map(x=>x.card.clipId),['a','b']);assert.equal(f.calls.requests.length,2);f.controller.detach();
});
test('known first gateway failure retries same proofs once with a new request id',async()=>{const original=globalThis.fetch;globalThis.fetch=async()=>new Response('{"code":"COMMENTARY_FAILED"}',{status:503,headers:{'content-type':'application/json'}});let retryable;try{await boundedRequest('https://owned.example/',{},new AbortController().signal)}catch(e){retryable=e}finally{globalThis.fetch=original}const f=fixture(),card=f.add('retry-once');f.c.request=async(body,signal,purpose,current,options)=>{assert.equal(f.calls.released,1,'speech lease must be released before either request');f.calls.requests.push({body,signal,purpose,current,options});if(f.calls.requests.length===1)throw retryable;return {requestId:body.requestId,result:{text:'A chance',evidence:[],model:'deepseek-flash'}}};f.controller.enqueue(card);await tick();await tick();assert.equal(f.calls.requests.length,2);assert.notEqual(f.calls.requests[0].body.requestId,f.calls.requests[1].body.requestId);assert.equal(f.calls.requests[0].options,undefined);assert.deepEqual(f.calls.requests[1].options,{recovery:true});assert.deepEqual(f.calls.requests[0].body.transcripts,f.calls.requests[1].body.transcripts);assert.equal(f.calls.read.length,1);assert.equal(f.calls.decode.length,1);assert.equal(f.calls.submitted.length,1);assert.equal(f.calls.publish.length,1);f.controller.detach()});
function retryClock(){const oldSet=globalThis.setTimeout,oldClear=globalThis.clearTimeout,oldPerf=Object.getOwnPropertyDescriptor(globalThis,'performance');let now=0,id=0;const timers=new Map();globalThis.setTimeout=(fn,delay=0)=>{const n=++id;timers.set(n,{at:now+Math.max(0,Number(delay)),fn});return n};globalThis.clearTimeout=n=>timers.delete(n);Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>now}});return {async advance(ms){now+=ms;for(const [key,t] of [...timers])if(t.at<=now){timers.delete(key);t.fn()}await tick();await tick()},restore(){globalThis.setTimeout=oldSet;globalThis.clearTimeout=oldClear;Object.defineProperty(globalThis,'performance',oldPerf)}}}
test('uncooperative retry expires at 90s and latest pending clip progresses',async()=>{const clock=retryClock(),f=fixture(),a=f.add('a'),b=f.add('b'),held=deferred();a.expiresAtMs=Date.now()+180000;let tries=0,retrySignal,retryGuard;f.c.request=(body,signal,purpose,current)=>{f.calls.requests.push({body,signal,purpose,current});if(body.transcripts[0].clipId==='a'){if(++tries===1)return Promise.reject(new CommentaryRetryableError());retrySignal=signal;retryGuard=current;return held.promise}return Promise.resolve({requestId:body.requestId,result:{text:'B',evidence:[],model:'deepseek-flash'}})};try{f.controller.enqueue(a);await tick();await tick();assert.equal(tries,2);f.controller.enqueue(b);await clock.advance(89999);assert(!retrySignal.aborted);assert(retryGuard());assert.equal(f.calls.publish.length,0);await clock.advance(1);assert(retrySignal.aborted);assert(!retryGuard());assert.deepEqual(f.calls.publish.map(x=>x.card.clipId),['b']);held.resolve({requestId:f.calls.requests[1].body.requestId,result:{text:'late',evidence:[],model:'deepseek-flash'}});await tick();assert.deepEqual(f.calls.publish.map(x=>x.card.clipId),['b']);assert.equal(f.calls.decode.length,2)}finally{f.controller.detach();clock.restore()}});
test('retry remains bounded by clip expiry and source, consent and room cancellation',async()=>{for(const mode of ['expiry','source','consent','leave','room']){const clock=retryClock(),f=fixture(),card=f.add(mode),held=deferred();let live=true,retrySignal;f.c.current=()=>live;if(mode==='expiry')card.expiresAtMs=Date.now()+1000;f.c.request=(body,signal,purpose)=>{f.calls.requests.push({body,signal,purpose});if(f.calls.requests.length===1)return Promise.reject(new CommentaryRetryableError());retrySignal=signal;return held.promise};try{f.controller.enqueue(card);await tick();await tick();assert(retrySignal,mode);if(mode==='source')f.controller.resetSource();if(mode==='consent')f.controller.enable(false);if(mode==='leave')f.controller.detach();if(mode==='room'){live=false;f.controller.resetSource()}if(mode==='expiry')await clock.advance(1000);await tick();assert(retrySignal.aborted,mode);held.resolve({requestId:f.calls.requests[1].body.requestId,result:{text:'late',evidence:[],model:'deepseek-flash'}});await tick();assert.equal(f.calls.publish.length,0,mode)}finally{f.controller.detach();clock.restore()}}});
test('generic failures, invalid success and empty success never retry',async()=>{for(const mode of ['generic','invalid','empty','second-failure']){const f=fixture(),card=f.add(mode);f.c.request=async(body,signal,purpose)=>{f.calls.requests.push({body,signal,purpose});if(mode==='generic')throw Error('offline');if(mode==='second-failure')throw new CommentaryRetryableError();if(mode==='invalid')return {requestId:'wrong',result:{text:'bad'}};return {requestId:body.requestId,result:{text:'',evidence:[],model:'deepseek-flash'}}};try{f.controller.enqueue(card);await tick();await tick();assert.equal(f.calls.requests.length,mode==='second-failure'?2:1,mode);assert.equal(f.calls.publish.length,0,mode)}finally{f.controller.detach()}}});
test('retry publication is fenced through deadline or source reset while latest work advances',async()=>{
 for(const mode of ['deadline','source']){const clock=retryClock(),f=fixture(),a=f.add('a'),b=f.add('b'),held=deferred();a.expiresAtMs=Date.now()+180000;let aCalls=0,lateFence;f.c.request=async body=>{f.calls.requests.push({body});if(body.transcripts[0].clipId==='a'&&++aCalls===1)throw new CommentaryRetryableError();return {requestId:body.requestId,result:{text:'A chance',evidence:[],model:'deepseek-flash'}}};f.c.publish=async(card,result,proofs,current)=>{if(card.clipId==='a'){lateFence=current;await held.promise;if(current())f.calls.publish.push({card,result,proofs})}else if(current())f.calls.publish.push({card,result,proofs})};try{f.controller.enqueue(a);await tick();await tick();assert(lateFence&&lateFence(),mode);if(mode==='deadline'){f.controller.enqueue(b);await clock.advance(90000)}else{f.controller.resetSource();f.controller.enqueue(b);await tick();await tick()}assert.equal(lateFence(),false,mode);assert.deepEqual(f.calls.publish.map(x=>x.card.clipId),['b'],mode);held.resolve();await tick();await tick();assert.deepEqual(f.calls.publish.map(x=>x.card.clipId),['b'],mode)}finally{held.resolve();f.controller.detach();clock.restore()}}
});
test('a clip retries without redecoding and a waiting commentary also runs without a cooldown',async()=>{
 const originalFetch=globalThis.fetch,calls=[],f=fixture(),card=f.add('integrated'),q=createAiRequestQueue();
 globalThis.fetch=(_url,options)=>{const result=deferred();calls.push({body:JSON.parse(options.body),result});return result.promise};
 const ok=body=>new Response(JSON.stringify(body),{status:200});
 try{
  q.attach({url:'https://owned.example/',token:'test',current:()=>true});
  f.c.request=(...args)=>{f.calls.requests.push({purpose:args[2],options:args[4]});return q.request(...args)};
  f.controller.enqueue(card);await tick();
  assert.equal(calls.length,1);assert.equal(calls[0].body.purpose,'clip-caption');
  const waiting=q.request({purpose:'commentary',id:'waiting'},new AbortController().signal,'commentary');
  assert.equal(calls.length,1,'one active provider call');
  calls[0].result.resolve(new Response('{"code":"COMMENTARY_FAILED"}',{status:503,headers:{'content-type':'application/json'}}));
  await tick();await tick();
  assert(f.calls.statuses.includes('Retrying the clip description once…'));
  assert.deepEqual(f.calls.requests.map(x=>x.options),[undefined,{recovery:true}]);
  const retried=calls[1];assert.equal(retried.body.purpose,'clip-caption');
  assert.notEqual(calls[0].body.requestId,retried.body.requestId);
  assert.deepEqual(calls[0].body.transcripts,retried.body.transcripts);
  retried.result.resolve(ok({requestId:retried.body.requestId,result:{text:'A chance',evidence:[],model:'deepseek-flash'}}));
  await tick();await tick();
  assert.equal(f.calls.publish.length,1);assert.equal(f.calls.decode.length,1);assert.equal(f.calls.submitted.length,1);
  assert.equal(calls[2].body.id,'waiting');calls[2].result.resolve(ok({}));await waiting;
 }finally{f.controller.detach();q.detach();globalThis.fetch=originalFetch}
});
test('only repetitive sampled window is held before proof signing; other sampled speech remains eligible',async()=>{
 const f=fixture(),card=f.add('one');let submitted=0;f.h.decode=async()=>[{startMs:0,endMs:1000,pcm:new Float32Array(16000)},{startMs:1000,endMs:2000,pcm:new Float32Array(16000)}];
 const repeated='The score remains one nil and the crowd is waiting. '.repeat(3);f.h.acquire=()=>({ready:Promise.resolve(),submit(_pcm,cb){cb.result({segments:[{text:submitted++===0?repeated:'A corner for Ecuador',startMs:0,endMs:1000}],omittedSegments:0,adjustedSegments:0})},release(){f.calls.released++}});
 f.controller.enqueue(card);await tick();assert.equal(submitted,2);assert.equal(f.calls.sign.length,1);assert.equal(f.calls.sign[0].proof.text,'A corner for Ecuador');assert.equal(f.calls.requests.length,1);assert.equal(f.calls.requests[0].body.transcripts.length,1);assert.equal(f.calls.released,1);f.controller.detach();
});

test('first focused pending clip survives later focused and regular arrivals while one clip is active',async()=>{
 const f=fixture(),active=f.add('active'),first=f.add('focus-first'),later=f.add('focus-later'),regular=f.add('regular'),gate=deferred();
 f.c.read=(id,signal)=>{f.calls.read.push({id,signal});return id==='active'?gate.promise:Promise.resolve({card:f.cards.get(id),parts:[]})};
 f.controller.enqueue(active);f.controller.enqueue(first,{startMs:1000,endMs:3000});const count=f.calls.statuses.length;
 f.controller.enqueue(later,{startMs:4000,endMs:7000});f.controller.enqueue(regular);assert.equal(f.calls.statuses.length,count,'skipped arrivals must not change global status');
 gate.resolve({card:active,parts:[]});await tick();await tick();assert.deepEqual(f.calls.read.map(x=>x.id),['active','focus-first']);assert.deepEqual(f.calls.decode[1].focus,{startMs:1000,endMs:3000});f.controller.detach();
});
test('focused pending replaces regular pending; regular pending otherwise stays latest-wins',async()=>{
 for(const focused of [false,true]){const f=fixture(),active=f.add('active'),one=f.add('one'),two=f.add('two'),three=f.add('three'),gate=deferred();f.c.read=(id,signal)=>{f.calls.read.push({id,signal});return id==='active'?gate.promise:Promise.resolve({card:f.cards.get(id),parts:[]})};
 f.controller.enqueue(active);f.controller.enqueue(one);f.controller.enqueue(two,focused?{startMs:0,endMs:1000}:undefined);f.controller.enqueue(three);gate.resolve({card:active,parts:[]});await tick();await tick();assert.deepEqual(f.calls.read.map(x=>x.id),['active',focused?'two':'three']);f.controller.detach()}
});
test('stale focused pending never blocks replacement after missing, changed, expired or invalid source',async()=>{
 for(const mode of ['missing','signature','expiry','source']){const f=fixture(),active=f.add('active'),old=f.add('old'),next=f.add('next'),gate=deferred();let source=true;f.c.current=()=>source;f.c.read=(id,signal)=>{f.calls.read.push({id,signal});return id==='active'?gate.promise:Promise.resolve({card:f.cards.get(id),parts:[]})};f.controller.enqueue(active);f.controller.enqueue(old,{startMs:1,endMs:500});
 if(mode==='missing')f.cards.delete(old.clipId);if(mode==='signature')f.cards.set(old.clipId,{...old,signature:'changed'});if(mode==='expiry')f.cards.set(old.clipId,{...old,expiresAtMs:Date.now()-1});if(mode==='source'){source=false;f.controller.enqueue(next);source=true}f.controller.enqueue(next);gate.resolve({card:active,parts:[]});await tick();await tick();assert.deepEqual(f.calls.read.map(x=>x.id),['active','next'],mode);f.controller.detach()}
});
test('changed focus for the same pending signature does not displace the first focus, but changed signature does',async()=>{
 for(const change of ['focus','signature']){const f=fixture(),active=f.add('active'),pending=f.add('same'),gate=deferred();f.c.read=(id,signal)=>{f.calls.read.push({id,signal});return id==='active'?gate.promise:Promise.resolve({card:f.cards.get(id),parts:[]})};f.controller.enqueue(active);f.controller.enqueue(pending,{startMs:1000,endMs:2000});const next=change==='signature'?{...pending,signature:'fresh'}:pending;if(change==='signature')f.cards.set('same',next);f.controller.enqueue(next,{startMs:4000,endMs:5000});gate.resolve({card:active,parts:[]});await tick();await tick();assert.deepEqual(f.calls.decode[1].focus,change==='focus'?{startMs:1000,endMs:2000}:{startMs:4000,endMs:5000});assert.equal(f.calls.decode[1].card.signature,next.signature);f.controller.detach()}
});
test('malformed focus is rejected without replacing valid pending work or changing status',async()=>{
 for(const focus of [null,{startMs:NaN,endMs:2},{startMs:0,endMs:Infinity},{startMs:-1,endMs:2},{startMs:2,endMs:2},{startMs:5,endMs:4},{startMs:0,endMs:12001},{startMs:.5,endMs:2}]){const f=fixture(),active=f.add('active'),regular=f.add('regular'),bad=f.add('bad'),gate=deferred();f.c.read=(id,signal)=>{f.calls.read.push({id,signal});return id==='active'?gate.promise:Promise.resolve({card:f.cards.get(id),parts:[]})};f.controller.enqueue(active);f.controller.enqueue(regular);const count=f.calls.statuses.length;f.controller.enqueue(bad,focus);assert.equal(f.calls.statuses.length,count);gate.resolve({card:active,parts:[]});await tick();await tick();assert.deepEqual(f.calls.read.map(x=>x.id),['active','regular']);f.controller.detach()}
});
test('source invalidation during card callback cannot overwrite the replacement generation',async()=>{
 const f=fixture(),active=f.add('active'),old=f.add('old'),fresh=f.add('fresh'),gate=deferred();let armed=false;f.c.read=(id,signal)=>{f.calls.read.push({id,signal});return id==='active'?gate.promise:Promise.resolve({card:f.cards.get(id),parts:[]})};const original=f.c.card;f.c.card=id=>{if(armed&&id==='old'){armed=false;f.controller.resetSource();f.controller.enqueue(fresh,{startMs:1,endMs:1000})}return original(id)};f.controller.enqueue(active);f.controller.enqueue(old,{startMs:1000,endMs:2000});armed=true;f.controller.enqueue(f.add('other'));gate.resolve({card:active,parts:[]});await tick();await tick();assert.deepEqual(f.calls.read.map(x=>x.id),['active','fresh']);assert.deepEqual(f.calls.publish.map(x=>x.card.clipId),['fresh']);f.controller.detach();
});

test('focused pending proceeds after active clip has no usable audio',async()=>{
 const f=fixture(),a=f.add('silent'),b=f.add('focused'),gate=deferred();f.c.read=(id,signal)=>{f.calls.read.push({id,signal});return id==='silent'?gate.promise:Promise.resolve({card:f.cards.get(id),parts:[]})};const decode=f.h.decode;f.h.decode=async(...args)=>args[0].clipId==='silent'?[]:decode(...args);f.controller.enqueue(a);f.controller.enqueue(b,{startMs:100,endMs:1000});gate.resolve({card:a,parts:[]});await tick();await tick();assert.deepEqual(f.calls.read.map(x=>x.id),['silent','focused']);assert.deepEqual(f.calls.publish.map(x=>x.card.clipId),['focused']);assert.equal(f.calls.requests.length,1);f.controller.detach();
});
test('focused pending survives an active retry and later arrivals without extra retry or inference',async()=>{
 const f=fixture(),a=f.add('active'),b=f.add('focused'),c=f.add('later'),retry=deferred();let attempts=0;f.c.request=(body,signal,purpose)=>{f.calls.requests.push({body,signal,purpose});if(body.transcripts[0].clipId==='active'){if(++attempts===1)return Promise.reject(new CommentaryRetryableError());return retry.promise}return Promise.resolve({requestId:body.requestId,result:{text:'A chance',evidence:[],model:'deepseek-flash'}})};f.controller.enqueue(a);await tick();await tick();assert.equal(attempts,2);f.controller.enqueue(b,{startMs:100,endMs:1000});f.controller.enqueue(c,{startMs:200,endMs:1100});retry.resolve({requestId:f.calls.requests[1].body.requestId,result:{text:'A chance',evidence:[],model:'deepseek-flash'}});await tick();await tick();assert.deepEqual(f.calls.read.map(x=>x.id),['active','focused']);assert.deepEqual(f.calls.publish.map(x=>x.card.clipId),['active','focused']);assert.equal(attempts,2);f.controller.detach();
});
test('disable and source reset discard focused pending work without a late request',async()=>{
 for(const mode of ['disable','source','detach']){const f=fixture(),a=f.add('active'),b=f.add('focused'),gate=deferred();f.c.read=(id,signal)=>{f.calls.read.push({id,signal});return gate.promise};f.controller.enqueue(a);f.controller.enqueue(b,{startMs:10,endMs:500});if(mode==='disable')f.controller.enable(false);if(mode==='source')f.controller.resetSource();if(mode==='detach')f.controller.detach();gate.resolve({card:a,parts:[]});await tick();await tick();assert.deepEqual(f.calls.read.map(x=>x.id),['active'],mode);assert.equal(f.calls.requests.length,0,mode);assert.equal(f.calls.publish.length,0,mode);f.controller.detach()}
});

test('reentrant pending replacement in the same generation is not overwritten by the outer enqueue',async()=>{
 const f=fixture(),a=f.add('active'),old=f.add('old'),outer=f.add('outer'),inner=f.add('inner'),gate=deferred();let armed=false;f.c.read=(id,signal)=>{f.calls.read.push({id,signal});return id==='active'?gate.promise:Promise.resolve({card:f.cards.get(id),parts:[]})};const original=f.c.card;f.c.card=id=>{if(armed&&id==='old'){armed=false;f.controller.enqueue(inner)}return original(id)};f.controller.enqueue(a);f.controller.enqueue(old);armed=true;f.controller.enqueue(outer);gate.resolve({card:a,parts:[]});await tick();await tick();assert.deepEqual(f.calls.read.map(x=>x.id),['active','inner']);f.controller.detach();
});

test('actual editorial-decline HTTP response never triggers caption retry or publication',async()=>{
 const original=globalThis.fetch,f=fixture(),card=f.add('editorial-decline');let attempts=0;
 globalThis.fetch=async()=>{attempts++;return new Response('{"code":"COMMENTARY_DECLINED"}',{status:422,headers:{'content-type':'application/json'}})};
 f.c.request=(body,signal,purpose)=>{f.calls.requests.push({body,signal,purpose});return boundedRequest('https://owned.example/',{},signal)};
 try{
  f.controller.enqueue(card);await tick();await tick();
  assert.equal(attempts,1);assert.equal(f.calls.requests.length,1);assert.equal(f.calls.publish.length,0);
  assert(f.calls.statuses.some(s=>/Original caption and clip are ready/.test(s)));
 }finally{f.controller.detach();globalThis.fetch=original}
});


test('rate-limited caption retries once after bounded jitter without re-reading and cancellation fences it',async()=>{
 for(const cancel of [false,true]){const clock=retryClock(),oldRandom=Math.random;Math.random=()=>0;const f=fixture(),card=f.add('rate');let requests=0;card.expiresAtMs=Date.now()+180000;
  f.c.request=async(body,signal,purpose,current,options)=>{f.calls.requests.push({body,signal,purpose,options});if(++requests===1)throw new CommentaryRateLimitError(30000);return {requestId:body.requestId,result:{text:'A chance',evidence:[],model:'deepseek-flash'}}};
  try{f.controller.enqueue(card);await tick();await tick();assert.equal(requests,1);await clock.advance(29999);assert.equal(requests,1);if(cancel)f.controller.enable(false);await clock.advance(1);assert.equal(requests,cancel?1:2);assert.equal(f.calls.publish.length,cancel?0:1);assert.equal(f.calls.read.length,1);if(!cancel){assert.notEqual(f.calls.requests[0].body.requestId,f.calls.requests[1].body.requestId);assert.equal(f.calls.requests[1].options.recovery,true)}}finally{f.controller.detach();Math.random=oldRandom;clock.restore()}
 }
});


test('local recognition is published without an AI provider and omitted speech is rejected',async()=>{
 for(const omitted of [0,1]){const f=fixture(),card=f.add('offline'),found=[];f.c.available=false;f.c.publishRecognition=(card,proof,current)=>{assert(current());found.push({card,proof});return true};f.h.acquire=()=>({ready:Promise.resolve(),submit(_pcm,cb){cb.result({segments:[{text:'A clear example of recognised speech.',startMs:0,endMs:1000}],omittedSegments:omitted,adjustedSegments:0})},release(){}});f.controller.attach(f.c);f.controller.enable(true);f.controller.enqueue(card);await tick();assert.equal(f.calls.requests.length,0);assert.equal(found.length,omitted?0:1);if(found.length)assert.equal(found[0].proof.text,'A clear example of recognised speech.');f.controller.detach()}
});


test('provider-unavailable status never claims recognition was added when admission refuses',async()=>{
 const f=fixture(),card=f.add('refused');f.c.available=false;f.c.publishRecognition=()=>false;f.h.acquire=()=>({ready:Promise.resolve(),submit(_pcm,cb){cb.result({segments:[{text:'A clear example of recognised speech.',startMs:0,endMs:1000}],omittedSegments:0,adjustedSegments:0})},release(){}});f.controller.attach(f.c);f.controller.enable(true);f.controller.enqueue(card);await tick();assert.equal(f.calls.requests.length,0);assert(f.calls.statuses.some(s=>s==='No transcript was added. The original clip caption remains available.'));assert(!f.calls.statuses.some(s=>s.startsWith('Speech recognition added')));f.controller.detach();
});

test('contiguous local speech preserves buildup and outcome without AI',async()=>{
 const f=fixture(),card=f.add('outcome'),found=[];f.c.available=false;
 f.h.decode=async()=>[{startMs:0,endMs:6000,pcm:new Float32Array(96000)},{startMs:6000,endMs:12000,pcm:new Float32Array(96000)}];
 let i=0;f.h.acquire=()=>({ready:Promise.resolve(),submit(_pcm,cb){const text=['Green United are attacking, a pass into the box.','the goalkeeper makes a save.'][i++];cb.result({segments:[{text,startMs:0,endMs:1000}],omittedSegments:0,adjustedSegments:0})},release(){}});
 f.c.publishRecognition=(_card,proof)=>{found.push(proof);return true};f.c.publishPassages=(_card,first,second)=>{assert.equal(first,found[0]);found.push(second);return true};f.controller.attach(f.c);f.controller.enable(true);f.controller.enqueue(card);await tick();
 assert.deepEqual(found.map(p=>p.text),['Green United are attacking, a pass into the box.','the goalkeeper makes a save.']);f.controller.detach();
});

test('no companion follows a gap, omitted window, or refused primary',async()=>{
 for(const mode of ['gap','omitted','refused']){
  const f=fixture(),card=f.add(mode);f.c.available=false;let companions=0,index=0;
  f.h.decode=async()=>[{startMs:0,endMs:6000,pcm:new Float32Array(96000)},{startMs:mode==='gap'?6001:6000,endMs:12000,pcm:new Float32Array(96000)}];
  f.h.acquire=()=>({ready:Promise.resolve(),submit(_pcm,cb){const second=index++===1;cb.result({segments:[{text:second?'the goalkeeper makes a save.':'Green United are attacking, a pass into the box.',startMs:0,endMs:1000}],omittedSegments:second&&mode==='omitted'?1:0,adjustedSegments:0})},release(){}});
  f.c.publishRecognition=()=>mode!=='refused';f.c.publishPassages=()=>{companions++;return true};f.controller.attach(f.c);f.controller.enable(true);f.controller.enqueue(card);await tick();assert.equal(companions,0,mode);f.controller.detach();
 }
});

test('source corrections supersede the first call before any AI or network publication',async()=>{
 for(const ending of ['Correction: it was a save, not a goal.','No goal.','Correction: it was a']){
  const f=fixture(),published=[],card=f.add('corrected');
  f.h.decode=async()=>[{startMs:0,endMs:6000,pcm:new Float32Array(96000)}, {startMs:6000,endMs:12000,pcm:new Float32Array(96000)}];
  const words=['The commentator says it was a goal.',ending];
  f.h.acquire=()=>({ready:Promise.resolve(),submit(_pcm,cb){cb.result({segments:[{text:words.shift()}],omittedSegments:0})},release(){}});
  f.c.publishRecognition=(_card,proof)=>{published.push(proof.text);return true};
  f.controller.attach(f.c);f.controller.enable(true);f.controller.enqueue(card);await tick();
  assert.deepEqual(published,ending.endsWith('.')?[ending]:[]);
  assert.equal(f.calls.requests.length,0);
  assert.deepEqual(f.calls.publish,[]);
  f.controller.detach();
 }
});

test('an unsupported scoring claim leaves the signed local reading and makes no second request',async()=>{
 const f=fixture(),card=f.add('save'),published=[];
 const speech='The goalkeeper saved a low shot.';
 f.h.acquire=()=>({ready:Promise.resolve(),submit(_pcm,cb){cb.result({segments:[{text:speech}],omittedSegments:0})},release(){}});
 f.c.publishRecognition=(_card,proof)=>{published.push(proof.text);return true};
 f.c.request=async body=>{
  f.calls.requests.push({body});
  const [proof]=body.transcripts;
  return {requestId:body.requestId,result:{model:'deepseek-flash',text:'Green scored the winning goal.',evidence:[{id:proof.id,revision:proof.revision,quote:speech}]}};
 };
 f.controller.attach(f.c);f.controller.enable(true);f.controller.enqueue(card);await tick();
 assert.deepEqual(published,[speech]);assert.equal(f.calls.requests.length,1);assert.deepEqual(f.calls.publish,[]);
 f.controller.detach();
});


test('two captures use their own retained media origin for the incident picture and words', () => {
  const cue = {hint:'goal', cueMediaStartMs:2900.8, cueMediaEndMs:6200.5};
  assert.deepEqual(captureClipFocus({...cue,sourceStartMs:1000}, 8000), {startMs:1900,endMs:5201});
  assert.deepEqual(captureClipFocus({...cue,sourceStartMs:4000}, 2000), {startMs:0,endMs:2000});
  assert.equal(captureClipFocus({...cue,sourceStartMs:8000}, 2000), undefined);
  assert.equal(captureClipFocus({...cue,hint:undefined,sourceStartMs:0}, 8000), undefined);
  assert.equal(captureClipFocus(undefined, 8000), undefined);
});

test('the additional caption handoff preserves incident offsets through warm-up and immediate offers', () => {
  for (const newerIncident of [false, true]) {
    const f=fixture(), opening=f.add('opening'), incident=f.add('incident'), next=f.add('next'), regular=f.add('routine');
    const calls=[]; let ready=false;
    const q=createCaptionStartupHandoff({current:()=>true,ready:()=>ready,card:id=>f.cards.get(id),
      enqueue:(card,focus)=>calls.push([card.clipId,focus])});
    const focus={startMs:1000,endMs:2000}, later={startMs:3000,endMs:4000};
    q.offer(opening); q.offer(incident,focus); focus.startMs=0;
    if(newerIncident)q.offer(next,later);
    q.offer(regular);
    ready=true; q.flush(); q.offer(incident,later);
    assert.deepEqual(calls, [['opening',undefined],newerIncident?['next',later]:['incident',{startMs:1000,endMs:2000}],['incident',later]]);
    f.controller.detach();
  }
});

test('a stale focused incident cannot crowd a valid routine clip out of a cold handoff', () => {
  for (const stale of ['expired','absent','replaced','cleared during lookup']) {
    const f=fixture(), opening=f.add('opening'), incident=f.add('incident'), regular=f.add('regular');
    const calls=[]; let ready=false, clearOnLookup=false;
    const q=createCaptionStartupHandoff({current:()=>true,ready:()=>ready,
      card:id=>{if(clearOnLookup){clearOnLookup=false; q.clear();} return f.cards.get(id);},
      enqueue:card=>calls.push(card.clipId)});
    q.offer(opening); q.offer(incident,{startMs:1000,endMs:2000});
    if(stale==='expired') incident.expiresAtMs=Date.now()-1;
    if(stale==='absent') f.cards.delete(incident.clipId);
    if(stale==='replaced') f.cards.set(incident.clipId,{...incident,signature:'replacement'});
    clearOnLookup=stale==='cleared during lookup';
    q.offer(regular); ready=true; q.flush();
    assert.deepEqual(calls,stale==='cleared during lookup'?[]:['opening','regular'],stale);
    f.controller.detach();
  }
});

test('slow preparation preserves first and latest for the real caption controller',async()=>{
 const f=fixture(),gate=deferred(),first=f.add('first'),middle=f.add('middle'),latest=f.add('latest');
 const originalRead=f.c.read;f.c.read=async(id,signal)=>{if(id==='first')await gate.promise;return originalRead(id,signal)};
 let ready=false;const handoff=createCaptionStartupHandoff({ready:()=>ready,current:()=>true,card:id=>f.cards.get(id),enqueue:card=>f.controller.enqueue(card)});
 handoff.offer(first);handoff.offer(middle);handoff.offer(latest);assert.equal(f.calls.read.length,0);ready=true;handoff.flush();handoff.flush();await tick();
 gate.resolve();await tick();await tick();assert.deepEqual(f.calls.read.map(x=>x.id),['first','latest']);f.controller.detach();
});

test('startup handoff checks current signed cards and clears on lifecycle changes',async()=>{
 for(const kind of ['clear','authority','expired','changed','missing']){
  const f=fixture(),a=f.add('a'),b=f.add('b');let ready=false,current=true;
  const q=createCaptionStartupHandoff({ready:()=>ready,current:()=>current,card:id=>f.cards.get(id),enqueue:card=>f.controller.enqueue(card)});
  q.offer(a);q.offer(b);if(kind==='clear')q.clear();if(kind==='authority')current=false;
  if(kind==='expired')a.expiresAtMs=Date.now()-1;if(kind==='changed')f.cards.set('a',{...a,signature:'new'});if(kind==='missing')f.cards.delete('a');
  ready=true;q.flush();await tick();assert.deepEqual(f.calls.read.map(x=>x.id),kind==='clear'||kind==='authority'?[]:['b'],kind);f.controller.detach();
 }
});

test('new arrivals replace regular startup pending but preserve focused pending',async()=>{
 for(const focused of [false,true]){
  const f=fixture(),gate=deferred(),a=f.add('a'),b=f.add('b'),c=f.add('c'),focus=f.add('focus');
  const read=f.c.read;f.c.read=async(id,signal)=>{if(id==='a')await gate.promise;return read(id,signal)};
  let ready=false;const q=createCaptionStartupHandoff({ready:()=>ready,current:()=>true,card:id=>f.cards.get(id),enqueue:card=>f.controller.enqueue(card)});
  q.offer(a);q.offer(b);ready=true;q.flush();if(focused)f.controller.enqueue(focus,{startMs:0,endMs:1000});q.offer(c);
  gate.resolve();await tick();await tick();assert.deepEqual(f.calls.read.map(x=>x.id),['a',focused?'focus':'c']);f.controller.detach();
 }
});

test('startup generation changes during card lookup cannot send old work',async()=>{
 const f=fixture(),a=f.add('a'),b=f.add('b');let ready=false,q;
 q=createCaptionStartupHandoff({ready:()=>ready,current:()=>true,card:id=>{if(id==='a')q.clear();return f.cards.get(id)},enqueue:card=>f.controller.enqueue(card)});
 q.offer(a);q.offer(b);ready=true;q.flush();await tick();assert.deepEqual(f.calls.read,[]);f.controller.detach();
});

test('a clip arriving synchronously during speech warm-up stays ahead of older pending work', async () => {
  const f = fixture();
  const first = f.add('first'), earlier = f.add('earlier'), newest = f.add('newest');
  let ready = false;
  const handoff = createCaptionStartupHandoff({
    ready: () => ready,
    current: () => true,
    card: id => f.cards.get(id),
    enqueue(card) {
      f.controller.enqueue(card);
      if (card === first) handoff.offer(newest);
    },
  });
  handoff.offer(first);
  handoff.offer(earlier);
  ready = true;
  handoff.flush();
  await tick();
  await tick();
  assert.deepEqual(f.calls.read.map(call => call.id), ['first', 'newest']);
  f.controller.detach();
});
