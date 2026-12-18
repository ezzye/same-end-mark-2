// The live scheduler on a made-up clock (ADR-126). Each test sets up who holds what and how fast they send,
// then checks who was asked for what, and when.
import test from 'node:test';
import assert from 'node:assert/strict';
import {loadStreamModules} from './stream-swarm-sim.mjs';
const m=await loadStreamModules();
const base={...m.readStreamingConfig().swarm,askSharerAfterMs:0};

/** people: {name:{ms, has?:(seq)=>boolean, fail?:(seq)=>boolean, queued?:boolean, abortMs?:number, lateSuccess?:boolean}}. A queued person takes the request but sends nothing yet. */
function world(people,settings={},extra={}){
  let t=0;const events=[],log=[],got=[];
  const at=(ms,run)=>{const e={t:t+ms,run};events.push(e);return ()=>{const i=events.indexOf(e);if(i>=0)events.splice(i,1);};};
  const swarm=m.createLiveSwarm({settings:{...base,...settings},now:()=>t,timer:at,salt:1,
    holders:f=>Object.keys(people).filter(name=>people[name].has?.(f.sequence)??true),
    fetch:(peer,f,signal,flowing)=>new Promise((ok,no)=>{
      log.push([t,peer,f.sequence]);
      if(!people[peer].queued)flowing();
      const ms=people[peer].ms(f.sequence);
      const cancel=ms===Infinity?()=>{}:at(ms,()=>people[peer].fail?.(f.sequence)?no(Error('failed')):ok(peer));
      signal.addEventListener('abort',()=>{
        cancel();
        const finish=()=>people[peer].lateSuccess?ok(peer):no(Error('aborted'));
        if(people[peer].abortMs)at(people[peer].abortMs,finish);else finish();
      },{once:true});
    }),
    deliver:(f,value,peer,began,ended)=>got.push({seq:f.sequence,peer,began,ended}),...extra});
  const settle=async()=>{for(let i=0;i<30;i++)await Promise.resolve();};
  return {swarm,log,got,now:()=>t,
    want:(...seqs)=>{for(const seq of seqs)swarm.want({id:String(seq),sequence:seq,bytes:100_000});},
    /** Run until nothing is left to happen, or until the given time. */
    async run(until=Infinity){
      for(;;){
        await settle();
        events.sort((a,b)=>a.t-b.t);
        if(!events.length||events[0].t>until){if(until!==Infinity)t=until;return;}
        const e=events.shift();t=e.t;e.run();
      }
    }};
}
const asked=(w)=>w.log.map(([,peer,seq])=>peer+':'+seq);

test('one holder: every wanted fragment arrives, one request at a time',async()=>{
  const w=world({a:{ms:()=>500}});
  w.want(1,2,3,4);await w.run();
  assert.deepEqual(w.got.map(g=>g.seq).sort(),[1,2,3,4]);
  assert.equal(w.now(),2000);
  assert.deepEqual(w.swarm.stats().carried,new Map([['a',400_000]]));
});

test('four holders share the work, so four fragments take the time of one',async()=>{
  const steady={ms:()=>500};
  const w=world({a:steady,b:steady,c:steady,d:steady});
  w.want(1,2,3,4);await w.run();
  assert.equal(w.now(),500);
  assert.deepEqual([...new Set(w.got.map(g=>g.peer))].sort(),['a','b','c','d']);
});

test('only people who hold a fragment are asked for it',async()=>{
  const w=world({a:{ms:()=>500,has:seq=>seq<=2},b:{ms:()=>500,has:seq=>seq>=2}});
  w.want(1,2,3);await w.run();
  const by=Object.fromEntries(w.got.map(g=>[g.seq,g.peer]));
  assert.equal(by[1],'a');assert.equal(by[3],'b');
  assert.equal(w.swarm.stats().requests,3,'nobody was asked for something they did not have');
});

test('the rarest fragment in the buffer is fetched first',async()=>{
  // Fragment 3 is held by one person, the others by two. With one request slot in all, 3 goes first.
  const w=world({a:{ms:()=>100},b:{ms:()=>100,has:seq=>seq!==3}},{maxRequests:1},{urgent:()=>false});
  w.want(1,2,3);await w.run();
  assert.equal(w.got[0].seq,3);
});

