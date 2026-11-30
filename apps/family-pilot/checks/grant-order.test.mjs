import test from 'node:test';
import assert from 'node:assert/strict';
import {loadStreamModules} from './stream-swarm-sim.mjs';
import {sweep,limit} from './stream-capacity-sweep.mjs';

const {chooseGrant,chooseRequest}=await loadStreamModules();
const person=(id,o={})=>({id,spreads:true,capacity:1,lacks:[],given:0,...o});
const first=()=>0;

test('the limit is the smaller of the sharer alone and the room together',()=>{
  assert.equal(limit(2,[3,3,3]),2);
  assert.equal(limit(2,[0.5,0.5,0.5,0.5]),1);
  assert.equal(limit(1.3,[0,0,2.6]),1.3);
});

test('nobody is offered a place when nobody lacks anything',()=>{
  assert.equal(chooseGrant({sharer:false,others:2,neighbours:[person('a'),person('b')],fresh:()=>false,random:first}),undefined);
});

test('the sharer gives a fragment nobody else has to the spreader with most upload to spare',()=>{
  const neighbours=[person('weak',{capacity:0.5,lacks:[7]}),person('strong',{capacity:6,lacks:[7]}),person('listener',{spreads:false,capacity:0,lacks:[5,6,7]})];
  assert.deepEqual(chooseGrant({sharer:true,others:5,neighbours,fresh:s=>s===7,random:first}),{id:'strong',sequences:[7]});
});

test('equal spreaders take turns at the sharer, and a strong one is not passed over until it is full',()=>{
  const equal=[person('a',{lacks:[9],given:4}),person('b',{lacks:[9],given:3})];
  assert.equal(chooseGrant({sharer:true,others:1,neighbours:equal,fresh:()=>true,random:first}).id,'b');
  // One spreader able to carry six copies in a room that needs five: every first copy can go to them.
  const uneven=[person('strong',{capacity:6,lacks:[9],given:40}),person('weak',{capacity:0.5,lacks:[9],given:0})];
  assert.equal(chooseGrant({sharer:true,others:5,neighbours:uneven,fresh:()=>true,random:first}).id,'strong');
  // The same spreader in a room that needs thirty: the others must carry some too.
  const large=[person('strong',{capacity:6,lacks:[9],given:40}),person('other',{capacity:3,lacks:[9],given:0})];
  assert.equal(chooseGrant({sharer:true,others:30,neighbours:large,fresh:()=>true,random:first}).id,'other');
});

test('a waiting first copy goes before a stalled viewer at the sharer, and after it everywhere else',()=>{
  const neighbours=[person('stalled',{spreads:false,capacity:0,lacks:[3,8],urgent:3}),person('spreader',{lacks:[8]})];
  assert.equal(chooseGrant({sharer:true,others:2,neighbours,fresh:s=>s===8,random:first}).id,'spreader');
  assert.deepEqual(chooseGrant({sharer:true,others:2,neighbours,fresh:()=>false,random:first}),{id:'stalled',sequences:[3]});
  assert.deepEqual(chooseGrant({sharer:false,others:2,neighbours,fresh:()=>false,random:first}),{id:'stalled',sequences:[3]});
});

test('an urgent fragment this sender does not hold is not a reason to choose someone',()=>{
  const neighbours=[person('stalled',{lacks:[8],urgent:3}),person('hungry',{lacks:[6,7,8]})];
  assert.equal(chooseGrant({sharer:false,others:2,neighbours,fresh:()=>false,random:first}).id,'hungry');
});

test('a fragment few neighbours hold goes to whoever can pass it on fastest',()=>{
  const neighbours=[person('hungry',{capacity:0.5,lacks:[4,5,6,7]}),person('strong',{capacity:6,lacks:[7]})];
  assert.deepEqual(chooseGrant({sharer:false,others:5,neighbours,fresh:()=>false,holders:s=>s===7?1:4,rare:1,random:first}),{id:'strong',sequences:[7]});
  // Without a rare fragment, whoever lacks most.
  assert.equal(chooseGrant({sharer:false,others:5,neighbours,fresh:()=>false,holders:()=>4,rare:1,random:first}).id,'hungry');
});

test('with only listeners in the room the sharer serves whoever lacks most',()=>{
  const neighbours=[person('a',{spreads:false,capacity:0,lacks:[7]}),person('b',{spreads:false,capacity:0,lacks:[6,7]})];
  assert.equal(chooseGrant({sharer:true,others:1,neighbours,fresh:()=>true,random:first}).id,'b');
});

test('the receiver takes what is about to play in order, then the rarest, then the newest',()=>{
  assert.equal(chooseRequest({available:[],position:10,soon:3,holders:()=>1}),undefined);
  assert.equal(chooseRequest({available:[12,11,20],position:10,soon:3,holders:()=>1}),11);
  assert.equal(chooseRequest({available:[15,18,20],position:10,soon:3,holders:s=>s===18?1:3}),18);
  assert.equal(chooseRequest({available:[15,18,20],position:10,soon:3,holders:()=>2}),20);
});

test('small rooms inside the limit play cleanly, and the sharer sends no more than it has',{timeout:120_000},async()=>{
  const full={maxNeighbours:12,sharerMaxNeighbours:12,keepFreeForNewcomers:0,leafNeighbours:12};
  const {rows}=await sweep({sizes:[3,6],seeds:1,seconds:240,trial:{strategy:'grant'},configure:c=>{Object.assign(c.swarm,full);return c;}});
  const feasible=rows.filter(r=>r.feasible);
  assert.ok(feasible.length>=18);
  for(const row of feasible){
    assert.ok(row.clean,`${row.n} viewers, ${row.shape}: ${JSON.stringify(row.runs)}`);
    for(const run of row.runs)assert.ok(run.worstStartSeconds<=40,`${row.n} viewers, ${row.shape} started in ${run.worstStartSeconds}s`);
  }
  // Average source throughput, including lost and in-flight bytes, cannot exceed its configured upload.
  for(const row of feasible)for(const run of row.runs)assert.ok(run.sharerUploadUsed<=1+1e-9,`${row.n} viewers, ${row.shape}: upload used ${run.sharerUploadUsed}`);
  // Its share of what viewers receive is also bounded, approximately, by that upload shared among them.
  for(const row of feasible)for(const run of row.runs)assert.ok(run.sharerShare<=row.sharerUpload/row.n+0.02,`${row.n} viewers, ${row.shape}: sharer ${run.sharerShare}`);
  // With the sharer barely above one copy, viewers carry the rest: its part is about one copy in N.
  for(const row of feasible.filter(r=>r.sharerUpload===1.1))for(const run of row.runs)assert.ok(run.sharerShare<=1/row.n+0.05,`${row.n} viewers, ${row.shape}: sharer ${run.sharerShare}`);
});

test('a room over the limit does not break: it ends, and nobody is left playing rubbish',{timeout:120_000},async()=>{
  const {rows}=await sweep({sizes:[12],seeds:1,seconds:120,trial:{strategy:'grant'}});
  const over=rows.filter(r=>!r.feasible);
  assert.ok(over.length>=1);
  for(const row of over)assert.equal(row.clean,false);
});
