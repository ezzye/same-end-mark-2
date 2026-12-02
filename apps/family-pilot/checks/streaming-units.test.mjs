// The parts of the stream that can be checked without a network (ADR-126): the config, the delay ladder, the play
// button, who-holds-what, neighbours and serving order. The scheduler has its own file, and the simulated room another.
import test from 'node:test';
import assert from 'node:assert/strict';
import shipped from '../streaming-config.json' with {type:'json'};
import {loadStreamModules} from './stream-swarm-sim.mjs';
const m=await loadStreamModules();
const config=m.readStreamingConfig();
const edited=(change)=>{const copy=structuredClone(shipped);change(copy);return copy;};
const clock=()=>{let t=0;return {now:()=>t,pass:ms=>{t+=ms;}};};

test('the shipped config reads, and says what the design says',()=>{
  assert.deepEqual(config.delayLadderSeconds,[10,20,40,80,160,320]);
  assert.equal(config.maxRoomPeople,null);
  assert.equal(config.headRetentionSeconds,380);
  assert.equal(m.streamBitsPerSecond(config,'laptop'),496_000);
  assert.equal(m.streamBitsPerSecond(config,'phone','video720'),1_848_000);
});

test('a config that cannot work is refused, with the setting named',()=>{
  const refuse=(change,pattern)=>assert.throws(()=>m.readStreamingConfig(edited(change)),pattern);
  refuse(c=>{c.delayLadderSeconds=[20,10];},/must rise/);
  refuse(c=>{c.delayLadderSeconds=[];},/1 to 12 delays/);
  refuse(c=>{c.delayLadderSeconds[0]=1;},/delayLadderSeconds\[0\]/);
  refuse(c=>{c.devices.phone.maxRung=7;},/devices\.phone\.maxRung/);
  refuse(c=>{c.devices.phone.startRung=5;},/devices\.phone\.startRung/);
  refuse(c=>{c.devices.laptop.video='sound48';},/must name a video rendition/);
  refuse(c=>{c.devices.phone.cacheMiB=8;c.devices.phone.video='video720';c.devices.phone.startRung=4;},/cannot hold its starting delay/);
  refuse(c=>{c.swarm.keepFreeForNewcomers=6;},/keepFreeForNewcomers/);
  refuse(c=>{c.swarm.requestsPerPeer=5;},/requestsPerPeer/);
  refuse(c=>{c.swarm.fillOrder='newest';},/fillOrder/);
  refuse(c=>{c.ready.rateMargin=0.5;},/ready\.rateMargin/);
  refuse(c=>{delete c.climb.whenSlow;},/climb\.whenSlow/);
  refuse(c=>{c.slowPicture.pauseSeconds=0;},/slowPicture\.pauseSeconds/);
  refuse(c=>{delete c.slowPicture;},/slowPicture/);
  refuse(c=>{delete c.posts;},/posts/);
  refuse(c=>{delete c.break;},/break/);
  refuse(c=>{c.break.chooseSeconds=0;},/break\.chooseSeconds/);
  refuse(c=>{c.break.rememberAfter=0;},/break\.rememberAfter/);
  refuse(c=>{c.ready.playWhenSlowAtFraction=0.5;},/ready\.playWhenSlowAtFraction/);
  refuse(c=>{c.slowPicture.pauseWhen='sometimes';},/slowPicture\.pauseWhen/);
  refuse(c=>{c.maxRoomPeople=1;},/maxRoomPeople/);
  refuse(c=>{delete c.quality;},/quality is missing/);
  refuse(c=>{c.serveOnMobileData='yes';},/serveOnMobileData/);
  assert.equal(m.readStreamingConfig(edited(c=>{c.maxRoomPeople=40;})).maxRoomPeople,40);
});

test('the delay ladder climbs a rung after a stall and stops at the top',()=>{
  const c=clock(),ladder=m.createDelayLadder({config,device:'laptop',bitsPerSecond:496_000,now:c.now});
  assert.equal(ladder.rung(),2);assert.equal(ladder.delaySeconds(),20);
  assert.equal(ladder.stall(),true);assert.equal(ladder.delaySeconds(),40);
  for(let i=0;i<10;i++){c.pass(1000);ladder.stall();}
  assert.equal(ladder.rung(),6);assert.equal(ladder.stall(),false);
});