test('in "earliest" order the buffer is filled front to back instead',async()=>{
  const w=world({a:{ms:()=>100},b:{ms:()=>100,has:seq=>seq!==3}},{maxRequests:1,fillOrder:'earliest'},{urgent:()=>false});
  w.want(3,2,1);await w.run();
  assert.deepEqual(w.got.map(g=>g.seq),[1,2,3]);
});

test('low reserve prefers chronological lookahead without changing opening order or sharer pacing',async()=>{
  let short=false;
  const w=world({a:{ms:()=>100},b:{ms:()=>100,has:seq=>seq%3!==0}},{maxRequests:1},{urgent:()=>false,inOrder:()=>short});
  w.want(1,2,3);await w.run();
  assert.equal(w.got[0].seq,3,'ordinary opening spreads the rarest fragment');
  short=true;w.want(6,5,4);await w.run();
  assert.deepEqual(w.got.slice(3).map(g=>g.seq),[4,5,6]);

  const paced=world({sharer:{ms:()=>100}},{maxRequests:1,askSharerAfterMs:3000},
    {urgent:()=>false,inOrder:()=>true,rank:()=>1});
  paced.want(4);await paced.run(0);
  assert.deepEqual(asked(paced),[],'ordinary recovery lookahead still waits its turn');
  await paced.run();
  assert.deepEqual(asked(paced),['sharer:4']);
});

test('restarting quiet playback requests preserves recent progress and unrelated flights',async()=>{
  const attempts=[];
  const w=world({},{maxRequests:3},{
    urgent:()=>false,holders:f=>[f.id],
    fetch:(peer,fragment,signal,flowing)=>{
      const {sequence}=fragment;
      const retry=attempts.some(attempt=>attempt.sequence===sequence);
      attempts.push({sequence,signal,flowing});
      if(retry)return Promise.resolve(peer);
      return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));
    }
  });
  try{
    w.want(1,2,3);await w.run(2500);
    attempts.find(a=>a.sequence===2).flowing();
    await w.run(3100);
    assert.equal(w.swarm.restartQuiet(3000,f=>f.sequence<=2),1);
    assert.equal(w.swarm.restartQuiet(3000,f=>f.sequence<=2),0,'an abort still being settled is counted once');
    await w.run(3101);
    assert.deepEqual(w.got.map(x=>x.seq),[1]);
    assert.equal(w.got[0].began,3100,'the retry has no failure backoff');
    assert.equal(attempts.find(a=>a.sequence===2).signal.aborted,false);
    assert.equal(attempts.find(a=>a.sequence===3).signal.aborted,false);
    assert.equal(w.swarm.stats().failures,0);
  }finally{w.swarm.close();}
});

test('what is about to play goes before the rest, to the fastest known holder',async()=>{
  const w=world({fast:{ms:()=>100},slow:{ms:()=>900}},{},{urgent:f=>f.sequence===9});
  w.want(1,2);await w.run();                       // both now have a measured speed
  w.want(5,6,9);await w.run();
  const nine=w.log.find(([, ,seq])=>seq===9);
  assert.equal(nine[1],'fast');
  assert.ok(nine[0]<=w.log.find(([, ,seq])=>seq===5)[0]);
});

test('a request for what is about to play that hangs is asked again elsewhere',async()=>{
  const w=world({a:{ms:()=>Infinity},b:{ms:()=>300}},{requestsPerPeer:1},{urgent:()=>true,rank:peer=>peer==='a'?0:1});
  w.want(1);await w.run();
  assert.deepEqual(asked(w),['a:1','b:1']);
  assert.equal(w.got[0].peer,'b');
  assert.equal(w.got[0].began,base.hedgeFirstMs+1,'the second request waits out the first patience');
  assert.equal(w.swarm.stats().hedges,1);
});

test('the rest of the buffer waits three times as long before asking twice',async()=>{
  const w=world({a:{ms:()=>Infinity},b:{ms:()=>300}},{},{urgent:()=>false,rank:peer=>peer==='a'?0:1});
  w.want(1);await w.run();
  assert.equal(w.got[0].began,base.hedgeFirstMs*3+1);
});

