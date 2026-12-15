import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const compiled=await build({entryPoints:['src/partial-seed.ts'],bundle:true,format:'esm',platform:'node',write:false});
const {fraction,seedLedger,WEB_SHARE}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].contents).toString('base64'));
const room={viewers:4,hostBps:1100000,busyShare:.80,mediaBps:450000,relayStreams:0};
test('web placement is a limited share of missing capacity, zero if there is spare supply',()=>{
  assert.equal(WEB_SHARE,.25);
  assert.equal(fraction(room),.25);
  for(const change of [{viewers:1},{relayStreams:3},{hostBps:null},{mediaBps:0},{hostBps:6e6},{busyShare:NaN}]){
    assert.equal(fraction({...room,...change}),0);
  }
  assert.ok(Math.abs(fraction({...room,relayStreams:1.5})-.10)<1e-8);
});
test('whole media only, charge on attempted placement, no retries or fractional cap leak',()=>{
  const led=seedLedger();
  assert.deepEqual([1,2,3,4].map(n=>led.reserve(n,400,1)),[false,false,false,true]);
  assert.equal(led.reserve(4,400,.25),false);
  assert.equal(led.reserve(3,400,.25),false);
  let total=1600,attempted=400,h=3547;
  for(let n=5;n<=10000;n++){
    h=(Math.imul(h,1664525)+1013904223)>>>0;
    const bytes=4096+(h%300000);total+=bytes;
    const placed=led.reserve(n,bytes,n%19===0?0:1);
    if(n%19===0)assert.ok(!placed);
    if(placed)attempted+=bytes;
    assert.ok(attempted<=.25*total);
    assert.equal(led.snapshot().reserved,attempted);
    assert.equal(led.snapshot().produced,total);
  }
  assert.ok(attempted>.10*total);
  led.reset();
  assert.deepEqual(led.snapshot(),{reserved:0,produced:0,attempts:0,target:0});
});

test('a busy uploader earns but never spends a reservation, and one piece cannot be attempted twice',()=>{
  const l=seedLedger();
  for(let i=1;i<=4;i++)assert.equal(l.reserve(i,100,.25,false),false);
  assert.equal(l.snapshot().reserved,0);
  assert.equal(l.reserve(4,100,.25,true),false);
  assert.equal(l.reserve(5,100,.25,true),true);
  assert.equal(l.snapshot().reserved,100);
});

test('do not buy a second path when the original copy alone keeps the host busy',()=>{
  const busy={viewers:4,hostBps:390000,busyShare:.98,mediaBps:400000,relayStreams:3};
  assert.equal(fraction(busy),0);
  assert.equal(fraction({...busy,busyShare:1}),0);
  assert.equal(fraction({...busy,relayStreams:0}),.25);
  assert(Math.abs(fraction({...busy,relayStreams:2.7})-.1)<1e-9);
  assert.equal(fraction({...busy,busyShare:0,relayStreams:0}),.25);
});

test('a manual test may use spare supply but still respects the shared budget, idle and duplicate checks',()=>{
  const ledger=seedLedger();
  for(let n=1;n<4;n++)assert.equal(ledger.reserve(n,100,0,true,true),false);
  assert.equal(ledger.reserve(4,100,0,false,true),false);
  assert.equal(ledger.reserve(5,100,0,true,false),false);
  assert.equal(ledger.reserve(6,100,0,true,true),true);
  assert.equal(ledger.reserve(6,100,0,true,true),false);
  assert.equal(ledger.reserve(7,100,0,true,true),false);
  assert.deepEqual(ledger.snapshot(),{produced:700,reserved:100,attempts:1,target:0});
  assert.equal(ledger.reserve(8,100,0,true,false),false);
  ledger.reset();
  assert.equal(ledger.reserve(1,100,0,true,true),false);
});
