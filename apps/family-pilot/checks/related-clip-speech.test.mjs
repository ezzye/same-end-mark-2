import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const out=await build({entryPoints:['src/related-clip-speech.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {selectRelatedClipSpeech:select}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].text).toString('base64'));
const clip={clipId:'c',roomId:'r',sourceKey:'s',signature:'cs',caption:'Recorded moment · 2026-11-18T12:00:00Z',issuedAtMs:1};
const entry=(id,text,start=1000,end=2000)=>({id,text,startMs:start,endMs:end,signature:id+'sig',revision:0,roomId:'r',sourceKey:'s'});
const position=(entries,overrides={})=>(kind,id)=>overrides[kind+':'+id]??(kind==='clip'?{roomId:'r',sourceKey:'s',subject:{kind,id,signature:'cs'},recordingId:'recording',startMs:0,endMs:10000,uncertaintyMs:0}:entries[id]&&{roomId:'r',sourceKey:'s',subject:{kind,id,signature:entries[id].signature},recordingId:'recording',startMs:entries[id].startMs,endMs:entries[id].endMs,uncertaintyMs:0});
const pick=(passages,clips=[clip],overrides={})=>{const entries=Object.fromEntries(passages.flatMap(p=>p.members.map(e=>[e.id,e])));return select(passages,clips,position(entries,overrides))};
const a=entry('a','The ball rolls towards the goal.');
test('a complete independent signed sentence is returned whole for an automatic clip',()=>{const p={members:[a]};assert.equal(pick([p]).get('c'),a.text);assert.equal(pick([p],[{...clip,caption:'My own caption'}]).size,0)});
test('whole passages are kept; incomplete endings and uncertain beginnings are withheld',()=>{const b=entry('b','The goalkeeper makes the save.',2000,3000),p={members:[a,b]};assert.equal(pick([p]).get('c'),a.text+' '+b.text);assert.equal(pick([{members:[a,entry('b','But the goalkeeper',2000,3000)]}]).size,0);assert.equal(pick([{...p,uncertainStart:true}]).size,0)});
test('ambiguous, stale, cross-source and uncertainty outside the window fail closed',()=>{const p={members:[a]},tp=position({a})('transcript','a');assert.equal(pick([p],[clip,{...clip,clipId:'d',signature:'ds'}],{'clip:d':{...position({a})('clip','c'),subject:{kind:'clip',id:'d',signature:'ds'}}}).size,0);assert.equal(pick([p],[clip,{...clip,sourceKey:'other'}]).size,0);assert.equal(pick([p],[clip],{'transcript:a':{...tp,subject:{...tp.subject,signature:'old'}}}).size,0);assert.equal(pick([p],[clip],{'transcript:a':{...tp,uncertaintyMs:1500}}).size,0);assert.equal(pick([p],[clip],{'transcript:a':{...tp,recordingId:'other'}}).size,0)});
test('unresolved corrections withhold earlier claims, standalone explicit corrections are retained',()=>{const correction=entry('b','Correction: it was a pass, not a goal.',3000,4000);assert.equal(pick([{members:[a]},{members:[entry('b','Correction: that was not',3000,4000)]}]).size,0);assert.equal(pick([{members:[a]},{members:[correction]}]).get('c'),correction.text)});
test('fragment starts and repetitive or short sentences are withheld',()=>{for(const text of ['And then the ball rolls away.','The crowd cheers.','The long pass across the pitch.','The goalkeeper sends the ball to.','Hello hello hello hello hello.'])assert.equal(pick([{members:[entry('a',text)]}]).size,0)});

test('a short disallowance or unfinished replay prevents an earlier claim being promoted',()=>{
 const goal=entry('goal','The striker scores the opening goal.');
 for(const words of ['No goal.','On the replay the striker']){
  const later=entry('later',words,4000,5000);
  assert.equal(pick([{members:[goal]},{members:[later]}]).size,0);
 }
 const replay=entry('replay','On the replay the goalkeeper reaches the ball.',3000,4000);
 const routine=entry('routine','Both teams are preparing to restart.',5000,6000);
 assert.equal(pick([{members:[goal]},{members:[replay]},{members:[routine]}]).get('c'),replay.text);
});
