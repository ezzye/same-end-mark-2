import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { build } from 'esbuild';
import Module from 'node:module';
globalThis.crypto ??= webcrypto;
const built=await build({stdin:{contents:"export * from './src/live-audio-room';export * from './src/object-integrity'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/archive-source-hooks.cjs');mod.filename=process.cwd()+'/archive-source-hooks.cjs';mod.paths=Module._nodeModulePaths(process.cwd());mod._compile(built.outputFiles[0].text,mod.filename);
const {createLiveAudioRoom,verifyObjectBytes}=mod.exports;
const keys=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
const sourceKey=Buffer.from(await crypto.subtle.exportKey('raw',keys.publicKey)).toString('base64url');
const id=n=>Buffer.from(new Uint8Array(32).fill(n)).toString('base64url');
const map={timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000};
const object=(kind,sequence=0,duration=48000)=>({kind,sequence,bytes:new Uint8Array([kind==='init'?1:2,sequence+3]),mapping:{...map},...(kind==='media'?{fragment:{startTicks:(sequence-1)*48000,durationTicks:duration}}:{})});
function setup(extra={}) {
 const objects=[],terminals=[];
 const room=createLiveAudioRoom({selfId:'a',roomId:'r',sourceKey,iceServers:[],privateKey:keys.privateKey,send:()=>true,current:()=>true,canForward:()=>false,enableRenditions:true,now:()=>100000,
  onPublishedArchiveObject:(item,current)=>objects.push({item:{...item,bytes:item.bytes.slice()},current}),
  onArchiveTerminal:(group,m,init,last,state,current)=>terminals.push({group,map:m,init,last,state,current}),...extra});
 return {room,objects,terminals};
}
test('actual object engine emits exact legacy, aac96 and independent mono descriptors',async()=>{
 const s=setup();s.room.beginCapture(id(1));s.room.beginRendition('aac48mono',id(2));
 try{
  await s.room.publish(object('init')); await s.room.publishRendition('aac48mono',object('init'));
  await s.room.publish(object('media',1)); await s.room.publishRendition('aac48mono',object('media',1,12000));
  assert.deepEqual(s.objects.map(x=>x.item.group.profile),['legacy','aac96','aac48mono','legacy','aac96','aac48mono']);
  for(const {item,current} of s.objects){assert.equal(item.group.recordingId,id(1));assert.equal(item.group.epochId,item.group.profile==='aac48mono'?id(2):id(1));assert.ok(Object.isFrozen(item.group)&&Object.isFrozen(item.map)&&Object.isFrozen(item.descriptor));assert.equal(await verifyObjectBytes(item.bytes,item.descriptor),true);assert.equal(current(),true);}
  const legacy=s.objects.find(x=>x.item.group.profile==='legacy'&&x.item.descriptor.kind==='media').item.descriptor;
  const main=s.objects.find(x=>x.item.group.profile==='aac96'&&x.item.descriptor.kind==='media').item.descriptor;
  assert.equal(legacy.sha256,main.sha256); await s.room.finishRendition('aac48mono'); await s.room.finish();
  assert.deepEqual(s.terminals.map(x=>x.group.profile),['aac48mono','legacy','aac96']);
  assert.equal(s.terminals[0].last.durationTicks,12000); assert.equal(s.terminals[1].last.sequence,1);
 }finally{s.room.close()}
});
test('observer throws or refuses archive without rejecting successful live publication',async()=>{
 let calls=0;const s=setup({onPublishedArchiveObject:()=>{calls++;throw Error('archive full')},onArchiveTerminal:()=>{calls++;throw Error('archive full')}});
 try{s.room.beginCapture(id(1));await s.room.publish(object('init'));await s.room.publish(object('media',1));assert.equal(s.room.currentHead().state,'running');await s.room.finish();assert.equal(s.room.currentHead().state,'ended');assert.equal(calls,6);}finally{s.room.close()}
});
test('empty capture emits null terminal only when initialization exists',async()=>{
 const s=setup();try{s.room.beginCapture(id(1));await s.room.publish(object('init'));await s.room.finish();assert.equal(s.terminals.length,2);assert.ok(s.terminals.every(x=>x.last===null&&x.init.kind==='init'));}finally{s.room.close()}
 const t=setup();try{t.room.beginCapture(id(3));await t.room.finish();assert.equal(t.terminals.length,0);}finally{t.room.close()}
});
test('reentrant replacement invalidates old producer and does not mislabel new capture',async()=>{
 let room,oldCurrent;const seen=[];const s=setup({onPublishedArchiveObject:(item,current)=>{seen.push(item.group);if(!oldCurrent){oldCurrent=current;room.beginCapture(id(3));}}});room=s.room;
 try{room.beginCapture(id(1));await room.publish(object('init'));assert.equal(oldCurrent(),false);assert.deepEqual(seen.map(x=>[x.profile,x.recordingId]),[['legacy',id(1)]]);await room.publish(object('init'));assert.equal(seen.at(-1).recordingId,id(3));}finally{room.close()}
});
test('closing while source hashing is in progress emits no late archive hooks',async()=>{
 const s=setup(),subtle=crypto.subtle,native=subtle.digest,prior=Object.getOwnPropertyDescriptor(subtle,'digest');let release,entered;const gate=new Promise(r=>release=r),started=new Promise(r=>entered=r);let once=true;
 try{Object.defineProperty(subtle,'digest',{configurable:true,value:function(...args){const result=Reflect.apply(native,this,args);if(once){once=false;entered();return gate.then(()=>result)}return result;}});s.room.beginCapture(id(1));const pending=s.room.publish(object('init'));await started;s.room.close();release();await assert.rejects(pending);assert.equal(s.objects.length,0);assert.equal(s.terminals.length,0);}finally{release?.();if(prior)Object.defineProperty(subtle,'digest',prior);else delete subtle.digest;s.room.close()}
});
test('terminal waits for in-flight initialization and reports an empty capture',async()=>{
 const s=setup(),subtle=crypto.subtle,native=subtle.digest,prior=Object.getOwnPropertyDescriptor(subtle,'digest');let release,entered;const gate=new Promise(r=>release=r),started=new Promise(r=>entered=r);let once=true;
 try{Object.defineProperty(subtle,'digest',{configurable:true,value:function(...args){const result=Reflect.apply(native,this,args);if(once){once=false;entered();return gate.then(()=>result)}return result;}});s.room.beginCapture(id(1));const publishing=s.room.publish(object('init'));await started;const finishing=s.room.finish();assert.equal(s.terminals.length,0);release();await publishing;await finishing;assert.equal(s.objects.length,2);assert.equal(s.terminals.length,2);assert.ok(s.terminals.every(x=>x.last===null));}finally{release?.();if(prior)Object.defineProperty(subtle,'digest',prior);else delete subtle.digest;s.room.close()}
});
test('short primary and empty mono terminal report the actual last descriptor',async()=>{
 const s=setup();try{s.room.beginCapture(id(1));s.room.beginRendition('aac48mono',id(2));await s.room.publish(object('init'));await s.room.publishRendition('aac48mono',object('init'));await s.room.publish(object('media',1,12000));
  await assert.rejects(s.room.finishRendition('aac48mono'),/no media/);await s.room.finish();
  const mono=s.terminals.find(x=>x.group.profile==='aac48mono'),legacy=s.terminals.find(x=>x.group.profile==='legacy');assert.equal(mono.last,null);assert.equal(legacy.last.durationTicks,12000);
 }finally{s.room.close()}
});
test('restarting a mono rendition with the same identifier fences earlier producers',async()=>{
 const s=setup();try{s.room.beginCapture(id(1));s.room.beginRendition('aac48mono',id(2));await s.room.publishRendition('aac48mono',object('init'));
  const old=s.objects[0].current;assert.equal(old(),true);s.room.beginRendition('aac48mono',id(2));assert.equal(old(),false);await s.room.publishRendition('aac48mono',object('init'));assert.equal(s.objects[1].current(),true);
 }finally{s.room.close()}
});

test('history source drops a second immediate valid grant request despite retained contiguous media',async()=>{
 let now=100000;const replies=[];
 const s=setup({now:()=>now,send:(_id,raw)=>{const value=JSON.parse(raw);if(value.type==='live-audio-history-grant')replies.push(value);return true}});
 const req=(seq,nonce)=>JSON.stringify({type:'live-audio-history-request',version:1,requester:'viewer',nonce:id(nonce),query:{profile:'aac96',recordingId:id(1),epochId:id(1),fromSequence:seq}});
 const waitReply=async n=>{for(let i=0;i<100&&replies.length<n;i++)await new Promise(r=>setTimeout(r,1));assert.equal(replies.length,n)};
 try{
  s.room.beginCapture(id(1));await s.room.publish(object('init'));
  for(let n=1;n<=16;n++)await s.room.publish(object('media',n));
  s.room.attach('viewer');s.room.receive('viewer',JSON.stringify({type:'live-audio-hello',version:1}));
  s.room.receive('viewer',req(1,10));await waitReply(1);assert.equal(replies[0].media.length,8);
  s.room.receive('viewer',req(9,11));await new Promise(r=>setTimeout(r,20));assert.equal(replies.length,1);
  now+=251;s.room.receive('viewer',req(9,12));await waitReply(2);assert.equal(replies[1].media.length,8);
 }finally{s.room.close()}
});