test('a ladder that waits for two stalls ignores one, and forgets an old one',()=>{
  const patient=m.readStreamingConfig(edited(c=>{c.climb={afterStalls:2,withinSeconds:60,whenSlow:true};}));
  const c=clock(),ladder=m.createDelayLadder({config:patient,device:'laptop',bitsPerSecond:496_000,now:c.now});
  assert.equal(ladder.stall(),false);
  c.pass(61_000);assert.equal(ladder.stall(),false,'the first stall is too old to count');
  c.pass(10_000);assert.equal(ladder.stall(),true);
  assert.equal(ladder.rung(),3);
});

test('memory caps the ladder: a phone showing 720p cannot use a delay it cannot hold',()=>{
  const phone=m.createDelayLadder({config,device:'phone',bitsPerSecond:m.streamBitsPerSecond(config,'phone','video720')});
  // 48 MiB x 0.75 = 36 MiB. 80 s of 1.848 Mbit/s is 18.5 MB and fits; the phone's own limit is rung 4 anyway.
  assert.equal(phone.topRung(),4);
  const small=m.readStreamingConfig(edited(c=>{c.devices.phone.cacheMiB=16;}));
  const tight=m.createDelayLadder({config:small,device:'phone',bitsPerSecond:1_848_000});
  assert.equal(tight.topRung(),3,'12 MiB holds 40 s of 720p but not 80 s');
  assert.ok(tight.memoryBytes()<=16*1024*1024*0.75);
});

test('coming nearer to live is offered only after a steady spell, and Go to live returns to the start',()=>{
  const c=clock(),ladder=m.createDelayLadder({config,device:'laptop',bitsPerSecond:496_000,now:c.now});
  ladder.stall();ladder.stall();
  assert.equal(ladder.rung(),4);assert.equal(ladder.canDescend(),false);
  c.pass(599_000);assert.equal(ladder.canDescend(),false);
  c.pass(1000);assert.equal(ladder.canDescend(),true);
  assert.equal(ladder.descend(),true);assert.equal(ladder.rung(),3);assert.equal(ladder.canDescend(),false);
  ladder.goLive();assert.equal(ladder.rung(),2);
});

test('too slow on average means a smaller picture; fast but stalling means more delay',()=>{
  const at=(o)=>m.nextStep({state:'playing',deliveryBitsPerSecond:900_000,streamBitsPerSecond:496_000,rung:2,topRung:6,...o});
  assert.equal(at({}),'hold');
  assert.equal(at({state:'stalled'}),'raise-delay');
  assert.equal(at({state:'stalled',rung:6}),'lower-quality','no rung left');
  assert.equal(at({deliveryBitsPerSecond:300_000}),'lower-quality');
  assert.equal(at({state:'stalled',deliveryBitsPerSecond:300_000}),'lower-quality','delay cannot fix a slow average');
  assert.equal(at({state:'filling',deliveryBitsPerSecond:null}),'lower-quality','nothing arriving at all');
  assert.equal(at({deliveryBitsPerSecond:null}),'hold','playing from the buffer with nothing to measure');
});

test('the advice to shrink the picture waits until slowness has lasted',()=>{
  const c=clock(),advise=m.createStepAdvisor({config,now:c.now});
  const slow={state:'filling',deliveryBitsPerSecond:200_000,streamBitsPerSecond:496_000,rung:2,topRung:6};
  assert.equal(advise(slow),'hold');
  c.pass(14_000);assert.equal(advise(slow),'hold');
  c.pass(1000);assert.equal(advise(slow),'lower-quality');
  assert.equal(advise({...slow,deliveryBitsPerSecond:900_000}),'hold');
  assert.equal(advise(slow),'hold','a good spell starts the wait again');
  // Receiving at the speed of the stream, never slow, never playing: after a minute that is reported too.
  const d=clock(),stuck=m.createStepAdvisor({config,now:d.now}),level={...slow,deliveryBitsPerSecond:500_000};
  d.pass(30_000);assert.equal(stuck(level),'hold','the wait is counted from the first time it is asked');
  d.pass(59_000);assert.equal(stuck(level),'hold');
  d.pass(1000);assert.equal(stuck(level),'lower-quality');
  assert.equal(stuck({...level,state:'playing'}),'hold');
});

