// Controlled source ownership tests: fake AAC events and fake object storage; no encoded media.
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const result=await build({stdin:{contents:`export {createIndependentSource} from './src/independent-source'; export {verifyHeadV2} from './src/authority-v2';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'fake-aac',setup(b){b.onResolve({filter:/^\.\/experimental-audio$/},()=>({path:'aac',namespace:'fake'}));b.onLoad({filter:/.*/,namespace:'fake'},()=>({contents:`export class StreamingAudioRemux { constructor({onObject}) {this.onObject=onObject;this.result={state:'finished'};} emit(value){return this.onObject(value);} status(){return this.result;} async whenSettled(){return this.result;} cancel(){} }`,loader:'js'}));}}]});
const {createIndependentSource,verifyHeadV2}=await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`);
const map={timescale:48000,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000,editMediaTimeTicks:0,movieTimescale:1000};
const bytes=new Uint8Array([1,2,3]);
const mux=(kind,sequence)=>({kind,sequence,track:'muxed',bytes,mime:'video/mp4; codecs="avc1.42E01E"',codecConfigId:'fixture',mediaStartMs:sequence*1000,durationMs:kind==='init'?0:1000});
const timing=sequence=>({sequence,mapping:map,fragment:{startTicks:sequence*48000,durationTicks:48000}});
const audio=(kind,sequence)=>({kind,sequence,bytes,mapping:map,...(kind==='media'?{fragment:{startTicks:sequence*48000,durationTicks:48000}}:{})});
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const bound=async(promise)=>{let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('controlled operation timed out')),2000);})]);}finally{clearTimeout(timer);}};
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
async function fixture(){
  const pair=await crypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']);
  const sourceKey=Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url');
  const heads=[],errors=[],abort=new AbortController();let held;
  const engine={put:async input=>{if(held && input.track==='muxed' && input.kind==='media' && input.sequence===2){held.entered.resolve();await held.gate.promise;}const {bytes,...rest}=input;return {...rest,lengthBytes:bytes.length,sha256:'b'.repeat(64),infoHash:'a'.repeat(40)};}};
  const source=createIndependentSource({engine,roomId:'room',sourceKey,privateKey:pair.privateKey,epochId:'A'.repeat(43),roomExpiresAtMs:Date.now()+120000,iceServers:[],signal:abort.signal,isCurrent:()=>true,sendHead:h=>heads.push(h),onError:e=>errors.push(e.message)});
  await source.audio.emit(audio('init',0));await source.audio.emit(audio('media',1));await source.onMuxedObject(mux('init',0));await source.onMuxedObject(mux('media',1));await source.onMuxedTimingObject(timing(1));await source.ready;
  async function verify(){let previous;for(const head of heads)previous=await verifyHeadV2(head,'room',sourceKey,previous);return previous;}
  await verify();
  return {source,heads,errors,abort,verify,hold(){held={entered:deferred(),gate:deferred()};return held;}};
}
test('held later picture put cannot grow a signed terminal head after capture end',async()=>{
  const f=await fixture();const h=f.hold();let pending;
  try {await f.source.onMuxedObject(mux('media',2));pending=f.source.onMuxedTimingObject(timing(2));void pending.catch(()=>{});await bound(h.entered.promise);
    f.source.audio.result={state:'cancelled'};await f.source.finish({videoState:'cancelled',captureEnded:true});const terminal=await f.verify();assert.equal(terminal.tracks.audio.state,'ended');assert.equal(terminal.tracks.muxed.state,'ended');assert.equal(terminal.tracks.muxed.media.at(-1).sequence,1);assert.equal(f.source.stats().discardedUnadvertised,1);
    const count=f.heads.length;h.gate.resolve();await assert.rejects(pending,/became terminal/);await tick();assert.equal(f.heads.length,count);assert.equal(f.source.stats().muxedObjects,1);await assert.rejects(f.source.onMuxedObject(mux('media',3)),/terminal/);
    await f.source.finish({videoState:'failed'});assert.equal(f.heads.length,count);await f.verify();
  }finally{h.gate.resolve();if(pending)await pending.catch(()=>{});f.source.close();}
});
for(const [audioState,videoState,expectedAudio,expectedVideo] of [['failed','finished','error','ended'],['finished','failed','ended','error']])test(`both tracks terminate when audio=${audioState} video=${videoState}`,async()=>{
  const f=await fixture();try{f.source.audio.result={state:audioState};await f.source.finish({videoState});const last=await f.verify(),count=f.heads.length;assert.equal(last.tracks.audio.state,expectedAudio);assert.equal(last.tracks.muxed.state,expectedVideo);assert(f.errors.length>0);await f.source.finish({videoState});assert.equal(f.heads.length,count);}finally{f.source.close();}
});
test('session Leave while signing prevents a later head',async()=>{
  const f=await fixture(),original=globalThis.crypto,property=Object.getOwnPropertyDescriptor(globalThis,'crypto'),entered=deferred(),gate=deferred();let pending;
  const subtle=new Proxy(original.subtle,{get(target,key){if(key==='sign')return async(...args)=>{entered.resolve();await gate.promise;return target.sign(...args);};const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;}});
  try{Object.defineProperty(globalThis,'crypto',{configurable:true,value:{subtle}});pending=f.source.heartbeat();void pending.catch(()=>{});await bound(entered.promise);const count=f.heads.length;f.abort.abort();f.source.close();gate.resolve();await assert.rejects(pending,/cancel/i);await tick();assert.equal(f.heads.length,count);}
  finally{gate.resolve();if(pending)await pending.catch(()=>{});Object.defineProperty(globalThis,'crypto',property);f.source.close();}
});
test('picture error while a later put is held preserves the advertised error through finish',async()=>{
  const f=await fixture(),h=f.hold();let pending;
  try{await f.source.onMuxedObject(mux('media',2));pending=f.source.onMuxedTimingObject(timing(2));void pending.catch(()=>{});await bound(h.entered.promise);
    f.source.onMuxedTimingError(Error('controlled timing failure'));await f.source.finish({videoState:'failed'});assert.deepEqual(f.errors,['controlled timing failure']);const last=await f.verify();assert.equal(last.tracks.muxed.state,'error');assert.equal(last.tracks.audio.state,'ended');assert.equal(last.tracks.muxed.media.at(-1).sequence,1);const count=f.heads.length;
    h.gate.resolve();await assert.rejects(pending,/became terminal/);await tick();assert.equal(f.heads.length,count);assert.equal(f.source.stats().muxedObjects,1);await f.verify();
  }finally{h.gate.resolve();if(pending)await pending.catch(()=>{});f.source.close();}
});
test('validated terminal audio-only object is never signed as picture',async()=>{
  const f=await fixture();try{
    await f.source.onMuxedObject(mux('media',2));const before=f.heads.length;
    await f.source.onMuxedTerminalAudioOnly(2);assert.equal(f.heads.length,before);assert.equal(f.source.stats().pendingObjects,0);assert.equal(f.source.stats().discardedUnadvertised,1);
    await assert.rejects(f.source.onMuxedObject(mux('media',3)),/terminal/);
    await assert.rejects(f.source.onMuxedTimingObject(timing(2)),/terminal/);
    await assert.rejects(f.source.onMuxedTerminalAudioOnly(2),/Invalid terminal/);
    await f.source.finish({videoState:'finished'});const last=await f.verify();assert.equal(last.tracks.muxed.state,'ended');assert.equal(last.tracks.audio.state,'ended');assert.equal(last.tracks.muxed.media.at(-1).sequence,1);
  }finally{f.source.close();}
});
test('terminal omission rejects missing, out of order, or multiple pending objects',async()=>{
  const f=await fixture();try{
    await assert.rejects(f.source.onMuxedTerminalAudioOnly(2),/Invalid terminal/);
    await f.source.onMuxedObject(mux('media',3));await assert.rejects(f.source.onMuxedTerminalAudioOnly(3),/Invalid terminal/);
    await f.source.onMuxedObject(mux('media',2));await assert.rejects(f.source.onMuxedTerminalAudioOnly(2),/Invalid terminal/);
    f.source.close();await assert.rejects(f.source.onMuxedTerminalAudioOnly(2),/cancel/i);
  }finally{f.source.close();}
});
test('terminal omission cannot overtake a held picture store',async()=>{
  const f=await fixture(),h=f.hold();let pending;
  try{await f.source.onMuxedObject(mux('media',2));pending=f.source.onMuxedTimingObject(timing(2));void pending.catch(()=>{});await bound(h.entered.promise);
    await f.source.onMuxedObject(mux('media',3));await assert.rejects(f.source.onMuxedTerminalAudioOnly(3),/Invalid terminal/);
    h.gate.resolve();await bound(pending);await f.source.onMuxedTerminalAudioOnly(3);await f.source.finish({videoState:'finished'});const head=await f.verify();assert.equal(head.tracks.muxed.media.at(-1).sequence,2);assert.equal(head.tracks.muxed.state,'ended');
  }finally{h.gate.resolve();if(pending)await pending.catch(()=>{});f.source.close();}
});
test('finalization failure leaves candidate unadvertised and picture failed',async()=>{
  const f=await fixture();try{await f.source.onMuxedObject(mux('media',2));
    // The classifier/guard may see a candidate, but only successful native finalization authorizes omission.
    await f.source.finish({videoState:'failed'});const last=await f.verify();assert.equal(last.tracks.muxed.state,'error');assert.equal(last.tracks.muxed.media.at(-1).sequence,1);assert.equal(f.source.stats().discardedUnadvertised,1);
    await assert.rejects(f.source.onMuxedTerminalAudioOnly(2),/Invalid terminal/);
  }finally{f.source.close();}
});
