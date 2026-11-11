// Controlled source/consumer boundaries. No browser, encoder or peer claim.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const b=await build({stdin:{contents:`export {StreamingAudioRemux} from './src/experimental-audio';export {EncodedPacket} from 'mediabunny';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,write:false,platform:'node',format:'esm'});
const {StreamingAudioRemux,EncodedPacket}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
const u=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b;},i=n=>{const b=Buffer.alloc(4);b.writeInt32BE(n);return b;};
const box=(name,...parts)=>{const b=Buffer.concat(parts);return Buffer.concat([u(b.length+8),Buffer.from(name),b]);},full=(name,flags,...parts)=>box(name,Buffer.from([0,(flags>>16)&255,(flags>>8)&255,flags&255]),...parts);
const init=()=>new Uint8Array(Buffer.concat([box('ftyp',Buffer.from('isom')),box('moov',full('mvhd',0,u(0),u(0),u(57600),u(0)),box('trak',full('tkhd',0,u(0),u(0),u(1)),box('edts',full('elst',0,u(1),u(0),i(2112),Buffer.from([0,1,0,0]))),box('mdia',full('mdhd',0,u(0),u(0),u(48000)),full('hdlr',0,u(0),Buffer.from('soun')))),box('mvex',full('trex',0,u(1),u(1),u(1024))))]));
const fragment=()=>new Uint8Array(Buffer.concat([box('moof',box('traf',full('tfhd',0,u(1)),full('tfdt',0,u(0)),full('trun',0,u(2)))),box('mdat',Buffer.from([1]))]));
const tick=()=>new Promise(r=>setTimeout(r,0)),meta={decoderConfig:{codec:'mp4a.40.2',sampleRate:48000,numberOfChannels:2,description:new Uint8Array([0x11,0x90])}};
function setup(onObject){const h=new StreamingAudioRemux({onObject});h.info.state='running';h.source={add:async()=>{}};h.output={finalize:async()=>{},cancel:async()=>{}};return h;}
async function emit(h,secondTimestamp=-1088/48000){
  assert.equal(h.tap(new EncodedPacket(new Uint8Array([1]),'key',-2112/48000,1024/48000,0),meta),true);
  assert.equal(h.tap(new EncodedPacket(new Uint8Array([2]),'key',secondTimestamp,1024/48000,1)),true);
  await tick();h.store('init',init());h.store('media',fragment());
}
{
  const got=[],h=setup(async o=>got.push(o));await emit(h);await h.finish();
  assert.equal(h.status().state,'finished');assert.deepEqual(got.map(x=>[x.kind,x.sequence]),[['init',0],['media',1]]);
  assert.equal(got[0].mapping.firstCommonTicks,-2112);assert.equal(got[1].fragment.durationTicks,2048);assert.throws(()=>h.getObjects(),/no retained snapshot/);
}
{
  const h=setup(async()=>{});await assert.rejects(emit(h,-1000/48000),/timing disagree/);h.cancel();assert.equal(h.status().state,'cancelled');
}
{
  const h=setup(async()=>{throw Error('consumer failed');});await emit(h);await tick();assert.equal(h.status().state,'failed');assert.match(h.status().detail,/consumer failed/);await h.finish();
}
{
  let release;const h=setup(()=>new Promise(r=>release=r));await emit(h);await tick();h.cancel();assert.equal(h.status().state,'cancelled');release();await tick();assert.equal(h.status().state,'cancelled');
}
console.log('streaming AAC mapping, delivery, mismatch, failure and cancellation checks passed');

import test from 'node:test';
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve}};
test('remux cleanup waits for actual output cancellation',async()=>{const gate=deferred(),h=setup(async()=>{});let state='started',complete=false;h.output={get state(){return state},cancel:async()=>{await gate.promise;state='canceled'}};h.cancel();const joined=h.whenCleanup(100).then(r=>{complete=true;return r});await tick();assert.equal(complete,false);gate.resolve();assert.equal((await joined).verified,true)});
test('remux media cancellation does not hide a pending delivered consumer',async()=>{const gate=deferred(),h=setup(()=>gate.promise);let state='started';h.output={get state(){return state},cancel:async()=>{state='canceled'}};await emit(h);await tick();h.cancel();const early=await h.whenCleanup(15);assert.equal(early.verified,false);assert.ok(early.pendingOperations>0);gate.resolve();const later=await h.whenCleanup(100);assert.equal(later.verified,true);assert.equal(early.verified,false)});
test('remux cancellation rejection and nonterminal output remain unverified',async()=>{const bad=setup(async()=>{});bad.output={state:'canceled',cancel:async()=>{throw Error('native release failed')}};bad.cancel();const rejected=await bad.whenCleanup(100);assert.equal(rejected.verified,false);assert.match(rejected.detail,/native release failed/);const pending=setup(async()=>{});pending.output={state:'started',cancel:async()=>{}};pending.cancel();assert.equal((await pending.whenCleanup(100)).verified,false)});