test('when the first copy lands, the second request is cancelled and delivered once',async()=>{
  const w=world({a:{ms:()=>5000},b:{ms:()=>5000}},{hedgeFirstMs:1000},{urgent:()=>true});
  w.want(1);await w.run();
  assert.equal(w.got.length,1);
  assert.equal(w.swarm.stats().inFlight,0);
});

test('a failed request is retried with someone else at once, and with the same person only after a pause',async()=>{
  const w=world({a:{ms:()=>100,fail:()=>true},b:{ms:()=>100}},{},{rank:peer=>peer==='a'?0:1});
  w.want(1);await w.run();
  assert.deepEqual(asked(w),['a:1','b:1']);
  const alone=world({a:{ms:()=>100,fail:seq=>alone.log.length<2}});
  alone.want(1);await alone.run();
  assert.deepEqual(alone.log.map(([t])=>t),[0,100+base.retryMs+1]);
  assert.equal(alone.got.length,1);
});

test('when only the sharer has a fragment, viewers wait their turn; a viewer who gets it first is asked instead',async()=>{
  const settings={askSharerAfterMs:3000};
  let viewerHas=false;
  const w=world({sharer:{ms:()=>400},viewer:{ms:()=>100,has:()=>viewerHas}},settings,{urgent:()=>false,rank:peer=>peer==='sharer'?1:0});
  w.want(1);await w.run(1);
  assert.equal(w.log.length,0,'not this viewer\'s turn yet');
  viewerHas=true;w.swarm.wake();await w.run();
  assert.deepEqual(asked(w),['viewer:1']);
  // With nobody else to ask, the turn comes within the wait and the sharer is asked.
  const lone=world({sharer:{ms:()=>400}},settings,{urgent:()=>false,rank:()=>1});
  lone.want(1);await lone.run();
  assert.deepEqual(asked(lone),['sharer:1']);
  assert.ok(lone.log[0][0]>0&&lone.log[0][0]<=3001);
  // What is about to play does not wait for a turn.
  const now=world({sharer:{ms:()=>400}},settings,{urgent:()=>true,rank:()=>1});
  now.want(1);await now.run();
  assert.equal(now.log[0][0],0);
});

test('two viewers with different salts take their turns with the sharer in a different order',async()=>{
  const first=(salt)=>{
    const order=[];
    const swarm=m.createLiveSwarm({settings:{...base,maxRequests:1,requestsPerPeer:1},salt,now:()=>0,timer:()=>()=>{},
      holders:()=>['sharer'],urgent:()=>false,deliver:()=>{},
      fetch:(peer,f)=>{order.push(f.sequence);return new Promise(()=>{});}});
    for(let seq=0;seq<16;seq++)swarm.want({id:String(seq),sequence:seq,bytes:1});
    return new Promise(r=>setTimeout(()=>r(order[0]),0));
  };
  const picks=new Set(await Promise.all([1,2,3,4,5,6,7,8].map(salt=>first(salt*7919))));
  assert.ok(picks.size>=4,'eight viewers start on at least four different fragments: '+[...picks]);
});

test('a request still waiting in one person\'s queue moves to someone who is free',async()=>{
  let bHas=false;
  const w=world({a:{ms:()=>Infinity,queued:true},b:{ms:()=>200,has:()=>bHas}},{},{urgent:()=>false});
  w.want(1);await w.run(1000);
  assert.deepEqual(asked(w),['a:1'],'nobody else to go to yet');
  bHas=true;w.swarm.wake();await w.run();
  assert.deepEqual(asked(w),['a:1','b:1']);
  assert.equal(w.got[0].peer,'b');assert.equal(w.got[0].began,1000);
  assert.equal(w.swarm.stats().moves,1);assert.equal(w.swarm.stats().hedges,0);
});

test('a request that is already flowing is left alone, however free the others are',async()=>{
  const w=world({a:{ms:()=>3000},b:{ms:()=>200}},{},{urgent:()=>false,rank:peer=>peer==='a'?0:1});
  w.want(1);await w.run();
  assert.deepEqual(asked(w),['a:1']);
});

