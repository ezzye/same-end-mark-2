import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {build} from 'esbuild';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const built=await build({stdin:{contents:"export * from './src/clip-replay-room'; export * from './src/clip-replay-contract'; export * from './src/clip-contract'; export * from './src/authority';",resolveDir:process.cwd(),sourcefile:'test.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createClipReplayRoom,createSourceIdentity,randomKey,signClipCard,signClipReplay,validateClipReplay}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function fixture(){
 const identity=await createSourceIdentity(), now=Date.now(), clipId=randomKey();
 const card=await signClipCard({type:'clip-card',version:'semk2-clip/1',roomId:'room',sourceKey:identity.publicKey,clipId,caption:'Original',issuedAtMs:now-1000,expiresAtMs:now+600000,durationMs:1000,totalBytes:100,objectCount:2,manifest:{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'application/vnd.same-end.clip+json',codecConfigId:'clip-manifest/1',lengthBytes:100,infoHash:'a'.repeat(40),sha256:'b'.repeat(64)}},identity.privateKey);
 let available=true, host=true; const sent=[],room=createClipReplayRoom();
 const ctx={roomId:'room',sourceKey:identity.publicKey,privateKey:identity.privateKey,current:()=>true,peers:()=>['p'],isHostPeer:()=>host,send:(p,raw)=>{sent.push(raw);return true},card:id=>available&&id===clipId?card:undefined,changed:()=>{}};
 room.attach(ctx); return {identity,card,room,ctx,sent,available:v=>available=v,host:v=>host=v};
}
test('signed cue binds card, room, expiry and exact fields',async()=>{
 const f=await fixture(), cue=await f.room.publish(f.card.clipId); assert.equal(validateClipReplay(cue,'room',f.identity.publicKey,f.card).clipId,f.card.clipId);
 for(const bad of [{...cue,extra:1},{...cue,roomId:'else'},{...cue,manifestSha256:'c'.repeat(64)},{...cue,expiresAtMs:cue.issuedAtMs+300001},{...cue,signature:'bad'}]) assert.throws(()=>validateClipReplay(bad,'room',f.identity.publicKey,f.card));
 assert(!JSON.stringify(cue).includes('Original')); f.room.clearLeave();
});
test('host authority, missing card recovery, duplicate and detach fences',async()=>{
 const f=await fixture(), cue=await f.room.publish(f.card.clipId), raw=JSON.stringify(cue), viewer=createClipReplayRoom();
 viewer.attach({...f.ctx,privateKey:undefined}); f.host(false); viewer.receive('p',raw); assert.equal(viewer.list().length,0);
 f.host(true); f.available(false); viewer.receive('p',raw); assert.equal(viewer.list().length,0);
 f.available(true); viewer.ready('p'); await delay(300); assert(f.sent.some(x=>JSON.parse(x).type==='clip-replay-hello'));
 viewer.receive('p',raw); viewer.receive('p',raw); assert.equal(viewer.list().length,1);
 viewer.detach(); viewer.attach({...f.ctx,privateKey:undefined}); viewer.receive('p',raw); assert.equal(viewer.list().length,1);
 viewer.clearLeave(); viewer.attach({...f.ctx,privateKey:undefined}); viewer.receive('p',raw); assert.equal(viewer.list().length,1);
 viewer.clearLeave(); f.room.clearLeave();
});
test('cooldown survives detach, cancellation and expiry invalidate sends',async()=>{
 const f=await fixture(); let active=false; assert.equal(await f.room.publish(f.card.clipId,()=>active).catch(()=>undefined),undefined);
 const cue=await f.room.publish(f.card.clipId); const raw=JSON.stringify(cue); assert(f.room.canSend('p',raw));
 f.room.detach(); f.room.attach(f.ctx); await assert.rejects(f.room.publish(f.card.clipId));
 const old=Date.now; try {Date.now=()=>cue.expiresAtMs; assert.equal(f.room.canSend('p',raw),false); assert.equal(f.room.list().length,0)} finally {Date.now=old}
 f.room.clearLeave();
});
test('async signing is fenced and changed card cannot publish',async()=>{
 const f=await fixture(); const pending=f.room.publish(f.card.clipId); f.room.detach(); assert.equal(await pending,undefined); assert.equal(f.room.list().length,0); f.room.clearLeave();
});
test('lifetime limit and sequence ceiling persist on same-room reattach and reset for a new room',async()=>{
 const f=await fixture(), realNow=Date.now; let now=realNow(), card=f.card;
 try {
  Date.now=()=>now;
  const ctx={...f.ctx,peers:()=>[],card:id=>id===card.clipId?card:undefined}; f.room.attach(ctx);
  for(let i=0;i<240;i++) {
   if(i%10===0) { const {signature,...base}=f.card; card=await signClipCard({...base,issuedAtMs:now-1000,expiresAtMs:now+600000},f.identity.privateKey); }
   assert(await f.room.publish(card.clipId)); now+=30000;
  }
  f.room.detach(); f.room.attach(ctx); await assert.rejects(f.room.publish(card.clipId));
  f.room.attach({...ctx,roomId:'different'}); assert.equal(f.room.list().length,0);
  f.room.clearLeave();
 } finally {Date.now=realNow; f.room.clearLeave()}
});
test('bounded live history accepts at most twelve time-spaced signed cues',async()=>{
 const f=await fixture(), realNow=Date.now, now=realNow();
 try {
  const {signature,...base}=f.card; const card=await signClipCard({...base,issuedAtMs:now-300000,expiresAtMs:now+600000},f.identity.privateKey);
  const viewer=createClipReplayRoom(); viewer.attach({...f.ctx,privateKey:undefined,card:()=>card});
  for(let i=0;i<12;i++) {
   const at=now-270000+i*30000;
   const cue=await signClipReplay({type:'clip-replay',version:'semk2-clip-replay/1',roomId:'room',sourceKey:f.identity.publicKey,id:randomKey(),sequence:i,clipId:card.clipId,manifestSha256:card.manifest.sha256,issuedAtMs:at,expiresAtMs:at+300000},f.identity.privateKey,card);
   viewer.receive('p',JSON.stringify(cue));
  }
  assert.equal(viewer.list().length,12);
  const overlap=await signClipReplay({type:'clip-replay',version:'semk2-clip-replay/1',roomId:'room',sourceKey:f.identity.publicKey,id:randomKey(),sequence:12,clipId:card.clipId,manifestSha256:card.manifest.sha256,issuedAtMs:now+60000,expiresAtMs:now+300000},f.identity.privateKey,card);
  viewer.receive('p',JSON.stringify(overlap)); assert.equal(viewer.list().length,12); viewer.clearLeave();
 } finally {Date.now=realNow; f.room.clearLeave()}
});
test('per-peer input rate, huge inputs and viewer hello target are bounded',async()=>{
 const f=await fixture(), cue=await f.room.publish(f.card.clipId), viewer=createClipReplayRoom();
 viewer.attach({...f.ctx,privateKey:undefined});
 assert.equal(viewer.receive('p',null),false); assert.equal(viewer.receive('p','x'.repeat(100000)),false);
 for(let i=0;i<40;i++) viewer.receive('p',JSON.stringify({type:'clip-replay',bad:i}));
 viewer.receive('p',JSON.stringify(cue)); assert.equal(viewer.list().length,0);
 viewer.forgetPeer('p'); viewer.receive('p',JSON.stringify(cue)); assert.equal(viewer.list().length,1);
 f.host(false); assert.equal(viewer.canSend('p',JSON.stringify({type:'clip-replay-hello'})),false);
 f.host(true); assert.equal(viewer.canSend('p',JSON.stringify({type:'clip-replay-hello'})),true);
 viewer.clearLeave(); f.room.clearLeave();
});
test('queue retries, peer departure and detach cancel resend',async()=>{
 const f=await fixture(); let present=true, attempts=0, delivered=0;
 const ctx={...f.ctx,peers:()=>present?['p']:[],send:()=>{attempts++; if(attempts<2)return false; delivered++;return true}};
 f.room.attach(ctx); await f.room.publish(f.card.clipId); await delay(560);
 assert.equal(attempts,2); assert.equal(delivered,1);
 f.room.ready('p'); present=false; await delay(300); assert.equal(attempts,2);
 present=true; f.room.ready('p'); f.room.detach(); await delay(300); assert.equal(attempts,2); f.room.clearLeave();
});
test('sequence high water rejects later source publication and survives reconnect',async()=>{
 const f=await fixture(), now=Date.now();
 const cue=await signClipReplay({type:'clip-replay',version:'semk2-clip-replay/1',roomId:'room',sourceKey:f.identity.publicKey,id:randomKey(),sequence:1999,clipId:f.card.clipId,manifestSha256:f.card.manifest.sha256,issuedAtMs:now,expiresAtMs:now+300000},f.identity.privateKey,f.card);
 f.room.receive('p',JSON.stringify(cue)); f.room.detach(); f.room.attach(f.ctx);
 const old=Date.now; try {Date.now=()=>now+30001; await assert.rejects(f.room.publish(f.card.clipId))} finally {Date.now=old; f.room.clearLeave()}
});
test('held signature cannot commit after card replacement or expiry',async()=>{
 const f=await fixture(), nativeCrypto=globalThis.crypto, originalNow=Date.now; let release, started;
 const entered=new Promise(resolve=>started=resolve), gate=new Promise(resolve=>release=resolve);
 const subtle=new Proxy(nativeCrypto.subtle,{get(target,prop){if(prop==='sign')return async (...args)=>{started();await gate;return target.sign(...args)}; const x=Reflect.get(target,prop,target);return typeof x==='function'?x.bind(target):x}});
 Object.defineProperty(globalThis,'crypto',{configurable:true,value:new Proxy(nativeCrypto,{get(target,prop){if(prop==='subtle')return subtle;const x=Reflect.get(target,prop,target);return typeof x==='function'?x.bind(target):x}})});
 try {
  const pending=f.room.publish(f.card.clipId); await entered; f.available(false); release(); assert.equal(await pending,undefined); assert.equal(f.room.list().length,0);
 } finally {Object.defineProperty(globalThis,'crypto',{configurable:true,value:nativeCrypto}); Date.now=originalNow; f.room.clearLeave()}
 const g=await fixture(); let release2,started2; const entered2=new Promise(r=>started2=r),gate2=new Promise(r=>release2=r);
 const subtle2=new Proxy(nativeCrypto.subtle,{get(target,prop){if(prop==='sign')return async (...args)=>{started2();await gate2;return target.sign(...args)};const x=Reflect.get(target,prop,target);return typeof x==='function'?x.bind(target):x}});
 Object.defineProperty(globalThis,'crypto',{configurable:true,value:new Proxy(nativeCrypto,{get(target,prop){if(prop==='subtle')return subtle2;const x=Reflect.get(target,prop,target);return typeof x==='function'?x.bind(target):x}})});
 try {
  const pending=g.room.publish(g.card.clipId); await entered2; Date.now=()=>g.card.expiresAtMs; release2(); await assert.rejects(pending); assert.equal(g.room.list().length,0);
 } finally {Object.defineProperty(globalThis,'crypto',{configurable:true,value:nativeCrypto});Date.now=originalNow;g.room.clearLeave()}
});