test('the play button: empty, filling, buffered but slow, and ready',()=>{
  const button=(o)=>m.streamButton({config,hasStream:true,bufferedSeconds:0,delaySeconds:20,deliveryBitsPerSecond:null,streamBitsPerSecond:496_000,...o});
  assert.deepEqual(button({hasStream:false}),{state:'none',fill:0,label:'No stream in this room yet'});
  assert.equal(button({}).state,'filling');assert.equal(button({}).fill,0);
  const half=button({bufferedSeconds:10,deliveryBitsPerSecond:2_000_000});
  assert.equal(half.state,'filling');assert.equal(half.fill,0.5);assert.match(half.label,/10 of 20 seconds/);
  assert.equal(button({bufferedSeconds:20,deliveryBitsPerSecond:400_000}).state,'slow','slower than the stream plays');
  assert.equal(button({bufferedSeconds:20,deliveryBitsPerSecond:null}).state,'slow');
  assert.equal(button({bufferedSeconds:20,deliveryBitsPerSecond:500_000}).state,'ready');
  const cautious=m.readStreamingConfig(edited(c=>{c.ready.rateMargin=1.2;}));
  assert.equal(button({config:cautious,bufferedSeconds:20,deliveryBitsPerSecond:500_000}).state,'slow','a margin asks for more than just keeping up');
  assert.equal(button({config:cautious,bufferedSeconds:20,deliveryBitsPerSecond:600_000}).state,'ready');
  assert.equal(button({bufferedSeconds:25,deliveryBitsPerSecond:null,caughtUp:true}).state,'ready','holding everything published is as fast as it gets');
  assert.equal(button({bufferedSeconds:999,deliveryBitsPerSecond:600_000}).fill,1);
});

test('automatic objects wait for live startup and refill, and can resume while the cast remains available',()=>{
 const active={available:true,pausedByUser:false,networkPaused:false,failed:false,away:false,breakMode:'picture',breakSoundChosen:false,playing:true,bufferedSeconds:18,stalled:false,state:'ready'};
 const needsPicture=state=>m.pictureNeedsObjectBandwidth({...active,...state},2);
 assert.equal(needsPicture({bufferedSeconds:0,state:'filling'}),true);
 assert.equal(needsPicture({playing:false,bufferedSeconds:18,state:'filling'}),true,'preserve startup headroom until the configured target is met');
 assert.equal(needsPicture({playing:true,bufferedSeconds:18,state:'filling'}),false,'established playback has spare capacity above its reserve');
 assert.equal(needsPicture({bufferedSeconds:4,stalled:true,state:'filling'}),true);
 assert.equal(needsPicture({bufferedSeconds:6,stalled:true,state:'ready'}),false);
 assert.equal(needsPicture({}),false);
 assert.equal(needsPicture({bufferedSeconds:0,available:false}),false);
 assert.equal(needsPicture({bufferedSeconds:0,networkPaused:true}),true,'cooldown reserves the link for the next live probe');
 for(const choice of [{pausedByUser:true},{away:true},{failed:true},{breakMode:'sound',breakSoundChosen:true},{breakMode:'words'}])
  assert.equal(needsPicture({bufferedSeconds:0,networkPaused:true,...choice}),false,JSON.stringify(choice));
 assert.equal(needsPicture({bufferedSeconds:0,networkPaused:true,breakMode:'sound',breakSoundChosen:false}),true,'automatic sound still intends to bring the picture back');
});

test('a lower buffer fraction turns the button sooner',()=>{
  const eager=m.readStreamingConfig(edited(c=>{c.ready.bufferFraction=0.5;}));
  assert.equal(m.streamButton({config:eager,hasStream:true,bufferedSeconds:10,delaySeconds:20,deliveryBitsPerSecond:900_000,streamBitsPerSecond:496_000}).state,'ready');
});

test('the delivery meter measures speed while transferring, not while idle',()=>{
  const c=clock(),meter=m.createDeliveryMeter({now:c.now});
  assert.equal(meter.bitsPerSecond(),null);
  // Two fragments of 125,000 bytes, a second each, with four idle seconds between them.
  meter.add(0,1000,125_000);meter.add(5000,6000,125_000);c.pass(6000);
  assert.equal(meter.bitsPerSecond(),1_000_000);
  // Two at once over the same second count once for time and twice for bytes.
  const both=m.createDeliveryMeter({now:c.now});
  both.add(5000,6000,125_000);both.add(5000,6000,125_000);
  assert.equal(both.bitsPerSecond(),2_000_000);
  c.pass(30_000);assert.equal(meter.bitsPerSecond(),null,'old transfers fall out of the window');
  assert.equal(meter.bitsPerSecond(60_000),1_000_000,'a longer window still sees them');
});