test('an urgent fragment replaces queued lookahead even when there is only one request slot',async()=>{
  const w=world({a:{queued:true,ms:seq=>seq===9?Infinity:100}},{maxRequests:1},{urgent:f=>f.sequence===1});
  w.want(9);await w.run(10);assert.deepEqual(asked(w),['a:9']);
  w.want(1);await w.run(150);
  assert.deepEqual(asked(w),['a:9','a:1']);
  assert.equal(w.got[0].seq,1);
  assert.equal(w.swarm.stats().moves,1);
  assert.equal(w.swarm.stats().inFlight,0);
  w.swarm.close();
});

test('a playable cursor displaces queued lookahead without duplicate requests or sharer delay',async()=>{
  // A merely preferred, not-yet-flowing lookahead yields to the playable cursor.
  const w2=world({sharer:{queued:true,ms:seq=>seq===9?Infinity:100}},
    {maxRequests:1,askSharerAfterMs:20_000},{urgent:()=>false,cursor:f=>f.sequence===1,rank:()=>0,prefer:f=>f.sequence===9});
  w2.want(9);await w2.run(10);w2.want(1);await w2.run(150);
  assert.deepEqual(asked(w2),['sharer:9','sharer:1']);
  assert.equal(w2.got[0].seq,1);assert.equal(w2.swarm.stats().moves,1);assert.equal(w2.swarm.stats().hedges,0);
  w2.swarm.close();
});

test('a playable cursor does not displace a granted first-copy transfer',async()=>{
  const w=world({a:{queued:true,ms:seq=>seq===9?200:100}},
    {maxRequests:1},{urgent:()=>false,cursor:f=>f.sequence===1,granted:f=>f.sequence===9});
  w.want(9);await w.run(10);w.want(1);await w.run(150);
  assert.deepEqual(asked(w),['a:9']);assert.equal(w.swarm.stats().moves,0);
  await w.run();assert.deepEqual(w.got.map(g=>g.seq),[9,1]);
});

for(const mode of ['prompt','staggered'])test(`opening gap with a ${mode} turn displaces queued lookahead only when it can start`,async()=>{
  let relayHasGap=false;
  const w=world({
    relay:{queued:true,ms:seq=>seq===9?Infinity:100,has:seq=>seq===9||relayHasGap},
    host:{ms:()=>100,has:seq=>seq===2}
  },{maxRequests:1,askSharerAfterMs:3000},{
    urgent:f=>f.sequence===2,openingCursor:f=>f.sequence===2?mode:undefined,rank:peer=>peer==='host'?1:0
  });
  try{
    w.want(9);await w.run(1);w.want(2);await w.run(10);
    if(mode==='staggered'){
      assert.deepEqual(asked(w),['relay:9'],'no early host request or cancellation while waiting');
      relayHasGap=true;w.swarm.wake();
    }
    await w.run(150);
    assert.deepEqual(asked(w),['relay:9',`${mode==='prompt'?'host':'relay'}:2`]);
    assert.equal(w.swarm.stats().hedges,0);
    assert.equal(w.got[0].seq,2);
  }finally{w.swarm.close();}
});

test('an opening gap keeps lookahead already delivering verified pieces',async()=>{
  const w=world({a:{ms:seq=>seq===9?200:100}},{maxRequests:1},
    {urgent:()=>false,openingCursor:f=>f.sequence===2?'prompt':undefined});
  w.want(9);await w.run(1);w.want(2);await w.run(350);
  assert.deepEqual(w.got.map(g=>g.seq),[9,2]);
  assert.equal(w.swarm.stats().moves,0);
});

test('an opening cursor already receiving pieces keeps its attempt when a new relay offers',async()=>{
  let relayOffered=false;
  const w=world({host:{ms:()=>15_000},relay:{has:()=>relayOffered,ms:()=>100}},{maxRequests:2},
    {urgent:()=>true,openingCursor:()=> 'prompt',rank:peer=>peer==='host'?1:0});
  w.want(2);await w.run(3000);
  relayOffered=true;w.swarm.wake();await w.run();
  assert.deepEqual(asked(w),['host:2']);
  assert.equal(w.got[0].ended,15000);
  assert.equal(w.swarm.stats().hedges,0);
});

