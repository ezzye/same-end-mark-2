import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const out=await build({entryPoints:['src/room-message-budget.ts'],bundle:true,platform:'node',format:'esm',write:false});const {createRoomMessageBudget}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));
function fixture(engine=()=>true,valid=()=>true){let time=0,next=1;const tasks=new Map(),calls=[];const timers={valid,setTimeout(fn,ms){const id=next++;tasks.set(id,{at:time+ms,fn});return id},clearTimeout(id){tasks.delete(id)}};const budget=createRoomMessageBudget((id,raw)=>{calls.push({id,raw,time});return engine(id,raw)},()=>time,timers);return {budget,calls,tasks,setTime(t){time=t},advance(ms){const end=time+ms;while(true){const entry=[...tasks].sort((a,b)=>a[1].at-b[1].at)[0];if(!entry||entry[1].at>end)break;tasks.delete(entry[0]);time=entry[1].at;entry[1].fn()}time=end}}}
test('burst from all producers drains FIFO without duplication and respects rolling rate',()=>{const f=fixture(),items=Array.from({length:40},(_,i)=>JSON.stringify({type:['clip-card','ai-clip-caption','match-update','text'][i%4],id:i}));for(const raw of items)assert(f.budget.send('p',raw));assert.equal(f.calls.length,1);f.advance(999);assert.equal(f.calls.length,16);f.advance(1);assert.equal(f.calls.length,16);f.advance(1000);assert.equal(f.calls.length,31);f.advance(1000);assert.deepEqual(f.calls.map(x=>x.raw),items);for(const call of f.calls)assert(f.calls.filter(x=>x.time>call.time-1000&&x.time<=call.time).length<=16);assert.equal(f.tasks.size,0)});
test('failed engine sends count, remain queued and eventually deliver once',()=>{let accepts=false;const f=fixture(()=>accepts);assert(f.budget.send('p','one'));assert(f.budget.send('p','one'));assert.equal(f.calls.length,1);f.advance(800);assert.equal(f.calls.length,13);accepts=true;f.advance(200);assert.equal(f.calls.length,14);f.advance(500);assert.equal(f.calls.length,14)});
test('bounded frames and bytes recover as engine accepts queued work',()=>{let accepts=false;const f=fixture(()=>accepts);for(let i=0;i<64;i++)assert(f.budget.send('p',String(i)));assert.equal(f.budget.send('p','overflow'),false);accepts=true;f.advance(1000);assert(f.budget.send('p','overflow'));const g=fixture(()=>false);for(let i=0;i<32;i++)assert(g.budget.send('p',String(i).padStart(4,'0')+'x'.repeat(4092)));assert.equal(g.budget.send('p','next'),false);assert.equal(g.budget.send('p','é'.repeat(2049)),false);assert.equal(g.budget.send('p','x'.repeat(4097)),false)});
test('deadline discards failed frames; forget and clear cancel future attempts',()=>{const f=fixture(()=>false);assert(f.budget.send('p','old'));f.advance(10000);const count=f.calls.length;f.advance(1000);assert.equal(f.calls.length,count);assert(f.budget.send('p','new'));f.budget.forget('p');const after=f.calls.length;f.advance(1000);assert.equal(f.calls.length,after);assert(f.budget.send('a','a'));assert(f.budget.send('b','b'));f.budget.clear();const end=f.calls.length;f.advance(11000);assert.equal(f.calls.length,end);assert.equal(f.tasks.size,0)});
test('independent peer windows and aggregate backpressure allow more than eight recipients',()=>{
 const open=fixture();for(let i=0;i<70;i++)assert(open.budget.send(String(i),'message'));
 assert.equal(open.calls.length,70);
 const blocked=fixture(()=>false);for(let i=0;i<512;i++)assert(blocked.budget.send(String(i%16),String(i)));
 assert.equal(blocked.budget.send('another peer','overflow'),false);
 blocked.budget.forget('0');assert(blocked.budget.send('another peer','retry'));
 blocked.budget.clear();assert.equal(blocked.budget.inspect().frames,0);
});
test('backwards or invalid clock fails closed without accumulating queue',()=>{const f=fixture();f.setTime(100);assert(f.budget.send('p','x'));f.setTime(99);for(let i=0;i<100;i++)assert.equal(f.budget.send('p',String(i)),false);f.setTime(NaN);assert.equal(f.budget.send('p','x'),false);f.setTime(100);for(let i=0;i<15;i++)assert(f.budget.send('p',String(i)));assert.equal(f.calls.length,1);f.advance(1000);assert.equal(f.calls.length,16);assert(f.budget.send('p','done'));f.advance(40);assert.equal(f.calls.length,17)});