test('who holds what: noted, dropped, forgotten, and bounded',()=>{
  const have=m.createHaveMap({maxPeers:2});
  have.note('a',5);have.note('b',4,6);
  assert.deepEqual(have.holders(5).sort(),['a','b']);
  assert.deepEqual(have.holders(5,['b','c']),['b']);
  assert.deepEqual(have.holders(4),['b']);
  have.dropped('b',5);assert.deepEqual(have.holders(4),[]);assert.equal(have.has('b',6),true);
  have.note('c',5);assert.deepEqual(have.holders(5,['c']),[],'a third peer is not taken on');
  have.forget('a');assert.deepEqual(have.holders(5),['b']);
  have.note('b',500,1011);assert.equal(have.has('b',6),false,'past 512 fragments, the oldest fall off');assert.equal(have.has('b',500),true);assert.equal(have.has('b',1011),true);
  have.note('b',-1);have.note('b',2000,2000+m.HAVE_SPAN);have.note('b',1.5);
  assert.equal(have.has('b',2000),false,'an over-long range is ignored');
});

test('a have message from a peer is believed only in the exact expected shape',()=>{
  assert.deepEqual(m.readHaveMessage({op:'HAVE',track:'video360',from:3,to:9}),{op:'HAVE',track:'video360',from:3,to:9});
  assert.deepEqual(m.readHaveMessage({op:'DROPPED',track:'sound48',below:4}),{op:'DROPPED',track:'sound48',below:4});
  for(const bad of [null,'HAVE',[],{op:'HAVE',track:'video360',from:9,to:3},{op:'HAVE',track:'video360',from:0,to:m.HAVE_SPAN},
    {op:'HAVE',track:'Video 360',from:1,to:1},{op:'HAVE',track:'video360',from:1,to:1,extra:true},{op:'HAVE',track:'video360',from:-1,to:1},
    {op:'HAVE',track:'video360',from:1.5,to:2},{op:'DROPPED',track:'video360',below:'4'},{op:'TAKE',track:'video360',from:1,to:1}])
    assert.equal(m.readHaveMessage(bad),undefined,JSON.stringify(bad));
  const have=m.createHaveMap();have.apply('a',m.readHaveMessage({op:'HAVE',track:'v',from:1,to:3}));have.apply('a',m.readHaveMessage({op:'DROPPED',track:'v',below:3}));
  assert.deepEqual([1,2,3].map(seq=>have.has('a',seq)),[false,false,true]);
});

const settings=config.swarm,order=()=>0.5;
const person=(id,neighbours,serves=true,extra={})=>({id,neighbours,serves,...extra});

test('choosing neighbours: places are kept free, and people who pass the stream on are asked first',()=>{
  const present=[person('phone-a',1,false),person('laptop-a',2),person('phone-b',1,false),person('laptop-b',6),person('laptop-c',3)];
  const picked=m.chooseNeighbours({mine:[],serves:true,present,settings,stranded:false,random:order});
  assert.deepEqual(picked,['laptop-a','laptop-c','phone-a','phone-b'],'four of six places used; the full laptop is left alone');
  const four=['laptop-a','laptop-c','x','y'].map(id=>person(id,3));
  assert.deepEqual(m.chooseNeighbours({mine:four,serves:true,present,settings,stranded:false,random:order}),[],'four neighbours who share are enough');
});

test('someone who only receives asks only people who pass the stream on, and only two of them',()=>{
  const present=[person('phone-a',1,false),person('laptop-a',2),person('laptop-b',2),person('laptop-c',2)];
  assert.deepEqual(m.chooseNeighbours({mine:[],serves:false,present,settings,stranded:false,random:order}),['laptop-a','laptop-b']);
});