test('a contiguous refill takes occupied queued slots in order without duplicate direct requests',async()=>{
  const w=world({relay:{queued:true,ms:seq=>seq>=8?Infinity:100},host:{queued:true,ms:seq=>seq>=8?Infinity:300}},
    {maxRequests:2,requestsPerPeer:1},{urgent:()=>false,cursor:f=>f.sequence===2,
      refill:f=>f.sequence>=2&&f.sequence<=4,rank:peer=>peer==='host'?1:0});
  w.want(8,9);await w.run(10);assert.equal(w.log.length,2);
  w.want(2,3,4,5);await w.run(500);
  const requested=w.log.filter(([, ,seq])=>seq>=2&&seq<=4);
  assert.deepEqual(requested.map(x=>x[2]),[2,3,4]);
  assert.equal(requested[0][1],'relay','healthy relay remains preferred');
  assert.equal(new Set(requested.map(x=>x[2])).size,3,'no duplicate refill copies');
  assert.equal(w.swarm.stats().hedges,0);w.swarm.close();
});

for(const kind of ['flowing','granted'])test(`protected refill retains an already ${kind} transfer`,async()=>{
  const w=world({relay:{queued:kind==='granted',ms:seq=>seq===9?200:100}},
    {maxRequests:1},{urgent:()=>false,refill:f=>f.sequence===2,granted:f=>kind==='granted'&&f.sequence===9});
  w.want(9);await w.run(10);w.want(2);await w.run(150);
  assert.deepEqual(asked(w),['relay:9']);assert.equal(w.swarm.stats().moves,0);
  await w.run();assert.deepEqual(w.got.map(x=>x.seq),[9,2]);
});

test('a playable cursor does not interrupt a flowing lookahead or hedge on a second holder',async()=>{
  const w=world({a:{ms:seq=>seq===9?300:100},b:{ms:()=>100}},
    {maxRequests:1},{urgent:()=>false,cursor:f=>f.sequence===1,rank:peer=>peer==='a'?0:1});
  w.want(9);await w.run(10);w.want(1);await w.run();
  assert.deepEqual(w.got.map(x=>x.seq),[9,1]);assert.equal(w.swarm.stats().moves,0);assert.equal(w.swarm.stats().hedges,0);
  assert.equal(w.log.filter(x=>x[2]===1).length,1);
});


test('a single stalled urgent transfer can move to an available alternate at the request limit',async()=>{
  let available=false;
  const w=world({a:{queued:true,ms:()=>Infinity},b:{has:()=>available,ms:()=>200}},
    {maxRequests:1},{urgent:()=>true});
  w.want(1);await w.run(1000);
  assert.deepEqual(asked(w),['a:1']);
  available=true;w.swarm.wake();await w.run();
  assert.deepEqual(asked(w),['a:1','b:1']);
  assert.equal(w.got[0].peer,'b');
  assert.equal(w.swarm.stats().moves,1);
});

test('prioritising a recovery section leaves a flowing transfer alone and fills the section in order',async()=>{
  const w=world({a:{ms:()=>200},b:{ms:()=>200,has:seq=>seq!==5}},
    {maxRequests:1},{urgent:()=>false,prefer:f=>f.sequence===2||f.sequence===3});
  w.want(9);await w.run(20);
  w.want(5,3,2);await w.run();
  assert.deepEqual(w.got.map(g=>g.seq),[9,2,3,5]);
  assert.equal(w.swarm.stats().moves,0);
});

test('fragments that have played are let go, and their requests cancelled',async()=>{
  const w=world({a:{ms:()=>1000}});
  w.want(1,2,3);await w.run(100);
  w.swarm.dropBelow(3);await w.run();
  assert.deepEqual(w.got.map(g=>g.seq),[3]);
  assert.equal(w.swarm.stats().wanted,0);
});

test('no more is asked at once than the settings allow, of one person or in all',async()=>{
  const w=world({a:{ms:()=>1000},b:{ms:()=>1000},c:{ms:()=>1000}},{requestsPerPeer:2,maxRequests:5});
  w.want(1,2,3,4,5,6,7,8);await w.run(10);
  assert.equal(w.log.length,5);
  const perPerson={};for(const [,peer] of w.log)perPerson[peer]=(perPerson[peer]??0)+1;
  assert.ok(Math.max(...Object.values(perPerson))<=2);
});

