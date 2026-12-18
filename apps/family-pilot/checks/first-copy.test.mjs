import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';
import {readFileSync} from 'node:fs';

const built=await build({stdin:{contents:"export {createFirstCopies} from './src/first-copy';export {readStreamingConfig} from './src/streaming-config'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/first-copy-test.cjs');mod.filename=mod.id;mod.paths=Module._nodeModulePaths(process.cwd());mod._compile(built.outputFiles[0].text,mod.filename);
const {createFirstCopies,readStreamingConfig}=mod.exports;

const settings={enabled:true,waitMs:3000,judgeMs:4000,tries:2,remember:30,tryOthersEvery:0};
const people=(...ids)=>ids.map(id=>({id,spreads:true}));
function copies(over={}){
  let t=0;
  const c=createFirstCopies({settings:{...settings,...over},fragmentMs:2000,now:()=>t,random:()=>0});
  return {c,at:ms=>{t=ms;},pass:ms=>{t+=ms;},now:()=>t};
}
/** One fragment: given to whoever is chosen, who holds it after `takes` ms, and the others after `spread[id]` more. */
function round(k,hash,seq,neighbours,takes,spread){
  const to=k.c.begin(hash,seq,neighbours,neighbours.length-1);
  if(!to)return to;
  k.pass(takes(to));
  assert.equal(k.c.held(hash,to),true,'the first to hold it releases it');
  const began=k.now();
  for(const n of neighbours)if(n.id!==to&&spread(to)!==undefined){k.at(began+spread(to));k.c.held(hash,n.id);}
  k.at(began+settings.judgeMs);
  assert.deepEqual(k.c.due(neighbours,neighbours.length-1),[]);
  return to;
}

test('first copies are enabled in Q30 and opt-in for legacy settings',()=>{
  assert.equal(readStreamingConfig().firstCopy.enabled,true);
  const old=JSON.parse(readFileSync('streaming-config.json','utf8'));delete old.firstCopy;
  assert.equal(readStreamingConfig(old).firstCopy.enabled,false);
  assert.throws(()=>readStreamingConfig({...old,firstCopy:{enabled:true,waitMs:1,judgeMs:4000,tries:2,remember:30,tryOthersEvery:0}}),/firstCopy\.waitMs/);
});

test('nobody is chosen when it is switched off or nobody passes the stream on',()=>{
  assert.equal(copies({enabled:false}).c.begin('h',1,people('a','b'),1),undefined);
  assert.equal(copies().c.begin('h',1,[{id:'a',spreads:false}],0),undefined);
  assert.equal(copies().c.begin('h',1,[],0),undefined);
});

test('equal neighbours take turns',()=>{
  const k=copies(),chosen=[];
  for(let s=1;s<=9;s++)chosen.push(round(k,'h'+s,s,people('a','b','c'),()=>500,()=>500));
  assert.deepEqual(chosen.map(id=>chosen.filter(x=>x===id).length),Array(9).fill(3));
});

test('a full reservation table leaves the next fragment unrestricted and preserves all existing timeouts',()=>{
  const k=copies({tries:1}),neighbours=people('a');
  for(let i=1;i<=64;i++)assert.equal(k.c.begin('h'+i,i,neighbours,0),'a');
  assert.equal(k.c.begin('h65',65,neighbours,0),undefined);
  assert.equal(k.c.waitingFor('h1'),'a');
  k.pass(settings.waitMs);
  assert.equal(k.c.due(neighbours,0).length,64);
  assert.equal(k.c.snapshot().waiting,0);
});

test('a reservation grants at most one extra offer to a stalled viewer, including across reassignment',()=>{
  const k=copies(),neighbours=people('a','b','c');
  assert.equal(k.c.begin('h',1,neighbours,2),'a');
  assert.equal(k.c.offerUrgent('h','a'),false);
  assert.equal(k.c.offerUrgent('h','b'),true);
  assert.equal(k.c.offerUrgent('h','c'),false);
  assert.equal(k.c.due(people('b','c'),1).length,1);
  assert.equal(k.c.offerUrgent('h','c'),false);
});

test('a provisional init credit is spent once even when multiple transfers need a retry in the same pass',()=>{
  const k=copies(),initial=people('a');
  k.c.begin('one',1,initial,1);k.c.begin('two',2,initial,1);
  const next={id:'b',spreads:true,initCredit:{used:false}};
  const steps=k.c.due([next],1);
  assert.deepEqual(steps,[{hash:'one',to:'b'},{hash:'two'}]);
  assert.equal(k.c.begin('three',3,[next],1),undefined);
  assert.equal(k.c.waitingFor('one'),'b');
});

test('a neighbour who spreads fragments slowly is given fewer first copies',()=>{
  const k=copies(),count={a:0,b:0,slow:0};
  for(let s=1;s<=40;s++)count[round(k,'h'+s,s,people('a','b','slow'),()=>500,to=>to==='slow'?3900:400)]++;
  assert(count.slow<=3,JSON.stringify(count));
  assert(count.a>=15&&count.b>=15,JSON.stringify(count));
  const known=k.c.snapshot().capacity;
  assert(known.slow<known.a&&known.slow<known.b);
});

test('a first copy nobody takes is offered to the next neighbour, and then to everyone',()=>{
  const k=copies();
  const first=k.c.begin('h',1,people('a','b','c'),2);
  assert.equal(k.c.waitingFor('h'),first);
  k.pass(2999);assert.deepEqual(k.c.due(people('a','b','c'),2),[]);
  k.pass(1);
  const [again]=k.c.due(people('a','b','c'),2);
  assert.equal(again.hash,'h');assert(again.to&&again.to!==first);
  assert.equal(k.c.waitingFor('h'),again.to);
  k.pass(3000);
  assert.deepEqual(k.c.due(people('a','b','c'),2),[{hash:'h'}]);
  assert.equal(k.c.waitingFor('h'),undefined,'everyone has been told');
  assert.equal(k.c.held('h','c'),false,'a later holder does not release it twice');
  const s=k.c.snapshot();
  assert.deepEqual([s.started,s.offeredAgain,s.gaveUp],[1,1,1]);
  assert(s.capacity[first]<0.1&&s.capacity[again.to]<0.1,'both are remembered as not having taken it');
});

test('someone else holding it first releases it, and the chosen neighbour is scored on what they did',()=>{
  const k=copies();
  const to=k.c.begin('h',1,people('a','b'),1),other=to==='a'?'b':'a';
  k.pass(800);
  assert.equal(k.c.held('h',other),true);
  assert.equal(k.c.waitingFor('h'),undefined);
  k.pass(4000);k.c.due(people('a','b'),1);
  assert(k.c.snapshot().capacity[to]<0.1);
});

test('a neighbour who leaves gives up what was being kept for them at once',()=>{
  const k=copies();
  const to=k.c.begin('h',1,people('a','b'),1);
  k.c.forget(to);
  const rest=people('a','b').filter(n=>n.id!==to);
  const [step]=k.c.due(rest,0);
  assert.equal(step.to,rest[0].id);
});

test('now and then the copy goes to whoever has had fewest',()=>{
  const k=copies({tryOthersEvery:5}),count={a:0,slow:0};
  for(let s=1;s<=40;s++)count[round(k,'h'+s,s,people('a','slow'),()=>500,to=>to==='slow'?3900:400)]++;
  assert(count.slow>=8,JSON.stringify(count));
});

test('two matching transfer endpoints qualify the timely relay immediately, regardless of which peer received the first grant',()=>{
  for(const [fast,slow] of [['a','z'],['z','a']]){
    const k=copies(),members=people(fast,slow,'m','n');
    const measured=(side,hash,from,to,elapsed)=>k.c.observeRelay(side,hash,from,to,elapsed,2000,3);
    k.c.begin('one',1,members,3);
    measured('download','slow-copy',slow,'n',5200);
    measured('upload','slow-copy',slow,'n',4100);
    measured('upload','one',fast,'m',120);
    assert.equal(k.c.snapshot().relayCapacity[fast],undefined);
    measured('download','one',fast,'m',210);
    for(let n=2;n<=5;n++)assert.equal(k.c.begin('part'+n,n,members,3),fast);
    k.pass(settings.waitMs+1);
    k.c.due(members,3);
    const observed=k.c.snapshot();
    assert(observed.relayCapacity[fast]>=3&&observed.relayCapacity[slow]<1);
    assert.equal(k.c.begin('next',6,members,3),fast,'a delayed first hop cannot erase measured outgoing delivery');
    assert.notEqual(k.c.begin('off',7,members.map(p=>({...p,spreads:p.id!==fast})),3),fast);
    k.c.forget(fast);
    assert.equal(k.c.snapshot().relayCapacity[fast],undefined);
  }
});

test('matched observations expire and a repeated, partial or mismatched claim cannot refresh them',()=>{
  const k=copies();
  const note=(side,hash,src,dst,ms)=>k.c.observeRelay(side,hash,src,dst,ms,2000,3);
  note('upload','h','a','b',120);
  for(const [hash,src,dst,ms] of [['other','a','b',120],['h','c','b',120],['h','a','c',120],['h','a','a',120],['h','a','b',0],['h','a','b',61000],['h','a','b','120']])note('download',hash,src,dst,ms);
  assert.deepEqual(Object.keys(k.c.snapshot().relayCapacity),[]);
  note('download','h','a','b',5000);
  assert.equal(k.c.snapshot().relayCapacity.a,0.4,'the slower endpoint bounds the rate');
  k.pass(11000);note('download','h','a','b',5);note('upload','h','a','b',5);
  k.pass(1000);assert.equal(k.c.snapshot().relayCapacity.a,undefined);
  note('upload','late','a','b',150);k.pass(12000);note('download','late','a','b',150);
  assert.equal(k.c.snapshot().relayCapacity.a,undefined);
  note('upload','withdraw','a','b',120);k.c.forget('b');note('download','withdraw','a','b',140);
  note('upload','withdraw','a','b',120);
  assert.equal(k.c.snapshot().relayCapacity.a,undefined);
  note('upload','new-copy','a','b',120);note('download','new-copy','a','b',140);
  assert(k.c.snapshot().relayCapacity.a>=3);
  k.c.forget('a');
  note('download','new-copy','a','b',140);note('upload','new-copy','a','b',120);
  assert.equal(k.c.snapshot().relayCapacity.a,undefined,'withdrawal fences both halves of a completed transfer');
});

const initViewer=id=>({id,spreads:true,awaitingMedia:true,initCredit:{used:false}});
const soleWithWaiter=()=>[{id:'a',spreads:true},{...initViewer('b'),spreads:false}];
test('the sole provisional relay gets its trial, then ordinary offers can start the other initialized viewers',()=>{
  const k=copies(),init=[initViewer('a'),initViewer('b')];
  assert.equal(k.c.begin('one',1,init,1),'a');
  k.c.held('one','a');
  assert.equal(k.c.begin('two',2,soleWithWaiter(),1),undefined);
  assert.equal(k.c.waitingFor('two'),undefined);
  assert.equal(k.c.begin('three',3,soleWithWaiter(),1),undefined);
  k.pass(2*settings.waitMs);
  assert.equal(k.c.begin('four',4,soleWithWaiter(),1),'a');
  assert.equal(k.c.snapshot().started,2);
});
test('a corroborated adequate relay keeps the next first copy even while other viewers await media',()=>{
 const k=copies(),initial=[initViewer('a'),initViewer('b')];k.c.begin('one',1,initial,1);
 k.c.observeRelay('download','one','a','b',140,2000,1);k.c.observeRelay('upload','one','a','b',120,2000,1);
 assert.equal(k.c.begin('two',2,soleWithWaiter(),1),'a');
 k.pass(12000);
 assert.equal(k.c.begin('later',3,soleWithWaiter(),1),'a');
});
test('a second eligible seed ends startup broadening and the original reservation still retries normally',()=>{
 const k=copies();k.c.begin('one',1,[initViewer('a'),initViewer('b')],1);
 assert.equal(k.c.begin('two',2,soleWithWaiter(),1),undefined);
 k.pass(settings.waitMs);
 assert.deepEqual(k.c.due(people('a','b'),1),[{hash:'one',to:'b'}]);
 assert(k.c.begin('three',3,people('a','b'),1));
 assert.equal(k.c.begin('four',4,soleWithWaiter(),1),'a');
});
test('a lone viewer, legacy links and receive-only links require no readiness signal from another viewer',()=>{
 for(const neighbours of [[initViewer('a')],[initViewer('a'),{id:'other',spreads:false}]]){
  const k=copies(),others=neighbours.length-1;
  assert.equal(k.c.begin('one',1,neighbours,others),'a');
  assert.equal(k.c.begin('two',2,[...people('a'),...neighbours.slice(1)],others),'a');
 }
});
test('a failed initial offer clears the startup exception and a fresh epoch starts with its own trial',()=>{
 const k=copies();k.c.begin('old',1,[initViewer('a'),initViewer('b')],1);
 k.c.drop('old');assert.equal(k.c.begin('next',2,soleWithWaiter(),1),'a');
 k.c.reset();const to=k.c.begin('new',1,[initViewer('a'),initViewer('b')],1),other=to==='a'?'b':'a';
 assert.equal(k.c.begin('new-next',2,[...people(to),{...initViewer(other),spreads:false}],1),undefined);
});

test('a first copy making progress keeps one bounded turn, then the original fallback resumes',()=>{
 const k=copies(),peers=people('a','b','c');
 const to=k.c.begin('in flight',1,peers,2);
 const leading=h=>h==='in flight'?to:undefined;
 k.pass(3000);
 assert.deepEqual(k.c.due(peers,2,leading),[]);
 assert.equal(k.c.waitingFor('in flight'),to);
 assert.equal(k.c.offerUrgent('in flight','other'),true,'a playback emergency still discovers the source');
 k.pass(1999);assert.deepEqual(k.c.due(peers,2,leading),[]);
 k.pass(1);const [again]=k.c.due(peers,2,leading);
 assert(again.to&&again.to!==to);
 assert.equal(k.c.snapshot().offeredAgain,1);
 k.pass(3000);assert.deepEqual(k.c.due(peers,2,()=>again.to),[{hash:'in flight'}]);
});

test('the original relay can complete inside the extra turn without a second grant',()=>{
 const k=copies(),peers=people('a','b');
 const to=k.c.begin('x',1,peers,1);
 k.pass(3750);assert.deepEqual(k.c.due(peers,1,()=>to),[]);
 k.pass(930);assert.equal(k.c.held('x',to),true);
 k.pass(1000);assert.deepEqual(k.c.due(peers,1,()=>to),[]);
 assert.equal(k.c.snapshot().offeredAgain,0);
 assert.equal(k.c.waitingFor('x'),undefined);
});

for(const why of ['different relay','different object','disconnected','no progress','withdrawn'])test('retry remains available for '+why,()=>{
 const k=copies(),peers=people('a','b');
 const to=k.c.begin('x',1,peers,1);
 const other=peers.find(p=>p.id!==to).id;
 k.pass(3000);
 if(why==='disconnected')k.c.forget(to);
 if(why==='withdrawn')peers.find(p=>p.id===to).spreads=false;
 const hint=h=>why==='different relay'?other:why==='different object'&&h!=='y'||why==='no progress'?undefined:to;
 assert.deepEqual(k.c.due(peers,1,hint),[{hash:'x',to:other}]);
});

test('a quiet upload loses its lead inside the extra turn',()=>{
 const k=copies(),peers=people('a','b');
 const to=k.c.begin('x',1,peers,1);
 k.pass(3100);assert.deepEqual(k.c.due(peers,1,()=>to),[]);
 k.pass(220);const [again]=k.c.due(peers,1,()=>undefined);
 assert(again.to&&again.to!==to);
});