test('a stranded person may ask someone who is full, and is let in for whoever can best spare the link',()=>{
  const full=[person('a',6),person('b',6),person('c',6)];
  assert.deepEqual(m.chooseNeighbours({mine:[],serves:true,present:full,settings,stranded:true,random:order}).length,1);
  const mine=[person('p',1),person('q',4),person('r',6),person('s',2),person('t',3),person('u',5)];
  assert.deepEqual(m.answerNeighbour({mine,settings,asker:{serves:true,stranded:false}}),{accept:false});
  assert.deepEqual(m.answerNeighbour({mine,settings,asker:{serves:true,stranded:true}}),{accept:true,release:'r'});
  assert.deepEqual(m.answerNeighbour({mine:mine.slice(0,5),settings,asker:{serves:false,stranded:false}}),{accept:true});
  const onlyLinks=mine.map(c=>({...c,neighbours:1}));
  assert.deepEqual(m.answerNeighbour({mine:onlyLinks,settings,asker:{serves:true,stranded:true}}),{accept:false},'nobody is cut off to make room');
});

test('someone who passes the stream on takes the place of someone who does not',()=>{
  const mine=[person('laptop',3),person('phone-a',2,false),person('phone-b',1,false),person('x',2),person('y',2),person('z',2)];
  assert.deepEqual(m.answerNeighbour({mine,settings,asker:{serves:true,stranded:false}}),{accept:true,release:'phone-a'});
  assert.deepEqual(m.answerNeighbour({mine,settings,asker:{serves:false,stranded:false}}),{accept:false});
  // The sharer holds more links than a viewer.
  assert.deepEqual(m.answerNeighbour({mine,sharer:true,settings,asker:{serves:false,stranded:false}}),{accept:true});
  const sharer=person('source',6,true,{sharer:true});
  assert.deepEqual(m.chooseNeighbours({mine:[],serves:false,present:[sharer],settings,stranded:false,random:order}),['source']);
});

test('people who share still look for each other when their places are full of people who only receive',()=>{
  const mine=[person('source',6,true,{sharer:true}),...['a','b','c','d','e'].map(id=>person('phone-'+id,2,false))];
  const present=[person('laptop-b',6,true,{leaves:5}),person('phone-z',1,false)];
  assert.deepEqual(m.chooseNeighbours({mine,serves:true,present,settings,stranded:false,random:order}),['laptop-b'],'a full person asks only someone who shares');
  assert.equal(m.roomFor(mine),'phone-a');
  assert.equal(m.roomFor(mine.map(c=>({...c,neighbours:1}))),undefined,'nobody is cut off to make room');
  assert.equal(m.neighbourLimit(settings,true),12);assert.equal(m.neighbourLimit(settings,false),6);
});

test('serving order: about to play, then people who share, then what has been sent least, then who asked first',()=>{
  const ask=(peer,fragment,askedAt,serves=true,urgent=false)=>({peer,fragment,askedAt,serves,urgent});
  const sent=new Map([['7',2],['8',0],['9',1]]),times=id=>sent.get(id)??0;
  const waiting=[ask('a','7',1),ask('b','9',2),ask('c','8',3),ask('phone','8',0,false),ask('late','7',9,false,true)];
  const served=[];let queue=[...waiting];
  while(queue.length){const next=m.nextToServe(queue,times);served.push(next.peer);queue=queue.filter(r=>r!==next);}
  assert.deepEqual(served,['late','c','b','a','phone']);
  assert.equal(m.nextToServe([],times),undefined);
});

test('the sharer asks a second viewer to wait only briefly, and never for what is about to play',()=>{
  const defer=(o)=>m.sharerShouldDefer({urgent:false,beganSendingToSharerAt:1000,now:2000,spreadMs:4000,...o});
  assert.equal(defer({}),true);
  assert.equal(defer({urgent:true}),false);
  assert.equal(defer({beganSendingToSharerAt:undefined}),false,'nobody who shares has it yet');
  assert.equal(defer({now:5000}),false,'the wait is over');
});

test('the automatic video priority config defaults on and permits explicit opt-out',()=>{
  assert.equal(config.posts.holdAutomaticVideoWhileLive,true);
  // A config from before this switch keeps the stream first; an explicit choice is honoured and a wrong type refused.
  assert.equal(m.readStreamingConfig(edited(c=>{delete c.posts.holdAutomaticVideoWhileLive;})).posts.holdAutomaticVideoWhileLive,true);
  assert.equal(m.readStreamingConfig(edited(c=>{c.posts.holdAutomaticVideoWhileLive=false;})).posts.holdAutomaticVideoWhileLive,false);
  assert.throws(()=>m.readStreamingConfig(edited(c=>{c.posts.holdAutomaticVideoWhileLive='yes';})),/holdAutomaticVideoWhileLive/);
});