test('closing stops everything, and wanting the same fragment twice asks once',async()=>{
  const w=world({a:{ms:()=>1000}});
  w.want(1,1,1);await w.run(10);
  assert.equal(w.log.length,1);
  w.swarm.close();await w.run();
  assert.equal(w.got.length,0);
  w.want(2);await w.run();
  assert.equal(w.log.length,1,'a closed swarm asks for nothing');
});

test('historical peer delivery statistics remain bounded across long churn',async()=>{
 const peers={};for(let i=0;i<300;i++)peers['p'+i]={ms:()=>1,has:seq=>seq===i};
 const w=world(peers);for(let i=0;i<300;i++)w.want(i);await w.run();
 assert.equal(w.got.length,300);assert.equal(w.swarm.stats().carried.size,256);w.swarm.close();
});

test('eviction drops old media wants while preserving a pending init',async()=>{
 const w=world({p:{ms:()=>Infinity,queued:true}});w.want(0,1,2);await w.run(1);w.swarm.dropBelow(2,true);await w.run(2);assert.equal(w.swarm.stats().wanted,2);w.swarm.close();
});

test('switching to a focused probe retains its running attempt and drains unrelated flights',async()=>{
 let focused=false;
 const w=world({a:{ms:()=>500},b:{ms:()=>800}},{},{
  holders:f=>f.sequence===1?['a']:focused?[]:['b']
 });
 w.want(1,2);await w.run(10);
 assert.deepEqual(asked(w),['a:1','b:2']);
 focused=true;w.swarm.focus('1');
 await w.run(600);
 assert.deepEqual(w.got.map(g=>g.seq),[1]);
 assert.deepEqual(asked(w),['a:1','b:2']);
 assert.equal(w.swarm.stats().inFlight,0);
 assert.equal(w.swarm.stats().wanted,1,'ordinary backlog is available after recovery');
});

test('supplier pace and load count only new wire bytes from resumed fragments',async()=>{
  const w=world({
    a:{ms:()=>50,has:seq=>seq!==2},
    b:{ms:()=>100,has:seq=>seq!==1},
  },{},{wireBytes:f=>f.sequence===1?10000:f.bytes});
  w.want(1,2);await w.run();
  assert.deepEqual(w.swarm.stats().carried,new Map([['a',10000],['b',100000]]));
  w.want(3);await w.run();
  assert.equal(w.got.at(-1).peer,'b','a short resumed fragment is not a fast full-size sample');
});

test('a missing piece that consumed half the playout target gets one turn ahead of rare pieces',async()=>{
  for(const age of [14999,15000]){
    let ready=false;
    const w=world({a:{ms:()=>100,has:()=>ready},b:{ms:()=>100,has:seq=>ready&&seq!==3}},
      {maxRequests:1},{urgent:()=>false,weighted:true,catchUp:m.catchUpWindow(30,2,2)});
    w.want(1);await w.run(age);assert.equal(w.log.length,0);
    ready=true;w.want(2,3);w.swarm.wake();await w.run();
    assert.equal(w.got[0].seq,age<15000?3:1);
    assert.deepEqual(w.got.map(g=>g.seq).sort(),[1,2,3]);
    assert.equal(w.swarm.stats().hedges,0);
  }
});

test('opportunistic weighting distributes requests across equally eligible relays before the host',async()=>{
  const link={ms:()=>200};
  const w=world({host:link,a:link,b:link},{maxRequests:1},{urgent:()=>false,weighted:true,rank:p=>p==='host'?1:0});
  w.want(...Array.from({length:20},(_,i)=>i+1));await w.run();
  assert.deepEqual([...new Set(w.got.map(g=>g.peer))].sort(),['a','b']);
  assert.equal(w.got.length,20);
});

test('an entire missing slow-start reserve leaves recovery to the player',async()=>{
  let ready=false;
  const w=world({a:{ms:()=>100,has:()=>ready},b:{ms:()=>100,has:seq=>ready&&seq!==31}},
    {maxRequests:1},{urgent:()=>false,weighted:true,catchUp:m.catchUpWindow(30,2,2)});
  w.want(1);await w.run(15000);
  ready=true;w.want(...Array.from({length:30},(_,i)=>i+2));w.swarm.wake();await w.run();
  assert.equal(w.got[0].seq,31);assert.equal(w.got[1].seq,1);
  assert.equal(w.got.length,31);
});

