// Old against new on the same made-up networks. The old way is modelled from kept-page-view/kept-page-replica as they
// were: one part at a time, each part tried with the holders in a fixed order, and Play fails if any part fails.
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {network} from './part-swarm-network.mjs';
const bundled=await build({stdin:{contents:"export * from './src/part-swarm';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false});
const {fetchParts}=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));
const PART=256*1024, mbps=x=>PART*8/(x*1e6)*1000;
const names=n=>Array.from({length:n},(_,i)=>'p'+String(i).padStart(3,'0'));
async function old(w,parts,holders){
  const got=new Map();
  for(const part of parts){
    let ok=false;
    for(const peer of holders)try{got.set(part,await w.fetch(peer,part));ok=true;break;}catch{/* next holder */}
    if(!ok)return {parts:got,missing:parts.filter(p=>!got.has(p))};
  }
  return {parts:got,missing:[]};
}
async function both(make,parts,holders){
  const a=make(),b=make();
  const before=await a.run(old(a,parts,holders));
  const after=await b.run(fetchParts({parts,suppliers:()=>holders,fetch:b.fetch,now:b.now,timer:b.timer}));
  return {old:{ms:before.ms,ok:!before.result.missing.length},new:{ms:after.ms,ok:!after.result.missing.length}};
}
const secs=ms=>(ms/1000).toFixed(1).padStart(7)+' s';
const video=names(80); // 20 MB

const named=[
  ['sharer alone, 5 Mbps',{sharer:{ms:()=>mbps(5)}},['sharer']],
  ['sharer 5 Mbps + three readers 10 Mbps',{sharer:{ms:()=>mbps(5)},r1:{ms:()=>mbps(10)},r2:{ms:()=>mbps(10)},r3:{ms:()=>mbps(10)}},['sharer','r1','r2','r3']],
  ['sharer on a phone 1 Mbps + three readers 20 Mbps',{sharer:{ms:()=>mbps(1)},r1:{ms:()=>mbps(20)},r2:{ms:()=>mbps(20)},r3:{ms:()=>mbps(20)}},['sharer','r1','r2','r3']],
  ['fastest holder happens to be first (old best case)',{r1:{ms:()=>mbps(20)},sharer:{ms:()=>mbps(1)},r2:{ms:()=>mbps(2)}},['r1','sharer','r2']],
  ['sharer leaves after 10 s, two readers 8 Mbps remain',{sharer:{ms:()=>mbps(8),gone:10_000},r1:{ms:()=>mbps(8)},r2:{ms:()=>mbps(8)}},['sharer','r1','r2']],
  ['first holder connected but stalled, two readers 8 Mbps',{stuck:{ms:()=>Infinity},r1:{ms:()=>mbps(8)},r2:{ms:()=>mbps(8)}},['stuck','r1','r2']],
  ['first holder has only every other part, reader has all',{half:{ms:()=>mbps(10),bad:p=>Number(p.slice(1))%2===1},r1:{ms:()=>mbps(10)}},['half','r1']],
  ['only holder leaves after 10 s',{sharer:{ms:()=>mbps(5),gone:10_000}},['sharer']],
];

test('named situations: the new way is never slower and never less complete',async()=>{
  console.log('\n  20 MB video (80 parts)'.padEnd(58)+'old'.padStart(10)+'new'.padStart(12));
  for(const [name,people,holders] of named){
    const r=await both(()=>network(people),video,holders);
    console.log('  '+name.padEnd(56)+(r.old.ok?secs(r.old.ms):'  failed '+secs(r.old.ms).trim()).padStart(10)+(r.new.ok?secs(r.new.ms):'  failed').padStart(12));
    assert.equal(r.new.ok||!r.old.ok,true,name+': new failed where old succeeded');
    if(r.old.ok)assert.equal(r.new.ms<=r.old.ms+1,true,`${name}: new ${r.new.ms} old ${r.old.ms}`);
  }
});

test('500 random rooms: speeds from 0.5 to 50 Mbps, people leaving, stalling and holding partial copies',async()=>{
  let seed=20261124;const rnd=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/2**32;};
  let faster=0,same=0,slower=0,rescued=0,worst=0,sumOld=0,sumNew=0,bothFail=0;
  for(let i=0;i<500;i++){
    const n=1+Math.floor(rnd()*6),parts=names(8+Math.floor(rnd()*120)),people={},holders=[];
    for(let k=0;k<n;k++){
      const speed=0.5*100**rnd(),jitter=rnd()*0.6,kind=rnd(),noise=Array.from({length:parts.length},()=>1+jitter*(rnd()-0.5));
      const missing=kind>0.85?new Set(parts.filter(()=>rnd()<0.4)):new Set();
      people['h'+k]={ms:p=>kind>0.92&&kind<=0.96?Infinity:mbps(speed)*noise[Number(p.slice(1))],
        ...(kind>0.7&&kind<=0.85?{gone:2000+rnd()*60_000}:{}),bad:p=>missing.has(p)};
      holders.push('h'+k);
    }
    const r=await both(()=>network(people),parts,holders);
    assert.equal(r.new.ok||!r.old.ok,true,`room ${i}: new failed where old succeeded`);
    if(!r.old.ok){if(r.new.ok)rescued++;else bothFail++;continue;}
    // One part's time on the slowest link is the most the new way may give back to an old run that was lucky with its order.
    const slack=Math.max(...holders.map(h=>{const m=people[h].ms('p000');return Number.isFinite(m)?m:0;}))*1.3+300;
    assert.equal(r.new.ms<=r.old.ms+slack,true,`room ${i}: new ${r.new.ms} old ${r.old.ms}`);
    sumOld+=r.old.ms;sumNew+=r.new.ms;worst=Math.max(worst,r.new.ms-r.old.ms);
    if(r.new.ms<r.old.ms*0.98)faster++;else if(r.new.ms>r.old.ms*1.02)slower++;else same++;
  }
  console.log(`\n  500 random rooms: new faster in ${faster}, the same in ${same}, slower in ${slower} (worst by ${(worst/1000).toFixed(2)} s);`+
    ` completed ${rescued} that the old way could not; ${bothFail} that neither could. Total time where both completed: old ${(sumOld/1000).toFixed(0)} s, new ${(sumNew/1000).toFixed(0)} s.`);
  assert.equal(sumNew<sumOld*0.7,true);
});