test('obsolete queued notes and scores are discarded before sending newer updates',()=>{let accepting=false;const current=new Set(['note-old','score-old']);const f=fixture(()=>accepting,(_peer,raw)=>current.has(raw));assert(f.budget.send('p','note-old'));assert(f.budget.send('p','score-old'));current.delete('note-old');current.delete('score-old');current.add('note-tombstone');current.add('score-new');assert(f.budget.send('p','note-tombstone'));assert(f.budget.send('p','score-new'));accepting=true;f.advance(1000);assert.deepEqual(f.calls.filter(x=>x.time>0).map(x=>x.raw),['note-tombstone','score-new']);assert.equal(f.tasks.size,0)});

test('repeated media history reserves bounded admission for chat and withdrawals',()=>{
 let blocked=true;const f=fixture(()=>!blocked);
 for(let i=0;i<56;i++)assert(f.budget.send('p',JSON.stringify({type:'clip-card',id:i})));
 assert.equal(f.budget.send('p',JSON.stringify({type:'clip-card',id:56})),false);
 assert(f.budget.send('p',JSON.stringify({type:'room-text',text:'Hello'})));
 assert(f.budget.send('p',JSON.stringify({type:'clip-withdraw',clipIds:['old']})));
 for(let i=0;i<6;i++)assert(f.budget.send('p','control-'+i));
 assert.equal(f.budget.send('p','over-capacity'),false);
 blocked=false;f.advance(5000);assert(f.calls.some(x=>x.raw.includes('Hello')));assert(f.calls.some(x=>x.raw.includes('clip-withdraw')));assert.equal(f.tasks.size,0);
});


test('audio history preserves chat and audio withdrawal reserve under backpressure',()=>{
 let blocked=true;const f=fixture(()=>!blocked);
 for(let i=0;i<56;i++)assert(f.budget.send('p',JSON.stringify({type:i%2?'clip-audio-asset-have':'clip-audio-asset-card',id:i})));
 assert.equal(f.budget.send('p',JSON.stringify({type:'clip-audio-asset-card',id:56})),false);
 assert(f.budget.send('p',JSON.stringify({type:'room-text',text:'Hello'})));
 assert(f.budget.send('p',JSON.stringify({type:'clip-audio-asset-withdraw',clipIds:['old']})));
 blocked=false;f.advance(5000);assert(f.calls.some(x=>x.raw.includes('Hello')));assert(f.calls.some(x=>x.raw.includes('clip-audio-asset-withdraw')));assert.equal(f.tasks.size,0);
});

test('picture and programme still history use background reserve and preserve chat under backpressure',()=>{
 let blocked=true;const f=fixture(()=>!blocked);
 for(let i=0;i<56;i++)assert(f.budget.send('p',JSON.stringify({type:['clip-still-v2-have','clip-still-v2-card','programme-still-card','programme-still-receipt'][i%4],id:i})));
 assert.equal(f.budget.send('p',JSON.stringify({type:'programme-still-card',id:56})),false);
 assert.equal(f.budget.send('p',JSON.stringify({type:'programme-still-receipt',id:57})),false);assert(f.budget.send('p',JSON.stringify({type:'room-text',text:'Hello'})));
 blocked=false;f.advance(5000);assert(f.calls.some(x=>x.raw.includes('Hello')));assert.equal(f.tasks.size,0);
});
test('queue inspection never pumps, validates, prunes or changes pending messages',()=>{let validations=0;const f=fixture(()=>false,()=>{validations++;return true});assert(f.budget.send('p','one'));const prior=validations,calls=f.calls.length,tasks=f.tasks.size;f.setTime(20000);assert.deepEqual(f.budget.inspect(),{peers:1,frames:1,bytes:3});assert.equal(validations,prior);assert.equal(f.calls.length,calls);assert.equal(f.tasks.size,tasks);f.budget.clear()});

