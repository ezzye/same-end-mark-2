import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({stdin:{contents:`export {createClipRenditionExperiment} from './src/clip-rendition-experiment';export {createSourceIdentity,randomKey} from './src/authority';export {signClipCard} from './src/clip-contract';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const url='data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64');let instance=0;
const load=()=>import(url+'#'+(++instance));
function clock(){let time=1000,next=1;const jobs=new Map();const add=(fn,ms,repeat)=>{const id=next++;jobs.set(id,{fn,at:time+ms,ms,repeat});return id};return {now:()=>time,timers:{setTimeout:(fn,ms)=>add(fn,ms,false),clearTimeout:id=>jobs.delete(id),setInterval:(fn,ms)=>add(fn,ms,true),clearInterval:id=>jobs.delete(id)},advance(ms){const end=time+ms;while(true){const first=[...jobs].sort((a,b)=>a[1].at-b[1].at)[0];if(!first||first[1].at>end)break;const [id,job]=first;time=job.at;if(job.repeat)job.at+=job.ms;else jobs.delete(id);job.fn()}time=end},get pending(){return jobs.size}}}
class FakeWorker{
 constructor(){this.listeners=new Map();this.sent=[];this.terminated=0}
 addEventListener(type,fn){const set=this.listeners.get(type)||new Set();set.add(fn);this.listeners.set(type,set)}
 removeEventListener(type,fn){this.listeners.get(type)?.delete(fn)}
 postMessage(data,transfer){this.sent.push({data,transfer})}
 terminate(){this.terminated++}
 emit(type,data){for(const fn of this.listeners.get(type)||[])fn(type==='message'?{data}:{})}
 get listenerCount(){return [...this.listeners.values()].reduce((n,s)=>n+s.size,0)}
}
async function fixture(){
 const api=await load(),t=clock(),identity=await api.createSourceIdentity(),parent=await api.signClipCard({type:'clip-card',version:'semk2-clip/1',roomId:'room',sourceKey:identity.publicKey,clipId:api.randomKey(),caption:'moment',issuedAtMs:0,expiresAtMs:120000,durationMs:1000,totalBytes:100000,objectCount:2,manifest:{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'application/vnd.same-end.clip+json',codecConfigId:'clip-manifest/1',lengthBytes:100,infoHash:'a'.repeat(40),sha256:'b'.repeat(64)}},identity.privateKey);
 let current=true,created=0;const workers=[];const owner=api.createClipRenditionExperiment(()=>{created++;const w=new FakeWorker();workers.push(w);return w},{now:t.now,timers:t.timers});
 const signal=new AbortController(),input={parent,manifestBytes:new Uint8Array(100),parts:[new Uint8Array(50000),new Uint8Array(50000)],signal:signal.signal,current:()=>current};
 const media=[{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'video/mp4; codecs="avc1.42E01E, mp4a.40.2"',codecConfigId:'small-video/1',bytes:new Uint8Array(10)},{kind:'media',track:'muxed',sequence:1,mediaStartMs:0,durationMs:1000,mime:'video/mp4; codecs="avc1.42E01E, mp4a.40.2"',codecConfigId:'small-video/1',bytes:new Uint8Array(10)}];
 return {api,t,owner,input,identity,signal,workers,media,get created(){return created},lose(){current=false}};
}

test('default global timers keep the browser receiver contract through setup and teardown',async()=>{
 const f=await fixture(),names=['setTimeout','clearTimeout','setInterval','clearInterval'];
 const native=Object.fromEntries(names.map(name=>[name,globalThis[name]]));
 try{
  // Window timer methods accept a global call, not an arbitrary options object.
  // Inject that receiver check: Node timers alone do not exercise this browser rule.
  for(const name of names)globalThis[name]=function(...args){assert.equal(this,undefined,`${name} received an options object`);return native[name](...args)};
  const api=await load(),worker=new FakeWorker();
  const owner=api.createClipRenditionExperiment(()=>worker,{now:f.t.now});
  const pending=owner.convert(f.input);
  assert.equal(worker.sent[0]?.data.type,'convert');
  worker.emit('message',{type:'unavailable'});
  assert.equal((await pending).reason,'unavailable');
  assert.equal(worker.terminated,1);assert.equal(worker.listenerCount,0);
 }finally{for(const name of names)globalThis[name]=native[name]}
});

test('one global slot, defensive copies, settled result and a later operation',async()=>{
 const f=await fixture(),pending=f.owner.convert(f.input),w=f.workers[0];
 assert.equal(w.sent[0].data.type,'convert');assert.notEqual(w.sent[0].data.parts[0],f.input.parts[0]);assert.notEqual(w.sent[0].transfer[1],f.input.parts[0].buffer);
 assert.equal((await f.owner.convert(f.input)).reason,'busy');
 const second=f.api.createClipRenditionExperiment(()=>{throw Error('must not launch')},{now:f.t.now,timers:f.t.timers});assert.equal((await second.convert(f.input)).reason,'busy');assert.equal(f.created,1);
 w.emit('message',{type:'result',objects:f.media,durationMs:1000});assert.equal((await pending).available,true);
 assert.equal(w.terminated,1);assert.equal(w.listenerCount,0);assert.equal(f.t.pending,0);assert.equal(f.input.parts[0].byteLength,50000);assert.equal(f.input.manifestBytes.byteLength,100);
 const next=f.owner.convert(f.input);assert.equal(f.created,2);f.workers[1].emit('message',{type:'unavailable'});assert.equal((await next).available,false);
});
test('abort before launch creates no worker; abort after launch waits for cancellation acknowledgement',async()=>{
 const f=await fixture();f.signal.abort();assert.equal((await f.owner.convert(f.input)).reason,'cancelled');assert.equal(f.created,0);
 const fresh=new AbortController(),p=f.owner.convert({...f.input,signal:fresh.signal}),w=f.workers[0];fresh.abort();assert.equal(w.sent.at(-1).data.type,'cancel');
 assert.equal((await f.owner.convert({...f.input,signal:new AbortController().signal})).reason,'busy');
 w.emit('message',{type:'result',objects:f.media,durationMs:1000});assert.equal(w.terminated,0);
 w.emit('message',{type:'cancelled'});assert.equal((await p).reason,'cancelled');assert.equal(w.terminated,1);assert.equal(f.t.pending,0);
});
test('missing cancel acknowledgement poisons the page and late messages cannot reopen it',async()=>{
 const f=await fixture(),p=f.owner.convert(f.input),w=f.workers[0];f.signal.abort();f.t.advance(1000);assert.equal((await p).reason,'cancel-unsettled');assert.equal(w.terminated,1);w.emit('message',{type:'cancelled'});
 assert.equal((await f.owner.convert({...f.input,signal:new AbortController().signal})).reason,'disabled');assert.equal(f.created,1);assert.equal(f.t.pending,0);
});
test('deadline, worker crash and malformed result each poison further operations',async()=>{
 for(const mode of ['timeout','error','messageerror','malformed']){const f=await fixture(),p=f.owner.convert(f.input),w=f.workers[0];if(mode==='timeout')f.t.advance(20000);else if(mode==='malformed')w.emit('message',{type:'result',objects:[],durationMs:1000});else w.emit(mode);
  assert.equal((await p).available,false);assert.equal(w.terminated,1);assert.equal(w.listenerCount,0);assert.equal((await f.owner.convert(f.input)).reason,'disabled');assert.equal(f.t.pending,0)}
});
test('expiry and current loss request cancel; settled old messages cannot alter a new operation',async()=>{
 for(const mode of ['expired','lost']){const f=await fixture();if(mode==='expired')f.t.advance(118950);const p=f.owner.convert(f.input),w=f.workers[0];if(mode==='lost')f.lose();f.t.advance(100);assert.equal(w.sent.at(-1).data.type,'cancel');w.emit('message',{type:'cancelled'});assert.equal((await p).available,false);assert.equal(w.listenerCount,0)}
 const f=await fixture(),one=f.owner.convert(f.input),old=f.workers[0],late=[...old.listeners.get('message')][0];old.emit('message',{type:'unavailable'});await one;const two=f.owner.convert(f.input),next=f.workers[1];late({data:{type:'result',objects:f.media,durationMs:1000}});assert.equal((await f.owner.convert(f.input)).reason,'busy');next.emit('message',{type:'unavailable'});await two;
});
test('input and output bounds fail without modifying original buffers',async()=>{
 const f=await fixture();assert.equal((await f.owner.convert({...f.input,parts:[new Uint8Array(3000001)]})).available,false);assert.equal(f.created,0);
 const {signature,...base}=f.input.parent;void signature;const oversized=await f.api.signClipCard({...base,totalBytes:3*1024*1024},f.identity.privateKey);
 assert.equal((await f.owner.convert({...f.input,parent:oversized})).available,false);assert.equal(f.created,0);
 const p=f.owner.convert(f.input),w=f.workers[0],bad=structuredClone(f.media);bad[1].bytes=new Uint8Array(2*1024*1024);w.emit('message',{type:'result',objects:bad,durationMs:1000});assert.equal((await p).available,false);assert.equal(f.input.parts[0].byteLength,50000);
});


test('throwing termination settles the caller and permanently disables further workers',async()=>{
 const f=await fixture(),p=f.owner.convert(f.input),w=f.workers[0];w.terminate=()=>{throw Error('terminate failed')};
 w.emit('message',{type:'result',objects:f.media,durationMs:1000});
 assert.equal((await p).reason,'teardown-failed');assert.equal((await f.owner.convert(f.input)).reason,'disabled');assert.equal(f.t.pending,0);
});


test('worker factory failure disables retries without stranding the page slot',async()=>{
 const f=await fixture(),broken=f.api.createClipRenditionExperiment(()=>{throw Error('factory failed')},{now:f.t.now,timers:f.t.timers});
 assert.equal((await broken.convert(f.input)).available,false);assert.equal((await f.owner.convert(f.input)).reason,'disabled');assert.equal(f.created,0);
});


test('fatal worker settlement poisons the page even while cancellation is pending',async()=>{
 const f=await fixture(),pending=f.owner.convert(f.input),worker=f.workers[0];f.signal.abort();
 worker.emit('message',{type:'fatal'});assert.equal((await pending).reason,'worker-unsettled');
 assert.equal((await f.owner.convert({...f.input,signal:new AbortController().signal})).reason,'disabled');assert.equal(f.created,1);
});

test('worker entry distinguishes uncertain initialization failure from a settled nonbenefit',async()=>{
 const {runInNewContext}=await import('node:vm');
 const {webcrypto,createHash}=await import('node:crypto');
 const {createRequire}=await import('node:module');
 const {Blob,Buffer}=await import('node:buffer');
 const {readFile}=await import('node:fs/promises');
 const {dirname}=await import('node:path');
 const stub=`
  export class BlobSource {constructor() {}}
  const video={async getCodec(){if(globalThis.simulate==='codec-pending'){globalThis.codecStarted=true;await globalThis.releaseCodec}return 'avc'},async getCodecParameterString(){return 'avc1.42E01E'},async getDisplayWidth(){return 320},async getDisplayHeight(){return 180},async getFirstTimestamp(){return 0},async computeDuration(){return 1}};
  export class Input {constructor(){const index=++globalThis.openInputs;this.video={...video,getFirstTimestamp:async()=>globalThis.simulate==='video-shift'&&index===3?.2:0}} async getVideoTracks(){return [this.video]} async getAudioTracks(){return []} async getTracks(){return [this.video]} async getFirstTimestamp(){return this.video.getFirstTimestamp()} async computeDuration(){return 1} dispose(){}}
  export class Mp4OutputFormat {constructor(options){this.options=options}}
  export class AppendOnlyStreamTarget {constructor(){}}
  export class Output {constructor(options){globalThis.outputCalls=(globalThis.outputCalls||0)+1;this.state='pending';this.format=options.format} async cancel(){this.state='canceled';if(globalThis.simulate==='cancel-pending')await globalThis.releaseOutput;if(globalThis.simulate==='cancel-fail')throw Error('release failed')}}
  export class Conversion {static async init({output}){globalThis.conversionCalls++;if(globalThis.simulate==='init-pending'){globalThis.initStarted=true;await globalThis.releaseInit}if(globalThis.simulate==='fail')throw Error('initialization failed');const c={isValid:true,discardedTracks:[],utilizedTracks:[video],state:'idle',async execute(){if(globalThis.simulate.startsWith('cancel-')){globalThis.executeStarted=true;await globalThis.releaseExecute;throw Error('stopped')}const b=t=>new Uint8Array([0,0,0,8,...Array.from(t,x=>x.charCodeAt(0))]);const o=output.format.options;o.onFtyp(b('ftyp'));o.onMoov(b('moov'));o.onMoof(b('moof'),0,0);o.onMdat(b('mdat'));c.state='done';output.state='finalized'},async cancel(){c.state='canceled';await output.cancel()}};return c}}
  export class EncodedPacketSink {} export class EncodedAudioPacketSource {} export class EncodedVideoPacketSource {}
  export const MP4={};`;
 const workerBundle=await build({entryPoints:['src/clip-rendition-experiment-worker.ts'],bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'controlled-mediabunny',setup(b){b.onLoad({filter:/clip-rendition-experiment-worker\.ts$/},async args=>{
  const source=await readFile(args.path,'utf8'),matches=[...source.matchAll(/\}catch\(error\)\{(?:if\(abort\.signal\.aborted\)return;)?const uncertain=/g)];
  assert.equal(matches.length,1,'worker diagnostic hook must match exactly once');
  const needle=matches[0][0],diagnostic=needle.replace('const uncertain=',"globalThis.workerDiagnostic=(String(error?.name||'Error')+': '+String(error?.message||'unknown')).replace(/[A-Za-z0-9_-]{43,}/g,'[redacted]').slice(0,160);const uncertain=");
  return {contents:source.replace(needle,diagnostic),loader:'ts',resolveDir:dirname(args.path)};
 });b.onResolve({filter:/^mediabunny$/},()=>({path:'stub',namespace:'controlled'}));b.onResolve({filter:/^\.\/clip-window-source$/},()=>({path:'remux',namespace:'controlled'}));b.onResolve({filter:/^\.\/clip-decode-qualification$/},()=>({path:'decode',namespace:'controlled'}));b.onLoad({filter:/.*/,namespace:'controlled'},args=>({contents:args.path==='decode'?"export async function qualifyClipDecode(){}":args.path==='remux'?"export async function remuxClipWindow(objects){if(globalThis.simulate==='remux-pending'){globalThis.remuxStarted=true;await globalThis.releaseRemux}return {objects,durationMs:1000,sourceStartMs:globalThis.simulate==='origin-positive'?10:globalThis.simulate==='origin-negative'?-10:0}}":stub,loader:'js'}))}}]});
 const hashesBundle=await build({stdin:{contents:"export {buildObjectInfo} from './src/object-integrity';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
 const {buildObjectInfo}=await import('data:text/javascript;base64,'+Buffer.from(hashesBundle.outputFiles[0].contents).toString('base64'));
 const api=await load(),identity=await api.createSourceIdentity(),now=Date.now(),clipId=api.randomKey(),roomId='room',sourceKey=identity.publicKey;
 const hash=(name,bytes)=>createHash(name).update(bytes).digest('hex');
 const desc=async(bytes,attrs)=>{const info=await buildObjectInfo(bytes);return {...attrs,lengthBytes:bytes.length,infoHash:hash('sha1',info.info),sha256:hash('sha256',bytes)}};
 const parts=[Uint8Array.of(1,2,3),Uint8Array.of(4,5,6,7)],common={track:'muxed',mime:'video/mp4; codecs="avc1.42E01E"',codecConfigId:'config'};
 const objects=[await desc(parts[0],{...common,kind:'init',sequence:0,mediaStartMs:0,durationMs:0}),await desc(parts[1],{...common,kind:'media',sequence:1,mediaStartMs:0,durationMs:1000})];
 const manifest=new TextEncoder().encode(JSON.stringify({version:'semk2-clip-manifest/1',roomId,sourceKey,clipId,objects}));
 const md=await desc(manifest,{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'application/vnd.same-end.clip+json',codecConfigId:'clip-manifest/1'});
 const parent=await api.signClipCard({type:'clip-card',version:'semk2-clip/1',roomId,sourceKey,clipId,caption:'moment',issuedAtMs:now,expiresAtMs:now+120000,durationMs:1000,totalBytes:7,objectCount:2,manifest:md},identity.privateKey);
 for(const [simulate,expected,phase] of [['fail','fatal','prepare'],['complete','unavailable','benefit'],['origin-positive','fatal','remux'],['origin-negative','fatal','remux'],['video-shift','fatal','remux']]){
  let resolveMessage;const posted=new Promise(resolve=>{resolveMessage=resolve}),scope={onmessage:null,postMessage:resolveMessage};
  const context={self:scope,crypto:webcrypto,TextEncoder,TextDecoder,AbortController,DOMException,Blob,Buffer,WritableStream,Uint8Array,ArrayBuffer,DataView,atob,btoa,setTimeout,clearTimeout,require:createRequire(import.meta.url),module:{exports:{}},exports:{},conversionCalls:0,openInputs:0,simulate};
  runInNewContext(workerBundle.outputFiles[0].text,context);
  scope.onmessage({data:{type:'convert',parent,manifest,parts}});
  let timer;const result=await Promise.race([posted,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('worker entry did not settle')),2000)})]).finally(()=>clearTimeout(timer));
  assert.equal(context.conversionCalls,1,`pre-conversion failure: ${context.workerDiagnostic??'unknown'}`);assert.equal(result.type,expected,`worker diagnostic: ${context.workerDiagnostic??'none'}`);assert.equal(result.failurePhase,phase);
 }
 for(const [simulate,expected] of [['cancel-pending','cancelled'],['cancel-fail','fatal']]){
  let releaseExecute,releaseOutput;const executeGate=new Promise(r=>releaseExecute=r),outputGate=new Promise(r=>releaseOutput=r),messages=[];
  const scope={onmessage:null,postMessage:m=>messages.push(m)};
  const context={self:scope,crypto:webcrypto,TextEncoder,TextDecoder,AbortController,DOMException,Blob,Buffer,WritableStream,Uint8Array,ArrayBuffer,DataView,atob,btoa,setTimeout,clearTimeout,require:createRequire(import.meta.url),module:{exports:{}},exports:{},conversionCalls:0,openInputs:0,simulate,releaseExecute:executeGate,releaseOutput:outputGate};
  runInNewContext(workerBundle.outputFiles[0].text,context);scope.onmessage({data:{type:'convert',parent,manifest,parts}});
  for(let i=0;i<200&&!context.executeStarted;i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(context.executeStarted,true);scope.onmessage({data:{type:'cancel'}});scope.onmessage({data:{type:'cancel'}});
  releaseExecute();await new Promise(r=>setTimeout(r,20));
  if(simulate==='cancel-pending')assert.deepEqual(messages,[],'acknowledged before encoder release');
  releaseOutput();for(let i=0;i<200&&!messages.length;i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(messages.length,1);assert.equal(messages[0].type,expected);assert.equal(messages.some(m=>m.type==='result'),false);
 }

 for(const [simulate,startKey,releaseKey,expected] of [['codec-pending','codecStarted','releaseCodec','cancelled'],['init-pending','initStarted','releaseInit','cancelled'],['remux-pending','remuxStarted','releaseRemux','fatal']]){
  let release;const gate=new Promise(r=>release=r),messages=[];
  const scope={onmessage:null,postMessage:m=>messages.push(m)};
  const context={self:scope,crypto:webcrypto,TextEncoder,TextDecoder,AbortController,DOMException,Blob,Buffer,WritableStream,Uint8Array,ArrayBuffer,DataView,atob,btoa,setTimeout,clearTimeout,require:createRequire(import.meta.url),module:{exports:{}},exports:{},conversionCalls:0,openInputs:0,simulate,[releaseKey]:gate};
  runInNewContext(workerBundle.outputFiles[0].text,context);scope.onmessage({data:{type:'convert',parent,manifest,parts}});
  for(let i=0;i<200&&!context[startKey];i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(context[startKey],true);scope.onmessage({data:{type:'cancel'}});await new Promise(r=>setTimeout(r,20));assert.deepEqual(messages,[],'acknowledged before pending work settled');
  release();for(let i=0;i<200&&!messages.length;i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(messages.length,1);assert.equal(messages[0].type,expected);assert.equal(messages.some(m=>m.type==='result'),false);
  if(simulate==='codec-pending'){assert.equal(context.outputCalls||0,0);assert.equal(context.conversionCalls,0)}
 }

});


test('only allowlisted worker failure phases reach the caller',async()=>{
 const f=await fixture(),one=f.owner.convert(f.input),worker=f.workers[0];worker.emit('message',{type:'unavailable',failurePhase:'audio',message:'private'});
 assert.deepEqual(await one,{available:false,reason:'unavailable',failurePhase:'audio'});
 const two=f.owner.convert(f.input),worker2=f.workers[1];worker2.emit('message',{type:'fatal',failurePhase:'unexpected/source'});
 assert.deepEqual(await two,{available:false,reason:'worker-unsettled'});assert.equal((await f.owner.convert(f.input)).reason,'disabled');
});