/** A wire can take time to finish closing a cancelled OPEN. Keep its slot charged until settlement. */
function pendingHandoff({limit=2,urgent=false,lateSuccess=false}={}){
  let available=false;
  const w=world({
    host:{queued:true,ms:()=>Infinity,has:n=>n===30,abortMs:2040,lateSuccess},
    viewer:{ms:()=>124,has:()=>available}
  },{maxRequests:limit,requestsPerPeer:1},{urgent:()=>urgent,inOrder:()=>true,rank:id=>id==='host'?1:0});
  return {...w,offer(){available=true;w.swarm.wake();}};
}

for(const urgent of [false,true])test('queued handoff starts the oldest fragment on a spare peer while the old wire closes, urgent='+urgent,async()=>{
  const w=pendingHandoff({urgent});
  try{
    w.want(30);await w.run(727);w.offer();await w.run(728);
    assert.deepEqual(asked(w),['host:30','viewer:30']);
    assert.equal(w.swarm.stats().inFlight,2,'both transport slots are occupied');
    w.want(37);await w.run(850);
    assert.equal(w.log.length,2,'later work cannot take the occupied viewer slot');
    await w.run(852);assert.deepEqual(w.got,[{seq:30,peer:'viewer',began:727,ended:851}]);
    await w.run(1000);assert.deepEqual(w.got.map(g=>g.seq),[30,37]);
    assert.equal(w.swarm.stats().inFlight,1,'old host slot stays busy through cancellation');
    await w.run();assert.equal(w.swarm.stats().inFlight,0);
    assert.equal(w.swarm.stats().moves,1);assert.equal(w.swarm.stats().hedges,0);
    assert.equal(w.swarm.stats().failures,0);
  }finally{w.swarm.close();}
});

test('queued handoff with a full request budget waits for transport cleanup',async()=>{
  const w=pendingHandoff({limit:1});
  try{
    w.want(30);await w.run(727);w.offer();await w.run(2766);
    assert.deepEqual(asked(w),['host:30']);assert.equal(w.swarm.stats().inFlight,1);
    await w.run();assert.deepEqual(w.got,[{seq:30,peer:'viewer',began:2767,ended:2891}]);
    assert.equal(w.swarm.stats().moves,1);assert.equal(w.swarm.stats().hedges,0);
  }finally{w.swarm.close();}
});

test('queued handoff ignores a late success from the old wire and counts the peer once',async()=>{
  const w=pendingHandoff({lateSuccess:true});
  try{
    w.want(30);await w.run(727);w.offer();await w.run();
    assert.deepEqual(w.got,[{seq:30,peer:'viewer',began:727,ended:851}]);
    assert.deepEqual([...w.swarm.stats().carried],[['viewer',100000]]);
    assert.equal(w.swarm.stats().inFlight,0);
  }finally{w.swarm.close();}
});

test('queued handoff does not bypass the sharer turn when the alternate is the host',async()=>{
  let hostReady=false;
  const w=world({viewer:{queued:true,ms:()=>Infinity,abortMs:200},host:{has:()=>hostReady,ms:()=>100}},
    {maxRequests:2,askSharerAfterMs:60000},{urgent:()=>false,inOrder:()=>true,rank:id=>id==='host'?1:0});
  try{
    w.want(30);await w.run(727);hostReady=true;w.swarm.wake();await w.run(1500);
    assert.deepEqual(asked(w),['viewer:30']);await w.run();
    assert.equal(w.got[0].peer,'host');assert(w.got[0].began>1500);
  }finally{w.swarm.close();}
});

test('queued handoff never steals a busy peer or interrupts bytes already arriving',async()=>{
  let peerReady=false;
  const w=world({host:{ms:()=>2300,has:n=>n===30},viewer:{has:n=>n===37||peerReady,ms:()=>1100}},
    {requestsPerPeer:1,maxRequests:2},{urgent:()=>false,inOrder:()=>true,rank:id=>id==='host'?1:0});
  try{
    w.want(30,37);await w.run(727);peerReady=true;w.swarm.wake();await w.run();
    assert.deepEqual(asked(w),['host:30','viewer:37']);
    assert.equal(w.swarm.stats().moves,0);assert.equal(w.got.at(-1).peer,'host');
  }finally{w.swarm.close();}
});


