import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { build } from 'esbuild';
Object.defineProperty(globalThis, 'crypto', { configurable:true, value:webcrypto });
const built = await build({stdin:{contents:"export * from './src/match-room'; export * from './src/match-contract'; export * from './src/authority';",resolveDir:process.cwd(),sourcefile:'test.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createMatchRoom,createSourceIdentity,randomKey,signMatchUpdate,validateMatchUpdate} = await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const delay = ms => new Promise(resolve => setTimeout(resolve,ms));
const score = {home:'Town',away:'United',homeGoals:1,awayGoals:0,minute:null};
async function setup(){
  const identity = await createSourceIdentity(), room = createMatchRoom(), wire = [];
  let current = true;
  const ctx = {roomId:'room',sourceKey:identity.publicKey,privateKey:identity.privateKey,current:()=>current,peers:()=>['p'],isHostPeer:()=>true,send:(peer,raw)=>{wire.push({peer,raw,at:Date.now()});return true},changed:()=>{}};
  room.attach(ctx);
  return {identity,room,wire,ctx,stop:()=>{current=false}};
}
async function entry(f, fields={}) {
  const now = Date.now();
  return signMatchUpdate({type:'match-update',version:'semk2-match/1',roomId:'room',sourceKey:f.identity.publicKey,id:randomKey(),revision:0,sequence:0,issuedAtMs:now,expiresAtMs:now+60000,kind:'score',score,editorial:null,...fields},f.identity.privateKey);
}
test('real signatures bind fields, room, lifetime and plain text limits',async()=>{
  const f=await setup(), e=await entry(f);
  assert.equal(validateMatchUpdate(e,'room',f.identity.publicKey).score.minute,null);
  for (const bad of [{...e,roomId:'other'},{...e,score:{...score,homeGoals:2}},{...e,extra:1},{...e,expiresAtMs:e.issuedAtMs+14400001},{...e,issuedAtMs:Date.now()+120000},{...e,score:{...score,home:' '}}]) assert.throws(()=>validateMatchUpdate(bad,'room',f.identity.publicKey));
  const note=await entry(f,{kind:'editorial',score:null,editorial:{title:'<img src=x>',text:'<script>alert(1)</script>',removed:false}});
  assert.equal(validateMatchUpdate(note,'room',f.identity.publicKey).editorial.text,'<script>alert(1)</script>');
  await assert.rejects(entry(f,{kind:'editorial',score:null,editorial:{title:'News',text:'😀'.repeat(251),removed:false}}));
  f.room.clearLeave();
});
test('score high-water survives visible eviction, replay and detach; leave clears',async()=>{
  const f=await setup(), first=await entry(f), latest=await entry(f,{sequence:1,score:{...score,homeGoals:2}});
  f.room.receive('p',JSON.stringify(first)); f.room.receive('p',JSON.stringify(latest));
  for(let i=2;i<72;i++) { const note=await entry(f,{sequence:i}); f.room.receive('p',JSON.stringify(note)); if(i===39) {f.room.forgetPeer('p');} }
  assert.equal(f.room.list().length,60); assert.equal(f.room.score().sequence,71);
  f.room.detach(); f.room.attach(f.ctx); f.room.receive('p',JSON.stringify(first)); assert.equal(f.room.score().sequence,71);
  f.room.clearLeave(); assert.equal(f.room.score(),undefined); assert.equal(f.room.list().length,0);
});
test('editorial revisions, deletion, reordering and signed reconciliation are bounded',async()=>{
  const f=await setup(), id=randomKey(), first=await entry(f,{id,sequence:0,kind:'editorial',score:null,editorial:{title:'News',text:'Original',removed:false}}), removed=await entry(f,{id,revision:1,sequence:1,kind:'editorial',score:null,editorial:{title:'',text:'',removed:true}});
  f.room.receive('p',JSON.stringify(removed)); f.room.receive('p',JSON.stringify(first)); assert.equal(f.room.list().length,0);
  f.room.ready('p'); await delay(300); assert(f.wire.some(x=>JSON.parse(x.raw).signature===removed.signature));
  assert(f.wire.every(x=>Buffer.byteLength(x.raw)<=4096)); f.room.clearLeave();
});
test('publish cancellation and context replacement fence asynchronous signatures',async()=>{
  const f=await setup(); let alive=true; const p=f.room.publishScore(score,()=>alive); alive=false; assert.equal(await p,undefined); assert.equal(f.room.list().length,0);
  const q=f.room.publishScore(score); f.room.detach(); assert.equal(await q,undefined); f.room.attach(f.ctx);
  const made=await f.room.publishEditorial({title:'News',text:'One'}); const revised=await f.room.publishEditorial({id:made.id,title:'News',text:'Two'}); assert.equal(revised.revision,1);
  await f.room.publishEditorial({id:made.id,title:'',text:'',remove:true}); assert.equal(f.room.list().length,0); f.room.clearLeave();
});
test('expired and foreign entries are ignored; queue is paced and cleared',async()=>{
  const f=await setup(), a=await f.room.publishScore(score), b=await f.room.publishEditorial({title:'Info',text:'Text'}); await delay(560);
  assert.equal(f.wire.length,2); assert(f.wire[1].at-f.wire[0].at>=230);
  const old=Date.now; try { Date.now=()=>Math.max(a.expiresAtMs,b.expiresAtMs); assert.equal(f.room.list().length,0); assert.equal(f.room.score(),undefined); } finally {Date.now=old}
  f.room.attach({...f.ctx,roomId:'foreign'}); assert.equal(f.room.list().length,0); f.room.receive('p',JSON.stringify(b)); assert.equal(f.room.list().length,0); f.room.clearLeave();
});

test('session accepts no more than 2000 distinct source sequences',async()=>{
  const f=await setup();
  for(let i=0;i<2000;i++) {
    const e=await entry(f,{sequence:i}); f.room.receive('p',JSON.stringify(e));
    if(i%40===39) f.room.forgetPeer('p');
  }
  assert.equal(f.room.score().sequence,1999);
  await assert.rejects(f.room.publishScore(score));
  assert.equal(f.room.list().length,60); f.room.clearLeave();
});

test('only authenticated host updates are accepted and only host sends inventory',async()=>{
  const f=await setup(), note=await entry(f,{kind:'editorial',score:null,editorial:{title:'News',text:'Original',removed:false}});
  f.room.attach({...f.ctx,privateKey:undefined,isHostPeer:()=>false});
  f.room.receive('p',JSON.stringify(note)); assert.equal(f.room.list().length,0);
  f.room.ready('p'); await delay(300); assert.equal(JSON.parse(f.wire.at(-1).raw).type,'match-hello');
  f.room.receive('p',JSON.stringify({type:'match-hello'})); await delay(300); assert.equal(f.wire.length,1);
  f.room.detach(); f.room.attach({...f.ctx,privateKey:undefined,isHostPeer:()=>true});
  f.room.receive('p',JSON.stringify(note)); assert.equal(f.room.list().length,1); f.room.clearLeave();
});
test('editorial capacity retains tombstones and replays current metadata only',async()=>{
  const f=await setup(); let first;
  for(let i=0;i<60;i++) {const e=await f.room.publishEditorial({title:'News',text:`Update ${i}`}); if(!first) first=e;}
  await f.room.publishEditorial({id:first.id,title:'',text:'',remove:true});
  await assert.rejects(f.room.publishEditorial({title:'Overflow',text:'Unavailable'}));
  const latest=await f.room.publishScore(score); f.room.forgetPeer('p'); f.wire.length=0; f.room.ready('p'); await delay(300);
  assert.equal(JSON.parse(f.wire[0].raw).signature,latest.signature);
  const now=Date.now; try { Date.now=()=>latest.expiresAtMs+1; await assert.rejects(f.room.publishEditorial({title:'Still full',text:'Expired IDs remain counted'})); } finally { Date.now=now; }
  f.room.clearLeave();
});

test('host rejoin replays latest revision only, never an older note',async()=>{
  const f=await setup(), old=await f.room.publishEditorial({title:'News',text:'Before'});
  const newer=await f.room.publishEditorial({id:old.id,title:'News',text:'Correction'});
  f.room.detach(); f.wire.length=0; f.room.attach(f.ctx); f.room.ready('p'); await delay(300);
  assert.equal(f.wire.length,1); assert.equal(JSON.parse(f.wire[0].raw).signature,newer.signature); f.room.clearLeave();
});

test('old room signing cannot block or release a newer room signing operation',async()=>{
  const f=await setup(), original=globalThis.crypto, held=[];
  const delayedCrypto={getRandomValues:original.getRandomValues.bind(original),subtle:{sign(...args){return new Promise((resolve,reject)=>held.push(()=>original.subtle.sign(...args).then(resolve,reject)));}}};
  Object.defineProperty(globalThis,'crypto',{configurable:true,value:delayedCrypto});
  try {
    const old=f.room.publishScore(score);
    f.room.detach(); f.room.attach({...f.ctx,roomId:'new-room'});
    const fresh=f.room.publishScore(score);
    assert.equal(held.length,2);
    held[0](); assert.equal(await old,undefined);
    await assert.rejects(f.room.publishScore(score));
    held[1](); assert.equal((await fresh).roomId,'new-room');
    assert.equal(f.room.score().roomId,'new-room');
    f.room.detach(); f.room.attach({...f.ctx,roomId:'third-room'});
    const late=f.room.publishScore(score);
    f.room.detach(); f.room.attach({...f.ctx,roomId:'fourth-room'});
    const earlier=f.room.publishScore(score);
    held[3](); assert.equal((await earlier).roomId,'fourth-room');
    held[2](); assert.equal(await late,undefined);
    assert.equal(f.room.score().roomId,'fourth-room');
  } finally { Object.defineProperty(globalThis,'crypto',{configurable:true,value:original}); f.room.clearLeave(); }
});

test('send-time freshness rejects old revisions, old scores and detached rooms',async()=>{
  const f=await setup();
  const first=await f.room.publishEditorial({title:'News',text:'Original'});
  assert.equal(f.room.isCurrent(first.id,first.signature),true);
  const tombstone=await f.room.publishEditorial({id:first.id,title:'',text:'',remove:true});
  assert.equal(f.room.isCurrent(first.id,first.signature),false);
  assert.equal(f.room.isCurrent(tombstone.id,tombstone.signature),true);
  const oldScore=await f.room.publishScore(score), newScore=await f.room.publishScore({...score,homeGoals:2});
  assert.equal(f.room.isCurrent(oldScore.id,oldScore.signature),false);
  assert.equal(f.room.isCurrent(newScore.id,newScore.signature),true);
  f.room.detach(); assert.equal(f.room.isCurrent(newScore.id,newScore.signature),false);
  f.room.clearLeave();
});

test('a full replay queue coalesces corrections and prioritises the current score',async()=>{
  const f=await setup(), realSet=globalThis.setTimeout, realClear=globalThis.clearTimeout, realNow=Date.now;
  let now=realNow(), next=0; const timers=new Map();
  globalThis.setTimeout=(fn,ms)=>{const id=++next; timers.set(id,{fn,at:now+ms}); return id;};
  globalThis.clearTimeout=id=>timers.delete(id);
  Date.now=()=>now;
  try {
    let first;
    for(let i=0;i<60;i++){const e=await f.room.publishEditorial({title:'News',text:`Entry ${i}`}); if(!first) first=e;}
    const oldScore=await f.room.publishScore(score);
    f.room.ready('p');
    const newScore=await f.room.publishScore({...score,homeGoals:2});
    const removed=await f.room.publishEditorial({id:first.id,title:'',text:'',remove:true});
    while(timers.size){const [id,timer]=[...timers].sort((a,b)=>a[1].at-b[1].at)[0]; timers.delete(id); now=timer.at; timer.fn();}
    const sent=f.wire.map(x=>JSON.parse(x.raw));
    assert.equal(sent.length,61);
    assert.equal(sent[0].signature,newScore.signature);
    assert(sent.some(e=>e.signature===removed.signature));
    assert(!sent.some(e=>e.signature===oldScore.signature || e.signature===first.signature));
    assert(sent.every(e=>f.room.isCurrent(e.id,e.signature)));
    assert(f.wire.every((x,i)=>!i || x.at-f.wire[i-1].at>=250));
  } finally { f.room.clearLeave(); globalThis.setTimeout=realSet; globalThis.clearTimeout=realClear; Date.now=realNow; }
});

test('screen observations are signed, strict, ordered and separate from manual reports',async()=>{
 const f=await setup(), board={home:'ESP',away:'ENG',homeGoals:0,awayGoals:1,minute:44,second:12};
 const manual=await f.room.publishScore(score), note=await f.room.publishEditorial({title:'Note',text:'Keep this'});
 const first=await f.room.publishScreenScore({...board,minute:0}), latest=await f.room.publishScreenScore(board);
 assert.equal(validateMatchUpdate(first,'room',f.identity.publicKey).score.minute,0);
 for(const fields of [{score:{...board,minute:null}},{score:{...board,second:60}},{score:{...board,second:undefined}},{score:{...board,home:'Esp'}},{score:{...board,home:'E'}},{score:{...board,home:'ENG'}},{revision:1},{editorial:{title:'x',text:'y',removed:false}}])
  await assert.rejects(entry(f,{kind:'screen-score',score:board,sequence:50,...fields}));
 assert.throws(()=>validateMatchUpdate({...latest,score:{...board,homeGoals:1}},'room',f.identity.publicKey));
 const viewer=createMatchRoom(),accepted=[];viewer.attach({...f.ctx,privateKey:undefined,changed:()=>accepted.push(1)});
 for(const e of [latest,first,manual,note,latest])viewer.receive('p',JSON.stringify(e));
 assert.deepEqual(viewer.list().map(e=>e.kind),['score','editorial','screen-score']);
 assert.equal(viewer.list().find(e=>e.kind==='screen-score').signature,latest.signature);
 assert.equal(viewer.score().signature,manual.signature);assert.equal(accepted.length,3);
 assert.equal(viewer.isCurrent(latest.id,latest.signature),true);assert.equal(viewer.isCurrent(first.id,first.signature),false);
 viewer.clearLeave();f.room.clearLeave();
});

test('screen catch-up keeps only latest observation while preserving manual notes and scores',async()=>{
 const f=await setup(),board={home:'ESP',away:'ENG',homeGoals:0,awayGoals:0,minute:0,second:0};
 const note=await f.room.publishEditorial({title:'Note',text:'Still here'}), manual=await f.room.publishScore(score);
 let latest; for(let n=0;n<65;n++)latest=await f.room.publishScreenScore({...board,minute:n});
 assert.equal(f.room.list().length,10);assert(f.room.list().some(e=>e.signature===note.signature));assert.equal(f.room.score().signature,manual.signature);
 f.room.forgetPeer('p');f.wire.length=0;f.room.ready('p');await delay(850);
 const received=f.wire.map(x=>JSON.parse(x.raw));assert.equal(received.length,3);assert(received.some(e=>e.signature===latest.signature));assert(received.some(e=>e.signature===manual.signature));assert(received.some(e=>e.signature===note.signature));f.room.clearLeave();
});

test('screen observations cannot use the reserved manual-update sequence space',async()=>{
 const f=await setup(), prior=await entry(f,{sequence:1799});f.room.receive('p',JSON.stringify(prior));
 await assert.rejects(f.room.publishScreenScore({home:'ESP',away:'ENG',homeGoals:0,awayGoals:1,minute:44,second:12}),/capacity reserved/);
 const note=await f.room.publishEditorial({title:'Manual note',text:'Remains available'});assert.equal(note.sequence,1800);f.room.clearLeave();
});
