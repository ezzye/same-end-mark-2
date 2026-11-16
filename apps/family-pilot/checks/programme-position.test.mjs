import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {build} from 'esbuild';
if (!globalThis.crypto) globalThis.crypto=webcrypto;
const out=await build({entryPoints:['src/programme-position.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createProgrammePositions,validateProgrammePosition,formatProgrammeAge}=await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);
const enc=bytes=>Buffer.from(bytes).toString('base64url');
const id=(n)=>enc(Buffer.alloc(32,n));
const sig=n=>enc(Buffer.alloc(64,n));
async function fixture() {
 const keys=await crypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']);
 const sourceKey=enc(await crypto.subtle.exportKey('raw',keys.publicKey));
 const subjects=new Map(), sent=[]; let current=true;
 const ctx={roomId:'room',sourceKey,privateKey:keys.privateKey,current:()=>current,peers:()=>['peer'],send:(peer,raw)=>{sent.push({peer,raw});return true;},subject:(kind,id)=>subjects.get(`${kind}:${id}`),changed:()=>{}};
 const p=createProgrammePositions(); p.attach(ctx);
 return {p,ctx,subjects,sent,stop:()=>{current=false}};
}
const input=(x={})=>({recordingId:id(7),startMs:1000,endMs:6000,precision:'estimated',uncertaintyMs:500,...x});
const add=(f,kind='clip',n=1)=>{const item=id(n), subject={signature:sig(n),...(kind==='clip'?{durationMs:5000,expiresAtMs:Date.now()+300000}:{})};f.subjects.set(`${kind}:${item}`,subject);return item;};
test('signed sidecar binds room, source, subject revision and duration',async()=>{
 const f=await fixture(), clip=add(f); const e=await f.p.publish('clip',clip,input()); assert(e); assert.equal(f.p.get('clip',clip).subject.signature,sig(1));
 const raw=f.sent.at(-1).raw; assert(f.p.canSend(raw));
 const receiver=createProgrammePositions(), received={...f.ctx,privateKey:undefined,canForward:()=>true}; receiver.attach(received); assert(receiver.receive('peer',raw)); assert(receiver.get('clip',clip));
 assert.throws(()=>validateProgrammePosition({...e,startMs:1200},f.ctx.roomId,f.ctx.sourceKey,f.ctx.subject('clip',clip)));
 f.subjects.set(`clip:${clip}`,{signature:sig(2),durationMs:5000,expiresAtMs:Date.now()+300000});
 assert.equal(receiver.get('clip',clip),undefined); assert.equal(receiver.canSend(raw),false); receiver.receive('peer',raw); assert.equal(receiver.list().length,0);
 f.p.clear(); receiver.clear();
});
test('ranges, exactness, subject expiry and duration enforced',async()=>{
 const f=await fixture(), clip=add(f), subj=f.ctx.subject('clip',clip), e=await f.p.publish('clip',clip,input());
 for(const patch of [{startMs:-301},{endMs:14400001},{startMs:5000,endMs:5000},{precision:'exact',uncertaintyMs:1},{precision:'estimated',uncertaintyMs:0},{uncertaintyMs:10001},{endMs:180002,startMs:0},{expiresAtMs:subj.expiresAtMs+1},{endMs:100000}]) assert.throws(()=>validateProgrammePosition({...e,...patch},f.ctx.roomId,f.ctx.sourceKey,subj));
 const priming=add(f,'transcript',3); assert(await f.p.publish('transcript',priming,input({startMs:-300,endMs:9700,precision:'exact',uncertaintyMs:0})));
 await assert.rejects(f.p.publish('transcript',priming,input({startMs:0,endMs:10001}))); f.p.clear();
});
test('cancellation, subject change and detach during signing discard results',async()=>{
 for (const race of ['abort','revision','detach','current','predicate']) {
  const f=await fixture(), clip=add(f), abort=new AbortController(); let allowed=true;
  const result=f.p.publish('clip',clip,input(),abort.signal,()=>allowed);
  if(race==='abort') abort.abort(); if(race==='revision') f.subjects.set(`clip:${clip}`,{signature:sig(9),durationMs:5000,expiresAtMs:Date.now()+300000});
  if(race==='detach') f.p.detach(); if(race==='current') f.stop(); if(race==='predicate') allowed=false;
  assert.equal(await result,undefined); assert.equal(f.sent.length,0); assert.equal(f.p.list().length,0); f.p.clear();
 }
});
test('room switch clears retained state, no unknown subject or non-peer is accepted',async()=>{
 const f=await fixture(), clip=add(f), e=await f.p.publish('clip',clip,input()); const raw=JSON.stringify(e);
 const other=createProgrammePositions(); other.attach({...f.ctx,privateKey:undefined,subject:()=>undefined}); other.receive('peer',raw); assert.equal(other.list().length,0);
 other.attach({...f.ctx,privateKey:undefined}); other.receive('stranger',raw); assert.equal(other.list().length,0); other.receive('peer',raw); assert.equal(other.list().length,1);
 other.detach(); other.attach({...f.ctx,roomId:'different'}); assert.equal(other.list().length,0); f.p.clear(); other.clear();
});
test('age never invents a matching recording or a future position',()=>{
 const ref={recordingId:id(7),endMs:10000}; assert.equal(formatProgrammeAge(ref,undefined),'Position unknown');
 assert.equal(formatProgrammeAge(ref,{recordingId:id(8),edgeMs:20000}),'Position unknown');
 assert.equal(formatProgrammeAge(ref,{recordingId:id(7),edgeMs:9999}),'Position unknown');
 assert.equal(formatProgrammeAge(ref,{recordingId:id(7),edgeMs:73000}),'≈ 1m 3s behind latest received sound');
});
test('bounded messages, immutable results, rate and replay forwarding permission',async()=>{
 const f=await fixture(), clip=add(f); const e=await f.p.publish('clip',clip,input()); e.startMs=42; assert.equal(f.p.get('clip',clip).startMs,1000);
 const copy=f.p.get('clip',clip); copy.subject.signature=sig(5); assert.equal(f.p.get('clip',clip).subject.signature,sig(1));
 assert.equal(f.p.receive('peer','x'.repeat(4097)),false);
 const received=createProgrammePositions(); received.attach({...f.ctx,privateKey:undefined,canForward:()=>false}); const raw=f.sent[0].raw;
 received.receive('peer',raw); assert.equal(received.canSend(raw),false); assert.equal(received.list().length,1);
 f.p.clear(); received.clear();
});
test('bounded retention evicts oldest and peer verification rate is limited',async()=>{
 const f=await fixture(); let first,last;
 for(let i=0;i<265;i++) {
  const bytes=Buffer.alloc(32); bytes.writeUInt16BE(i); const ident=enc(bytes); first ??= ident; last=ident;
  f.subjects.set(`transcript:${ident}`,{signature:sig(1)}); assert(await f.p.publish('transcript',ident,input()));
 }
 assert.equal(f.p.list().length,264); assert.equal(f.p.get('transcript',first),undefined); assert(f.p.get('transcript',last));
 const r=createProgrammePositions(); r.attach({...f.ctx,privateKey:undefined});
 const invalid=JSON.stringify({...f.p.get('transcript',last),signature:sig(2)});
 for(let i=0;i<40;i++) r.receive('peer',invalid);
 const valid=JSON.stringify(f.p.get('transcript',last)); r.receive('peer',valid); assert.equal(r.list().length,0);
 r.forgetPeer('peer'); r.receive('peer',valid); assert.equal(r.list().length,1);
 assert.equal(r.receive('peer','é'.repeat(2049)),false);
 f.p.clear();r.clear();
});

test('render snapshot validates once against captured subjects and returns detached records',async()=>{
 const f=await fixture(),a=add(f,'clip',31),b=add(f,'clip',32);await f.p.publish('clip',a,input());await f.p.publish('clip',b,input());
 const captured=new Map(f.subjects);captured.set(`clip:${b}`,{...captured.get(`clip:${b}`),signature:sig(99)});let checks=0;
 const view=f.p.snapshot((kind,id)=>{checks++;return captured.get(`${kind}:${id}`)});assert.equal(checks,2);assert(view.has(`clip:${a}`));assert(!view.has(`clip:${b}`));
 view.get(`clip:${a}`).subject.signature=sig(98);assert.equal(f.p.get('clip',a).subject.signature,sig(31));assert.equal(f.p.get('clip',b),undefined);
 f.stop();assert.equal(f.p.snapshot(()=>{throw Error('not called when inactive')}).size,0);f.p.clear();
});

test('render snapshot drops expired and changed subjects without retaining mutable position values',async()=>{
 const f=await fixture(),a=add(f,'clip',41),b=add(f,'clip',42),e=await f.p.publish('clip',a,input());await f.p.publish('clip',b,input());
 const oldNow=Date.now;Date.now=()=>e.expiresAtMs+1;try{assert.equal(f.p.snapshot((kind,id)=>f.subjects.get(`${kind}:${id}`)).size,0)}finally{Date.now=oldNow;f.p.clear()}
});

test('snapshot does not cross a reentrant room replacement during expiry notification',async()=>{
 const f=await fixture(),a=add(f,'clip',51);await f.p.publish('clip',a,input());let replaced=false;
 f.ctx.changed=()=>{if(!replaced){replaced=true;f.p.attach({...f.ctx,roomId:'replacement',changed:()=>{}})}};
 assert.equal(f.p.snapshot(()=>undefined).size,0);assert(replaced);f.p.clear();
});