/** The release move branch sees an idle source at 600 ms. Only an active first peer piece can ask for more time. */
function partialWorld(age, extra={}, settings={}){
  const w=world({relay:{ms:()=>830,queued:true},host:{ms:()=>100}},settings,{
    urgent:()=>false,rank:p=>p==='host'?1:0,partialAge:age,...extra
  });
  w.want(1);
  return w;
}
async function reachMove(w){
  await w.run(590);w.swarm.wake();await w.run(610);
}
test('when a relay is still sending its first piece, the idle host waits one bounded turn',async()=>{
  let signal;
  const w=partialWorld((peer,f,s)=>{
    assert.equal(peer,'relay');assert.equal(f.id,'1');signal=s;return 17;
  });
  await reachMove(w);
  assert.deepEqual(asked(w),['relay:1']);assert.equal(signal.aborted,false);
  assert.equal(w.swarm.stats().carried.size,0,'only integrity-checked receipts count as deliveries');
  await w.run();assert.equal(w.got[0].peer,'relay');assert.equal(w.swarm.stats().moves,0);
  assert.equal(w.swarm.stats().inFlight,0);
});
for(const age of [undefined,Infinity,NaN,-1,600,999])test('no fresh first piece at '+age+' ms keeps the normal host fallback',async()=>{
  const w=partialWorld(()=>age);await reachMove(w);await w.run();
  assert.deepEqual(asked(w),['relay:1','host:1']);assert.equal(w.got[0].peer,'host');
  assert(w.got[0].began>=600&&w.got[0].began<610);
});
test('a stalled first piece cannot restart the move deadline',async()=>{
  for(const fresh of [false,true]){
    let w;
    w=world({a:{ms:()=>Infinity,queued:true},source:{ms:()=>100}}, {}, {
      rank:p=>Number(p==='source'),urgent:()=>false,
      partialAge:()=>fresh?0:w.now()-150});
    w.want(1);await reachMove(w);assert.deepEqual(asked(w),['a:1']);
    for(const t of [650,710,810,910,1130]){await w.run(t);w.swarm.wake();}
    await w.run();assert.equal(w.got[0].peer,'source');
    const limit=fresh?1200:750;
    assert(w.got[0].began>=limit&&w.got[0].began<=limit+2);
  }
});
test('host-to-peer and peer-to-peer moves stay prompt even during a partial piece',async()=>{
  for(const first of ['host','relay']){
    let ready=false;
    const w=world({[first]:{ms:()=>Infinity,queued:true},other:{ms:()=>30,has:()=>ready}}, {},
      {rank:p=>Number(p==='host'),urgent:()=>false,partialAge:()=>{throw Error('not a move to the host')}});
    w.want(1);await w.run(590);ready=true;w.swarm.wake();await w.run();
    assert.equal(w.got[0].peer,'other');assert(w.got[0].began<=605);
  }
});
test('a lost relay or a withdrawn grace period restores the idle host immediately',async()=>{
  for(const loseHolder of [false,true]){
    let allowed=true;
    const w=partialWorld(()=>allowed?0:undefined,{holders:()=>allowed||!loseHolder?['relay','host']:['host']});
    await reachMove(w);assert.deepEqual(asked(w),['relay:1']);
    allowed=false;w.swarm.wake();await w.run();
    assert.equal(w.got[0].peer,'host');assert.equal(w.got[0].began,610);
  }
});
test('a partial piece cannot displace a shorter urgent hedge deadline',async()=>{
  const w=partialWorld(()=>0,{urgent:()=>true},{hedgeFirstMs:700});await reachMove(w);
  assert.equal(w.log.length,1);await w.run();
  assert.equal(w.got[0].peer,'host');assert(w.got[0].began>=700&&w.got[0].began<=702);
});
test('dropping a partial request retires its check without granting a replacement',async()=>{
  const w=partialWorld(()=>0);await reachMove(w);w.swarm.dropBelow(2);await w.run();
  assert.deepEqual(asked(w),['relay:1']);assert.equal(w.got.length,0);assert.equal(w.swarm.stats().inFlight,0);
});