test('source-wrapped asset history preserves chat and withdrawal reserve',()=>{
 let blocked=true;const f=fixture(()=>!blocked),frame=(type,id)=>JSON.stringify({type:'source-asset/1',source:{member:'m',sourceKey:'k',generation:1},payload:{type,id}});
 for(let i=0;i<56;i++)assert(f.budget.send('p',frame(i%2?'clip-audio-asset-have':'clip-still-card',i)));
 assert.equal(f.budget.send('p',frame('clip-still-card',56)),false);assert(f.budget.send('p',JSON.stringify({type:'room-text',text:'Hello'})));assert(f.budget.send('p',frame('clip-audio-asset-withdraw',57)));
 blocked=false;f.advance(5000);assert(f.calls.some(x=>x.raw.includes('Hello')));assert(f.calls.some(x=>x.raw.includes('clip-audio-asset-withdraw')));assert.equal(f.tasks.size,0);
});

test('source-wrapped caption history leaves room for chat',()=>{
 let blocked=true;const f=fixture(()=>!blocked),frame=id=>JSON.stringify({type:'source-caption/1',source:{member:'m',sourceKey:'k',generation:1},payload:{type:'ai-clip-caption',id}});
 for(let i=0;i<56;i++)assert(f.budget.send('p',frame(i)));
 assert.equal(f.budget.send('p',frame(56)),false);assert(f.budget.send('p',JSON.stringify({type:'room-text',text:'Hello'})));
 blocked=false;f.advance(5000);assert(f.calls.some(x=>x.raw.includes('Hello')));assert.equal(f.tasks.size,0);
});

test('retained video and caption replay preserve room for member chat',()=>{
 let blocked=true;const f=fixture(()=>!blocked),frame=(id)=>JSON.stringify({type:id%2?'source-retained-caption/1':'source-retained/1',source:{member:'m',sourceKey:'k',generation:1},payload:{type:id%2?'ai-clip-caption':'clip-card',id}});
 for(let i=0;i<56;i++)assert(f.budget.send('p',frame(i)));assert.equal(f.budget.send('p',frame(56)),false);assert(f.budget.send('p',JSON.stringify({type:'room-text',text:'Hello'})));blocked=false;f.advance(5000);assert(f.calls.some(x=>x.raw.includes('Hello')));assert.equal(f.tasks.size,0);
});

test('compact offers coalesce only until the next legacy hello and obey the same queue limits',()=>{
 const hello=version=>JSON.stringify({type:'live-audio-hello',version});
 const f=fixture();
 const send=v=>f.budget.send('a',hello(v));
 for(const v of [1,2,2,1,2,2,2])assert(send(v));
 assert.equal(f.budget.inspect().frames,3);
 assert(f.budget.send('b',hello(1)));
 f.advance(700);
 assert.deepEqual(f.calls.filter(x=>x.id==='a').map(x=>JSON.parse(x.raw).version),[1,2,1,2]);
 assert.deepEqual(f.calls.filter(x=>x.id==='b').map(x=>JSON.parse(x.raw).version),[1]);
 assert.equal(f.budget.inspect().bytes,0);
 const full=fixture(()=>false);
 for(const v of [2,1])assert(full.budget.send('a',hello(v)));
 for(let i=0;i<62;i++)assert(full.budget.send('a','other-'+i));
 assert.equal(full.budget.send('a',hello(2)),false);
 assert.equal(full.budget.inspect().frames,64);
 full.budget.clear();
});
test('a real fallback invalidates every pending compact offer, leaving the legacy request intact',()=>{
 const hello=version=>JSON.stringify({type:'live-audio-hello',version});
 let compact=true;
 const f=fixture(()=>true,(_id,raw)=>raw!==hello(2)||compact);
 for(const v of [1,2,1,2])assert(f.budget.send('a',hello(v)));
 compact=false;f.advance(500);
 assert.deepEqual(f.calls.map(x=>JSON.parse(x.raw).version),[1,1]);
 assert.equal(f.budget.inspect().frames,0);
});
