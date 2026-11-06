import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({stdin:{contents:"export * from './src/room-message-budget';export * from './src/transcript-room';export * from './src/live-transcript-publisher';export * from './src/authority'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createRoomMessageBudget,createTranscriptRoom,createLiveTranscriptPublisher,createSourceIdentity}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
function clock(){let time=0,serial=0;const timers=new Map();return {now:()=>time,set:(fn,ms)=>{const id=++serial;timers.set(id,{fn,at:time+ms});return id},clear:id=>timers.delete(id),advance(ms){const end=time+ms;for(;;){let next;for(const [id,t] of timers)if(t.at<=end&&(!next||t.at<next[1].at))next=[id,t];if(!next)break;timers.delete(next[0]);time=next[1].at;next[1].fn()}time=end}}}
async function until(predicate){for(let i=0;i<300&&!predicate();i++)await new Promise(r=>setImmediate(r));assert(predicate(),'timed out waiting for signing')}
async function setup(){const clocker=clock(),source=await createSourceIdentity(),applied=[],accepted=[];let blocked=true,allowed=true;
 const viewer=createTranscriptRoom(e=>applied.push(e)),host=createTranscriptRoom(()=>{});
 const budget=createRoomMessageBudget((_id,raw)=>{if(blocked)return false;accepted.push({time:clocker.now(),entry:JSON.parse(raw)});viewer.receive('host',raw);return true},clocker.now,{setTimeout:clocker.set,clearTimeout:clocker.clear,valid:()=>allowed});
 const base={roomId:'room',sourceKey:source.publicKey,current:()=>true,changed:()=>{},peers:()=>['peer'],send:(id,raw)=>budget.send(id,raw)};
 viewer.attach({...base,peers:()=>[]});host.attach({...base,privateKey:source.privateKey});
 const publisher=createLiveTranscriptPublisher({now:clocker.now,setTimer:clocker.set,clearTimer:clocker.clear});publisher.start({current:()=>true,publish:(text,start,end,current)=>host.publish(text,start,end,current),status:()=>{}});
 return {clocker,host,viewer,publisher,budget,accepted,applied,unblock:()=>blocked=false,block:()=>blocked=true,allow:x=>allowed=x};}
test('signed paced publisher survives bounded congestion, preserves FIFO and delivers a correction',async()=>{const oldNow=Date.now;const r=await setup();Date.now=r.clocker.now;try{
 const words=Array.from({length:15},(_,i)=>`word${i}`);
 for(let i=0;i<words.length;i++){r.publisher.enqueue({text:words[i],startMs:i*100,endMs:i*100+50});await until(()=>r.host.list().length===i+1);r.clocker.advance(500)}
 const original=r.host.list()[0];await r.host.correct(original.id,'word0 corrected');assert.equal(r.accepted.length,0);
 r.unblock();r.clocker.advance(1500);
 assert.equal(r.accepted.length,16);assert.deepEqual(r.accepted.slice(0,15).map(x=>x.entry.text),words);assert.equal(r.accepted[15].entry.revision,1);
 assert.deepEqual(r.applied.map(e=>e.text),words);assert.equal(r.viewer.list().length,15);assert.equal(r.viewer.list()[0].text,'word0 corrected');
 for(const item of r.accepted)assert(r.accepted.filter(x=>x.time>item.time-10000&&x.time<=item.time).length<=30);
 }finally{Date.now=oldNow;r.publisher.stop();r.budget.clear()}});
test('cap applies only to accepted transcripts, persists across empty queue, and stale queued frames are discarded',async()=>{const oldNow=Date.now;const r=await setup();Date.now=r.clocker.now;try{
 // First failures do not consume the transcript quota; all 30 later accepted frames arrive.
 for(let i=0;i<20;i++)await r.host.publish(`q${i}`,i,i+1);r.clocker.advance(2000);r.unblock();r.clocker.advance(2000);assert.equal(r.accepted.length,20);
 // The queue is empty here. The prior accepted transcript timestamps must still count.
 for(let i=20;i<35;i++)await r.host.publish(`q${i}`,i,i+1);r.clocker.advance(2000);assert.equal(r.accepted.length,30);
 assert.equal(r.viewer.list().length,30);assert(r.accepted.every(x=>x.time<10000));
 // Existing 10-second TTL may discard excess while quota is closed; it is not an acknowledgement guarantee.
 r.allow(false);r.clocker.advance(11000);assert.equal(r.accepted.length,30);r.allow(true);
 await r.host.publish('fresh',100,101);assert.equal(r.accepted.at(-1).entry.text,'fresh');
 // A locally queued frame can be revoked by a validity guard before engine recovery.
 r.allow(false);assert.equal(r.budget.send('peer','{"type":"automatic-transcript"}'),false);
 }finally{Date.now=oldNow;r.publisher.stop();r.budget.clear()}});

test('a canceled signed frame is rechecked before a congested engine recovers',async()=>{const oldNow=Date.now;const r=await setup();Date.now=r.clocker.now;try{await r.host.publish('old source',0,100);assert.equal(r.host.list().length,1);r.allow(false);r.unblock();r.clocker.advance(100);assert.equal(r.accepted.length,0);assert.equal(r.viewer.list().length,0);r.allow(true);await r.host.publish('new source',100,200);assert.equal(r.viewer.list()[0].text,'new source')}finally{Date.now=oldNow;r.publisher.stop();r.budget.clear()}});
test('chat and score pass a quota-blocked transcript while each category retains order',async()=>{const oldNow=Date.now;const r=await setup();Date.now=r.clocker.now;try{
 r.unblock();for(let i=0;i<30;i++)await r.host.publish(`first${i}`,i,i+1);r.clocker.advance(2000);assert.equal(r.accepted.length,30);
 for(let i=0;i<3;i++)await r.host.publish(`later${i}`,100+i,101+i);
 assert(r.budget.send('peer',JSON.stringify({type:'chat',text:'chat'})));assert(r.budget.send('peer',JSON.stringify({type:'score',text:'score'})));
 r.clocker.advance(200);assert.deepEqual(r.accepted.slice(-2).map(x=>x.entry.type),['chat','score']);assert.equal(r.accepted.filter(x=>x.entry.text?.startsWith('later')).length,0);
 r.clocker.advance(8200);assert.deepEqual(r.accepted.filter(x=>x.entry.text?.startsWith('later')).map(x=>x.entry.text),['later0','later1','later2']);
 }finally{Date.now=oldNow;r.publisher.stop();r.budget.clear()}});
test('discard removes real signed queued transcripts across peers and fresh traffic resumes',async()=>{const oldNow=Date.now;const r=await setup();Date.now=r.clocker.now;try{
 await r.host.publish('old one',0,1);await r.host.publish('old two',2,3);
 assert(r.budget.send('other',JSON.stringify(r.host.list()[0])));
 assert(r.budget.send('other',JSON.stringify({type:'chat',text:'control'})));
 r.budget.discardTranscripts();r.unblock();r.clocker.advance(1500);
 assert.deepEqual(r.accepted.map(x=>x.entry.text),['control']);assert.equal(r.viewer.list().length,0);
 await r.host.publish('fresh',4,5);assert.equal(r.viewer.list()[0].text,'fresh');
 }finally{Date.now=oldNow;r.publisher.stop();r.budget.clear()}});

test('discard preserves the quota of previously accepted transcripts',async()=>{const oldNow=Date.now;const r=await setup();Date.now=r.clocker.now;try{r.unblock();for(let i=0;i<30;i++)await r.host.publish(`x${i}`,i,i+1);r.clocker.advance(2000);assert.equal(r.accepted.length,30);r.budget.discardTranscripts();await r.host.publish('next',100,101);assert.equal(r.accepted.length,30);r.clocker.advance(8200);assert.equal(r.accepted.at(-1).entry.text,'next')}finally{Date.now=oldNow;r.publisher.stop();r.budget.clear()}});
test('stopping transcription preserves a queued signed correction in the same room',async()=>{const oldNow=Date.now;const r=await setup();Date.now=r.clocker.now;try{
 r.unblock();await r.host.publish('old words',0,100);const original=r.host.list()[0];assert.equal(r.viewer.list()[0].text,'old words');
 // Capture subsequent traffic locally while the transport is congested.
 r.block();await r.host.correct(original.id,'corrected words');await r.host.publish('stopped source text',101,200);
 r.budget.discardTranscripts({preserveCorrections:true});r.unblock();r.clocker.advance(100);
 assert.equal(r.viewer.list()[0].text,'corrected words');assert.equal(r.viewer.list().length,1);
 await r.host.publish('fresh source text',201,300);r.clocker.advance(100);assert.equal(r.viewer.list()[1].text,'fresh source text');
 }finally{Date.now=oldNow;r.publisher.stop();r.budget.clear()}});
