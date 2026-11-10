import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';
import {webcrypto} from 'node:crypto';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const out=await build({stdin:{contents:"export {createObjectPeerEngine} from './src/peer-engine'; export {createClipViewer} from './src/clip-viewer'; export {AdaptiveDeliveryPolicy} from './src/adaptive-delivery'",resolveDir:process.cwd(),sourcefile:'integrated-test.ts',loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/peer-cancel-bundle.cjs');mod.filename=process.cwd()+'/peer-cancel-bundle.cjs';mod.paths=Module._nodeModulePaths(process.cwd());mod._compile(out.outputFiles[0].text,mod.filename);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let i=0;i<200;i++){if(fn())return;await pause(5)}throw Error('fixture timeout')}
async function fixture(pieceWindow=1,onDelivery){
 const pcs=[],received=[];let heldAck,onRequest,mutate;
 class Channel{constructor(label){this.label=label;this.readyState='open';this.bufferedAmount=0;this.ordered=true;this.maxRetransmits=null;this.maxPacketLifeTime=null;this.sent=[]}
  send(data){if(mutate && !this.requester && this.label==='slot-0' && data instanceof Uint8Array)data=mutate(data);this.sent.push(data);if(this.label==='slot-0' && this.requester && data instanceof Uint8Array && data[4]===0 && data[9]===6)onRequest?.();if(typeof data==='string'&&this.label==='control'&&JSON.parse(data).op==='OPEN_ACK'&&!heldAck){heldAck=()=>this.peer.onmessage?.({data});return}queueMicrotask(()=>this.peer.onmessage?.({data:typeof data==='string'?data:data.slice().buffer}))}
  close(){this.readyState='closed'} }
 class PC{constructor(){this.channels=[];this.signalingState='stable';this.sctp={maxMessageSize:16384};this.closed=false;pcs.push(this)}createDataChannel(label){const c=new Channel(label);this.channels.push(c);return c}async createOffer(){return {type:'offer',sdp:'x'}}async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}close(){this.closed=true}}
 globalThis.RTCPeerConnection=PC;
 const opts=id=>({selfId:id,roomId:'room',iceServers:[],sendSignal(){},onState(){},chatAllowed:()=>true,onChatMessage:(_id,m)=>received.push(m)});
 const reader=mod.exports.createObjectPeerEngine({...opts('a'),pieceWindow,onDelivery},'muxed'),writer=mod.exports.createObjectPeerEngine({...opts('b'),pieceWindow},'muxed');
 await writer.connect('a',false);await reader.connect('b',true);
 for(const c of pcs[1].channels){c.requester=true;const remote=new Channel(c.label);c.peer=remote;remote.peer=c;pcs[0].channels.push(remote);pcs[0].ondatachannel({channel:remote})}
 const bytes=new Uint8Array(50000).map((_,i)=>i%251);
 const d=await writer.put({kind:'media',track:'muxed',sequence:1,mediaStartMs:0,durationMs:1,mime:'video/mp4',codecConfigId:'x',bytes});
 let second;
 return {reader,writer,pcs,d,bytes,received,ack:()=>heldAck?.(),hasAck:()=>!!heldAck,onRequest:fn=>{onRequest=fn},mutate:fn=>{mutate=fn},async addSecond(){second=mod.exports.createObjectPeerEngine({...opts('c'),pieceWindow},'muxed');await second.connect('a',false);await reader.connect('c',true);for(const c of pcs[3].channels){c.requester=true;const remote=new Channel(c.label);c.peer=remote;remote.peer=c;pcs[2].channels.push(remote);pcs[2].ondatachannel({channel:remote})}await second.put({kind:'media',track:'muxed',sequence:1,mediaStartMs:0,durationMs:1,mime:'video/mp4',codecConfigId:'x',bytes})},close(){reader.close();writer.close();second?.close()}};
}

test('remote delivery is observed without a UI progress listener and cache is zero',async()=>{
 const seen=[],f=await fixture(1,e=>{seen.push(e);if(e.kind==='progress')throw Error('observer failure')});try{
  const pending=f.reader.fetch(f.d,['b']);await until(f.hasAck);f.ack();assert.deepEqual(await pending,f.bytes);
  const first=seen.filter(e=>e.id===1);assert.deepEqual(first.map(e=>e.kind),['start','remote-start','progress','progress','progress','progress','complete']);
  assert.deepEqual(first.filter(e=>e.kind==='progress').map(e=>e.remoteVerifiedBytes),[16384,32768,49152,50000]);
  assert(first.every(e=>e.expectedBytes===50000&&Number.isFinite(e.atMs)&&e.atMs>=e.startedAtMs));
  assert(first.every((e,i)=>!i||e.atMs>=first[i-1].atMs));
  await f.reader.fetch(f.d,['b']);const cached=seen.filter(e=>e.id===2);assert.deepEqual(cached.map(e=>e.kind),['start','complete']);assert.equal(cached[1].remoteVerifiedBytes,0);
 }finally{f.close()}
});
test('full object hash failure never completes',async()=>{
 const seen=[],f=await fixture(1,e=>seen.push(e));try{const pending=f.reader.fetch({...f.d,sha256:'0'.repeat(64)},['b']);pending.catch(()=>{});await until(f.hasAck);f.ack();await assert.rejects(pending,/object hash mismatch/);const events=seen.filter(e=>e.id===1);assert.equal(events.at(-1).kind,'failed');assert.equal(events.at(-1).remoteVerifiedBytes,50000);assert(!events.some(e=>e.kind==='complete'));}finally{f.close()}
});
test('aborted stale digest cannot emit progress or completion',async()=>{
 const seen=[],f=await fixture(1,e=>seen.push(e)),native=globalThis.crypto;let release,started=false;const gate=new Promise(r=>release=r);
 Object.defineProperty(globalThis,'crypto',{configurable:true,value:{randomUUID:()=>native.randomUUID(),getRandomValues:a=>native.getRandomValues(a),subtle:{digest:async(algorithm,bytes)=>{if(algorithm==='SHA-1'&&bytes.byteLength===16384){started=true;await gate}return native.subtle.digest(algorithm,bytes)}}}});
 try{const ac=new AbortController(),pending=f.reader.fetch(f.d,['b'],ac.signal);pending.catch(()=>{});await until(f.hasAck);f.ack();await until(()=>started);ac.abort();await assert.rejects(pending,e=>e.name==='AbortError');release();await pause(50);assert.deepEqual(seen.filter(e=>e.id===1).map(e=>e.kind),['start','remote-start','failed']);assert(seen.filter(e=>e.id===1).every(e=>e.remoteVerifiedBytes===0));}finally{release();Object.defineProperty(globalThis,'crypto',{configurable:true,value:native});f.close()}
});
test('corrupt remote piece emits no verified bytes',async()=>{
 const seen=[],f=await fixture(1,e=>seen.push(e));try{let corrupted=false,body=false;f.mutate(data=>{if(!corrupted&&body&&data[4]===0&&data.length>5){data=data.slice();data[5]^=255;corrupted=true}if(data[4]===0&&data[9]===7)body=true;return data});const pending=f.reader.fetch(f.d,['b']);pending.catch(()=>{});await until(f.hasAck);f.ack();await assert.rejects(pending,/piece hash mismatch/);assert(corrupted);assert(!seen.some(e=>e.kind==='progress'||e.kind==='complete'));assert.equal(seen.at(-1).kind,'failed');}finally{f.close()}
});

test('duplicate pieces and path changes preserve unique cumulative bytes and monotonic milliseconds',async()=>{
 const output=await build({entryPoints:['src/peer-delivery-observer.ts'],bundle:true,platform:'node',format:'cjs',write:false});const m=new Module(process.cwd()+'/delivery-bundle.cjs');m.filename=process.cwd()+'/delivery-bundle.cjs';m._compile(output.outputFiles[0].text,m.filename);const events=[],tracker=m.exports.createDeliveryObserver(e=>events.push(e));
 const transfer=tracker.start(30);transfer.piece(0,10);transfer.piece(0,10);await pause(20);tracker.resetPath();transfer.piece(1,20);transfer.complete();transfer.piece(2,5);transfer.fail();
 assert.deepEqual(events.map(e=>e.kind),['start','progress','path-reset','progress','complete']);assert.deepEqual(events.map(e=>e.remoteVerifiedBytes),[0,10,10,30,30]);assert.equal(events[2].pathEpoch,events[1].pathEpoch+1);assert(events[2].atMs-events[0].atMs>=10);assert(events.every(e=>e.id===1&&e.atMs>=e.startedAtMs));
});

test('disabled and overloaded observation never block fetch bookkeeping',async()=>{
 const output=await build({entryPoints:['src/peer-delivery-observer.ts'],bundle:true,platform:'node',format:'cjs',write:false});const filename=process.cwd()+'/delivery-overload.cjs',m=new Module(filename);m.filename=filename;m._compile(output.outputFiles[0].text,filename);
 const silent=m.exports.createDeliveryObserver();const a=silent.start(10),b=silent.start(10);assert.equal(a,b);a.piece(0,10);a.complete();silent.resetPath();
 const events=[],tracker=m.exports.createDeliveryObserver(e=>events.push(e)),pending=Array.from({length:128},()=>tracker.start(10));const overflow=tracker.start(10);overflow.piece(0,10);overflow.complete();assert.equal(events.length,128);pending[0].complete();const resumed=tracker.start(10);assert.equal(events.at(-1).kind,'start');assert.equal(events.at(-1).id,129);resumed.fail();pending.slice(1).forEach(x=>x.fail());
});

test('pre-aborted fetch preserves capacity estimate; true failed transfer still penalizes it',async()=>{
 const out=await build({entryPoints:['src/adaptive-delivery.ts'],bundle:true,platform:'node',format:'cjs',write:false});const m=new Module(process.cwd()+'/policy-bundle.cjs');m.filename=process.cwd()+'/policy-bundle.cjs';m._compile(out.outputFiles[0].text,m.filename);const policy=new m.exports.AdaptiveDeliveryPolicy(),sink=policy.generationSink(),seen=[],f=await fixture(1,e=>{seen.push(e);sink.consume(e)});
 try{const first=f.reader.fetch(f.d,['b']);await until(f.hasAck);f.ack();assert.deepEqual(await first,f.bytes);const before=policy.snapshot(performance.now());assert(before.estimatedBytesPerSecond>0&&before.confidence>0);const events=seen.length,traffic=f.pcs[1].channels.reduce((n,c)=>n+c.sent.length,0),abort=new AbortController();abort.abort();await assert.rejects(f.reader.fetch(f.d,['b'],abort.signal),e=>e.name==='AbortError');const after=policy.snapshot(performance.now());assert.equal(seen.length,events,'pre-aborted fetch emitted delivery evidence');assert.equal(f.pcs[1].channels.reduce((n,c)=>n+c.sent.length,0),traffic,'pre-aborted fetch sent network messages');assert.equal(after.estimatedBytesPerSecond,before.estimatedBytesPerSecond);assert.equal(after.confidence,before.confidence);
  await assert.rejects(f.reader.fetch({...f.d,sha256:'0'.repeat(64)},['b']),/object hash mismatch/);const failed=policy.snapshot(performance.now());assert.equal(seen.at(-1).kind,'failed');assert(failed.estimatedBytesPerSecond<=after.estimatedBytesPerSecond*.5,'true failure must not retain the prior rate');assert.equal(failed.confidence,0);
 }finally{f.close()}
});


test('viewer critical-audio hold cancels started peer fetch without training or refund, while critical blocks video',async()=>{
 const policy=new mod.exports.AdaptiveDeliveryPolicy(),sink=policy.generationSink(),seen=[],f=await fixture(1,e=>{seen.push(e);sink.consume(e)});let signal;
 const now=performance.now(),start=Math.max(0,now-20),end=Math.max(start+1,now-10);sink.consume({kind:'start',id:0,pathEpoch:1,atMs:start,startedAtMs:start,expectedBytes:100000,remoteVerifiedBytes:0});sink.consume({kind:'complete',id:0,pathEpoch:1,atMs:end,startedAtMs:start,expectedBytes:100000,remoteVerifiedBytes:100000});policy.setLiveAudio({required:true,atMs:performance.now(),bufferSeconds:4,stalled:false});
 const video=new EventTarget();Object.assign(video,{classList:{add(){},remove(){}},pause(){},load(){},getAttribute(){return null},removeAttribute(){}});const card={clipId:'x',totalBytes:50000,expiresAtMs:Date.now()+60000,manifest:{lengthBytes:100}};
 const viewer=mod.exports.createClipViewer({cards:()=>[card],has:()=>false,available:()=>1,download:async(_id,s)=>{signal=s;return [await f.reader.fetch(f.d,['b'],s)]},delivery:()=>policy,current:()=>true,video,status(){},transfer(){},changed(){}});
 try{const before=policy.snapshot(performance.now());assert(before.estimatedBytesPerSecond>0&&before.confidence>0);viewer.start('highlights');await until(()=>f.hasAck()&&signal);const charged=policy.snapshot(performance.now());assert(charged.usedBytes>=50100);policy.setLiveAudio({required:true,atMs:performance.now(),bufferSeconds:0,stalled:true});viewer.setAutomaticHeld(true);f.ack();await until(()=>seen.some(e=>e.kind==='cancelled'));const after=policy.snapshot(performance.now());assert.equal(after.estimatedBytesPerSecond,before.estimatedBytesPerSecond);assert.equal(after.confidence,before.confidence);assert(after.usedBytes>=charged.usedBytes,'started admission must stay charged');const denied=policy.decide({kind:'video',bytes:100,local:false,atMs:performance.now()});assert.equal(denied.allowed,false);assert.match(denied.reason,/live-audio/);policy.setLiveAudio({required:true,atMs:performance.now(),bufferSeconds:4,stalled:false});const healthy=policy.decide({kind:'video',bytes:100,local:false,atMs:performance.now()});assert.equal(healthy.allowed,true)}finally{viewer.stop();f.close()}
});
test('a peer failure racing a critical-audio hold retains the failure penalty',async()=>{
 const policy=new mod.exports.AdaptiveDeliveryPolicy(),sink=policy.generationSink(),seen=[],f=await fixture(1,e=>{seen.push(e);sink.consume(e)});let signal;
 const now=performance.now(),start=Math.max(0,now-20),end=Math.max(start+1,now-10);sink.consume({kind:'start',id:0,pathEpoch:1,atMs:start,startedAtMs:start,expectedBytes:100000,remoteVerifiedBytes:0});sink.consume({kind:'complete',id:0,pathEpoch:1,atMs:end,startedAtMs:start,expectedBytes:100000,remoteVerifiedBytes:100000});policy.setLiveAudio({required:true,atMs:performance.now(),bufferSeconds:4,stalled:false});
 const video=new EventTarget();Object.assign(video,{classList:{add(){},remove(){}},pause(){},load(){},getAttribute(){return null},removeAttribute(){}});const card={clipId:'x',totalBytes:50000,expiresAtMs:Date.now()+60000,manifest:{lengthBytes:100}};
 const viewer=mod.exports.createClipViewer({cards:()=>[card],has:()=>false,available:()=>1,download:async(_id,s)=>{signal=s;return [await f.reader.fetch(f.d,['b'],s)]},delivery:()=>policy,current:()=>true,video,status(){},transfer(){},changed(){}});
 try{const before=policy.snapshot(performance.now());viewer.start('highlights');await until(()=>f.hasAck()&&signal);f.reader.closePeer('b');policy.setLiveAudio({required:true,atMs:performance.now(),bufferSeconds:0,stalled:true});viewer.setAutomaticHeld(true);await until(()=>seen.some(e=>e.kind==='failed'));assert(!seen.some(e=>e.kind==='cancelled'));const after=policy.snapshot(performance.now());assert.equal(after.confidence,0);assert(after.estimatedBytesPerSecond<=before.estimatedBytesPerSecond/2)}finally{viewer.stop();f.close()}
});
test('already-aborted active fetch remains a failure when critical hold follows',async()=>{
 const policy=new mod.exports.AdaptiveDeliveryPolicy(),sink=policy.generationSink(),seen=[],f=await fixture(1,e=>{seen.push(e);sink.consume(e)});let signal;
 const now=performance.now(),start=Math.max(0,now-20),end=Math.max(start+1,now-10);sink.consume({kind:'start',id:0,pathEpoch:1,atMs:start,startedAtMs:start,expectedBytes:100000,remoteVerifiedBytes:0});sink.consume({kind:'complete',id:0,pathEpoch:1,atMs:end,startedAtMs:start,expectedBytes:100000,remoteVerifiedBytes:100000});policy.setLiveAudio({required:true,atMs:performance.now(),bufferSeconds:4,stalled:false});
 const video=new EventTarget();Object.assign(video,{classList:{add(){},remove(){}},pause(){},load(){},getAttribute(){return null},removeAttribute(){}});const card={clipId:'x',totalBytes:50000,expiresAtMs:Date.now()+60000,manifest:{lengthBytes:100}};const viewer=mod.exports.createClipViewer({cards:()=>[card],has:()=>false,available:()=>1,download:async(_id,s)=>{signal=s;return [await f.reader.fetch(f.d,['b'],s)]},delivery:()=>policy,current:()=>true,video,status(){},transfer(){},changed(){}});
 try{const before=policy.snapshot(performance.now());viewer.start('highlights');await until(()=>f.hasAck()&&signal);viewer.stop();assert(signal.aborted);viewer.setAutomaticHeld(true);f.ack();await until(()=>seen.some(e=>e.kind==='failed'));assert(!seen.some(e=>e.kind==='cancelled'));const after=policy.snapshot(performance.now());assert.equal(after.confidence,0);assert(after.estimatedBytesPerSecond<=before.estimatedBytesPerSecond/2)}finally{viewer.stop();f.close()}
});

test('actual peer requests emit remote-start before transfer, while an authenticated local cache hit does not',async()=>{
 const events=[],f=await fixture(1,e=>events.push(e));let pending;try{pending=f.reader.fetch(f.d,['b']);await until(f.hasAck);assert.equal(events.filter(e=>e.kind==='remote-start').length,1);assert.equal(events.find(e=>e.kind==='remote-start').remoteVerifiedBytes,0);f.ack();assert.deepEqual(await pending,f.bytes);const before=events.length;assert.deepEqual(await f.reader.fetch(f.d,['b']),f.bytes);assert.deepEqual(events.slice(before).map(e=>e.kind),['start','complete']);assert.equal(events.at(-1).remoteVerifiedBytes,0);}finally{f.close();if(pending)await pending.catch(()=>{});}
});
