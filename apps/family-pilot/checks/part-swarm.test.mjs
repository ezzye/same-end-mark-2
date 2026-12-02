import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundled=await build({stdin:{contents:"export * from './src/part-swarm'; export * from './src/live-object-bandwidth';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false});
const {fetchParts,createLiveObjectBandwidth}=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));

import {network} from './part-swarm-network.mjs';
const names=n=>Array.from({length:n},(_,i)=>'p'+String(i).padStart(3,'0'));
const swarm=(w,parts,suppliers)=>w.run(fetchParts({parts,suppliers:typeof suppliers==='function'?suppliers:()=>suppliers,fetch:w.fetch,now:w.now,timer:w.timer}));

test('four equal holders fetch a file in about a quarter of the time of one',async()=>{
  const steady={ms:()=>1000};
  const one=await swarm(network({a:steady}),names(40),['a']);
  const four=await swarm(network({a:steady,b:steady,c:steady,d:steady}),names(40),['a','b','c','d']);
  assert.equal(one.ms,40_000);assert.equal(four.ms,10_000);
  assert.equal(four.result.missing.length,0);
  assert.deepEqual([...four.result.carried.values()],[10,10,10,10]);
});

test('with a single holder the order and timing are exactly the old one-at-a-time behaviour',async()=>{
  const w=network({a:{ms:()=>700}}),r=await swarm(w,names(6),['a']);
  assert.deepEqual(w.log.map(([,part])=>part),names(6));assert.equal(r.ms,4200);
});

test('a fast holder carries more parts than a slow one, and the start of the file arrives first',async()=>{
  const w=network({fast:{ms:()=>200},slow:{ms:()=>1000}}),r=await swarm(w,names(12),['slow','fast']);
  assert.equal(r.result.carried.get('fast'),10);assert.equal(r.result.carried.get('slow'),2);
  assert.equal(w.log[0][1]<='p001',true);
});

test('a holder who leaves part-way costs nothing but their unfinished part',async()=>{
  const w=network({a:{ms:()=>1000},b:{ms:()=>1000,gone:2500}}),r=await swarm(w,names(10),['a','b']);
  assert.equal(r.result.missing.length,0);
  assert.equal(r.result.carried.get('b'),2);assert.equal(r.result.carried.get('a'),8);
  assert.equal(r.ms<=9000,true,String(r.ms));
});

test('a part that hangs with one holder is taken by an idle holder long before the timeout',async()=>{
  const w=network({a:{ms:()=>500},b:{ms:part=>part==='p001'?Infinity:500}}),r=await swarm(w,names(8),['a','b']);
  assert.equal(r.result.missing.length,0);
  assert.equal(r.ms<6000,true,String(r.ms));
});

test('a holder that fails everything is asked for each part once, and a part nobody can supply is reported missing',async()=>{
  const w=network({a:{ms:()=>300,bad:part=>part==='p002'},b:{ms:()=>300,bad:()=>true}}),r=await swarm(w,names(5),['a','b']);
  assert.deepEqual(r.result.missing,['p002']);
  assert.equal(r.result.parts.size,4);assert.equal(r.result.carried.get('b'),undefined);
});

test('someone who arrives part-way joins in, and nobody at all ends at once with everything missing',async()=>{
  const w=network({a:{ms:()=>1000},b:{ms:()=>1000}});let here=['a'];w.timer(3500,()=>{here=['a','b'];});
  const r=await swarm(w,names(10),()=>here);
  assert.equal(r.result.missing.length,0);assert.equal(r.ms<10_000,true);assert.equal(r.result.carried.get('b')>0,true);
  const none=await swarm(network({}),names(3),[]);assert.deepEqual(none.result.missing,names(3));assert.equal(none.ms,0);
});

const flush=()=>new Promise(resolve=>setImmediate(resolve));
function controlledLinks(initial){
  let time=0,peers=initial,wake;
  const calls=[],timers=new Set();
  return {calls,timers,
    get subscribed(){return wake!==undefined;},
    change(next){peers=next;wake?.();},
    async advance(ms){
      const end=time+ms;
      for(;;){
        const next=[...timers].sort((a,b)=>a.at-b.at)[0];
        if(!next||next.at>end)break;
        time=next.at;timers.delete(next);next.run();await flush();
      }
      time=end;
    },
    options:{
      now:()=>time,suppliers:()=>peers,
      subscribe(next){wake=next;return ()=>{wake=undefined;};},
      timer(ms,run){const item={at:time+ms,run};timers.add(item);return ()=>timers.delete(item);},
      fetch(peer,part,signal,receiving){
        return new Promise((resolve,reject)=>calls.push({peer,part,signal,receiving,resolve,reject}));
      }
    }};
}

test('a late verified holder can take the last unanswered retained part before the normal hedge',async()=>{
  const w=controlledLinks(['manifest-only','holding-peer']);
  const tail='last retained clip part';
  let held=false;
  const work=fetchParts({parts:[tail],hasPart:(peer,part)=>held&&peer==='holding-peer'&&part===tail,...w.options});
  await flush();
  assert.deepEqual(w.calls.map(c=>c.peer),['manifest-only']);
  await w.advance(1000);
  held=true;w.change(['manifest-only','holding-peer']);await flush();
  assert.deepEqual(w.calls.map(c=>c.peer),['manifest-only','holding-peer']);
  const bytes=new Uint8Array(59_825);
  w.calls[1].resolve(bytes);
  assert.equal((await work).parts.get(tail),bytes);
  assert.equal(w.calls[0].signal.aborted,true);
});

test('a hint leaves acknowledged data alone and an unavailable or departing holder gives way to fallback',async()=>{
  const w=controlledLinks(['sending','hinted','fallback']);
  let hint=false;
  const work=fetchParts({parts:['retained'],hasPart:peer=>hint&&peer==='hinted',...w.options});
  await flush();
  w.calls[0].receiving();
  hint=true;w.change(['sending','hinted','fallback']);await flush();
  assert.deepEqual(w.calls.map(c=>c.peer),['sending']);
  w.change(['hinted','fallback']);await flush();
  assert.equal(w.calls[0].signal.aborted,true);
  assert.equal(w.calls[1].peer,'hinted');
  w.calls[0].reject(w.calls[0].signal.reason);
  w.calls[1].reject(Error('Kept content unavailable'));
  await flush();
  assert.deepEqual(w.calls.map(c=>c.peer),['sending','hinted','fallback']);
  w.calls[2].resolve('verified');
  assert.equal((await work).parts.get('retained'),'verified');
});

test('the swarm uses four links and waits for a detached attempt to drain before assigning its slot',async()=>{
  const abort=new AbortController(),w=controlledLinks(['a','b','c','d','e','f']);
  const work=fetchParts({parts:names(8),signal:abort.signal,...w.options});
  await flush();
  assert.deepEqual(w.calls.map(call=>call.peer),['a','b','c','d']);
  w.change(['b','c','d','e','f']);await flush();
  assert.equal(w.calls[0].signal.aborted,true);
  assert.equal(w.calls.length,4);
  w.calls[0].reject(w.calls[0].signal.reason);await flush();
  assert.equal(w.calls[4].peer,'e');assert.equal(w.calls[4].part,'p000');
  abort.abort();await work;
  assert(w.calls.every(call=>call.signal.aborted));
});

test('a winning hedge cancels the first attempt and ignores its late completion',async()=>{
  const w=controlledLinks(['a','b']);
  const work=fetchParts({parts:['only'],...w.options});
  await flush();await w.advance(4001);
  assert.deepEqual(w.calls.map(call=>call.peer),['a','b']);
  w.calls[1].resolve('winner');
  const result=await work;
  assert.equal(w.calls[0].signal.aborted,true);
  assert.equal(w.calls[1].signal.aborted,false);
  assert.equal(w.timers.size,0);assert.equal(w.subscribed,false);
  w.calls[0].resolve('loser');await flush();
  assert.deepEqual([...result.parts],[['only','winner']]);
  assert.deepEqual([...result.carried],[['b',1]]);
});

test('scope abort returns a stable partial result even if aborted fetches later report success',async()=>{
  const abort=new AbortController(),w=controlledLinks(['a','b']);
  const work=fetchParts({parts:names(3),signal:abort.signal,...w.options});
  await flush();w.calls[0].resolve('first');await flush();
  const pending=w.calls.slice(1);
  abort.abort();
  const result=await work;
  assert(pending.every(call=>call.signal.aborted));
  assert.equal(w.timers.size,0);assert.equal(w.subscribed,false);
  for(const call of pending)call.resolve('late');
  await flush();
  assert.deepEqual([...result.parts],[['p000','first']]);
  assert.deepEqual(result.missing,['p001','p002']);
});

test('a late supplier can take over when two attempts on the last part stall',async()=>{
  const w=controlledLinks(['a','b']);
  const work=fetchParts({parts:['only'],...w.options});
  await flush();await w.advance(4001);
  w.change(['a','b','c']);await flush();
  assert.deepEqual(w.calls.map(call=>call.peer),['a','b']);
  await w.advance(8000);
  assert.equal(w.calls[0].signal.aborted,true);
  assert.deepEqual(w.calls.map(call=>call.peer),['a','b','c']);
  w.calls[2].resolve('healthy');
  assert.equal((await work).parts.get('only'),'healthy');
  assert.equal(w.calls[1].signal.aborted,true);
});

test('hung competing suppliers have bounded attempts, and a sole holder keeps its transport time',async()=>{
  const stalled=controlledLinks(['a','b']);
  const missing=fetchParts({parts:['only'],...stalled.options});
  await flush();await stalled.advance(17_000);
  assert.deepEqual((await missing).missing,['only']);
  assert(stalled.calls.every(call=>call.signal.aborted));
  const sole=controlledLinks(['a','b']);
  const long=fetchParts({parts:['only'],...sole.options});
  await flush();await sole.advance(4001);
  sole.calls[1].reject(Error('unavailable'));await flush();
  await sole.advance(30_000);
  assert.equal(sole.calls[0].signal.aborted,false);
  sole.calls[0].resolve('slow but available');
  assert.equal((await long).parts.get('only'),'slow but available');
});

test('a timeout on one part preserves a supplier that can complete a different part',async()=>{
  const w=controlledLinks(['a','b']);
  const work=fetchParts({parts:['first','second'],...w.options});
  await flush();
  w.calls[1].reject(Error('second unavailable here'));await flush();
  await w.advance(12_001);
  assert(w.calls[0].signal.aborted);
  w.calls[0].reject(w.calls[0].signal.reason);await flush();
  assert.deepEqual(w.calls.map(({peer,part})=>[peer,part]),[
    ['a','first'],['b','second'],['b','first'],['a','second']
  ]);
  w.calls[2].resolve('first bytes');w.calls[3].resolve('second bytes');
  assert.deepEqual([...(await work).parts],[['first','first bytes'],['second','second bytes']]);
});

test('the retained-parts watchdog leaves blocked sources alone during live demand, then times real waiting',async()=>{
 const w=controlledLinks(['one','two']);
 const bandwidth=createLiveObjectBandwidth(100,w.options.now);
 const work=fetchParts({parts:['tail'],...w.options,now:bandwidth.clock});
 await flush();
 assert.deepEqual(w.calls.map(c=>c.peer),['one']);
 const release=bandwidth.beginLive();
 await w.advance(13000);
 assert.deepEqual(w.calls.map(c=>c.peer),['one'],'a deliberate live wait spent neither the hedge nor the timeout');
 assert.equal(w.calls[0].signal.aborted,false);
 release();w.change(['one','two']);
 await w.advance(4001);
 assert.deepEqual(w.calls.map(c=>c.peer),['one','two']);
 await w.advance(8000);
 assert.equal(w.calls[0].signal.aborted,true,'real unserved time can still retire a supplier');
 w.calls[0].reject(w.calls[0].signal.reason);
 w.calls[1].resolve('signed part');
 assert.equal((await work).parts.get('tail'),'signed part');
});

test('watchdog pauses for a player reservation after its live request ends, then resumes on spare',async()=>{
 const w=controlledLinks(['one','two']);
 const bandwidth=createLiveObjectBandwidth(100,w.options.now);
 bandwidth.setCapacity('reserved');
 const endLive=bandwidth.beginLive();
 const work=fetchParts({parts:['tail'],...w.options,now:bandwidth.clock});
 await flush();
 endLive();
 await w.advance(30000);
 assert.deepEqual(w.calls.map(c=>c.peer),['one'],'reservation consumes neither hedge nor timeout after live request ends');
 assert.equal(w.calls[0].signal.aborted,false);
 bandwidth.setCapacity('spare');w.change(['one','two']);
 await w.advance(4001);
 assert.deepEqual(w.calls.map(c=>c.peer),['one','two'],'watchdog resumes real waiting once upload capacity is spare');
 await w.advance(8000);
 assert.equal(w.calls[0].signal.aborted,true);
 w.calls[0].reject(w.calls[0].signal.reason);w.calls[1].resolve('signed part');
 assert.equal((await work).parts.get('tail'),'signed part');
});
