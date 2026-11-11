import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const result=await build({entryPoints:['src/shared-send-arbiter.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createSharedSendArbiter}=await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`);
const delay=()=>new Promise(r=>setTimeout(r,35));
function channel(label,events){return {readyState:'open',bufferedAmount:0,send(value){events.push([label,typeof value==='string'?value:value[0]])}}}
test('essential precedes waiting optional while each channel preserves data then FIN',async()=>{
 const out=[],arbiter=createSharedSendArbiter(),base=channel('base',out),audio=channel('audio',out),block=channel('block',out);block.bufferedAmount=65536;
 const b=arbiter.register(base,'peer','optional'),a=arbiter.register(audio,'peer','essential'),held=arbiter.register(block,'peer','essential');
 try{const data=b.send(new Uint8Array([1]),()=>true),fin=b.send(new Uint8Array([2]),()=>true),sound=a.send(new Uint8Array([3]),()=>true);assert.deepEqual(out,[]);block.bufferedAmount=0;await delay();await Promise.all([data,fin,sound]);assert.deepEqual(out,[['audio',3],['base',1],['base',2]])}finally{held.close();arbiter.close()}
});
test('bounded optional handoff and synchronous chat report native send only',async()=>{
 const out=[],arbiter=createSharedSendArbiter(),native=channel('audio',out),clip=channel('clip',out),chat=channel('chat',out);native.bufferedAmount=2048;
 const a=arbiter.register(native,'p','essential'),b=arbiter.register(clip,'p','optional'),c=arbiter.register(chat,'p','essential');
 try{await assert.rejects(b.send(new Uint8Array(1025),()=>true),/unavailable/);const waiting=b.send(new Uint8Array([5]),()=>true);await waiting;assert.deepEqual(out,[['clip',5]]);assert.equal(c.trySend('head',()=>true),true);assert.deepEqual(out,[['clip',5],['chat','head']]);chat.readyState='closed';assert.equal(c.trySend('late',()=>true),false)}finally{a.close();arbiter.close()}
});
test('peer fairness, stale jobs and session close release pending promises',async()=>{
 const out=[],arbiter=createSharedSendArbiter(),block=channel('block',out),p1=channel('p1',out),p2=channel('p2',out);block.bufferedAmount=65536;
 const hold=arbiter.register(block,'p1','essential'),one=arbiter.register(p1,'p1','essential'),two=arbiter.register(p2,'p2','essential');
 try{const first=one.send('a',()=>true),again=one.send('b',()=>true),second=two.send('c',()=>true);block.bufferedAmount=0;await delay();await Promise.all([first,again,second]);assert.deepEqual(out,[['p1','a'],['p2','c'],['p1','b']]);block.bufferedAmount=65536;const stale=one.send('stale',()=>false);await assert.rejects(stale,/current/);const pending=one.send('pending',()=>true);arbiter.close();await assert.rejects(pending,/closed/)}finally{hold.close();arbiter.close()}
});
test('per-session peer and channel limits fail explicitly',()=>{
 const arbiter=createSharedSendArbiter(),out=[];try{for(let i=0;i<7;i++)arbiter.register(channel(String(i),out),'p'+i,'essential');assert.throws(()=>arbiter.register(channel('extra',out),'p7','essential'),/registration/)}finally{arbiter.close()}
});
test('queue admission, deadline and channel retirement remain bounded',async()=>{
 const events=[],arbiter=createSharedSendArbiter(),block=channel('block',events),ch=channel('work',events);block.bufferedAmount=65536;const held=arbiter.register(block,'p','essential'),work=arbiter.register(ch,'p','optional');
 try{const jobs=Array.from({length:128},()=>work.send(new Uint8Array([1]),()=>true));const settled=Promise.allSettled(jobs);await assert.rejects(work.send(new Uint8Array([2]),()=>true),/queue unavailable/);work.close();for(const j of await settled){assert.equal(j.status,'rejected');assert.match(j.reason.message,/closed/)};assert.deepEqual(events,[])}finally{held.close();arbiter.close()}
});
test('blocked queued write times out without native handoff',async()=>{
 const events=[],arbiter=createSharedSendArbiter(),block=channel('block',events),ch=channel('work',events);block.bufferedAmount=65536;const held=arbiter.register(block,'p','essential'),work=arbiter.register(ch,'p','optional'),original=Date.now;let now=1000;Date.now=()=>now;
 try{const pending=work.send(new Uint8Array([1]),()=>true);now+=12000;await assert.rejects(pending,/timed out/);assert.deepEqual(events,[])}finally{Date.now=original;held.close();arbiter.close()}
});
test('three continuously backlogged peers rotate without starving the third',async()=>{
 const out=[],arbiter=createSharedSendArbiter(),block=channel('block',out);block.bufferedAmount=65536;
 const held=arbiter.register(block,'A','essential');const handles=['A','B','C'].map(id=>arbiter.register(channel(id,out),id,'essential'));
 try{const jobs=handles.flatMap((handle,i)=>[handle.send('one',()=>true),handle.send('two',()=>true)]);block.bufferedAmount=0;await delay();await Promise.all(jobs);assert.deepEqual(out.map(x=>x[0]),['A','B','C','A','B','C'])}finally{held.close();arbiter.close()}
});
test('unobservable native backlog fails closed and pending work is released on close',async()=>{
 const out=[],arbiter=createSharedSendArbiter(),ch=channel('work',out),bad=channel('bad',out);bad.bufferedAmount=65536;
 const blocker=arbiter.register(bad,'p','essential'),work=arbiter.register(ch,'p','essential');
 try{const job=work.send('queued',()=>true);Object.defineProperty(bad,'bufferedAmount',{get(){throw Error('native getter failure')}});assert.equal(work.trySend('direct',()=>true),false);await assert.rejects(work.send('new',()=>true),/unavailable/);await delay();assert.deepEqual(out,[]);arbiter.close();await assert.rejects(job,/closed/)}finally{blocker.close();arbiter.close()}
});
test('queued binary bytes are captured before the caller mutates them',async()=>{
 const out=[],arbiter=createSharedSendArbiter(),block=channel('block',out),ch=channel('work',out);block.bufferedAmount=65536;
 const blocker=arbiter.register(block,'p','essential'),work=arbiter.register(ch,'p','optional');
 try{const value=new Uint8Array([7]),job=work.send(value,()=>true);value[0]=99;block.bufferedAmount=0;await delay();await job;assert.deepEqual(out,[['work',7]])}finally{blocker.close();arbiter.close()}
});
test('essential control can use available headroom despite another peer queued',async()=>{
 const out=[],arbiter=createSharedSendArbiter(),block=channel('block',out),large=channel('large',out),chat=channel('chat',out);block.bufferedAmount=65500;
 const blocker=arbiter.register(block,'A','essential'),waiting=arbiter.register(large,'A','essential'),control=arbiter.register(chat,'B','essential');
 try{const job=waiting.send(new Uint8Array(100),()=>true);assert.equal(control.trySend('ok',()=>true),true);assert.deepEqual(out,[['chat','ok']]);arbiter.close();await assert.rejects(job,/closed/)}finally{blocker.close();arbiter.close()}
});
test('small essential queued frame progresses when another essential head cannot fit',async()=>{
 const out=[],arbiter=createSharedSendArbiter(),block=channel('block',out),large=channel('large',out),small=channel('small',out);block.bufferedAmount=65536;
 const blocker=arbiter.register(block,'A','essential'),one=arbiter.register(large,'A','essential'),two=arbiter.register(small,'B','essential');
 try{const largeJob=one.send(new Uint8Array(100),()=>true),smallJob=two.send(new Uint8Array([9]),()=>true);block.bufferedAmount=65530;await delay();await smallJob;assert.deepEqual(out,[['small',9]]);arbiter.close();await assert.rejects(largeJob,/closed/)}finally{blocker.close();arbiter.close()}
});
test('reconnection can send while bounded unconfirmed retired debt persists across churn',async()=>{
 const out=[],arbiter=createSharedSendArbiter(),old=channel('old',out),next=channel('next',out);old.bufferedAmount=65536;
 const oldHandle=arbiter.register(old,'A','essential');oldHandle.close();const replacement=arbiter.register(next,'A','essential');
 try{assert.equal(replacement.trySend('control',()=>true),true);for(let i=0;i<3;i++){const c=channel('retired',out);c.bufferedAmount=65536;arbiter.register(c,'A','essential').close()}assert.throws(()=>arbiter.register(channel('more',out),'A','essential'),/registration/)}finally{arbiter.close()}
});
test('combined pending plus native bytes cannot exceed explicit total cap',async()=>{
 const out=[],arbiter=createSharedSendArbiter(),block=channel('block',out),ch=channel('work',out);block.bufferedAmount=65536+256*1024+1024;
 const held=arbiter.register(block,'A','essential'),work=arbiter.register(ch,'A','essential');
 try{const jobs=Array.from({length:3},()=>work.send(new Uint8Array(65536),()=>true)),settled=Promise.allSettled(jobs);await assert.rejects(work.send(new Uint8Array(65536),()=>true),/unavailable/);arbiter.close();assert.ok((await settled).every(x=>x.status==='rejected'));assert.deepEqual(out,[])}finally{held.close();arbiter.close()}
});

test('optional native accounting is class-specific and control still sends with an essential backlog',async()=>{
 const out=[],arbiter=createSharedSendArbiter(),essential=channel('essential',out),optional=channel('optional',out);essential.bufferedAmount=60*1024;
 const a=arbiter.register(essential,'p','essential'),b=arbiter.register(optional,'p','optional');
 try{await b.send(new Uint8Array(1024),()=>true);assert.equal(out[0][0],'optional');assert(a.trySend('control',()=>true));assert.equal(out[1][0],'essential')}finally{arbiter.close()}
});

test('sustained essential bytes give optional work a bounded opportunity while control keeps moving',async()=>{
 const out=[],arbiter=createSharedSendArbiter(),block=channel('block',out),sound=channel('sound',out),clip=channel('clip',out);block.bufferedAmount=65536;
 sound.send=value=>{out.push(['sound',value.byteLength]);sound.bufferedAmount+=value.byteLength};clip.send=value=>{out.push(['clip',value.byteLength]);clip.bufferedAmount+=value.byteLength};
 const held=arbiter.register(block,'p','essential'),a=arbiter.register(sound,'p','essential'),b=arbiter.register(clip,'p','optional');
 try{const essentials=Array.from({length:40},()=>a.send(new Uint8Array(1024),()=>true));const options=Array.from({length:4},()=>b.send(new Uint8Array(1024),()=>true));block.bufferedAmount=0;await delay();
  const first=out.findIndex(x=>x[0]==='clip');assert(first>=0&&first<=16,`first optional after ${first} essential frames`);assert(out.slice(first+1).some(x=>x[0]==='sound'));assert.equal(clip.bufferedAmount,2048);assert(out.filter(x=>x[0]==='sound').length>=16);
  clip.bufferedAmount=0;await delay();await Promise.all([...essentials,...options]);assert.equal(out.filter(x=>x[0]==='clip').length,4)
 }finally{held.close();arbiter.close()}
});
test('optional class cap, global cap and revocation are enforced before handoff',async()=>{
 const out=[],arbiter=createSharedSendArbiter(),audio=channel('audio',out),clip=channel('clip',out);audio.bufferedAmount=63*1024;clip.bufferedAmount=2048;
 const a=arbiter.register(audio,'p','essential'),b=arbiter.register(clip,'p','optional');let valid=true;
 try{const queued=b.send(new Uint8Array(1024),()=>valid);await delay();assert.deepEqual(out,[]);valid=false;clip.bufferedAmount=0;audio.bufferedAmount=0;await assert.rejects(queued,/current/);assert.deepEqual(out,[]);await b.send(new Uint8Array(1024),()=>true);assert.equal(out.length,1)}finally{a.close();arbiter.close()}
});

test('maximum essential frames and continuous optional work both get turns',async()=>{
 const out=[],arbiter=createSharedSendArbiter(),block=channel('block',out),control=channel('control',out),clip=channel('clip',out);block.bufferedAmount=65536;
 const held=arbiter.register(block,'p','essential'),a=arbiter.register(control,'p','essential'),b=arbiter.register(clip,'p','optional');
 try{const essential=Array.from({length:3},()=>a.send(new Uint8Array(65536),()=>true));const optional=Array.from({length:8},()=>b.send(new Uint8Array(1024),()=>true));block.bufferedAmount=0;await delay();await Promise.all([...essential,...optional]);const kinds=out.map(x=>x[0]);assert.equal(kinds.filter(x=>x==='control').length,3);assert.equal(kinds.filter(x=>x==='clip').length,8);assert(kinds.indexOf('clip')<=1);assert(kinds.lastIndexOf('control')>kinds.indexOf('clip'))}finally{held.close();arbiter.close()}
});

function virtualQueueClock(){
 const oldSet=globalThis.setTimeout,oldClear=globalThis.clearTimeout,oldNow=Date.now;let now=0,id=0;const timers=new Map();
 globalThis.setTimeout=(fn,ms)=>{const key=++id;timers.set(key,{at:now+ms,fn});return key};globalThis.clearTimeout=key=>timers.delete(key);Date.now=()=>now;
 return {step(ms=20){const end=now+ms;for(;;){const first=[...timers].filter(([,x])=>x.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!first)break;timers.delete(first[0]);now=first[1].at;first[1].fn()}now=end},restore(){globalThis.setTimeout=oldSet;globalThis.clearTimeout=oldClear;Date.now=oldNow}};
}
test('continuous optional refill yields enough partial drains for a 64 KiB essential frame',async()=>{
 const clock=virtualQueueClock(),out=[],arbiter=createSharedSendArbiter(),audio=channel('audio',out),clip=channel('clip',out);audio.send=x=>{audio.bufferedAmount+=x.byteLength;out.push(['audio',x.byteLength])};clip.send=x=>{clip.bufferedAmount+=x.byteLength;out.push(['clip',x.byteLength])};const a=arbiter.register(audio,'p','essential'),b=arbiter.register(clip,'p','optional'),promises=[];
 try{for(let i=0;i<20;i++)promises.push(b.send(new Uint8Array(1024),()=>true).catch(()=>{}));let sent=false;const control=a.send(new Uint8Array(65536),()=>true).then(()=>{sent=true});for(let i=0;i<8;i++){clip.bufferedAmount=Math.max(0,clip.bufferedAmount-1024);clock.step();await Promise.resolve();if(sent)break}assert(sent,'the essential head must get an empty global buffer');assert(out.filter(x=>x[0]==='clip').length>=2);assert.equal(out.filter(x=>x[0]==='audio').length,1);await control}finally{arbiter.close();await Promise.all(promises);clock.restore()}
});
test('repeated 64 KiB essential heads and optional refill both progress through partial drains',async()=>{
 const clock=virtualQueueClock(),out=[],arbiter=createSharedSendArbiter(),audio=channel('audio',out),clip=channel('clip',out);audio.send=x=>{audio.bufferedAmount+=x.byteLength;out.push(['audio',x.byteLength])};clip.send=x=>{clip.bufferedAmount+=x.byteLength;out.push(['clip',x.byteLength])};const a=arbiter.register(audio,'p','essential'),b=arbiter.register(clip,'p','optional'),jobs=[];
 try{for(let i=0;i<3;i++)jobs.push(a.send(new Uint8Array(65536),()=>true).catch(()=>{}));for(let i=0;i<10;i++)jobs.push(b.send(new Uint8Array(1024),()=>true).catch(()=>{}));for(let i=0;i<210;i++){audio.bufferedAmount=Math.max(0,audio.bufferedAmount-1024);clip.bufferedAmount=Math.max(0,clip.bufferedAmount-1024);clock.step();if(out.filter(x=>x[0]==='audio').length===3&&out.filter(x=>x[0]==='clip').length>=2)break}const kinds=out.map(x=>x[0]);assert.equal(kinds.filter(x=>x==='audio').length,3);assert(kinds.filter(x=>x==='clip').length>=2);assert(kinds.indexOf('clip')<kinds.lastIndexOf('audio'));assert(kinds.lastIndexOf('audio')<kinds.length-1||kinds.filter(x=>x==='clip').length>=2)}finally{arbiter.close();await Promise.all(jobs);clock.restore()}
});

test('revocation releases an essential drain reservation without sending revoked bytes',async()=>{
 const clock=virtualQueueClock(),out=[],arbiter=createSharedSendArbiter(),audio=channel('audio',out),clip=channel('clip',out);audio.send=x=>{audio.bufferedAmount+=x.byteLength;out.push(['audio',x.byteLength])};clip.send=x=>{clip.bufferedAmount+=x.byteLength;out.push(['clip',x.byteLength])};const a=arbiter.register(audio,'p','essential'),b=arbiter.register(clip,'p','optional'),jobs=[];let current=true;
 try{for(let i=0;i<5;i++)jobs.push(b.send(new Uint8Array(1024),()=>true).catch(()=>{}));const large=a.send(new Uint8Array(65536),()=>current);const rejected=assert.rejects(large,/current/);clip.bufferedAmount-=1024;clock.step();assert.equal(a.trySend('control',()=>true),false,'drain reservation blocks bypass');current=false;clip.bufferedAmount-=1024;clock.step();await rejected;assert.equal(out.filter(x=>x[0]==='audio').length,0);assert(out.filter(x=>x[0]==='clip').length>=4,'optional work resumes after revocation')}finally{arbiter.close();await Promise.all(jobs);clock.restore()}
});
