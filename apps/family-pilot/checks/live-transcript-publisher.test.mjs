import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({entryPoints:['src/live-transcript-publisher.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createLiveTranscriptPublisher}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const ticks=async()=>{for(let i=0;i<8;i++)await Promise.resolve()};
function rig(publish){let time=0,id=0;const timers=new Map(),events=[];const controller=createLiveTranscriptPublisher({now:()=>time,setTimer:(fn,delay)=>{const k=++id;timers.set(k,{fn,at:time+delay});return k},clearTimer:k=>timers.delete(k)});const context={current:()=>true,publish:publish??(async (...args)=>events.push(args)),status:(...args)=>events.push(['status',...args])};return {controller,context,events,advance:async n=>{time+=n;for(const [k,t] of [...timers])if(t.at<=time){timers.delete(k);t.fn()}await ticks()},setTime:n=>{time=n},timers};}
const seg=(text,startMs=0,endMs=100)=>({text,startMs,endMs});
const sent=r=>r.events.filter(x=>x[0]!=='status');
test('nine synchronous segments coalesce without lost words',async()=>{const r=rig();r.controller.start(r.context);for(let i=0;i<9;i++)r.controller.enqueue(seg(`word${i}`,i*100,(i+1)*100));await ticks();assert.equal(sent(r).length,1);assert.equal(sent(r)[0][0],Array.from({length:9},(_,i)=>`word${i}`).join(' '));assert.deepEqual(sent(r)[0].slice(1,3),[0,900])});
test('groups split at 500 characters and ten seconds and pace FIFO',async()=>{const r=rig();r.controller.start(r.context);r.controller.enqueue(seg('a'.repeat(300),0,100));r.controller.enqueue(seg('b'.repeat(300),100,200));r.controller.enqueue(seg('c',11000,11100));await ticks();assert.equal(sent(r).length,1);await r.advance(499);assert.equal(sent(r).length,1);await r.advance(1);assert.equal(sent(r)[1][0],'b'.repeat(300));await r.advance(500);assert.equal(sent(r)[2][0],'c')});
test('restart invalidates current callback and keeps the true in-flight slot',async()=>{let release;let active=0,max=0;const calls=[];const r=rig((text,start,end,current)=>{active++;max=Math.max(max,active);calls.push({text,current});return new Promise(resolve=>{release=()=>{active--;resolve()}})});r.controller.start(r.context);r.controller.enqueue(seg('old'));await ticks();const old=calls[0];assert.equal(old.current(),true);r.controller.enqueue(seg('queued old'));await ticks();r.controller.stop();r.controller.start(r.context);r.controller.enqueue(seg('new'));await ticks();await r.advance(1000);assert.equal(calls.length,1);assert.equal(old.current(),false);release();await ticks();assert.equal(calls.length,2);assert.equal(calls[1].text,'new');assert.equal(max,1);release();await ticks();assert.equal(r.controller.stats().inFlight,false)});
test('a correction fences old signing and queued words while the same capture publishes fresh words',async()=>{
 const signing=Promise.withResolvers();
 const attempts=[],committed=[],evidence=[];
 const r=rig(async(text,_start,_end,current)=>{
   attempts.push({text,current});
   if(text==='signing')await signing.promise;
   if(!current())return;
   committed.push(text);
   return {text};
 });
 r.context.published=(entry,window,current)=>evidence.push({entry,window,current});
 r.controller.start(r.context);
 const oldWindow={continuity:1,startMs:0,endMs:400,omittedSegments:0};
 r.controller.enqueue(seg('signing'),oldWindow);
 await ticks();
 r.controller.enqueue(seg('queued old',100,200),oldWindow);
 await r.advance(10000);
 assert.equal(r.controller.stats().queuedGroups,1);
 r.controller.enqueue(seg('unflushed old',200,300),oldWindow);
 r.controller.resetContext();
 assert.equal(attempts[0].current(),false);
 assert.deepEqual(r.controller.stats(),{
   published:0,failed:0,omitted:2,invalid:0,stale:0,queuedGroups:0,pendingChars:7,rawSegments:0,inFlight:true,
 });

 const freshWindow={continuity:2,startMs:400,endMs:800,omittedSegments:0};
 assert.equal(r.controller.enqueue(seg('fresh',500,600),freshWindow),true);
 await ticks();
 await r.advance(20000);
 assert(r.events.some(event=>event[0]==='status'&&/still pending after 30 seconds/.test(event[1])));
 assert.deepEqual(attempts.map(attempt=>attempt.text),['signing']);
 signing.resolve();
 await ticks();
 await ticks();

 assert.deepEqual(attempts.map(attempt=>attempt.text),['signing','fresh']);
 assert.deepEqual(committed,['fresh']);
 assert.equal(evidence.length,1);
 assert.deepEqual(evidence[0].entry,{text:'fresh'});
 assert.deepEqual(evidence[0].window,freshWindow);
 assert.equal(evidence[0].current(),true);
 assert.equal(r.controller.stats().published,1);
 assert.equal(r.controller.stats().inFlight,false);
 assert.equal(r.timers.size,0);
});
test('pacing persists across restart even after a fast completion',async()=>{const r=rig();r.controller.start(r.context);r.controller.enqueue(seg('first'));await ticks();r.controller.stop();r.controller.start(r.context);r.controller.enqueue(seg('second'));await ticks();assert.equal(sent(r).length,1);await r.advance(499);assert.equal(sent(r).length,1);await r.advance(1);assert.equal(sent(r).length,2)});
test('overload and stale items are reported and later text recovers',async()=>{let release;const calls=[];const r=rig((text)=>{calls.push(text);return calls.length===1?new Promise(resolve=>release=resolve):Promise.resolve()});r.controller.start(r.context);r.controller.enqueue(seg('held'));await ticks();for(let i=0;i<70;i++){r.controller.enqueue(seg('x'.repeat(500)));await ticks()}assert(r.controller.stats().omitted>0);assert.equal(r.controller.stats().queuedGroups,31);await r.advance(30000);release();await ticks();assert(r.controller.stats().stale>0);assert.equal(calls.length,1);r.controller.enqueue(seg('recovered'));await ticks();assert.equal(calls.at(-1),'recovered');assert(r.events.some(e=>e[0]==='status'&&/omitted/.test(e[1])))});
test('raw batch bound, invalid inputs, and failing publication do not stop later text',async()=>{let attempts=0;const r=rig(async()=>{if(++attempts===1)throw Error('no')});r.context.status=()=>{throw Error('observer')};r.controller.start(r.context);assert.equal(r.controller.enqueue(seg('',0,1)),false);for(let i=0;i<65;i++)r.controller.enqueue(seg('z',i,i+1));await ticks();assert.equal(r.controller.stats().invalid,1);assert(r.controller.stats().omitted>=2);r.controller.enqueue(seg('later'));await ticks();await r.advance(500);assert.equal(attempts,2);assert.equal(r.controller.stats().failed,1);assert.equal(r.controller.stats().published,1)});
test('clock rollback cannot permit early publication',async()=>{const r=rig();r.setTime(1000);r.controller.start(r.context);r.controller.enqueue(seg('one'));await ticks();r.setTime(100);r.controller.enqueue(seg('two'));await ticks();assert.equal(sent(r).length,1);await r.advance(500);assert.equal(sent(r).length,1);r.setTime(1500);await r.advance(500);assert.equal(sent(r).length,2)});
test('stop before deferred invocation prevents old publication',async()=>{const r=rig();r.controller.start(r.context);r.controller.enqueue(seg('old'));await Promise.resolve();r.controller.stop();await ticks();assert.equal(sent(r).length,0);r.controller.start(r.context);r.controller.enqueue(seg('new'));await ticks();await r.advance(500);assert.equal(sent(r)[0][0],'new')});
test('successful local publication retains omission count without implying delivery',async()=>{const r=rig();r.controller.start(r.context);assert.equal(r.controller.enqueue(seg('',0,1)),false);r.controller.enqueue(seg('accepted'));await ticks();const status=r.events.filter(e=>e[0]==='status').at(-1);assert.match(status[1],/published locally/i);assert.match(status[1],/1 .*omitted/i);assert.doesNotMatch(status[1],/shared|delivered/i);assert.equal(status[2].omitted,1)});
test('a batch that becomes noncurrent before flush counts every omission and emits no stale status',async()=>{const r=rig();let current=true;r.context.current=()=>current;r.controller.start(r.context);r.controller.enqueue(seg('one'));r.controller.enqueue(seg('two'));current=false;await ticks();assert.equal(r.controller.stats().omitted,2);assert.equal(sent(r).length,0);assert.equal(r.events.filter(e=>e[0]==='status').length,0);current=true;r.controller.enqueue(seg('later'));await ticks();assert.match(r.events.filter(e=>e[0]==='status').at(-1)[1],/2 .*omitted/i)});
test('stalled signer is reported at 30 seconds without releasing the true slot',async()=>{let release;const calls=[];const r=rig(text=>{calls.push(text);return new Promise(resolve=>release=resolve)});r.controller.start(r.context);r.controller.enqueue(seg('held'));await ticks();r.controller.enqueue(seg('waiting'));await ticks();await r.advance(29999);assert(!r.events.some(e=>e[0]==='status'&&/still pending/.test(e[1])));await r.advance(1);assert(r.events.some(e=>e[0]==='status'&&/still pending after 30 seconds/.test(e[1])));assert.equal(r.controller.stats().inFlight,true);assert.deepEqual(calls,['held']);release();await ticks();assert.equal(calls.length,1);assert.equal(r.controller.stats().inFlight,false);assert.equal(r.controller.stats().stale,1);assert.equal(r.timers.size,0)});
test('restart cancels old stall reporting while a new context observes the same locked slot',async()=>{let release;const oldEvents=[],newEvents=[],calls=[];const r=rig(text=>{calls.push(text);return new Promise(resolve=>release=resolve)});const old={...r.context,status:(...x)=>oldEvents.push(x)},next={...r.context,status:(...x)=>newEvents.push(x)};r.controller.start(old);r.controller.enqueue(seg('old'));await ticks();await r.advance(10000);r.controller.stop();r.controller.start(next);r.controller.enqueue(seg('new'));await ticks();await r.advance(20000);assert.equal(oldEvents.length,0);assert(newEvents.some(e=>/still pending/.test(e[0])));assert.deepEqual(calls,['old']);release();await ticks();assert.deepEqual(calls,['old','new']);assert.equal(oldEvents.length,0);assert(!newEvents.some(e=>/published locally/.test(e[0])));release();await ticks();assert(newEvents.some(e=>/published locally/.test(e[0])));r.controller.stop();assert.equal(r.timers.size,0)});
test('settlement and stop clear the watchdog and stale contexts receive no late status',async()=>{let release;const r=rig(()=>new Promise(resolve=>release=resolve));let current=true;r.context.current=()=>current;r.controller.start(r.context);r.controller.enqueue(seg('held'));await ticks();current=false;await r.advance(30000);assert.equal(r.events.filter(e=>e[0]==='status').length,0);release();await ticks();assert.equal(r.timers.size,0);assert.equal(r.controller.stats().inFlight,false);assert.equal(r.controller.stats().published,0);r.controller.stop();assert.equal(r.timers.size,0)});
test('concern and local window boundaries survive splits without tainting neighbors',async()=>{
 const r=rig(),bad={concern:'repetitive-speech'},next={};r.controller.start(r.context);
 r.controller.enqueue(seg('a'.repeat(300),0,100),bad);r.controller.enqueue(seg('b'.repeat(300),100,200),bad);r.controller.enqueue(seg('ordinary',200,300),next);
 await ticks();await r.advance(500);await r.advance(500);
 const groups=sent(r);assert.equal(groups.length,3);assert.equal(groups[0][4],'repetitive-speech');assert.equal(groups[1][4],'repetitive-speech');assert.equal(groups[2][4],undefined);assert.equal(groups.map(x=>x[0]).join(' '),'a'.repeat(300)+' '+'b'.repeat(300)+' ordinary');
});
