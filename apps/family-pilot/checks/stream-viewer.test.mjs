import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/stream-viewer.ts'],bundle:true,write:false,format:'esm',platform:'node',loader:{'.json':'json'}});
const {createStreamViewer}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const config=(await import('../streaming-config.json',{with:{type:'json'}})).default;
// These boundary fixtures deliberately exercise the legacy 20 s rung. Q30 is tested separately.
const normalized={...config,delayLadderSeconds:[10,20,40,80,160,320],devices:Object.fromEntries(Object.entries(config.devices).map(([k,v])=>[k,{...v,cacheBytes:v.cacheMiB*1024*1024}]))};
function fixture(extra={}){
 const nodes=new Map();for(const id of ['room-live-player','room-live-play','room-live-pause','room-live-sound','room-live-go-live','room-live-overlay','room-live-status'])nodes.set(id,{hidden:false,dataset:{},style:{setProperty(){}},setAttribute(){},click(){this.onclick?.()}});
 globalThis.document={getElementById:id=>nodes.get(id)};
 let options,seconds=0,plays=0;const element={muted:false,paused:true,currentTime:0,buffered:{length:0}};
 const factory=o=>{options=o;return {stats:()=>({bufferedSeconds:seconds}),append:async()=>{},play:async()=>{plays++;element.paused=false;o.onState('playing')},pause:()=>{element.paused=true;o.onState('paused')},close:async()=>{},end(){}}};
 const viewer=createStreamViewer({element,config:normalized,device:'laptop',bitsPerSecond:496000,playoutFactory:factory,...extra});
 return {viewer,nodes,element,options,buffer:n=>{seconds=n;options.onStats({presentedFrames:0})},plays:()=>plays};
}
test('waiting for the decoder header is distinct from a slow playable buffer',async()=>{
 const f=fixture();
 try{
  f.viewer.setStreamAvailable(true);
  f.viewer.setWaitingForPicture('header');
  assert.equal(f.viewer.snapshot().waitingForHeader,true);
  assert.match(f.nodes.get('room-live-overlay').textContent,/Reconnecting live picture/);
  assert.equal(f.plays(),0);
  f.viewer.setWaitingForPicture(null);
  assert.equal(f.viewer.snapshot().waitingForHeader,false);
  f.viewer.setCaughtUp(true);f.buffer(20);await Promise.resolve();assert.equal(f.plays(),1);
 }finally{await f.viewer.close()}
});

test('buffers before muted autoplay; explicit pause remains authoritative',async()=>{
 const f=fixture();f.viewer.setStreamAvailable(true);f.viewer.setCaughtUp(true);f.buffer(19);assert.equal(f.plays(),0);assert.equal(f.viewer.snapshot().state,'filling');f.buffer(19.96);await Promise.resolve();assert.equal(f.plays(),1);assert.equal(f.element.muted,true);f.viewer.pause();f.buffer(25);await Promise.resolve();assert.equal(f.plays(),1);await f.viewer.play();assert.equal(f.plays(),2);await f.viewer.close();
});
test('a stall raises the delay rung but resumes once three fragments are buffered',async()=>{
 const f=fixture();f.viewer.setStreamAvailable(true);f.viewer.setCaughtUp(true);f.buffer(20);await Promise.resolve();f.buffer(10);assert.equal(f.nodes.get('room-live-overlay').hidden,true);f.buffer(0);f.options.onState('buffering');assert.equal(f.viewer.snapshot().rung,3);assert.equal(f.nodes.get('room-live-overlay').hidden,false);assert.match(f.nodes.get('room-live-overlay').textContent,/0 of 6 seconds/);f.buffer(5.9);await Promise.resolve();assert.equal(f.plays(),1);f.buffer(6);await Promise.resolve();assert.equal(f.plays(),2);await f.viewer.close();
});

function refillFragment(sequence,mediaStartMs=(sequence-1)*2000){
 return {kind:'media',sequence,mediaStartMs,durationMs:2000};
}
async function beginRefill(f,presented=true){
 f.viewer.setStreamAvailable(true);f.viewer.setCaughtUp(true);f.buffer(20);await Promise.resolve();
 if(presented)f.options.onStats({presentedFrames:1});
 f.buffer(0);f.options.onState('buffering');
 assert.equal(f.viewer.snapshot().bufferTargetSeconds,6);
}
test('two fresh adjacent wire receipts allow resume once four playable seconds are buffered',async()=>{
 let clock=10000;const f=fixture({now:()=>clock});const bytes=new Uint8Array(50000);
 try{
  await beginRefill(f);
  clock=11000;f.buffer(2);
  await f.viewer.append(refillFragment(11),bytes,{beganMs:10100,endedMs:11000,remote:true});
  assert.equal(f.viewer.snapshot().bufferTargetSeconds,6,'one arrival is insufficient');
  clock=12100;f.buffer(3.7);
  await f.viewer.append(refillFragment(12),bytes,{beganMs:11100,endedMs:12100,remote:true});
  assert.equal(f.viewer.snapshot().bufferTargetSeconds,4);
  assert.equal(f.plays(),1,'transfer speed does not substitute for playable reserve');
  f.buffer(4);await Promise.resolve();assert.equal(f.plays(),2);
 }finally{await f.viewer.close();}
});

test('a kept fragment plus a fast new successor resumes at four seconds after a long outage',async()=>{
 let clock=10000;const f=fixture({now:()=>clock});const bytes=new Uint8Array(87000);
 try{
  await beginRefill(f);
  f.nodes.get('room-live-sound').click();
  clock=25100;f.buffer(2);
  await f.viewer.append(refillFragment(13),bytes,{beganMs:5650,endedMs:25000,remote:true});
  assert.equal(f.plays(),1,'the original may have waited through the outage');
  clock=25800;f.buffer(4);
  await f.viewer.append(refillFragment(14),bytes,{beganMs:25050,endedMs:25750,remote:true});
  assert.equal(f.plays(),2);
  assert.equal(f.element.muted,false);

  f.options.onStats({presentedFrames:2});
  clock=29800;f.buffer(0);f.options.onState('buffering');
  clock=31000;f.buffer(2);
  await f.viewer.append(refillFragment(15),bytes,{beganMs:29100,endedMs:31000,remote:true});
  clock=31700;f.buffer(4);
  await f.viewer.append(refillFragment(16),bytes,{beganMs:31100,endedMs:31700,remote:true});
  assert.equal(f.viewer.snapshot().bufferTargetSeconds,6,'a quick second stall uses the ordinary reserve');
  assert.equal(f.plays(),2);
  f.buffer(6);await Promise.resolve();assert.equal(f.plays(),3);
 }finally{await f.viewer.close();}
});

const successor={...refillFragment(14),lengthBytes:85000};
const strongProgress={requestedAt:25100,firstPieceAt:25250,observedAt:25450,bytes:49152};
async function deliverFirstRefill(f,clock){
 clock(25000);f.buffer(2.065);
 await f.viewer.append(refillFragment(13),new Uint8Array(87000),{beganMs:5650,endedMs:25000,remote:true});
 assert.equal(f.plays(),1,'the carried fragment alone does not prove a quick successor');
}

test('a first playable fragment can resume when distinct verified pieces show a fast exact successor',async()=>{
 let clock=10000;const setClock=value=>{clock=value;};const f=fixture({now:()=>clock});
 try{
  await beginRefill(f);
  f.nodes.get('room-live-sound').click();
  await deliverFirstRefill(f,setClock);
  clock=strongProgress.observedAt;f.viewer.observeRefillProgress(successor,strongProgress);
  assert.equal(f.plays(),2);
  assert.equal(f.element.muted,false);
  assert.equal(f.viewer.snapshot().singleFragmentRefillAttempts,1);
  // If the link fails again, a second carried fragment must refill normally.
  await Promise.resolve();f.options.onStats({presentedFrames:2});
  clock=26600;f.buffer(0);f.options.onState('buffering');
  clock=27000;f.buffer(2);
  await f.viewer.append(refillFragment(14),new Uint8Array(85000),{beganMs:25100,endedMs:clock,remote:true});
  clock=27450;f.viewer.observeRefillProgress({...refillFragment(15),lengthBytes:85000},
   {requestedAt:27100,firstPieceAt:27250,observedAt:clock,bytes:49152});
  assert.equal(f.plays(),2);
  assert.equal(f.viewer.snapshot().bufferTargetSeconds,6);
 }finally{await f.viewer.close();}
});

for(const [scenario,change] of [
 ['lookahead pieces', {descriptor:refillFragment(19)}],
 ['a timeline gap', {descriptor:refillFragment(14,27000)}],
 ['no full appended fragment', {buffer:1.86}],
 ['an older request', {progress:{requestedAt:24990}}],
 ['a single coalesced burst', {progress:{firstPieceAt:25449}}],
 ['too little verified data', {progress:{bytes:32768}}],
 ['an estimate barely keeping pace', {progress:{observedAt:26200}}],
 ['queued observation', {clock:25600}],
 ['the page out of sight', {hidden:true}],
 ['a deliberate pause', {pause:true}],
]){
 test(`the player keeps refilling with ${scenario}`,async()=>{
  let clock=10000,hidden=false;
  const f=fixture({now:()=>clock,hidden:()=>hidden});
  try{
   await beginRefill(f);
   await deliverFirstRefill(f,value=>{clock=value;});
   if(change.buffer)f.buffer(change.buffer);
   if(change.pause)f.viewer.pause();
   hidden=!!change.hidden;
   const progress={...strongProgress,...change.progress};
   clock=change.clock??progress.observedAt;
   f.viewer.observeRefillProgress({...successor,...change.descriptor},progress);
   assert.equal(f.viewer.snapshot().singleFragmentRefillAttempts,0);
   assert.equal(f.plays(),1);
  }finally{await f.viewer.close();}
 });
}

for(const [scenario,beganMs,endedMs] of [
 ['two carried completions',9500,11100],
 ['a successor requested before the carried fragment finished',10500,11600],
 ['a slow new successor',11100,13000],
 ['a long gap before a fast successor',12900,13200],
]){
 test(`a kept fragment keeps the ordinary refill reserve with ${scenario}`,async()=>{
  let clock=10000;const f=fixture({now:()=>clock});const bytes=new Uint8Array(87000);
  try{
   await beginRefill(f);
   clock=11000;f.buffer(2);
   await f.viewer.append(refillFragment(13),bytes,{beganMs:5650,endedMs:clock,remote:true});
   clock=endedMs;f.buffer(4);
   await f.viewer.append(refillFragment(14),bytes,{beganMs,endedMs,remote:true});
   assert.equal(f.viewer.snapshot().bufferTargetSeconds,6);
   assert.equal(f.plays(),1);
  }finally{await f.viewer.close();}
 });
}

for(const scenario of ['completed before stall','cache hit','separate bursts','timeline gap','stale receipts','no presented picture']){
 test(`the ordinary refill target remains for ${scenario}`,async()=>{
  let clock=10000;const f=fixture({now:()=>clock});const bytes=new Uint8Array(50000);
  try{
   await beginRefill(f,scenario!=='no presented picture');
   clock=11000;f.buffer(2);
   await f.viewer.append(refillFragment(11),bytes,scenario==='completed before stall'
    ?{beganMs:9000,endedMs:9900,remote:true}:{beganMs:10100,endedMs:11000,remote:true});
   const slow=scenario==='separate bursts';
   clock=slow?14800:12100;
   await f.viewer.append(refillFragment(12,scenario==='timeline gap'?24500:22000),bytes,
    {beganMs:slow?14000:11100,endedMs:clock,remote:scenario!=='cache hit'});
   if(scenario==='stale receipts')clock+=2100;
   f.buffer(4);await Promise.resolve();
   assert.equal(f.viewer.snapshot().bufferTargetSeconds,6);
   assert.equal(f.plays(),1);
   f.buffer(6);await Promise.resolve();assert.equal(f.plays(),2);
  }finally{await f.viewer.close();}
 });
}

test('an explicit picture pause clears fast refill evidence before the viewer asks to play',async()=>{
 let clock=10000;const f=fixture({now:()=>clock});const bytes=new Uint8Array(50000);
 try{
  await beginRefill(f);
  clock=11000;f.buffer(2);
  await f.viewer.append(refillFragment(11),bytes,{beganMs:10100,endedMs:11000,remote:true});
  f.viewer.pause();
  clock=12100;f.buffer(4);
  await f.viewer.append(refillFragment(12),bytes,{beganMs:11100,endedMs:12100,remote:true});
  assert.equal(f.plays(),1,'the pause still takes precedence');
  await f.viewer.play();
  assert.equal(f.viewer.snapshot().bufferTargetSeconds,6);
  assert.equal(f.plays(),1,'use the ordinary reserve when returning from a deliberate pause');
 }finally{await f.viewer.close();}
});

test('sound ownership follows audible picture, stalls, resume and external mute',async()=>{
 const changes=[];const f=fixture({onSoundChange:value=>changes.push(value)});f.viewer.setStreamAvailable(true);f.viewer.setCaughtUp(true);f.buffer(20);await Promise.resolve();f.nodes.get('room-live-sound').click();assert.deepEqual(changes,[true]);f.options.onState('buffering');assert.deepEqual(changes,[true,false]);f.buffer(40);await Promise.resolve();assert.deepEqual(changes,[true,false,true]);f.viewer.mute();assert.deepEqual(changes,[true,false,true,false]);await f.viewer.close();
});
test('unsupported picture reports fallback and initial pause survives epoch replacement',async()=>{
 const f=fixture({initialPaused:true});f.viewer.setStreamAvailable(true);f.viewer.setCaughtUp(true);f.buffer(20);await Promise.resolve();assert.equal(f.plays(),0);f.viewer.fail();assert.match(f.nodes.get('room-live-overlay').textContent,/Picture unavailable/);assert.equal(f.nodes.get('room-live-overlay').hidden,false);await f.viewer.close();
});
test('slow delivery offers reading and listening, and recovers automatically',async()=>{
 let time=1000;const f=fixture({now:()=>time});f.viewer.setStreamAvailable(true);f.buffer(20);
 await f.viewer.append({},new Uint8Array(1000),{beganMs:0,endedMs:1000});f.viewer.tick();time=16001;f.viewer.tick();
 assert.equal(f.viewer.snapshot().qualityAdvice,'lower-quality');assert.match(f.nodes.get('room-live-status').textContent,/keep reading and listening/);assert.equal(f.plays(),0);
 time=41000;await f.viewer.append({},new Uint8Array(100000),{beganMs:40000,endedMs:41000});f.viewer.tick();await Promise.resolve();
 assert.equal(f.viewer.snapshot().qualityAdvice,'hold');assert.equal(f.plays(),1);await f.viewer.close();
});
test('delay only steps down after uninterrupted playback',async()=>{
 let time=0;const f=fixture({now:()=>time});f.viewer.setStreamAvailable(true);f.viewer.setCaughtUp(true);f.buffer(20);await Promise.resolve();f.options.onState('buffering');f.buffer(40);await Promise.resolve();assert.equal(f.viewer.snapshot().rung,3);
 f.element.buffered={length:1,start:()=>0,end:()=>100};f.element.currentTime=40;
 time=599999;f.viewer.tick();assert.equal(f.viewer.snapshot().rung,3);
 time=600001;f.viewer.tick();assert.equal(f.viewer.snapshot().rung,2);assert.equal(f.element.currentTime,80);await f.viewer.close();
});
test('network hold preserves user pause and resumes automatically after network recovery',async()=>{
 const f=fixture();f.viewer.setStreamAvailable(true);f.viewer.setCaughtUp(true);f.buffer(20);await Promise.resolve();assert.equal(f.plays(),1);
 f.viewer.setNetworkPaused(true);assert.match(f.nodes.get('room-live-status').textContent,/keep sound steady/);f.buffer(20);await Promise.resolve();assert.equal(f.plays(),1);
 f.viewer.setNetworkPaused(false);await Promise.resolve();assert.equal(f.plays(),2);
 f.viewer.setNetworkPaused(true);f.viewer.pause();f.viewer.setNetworkPaused(false);await Promise.resolve();assert.equal(f.plays(),2);assert.equal(f.viewer.snapshot().pausedByUser,true);await f.viewer.close();
});
test('a stall while the picture is arriving slowly still steps further behind when the config says so',async()=>{
 for(const [whenSlow,rung] of [[true,3],[false,2]]){
  let time=1000;const f=fixture({now:()=>time,config:{...normalized,climb:{...normalized.climb,whenSlow}}});f.viewer.setStreamAvailable(true);
  time=2000;await f.viewer.append({},new Uint8Array(1000),{beganMs:1000,endedMs:2000});
  f.buffer(20);await Promise.resolve();f.options.onState('buffering');
  assert.equal(f.viewer.snapshot().rung,rung,`whenSlow ${whenSlow}`);await f.viewer.close();
 }
});
test('slow is judged against what the picture really costs, not the rendition ceiling',async()=>{
 // 2-second fragments of 90,000 bytes are a 360 kbit/s picture. Arriving at 400 kbit/s keeps up with it, though the ceiling is 496.
 let time=0;const f=fixture({now:()=>time});f.viewer.setStreamAvailable(true);
 for(let i=0;i<4;i++){const began=time;time+=1800;await f.viewer.append({kind:'media'},new Uint8Array(90000),{beganMs:began,endedMs:time});}
 f.buffer(20);await Promise.resolve();
 assert.equal(f.viewer.snapshot().state,'ready');assert.equal(f.plays(),1);await f.viewer.close();
});
test('with twice the delay in hand the picture plays even while arriving slowly',async()=>{
 let time=0;const f=fixture({now:()=>time});f.viewer.setStreamAvailable(true);
 for(let i=0;i<4;i++){const began=time;time+=4000;await f.viewer.append({kind:'media'},new Uint8Array(90000),{beganMs:began,endedMs:time});}
 f.buffer(30);await Promise.resolve();assert.equal(f.viewer.snapshot().state,'slow');assert.equal(f.plays(),0);
 f.buffer(40);await Promise.resolve();assert.equal(f.viewer.snapshot().state,'ready');assert.equal(f.plays(),1);await f.viewer.close();
});
test('the snapshot says when playback has stopped for want of picture, and when the picture cannot play here',async()=>{
 const f=fixture();f.viewer.setStreamAvailable(true);f.viewer.setCaughtUp(true);f.buffer(20);await Promise.resolve();
 assert.equal(f.viewer.snapshot().stalled,false);f.options.onState('buffering');assert.equal(f.viewer.snapshot().stalled,true);
 assert.equal(f.viewer.snapshot().failed,false);f.viewer.fail();assert.equal(f.viewer.snapshot().failed,true);await f.viewer.close();
});

test('a missing segment is explained and a verified replacement window starts despite the old delivery rate',async()=>{
 const notices=[];
 let time=5000;
 const f=fixture({now:()=>time,onChange:()=>notices.push(document.getElementById('room-live-status').textContent)});
 try{
  f.viewer.setStreamAvailable(true);
  await f.viewer.append({},new Uint8Array(1000),{beganMs:0,endedMs:5000});
  f.buffer(20);
  assert.equal(f.viewer.snapshot().state,'slow');
  assert.equal(f.plays(),0,'ordinary startup still checks delivery rate');
  f.viewer.tick();time=21000;f.viewer.tick();
  assert.equal(f.viewer.snapshot().qualityAdvice,'lower-quality');

  f.buffer(8);f.viewer.setWaitingForPicture('gap');
  assert.match(f.nodes.get('room-live-status').textContent,/next part of the live picture hasn’t arrived\. Retrying automatically\./);
  assert.match(f.nodes.get('room-live-overlay').textContent,/8 of 20 seconds/);
  assert.equal(f.viewer.snapshot().playing,false);

  f.viewer.setWaitingForPicture('refilling');
  assert.match(f.nodes.get('room-live-status').textContent,/Refilling the picture buffer from a newer part/);
  assert.match(f.nodes.get('room-live-overlay').textContent,/8 of 10 seconds/);
  f.viewer.setWaitingForPicture('gap');f.buffer(9.94);
  assert.match(f.nodes.get('room-live-status').textContent,/Refilling the picture buffer from a newer part/);
  assert.equal(f.plays(),0);
  f.viewer.setWaitingForPicture(null);f.buffer(9.9759);await Promise.resolve();
  assert.equal(f.plays(),1);
  assert.ok(notices.includes('The picture buffer is ready. Resuming automatically.'));
  f.viewer.setWaitingForPicture('gap');
  assert.equal(f.viewer.snapshot().playing,true);
  assert.equal(f.nodes.get('room-live-status').textContent,'Playing picture.');
 }finally{await f.viewer.close()}
});

test('closing a picture reports it unavailable to release automatic transfers',async()=>{
 const changes=[];const f=fixture({onChange:s=>changes.push(s.available)});f.viewer.setStreamAvailable(true);await f.viewer.close();assert.deepEqual(changes.slice(-2),[true,false]);
});


test('only recently presented picture with the whole initial buffer may share a busy link',async()=>{
 let clock=1000;
 const f=fixture({now:()=>clock});
 const reserve=()=>f.viewer.snapshot().hasPlaybackReserve;
 try{
  f.viewer.setStreamAvailable(true);f.viewer.setCaughtUp(true);
  f.buffer(18);f.options.onStats({presentedFrames:1});
  assert.equal(reserve(),false,'an initial frame while waiting for startup does not prove playback');
  f.buffer(22);await Promise.resolve();
  assert.equal(f.viewer.snapshot().playing,true);
  assert.equal(reserve(),false,'a ready unpaused element must still present a new frame');
  f.options.onStats({presentedFrames:2});
  assert.equal(reserve(),true);
  f.buffer(19.9);
  assert.equal(reserve(),false,'dropping just below the normal twenty-second startup target withdraws the turn');
  f.buffer(22);
  clock+=normalized.fragmentSeconds*1000+1;f.viewer.tick();
  assert.equal(reserve(),false,'a stationary element cannot keep borrowing');
  f.options.onStats({presentedFrames:3});
  assert.equal(reserve(),true);
  f.viewer.setNetworkPaused(true);
  assert.equal(reserve(),false);
  f.viewer.setNetworkPaused(false);await Promise.resolve();
  assert.equal(reserve(),false,'recovery must present a fresh frame before borrowing');
 }finally{await f.viewer.close();}
});

test('a source change keeps a guest’s explicit pause and sound controls within this room', async () => {
 const guestIntent={paused:false,muted:true};
 const first=fixture({guestIntent});
 first.nodes.get('room-live-sound').click();
 first.nodes.get('room-live-pause').click();
 await first.viewer.close();
 assert.deepEqual(guestIntent,{paused:true,muted:false});
 const next=fixture({guestIntent});
 next.viewer.setStreamAvailable(true);next.viewer.setCaughtUp(true);next.buffer(25);
 await Promise.resolve();
 assert.equal(next.plays(),0);
 assert.equal(next.element.muted,false);
 next.nodes.get('room-live-play').click();
 await Promise.resolve();
 assert.equal(next.plays(),1);
 await next.viewer.close();
 const third=fixture({guestIntent});
 third.viewer.setStreamAvailable(true);third.viewer.setCaughtUp(true);third.buffer(25);
 await Promise.resolve();
 assert.equal(third.plays(),1);
 assert.equal(third.element.muted,false);
 third.nodes.get('room-live-sound').click();
 await third.viewer.close();
 assert.equal(guestIntent.muted,true);
 const fourth=fixture({guestIntent});assert.equal(fourth.element.muted,true);await fourth.viewer.close();
 const otherRoom=fixture();
 assert.equal(otherRoom.element.muted,true);
 await otherRoom.viewer.close();
});

test('initial playback can start with the reserve and two windows of contiguous growth',async()=>{
 let clock=0;
 const f=fixture({now:()=>clock});
 try{
  f.viewer.setStreamAvailable(true);
  for(let t=0;t<=16;t++){
   clock=t*1000;f.buffer(t<8?16:t<16?20:24);
   if(t<16)assert.equal(f.plays(),0);
  }
  await Promise.resolve();
  assert.equal(f.plays(),1);
  assert.equal(f.viewer.snapshot().startupReason,'reserve');
  assert.equal(f.viewer.snapshot().startupReserveStarts,1);
  assert.equal(f.viewer.snapshot().startupPlayableSeconds,24);
  f.options.onState('buffering');f.buffer(6);await Promise.resolve();
  assert.equal(f.plays(),2,'the release refill still works');
  assert.equal(f.viewer.snapshot().startupReserveStarts,1);
 }finally{await f.viewer.close();}
});

test('a burst, a full reserve with stale growth, or partial windows cannot trigger a start',async()=>{
 for(const mode of ['burst','stale','below','timer gap','seek','network','hidden','user pause','different range','slow growth','disconnected with reserve']){
  let clock=0,hidden=false;
  const f=fixture({now:()=>clock,hidden:()=>hidden});
  try{
   f.viewer.setStreamAvailable(true);
   for(let t=0;t<=16;t++){
    clock=t*1000;
    if(mode==='timer gap'&&t>=9&&t<=12)continue;
    if(mode==='seek'&&t===12)f.element.currentTime=2;
    if(mode==='network'&&t===12){f.viewer.setNetworkPaused(true);f.viewer.setNetworkPaused(false);}
    if(mode==='hidden')hidden=t===12;
    if(mode==='user pause'&&t===12)f.viewer.pause();
    let seconds=t<8?16:t<16?20:24;
    if(mode==='burst')seconds=t<16?21:30;
    if(mode==='stale')seconds=t<8?19:27;
    if(mode==='slow growth')seconds=t<8?21:t<16?23:25;
    if(mode==='disconnected with reserve')seconds=t<3?16:t<10?20:25;
    if(mode==='below')seconds-=0.2;
    if(mode==='different range'){
     seconds=t<8?1:t<16?3:5;f.element.buffered={length:1,start:()=>50,end:()=>80};
    }
    f.buffer(seconds);
   }
   assert.equal(f.plays(),0,mode);
   assert.equal(f.viewer.snapshot().startupReason,null,mode);
   if(mode==='different range')assert.equal(f.element.currentTime,0,'growth at this position cannot approve a different range');
  }finally{await f.viewer.close();}
 }
});

test('ordinary start wins immediately when available, even without reserve history',async()=>{
 let clock=0;
 const f=fixture({now:()=>clock});
 try{
  f.viewer.setStreamAvailable(true);f.viewer.setCaughtUp(true);f.buffer(20);
  await Promise.resolve();
  assert.equal(f.plays(),1);assert.equal(f.viewer.snapshot().startupReason,'ordinary');
  assert.equal(f.viewer.snapshot().startupReserveStarts,0);
 }finally{await f.viewer.close();}
});

async function fillOpening(f,clock,{first=1,wallSpan=18000,sourceTransfer=1500,remote=true,fromSource=true}={}){
 const bytes=new Uint8Array(87500),firstAt=4000;
 f.viewer.setStreamAvailable(true);f.viewer.setCaughtUp(true);
 for(let i=0;i<10;i++){
  const at=firstAt+i*wallSpan/9;
  clock(at);
  await f.viewer.append(refillFragment(first+i),bytes,{beganMs:at-sourceTransfer,endedMs:at,remote,fromSource:fromSource&&(i===2||i===5)});
  f.buffer((i+1)*2);
 }
 return firstAt+wallSpan;
}

test('an early constrained opening spends at most one fragment interval on a real additional reserve',async()=>{
 let now=0;const setClock=at=>{now=at;};const f=fixture({now:()=>now});
 try{
  f.element.playbackRate=1;
  const at=await fillOpening(f,setClock);
  assert.equal(f.plays(),0);
  assert.equal(f.viewer.snapshot().state,'filling');
  assert.match(f.nodes.get('room-live-overlay').textContent,/20 of 22 seconds/);
  now=at+1200;f.buffer(21.9);assert.equal(f.plays(),0,'only contiguous playable reserve qualifies');
  f.buffer(21.98);
  assert.equal(f.plays(),1);
  assert.equal(f.viewer.snapshot().startupPlayableSeconds,21.98);
  assert.equal(f.viewer.snapshot().startupReserveWaitMs,1200);
  assert.equal(f.element.playbackRate,1);
 }finally{await f.viewer.close();}
});

test('the opening reserve wait falls back on time when an additional fragment does not arrive',async()=>{
 let now=0;const setClock=at=>{now=at;};const f=fixture({now:()=>now});
 try{
  const at=await fillOpening(f,setClock);
  f.viewer.setCaughtUp(false);
  now=at+1999;f.viewer.tick();assert.equal(f.plays(),0);
  now=at+2000;f.viewer.tick();assert.equal(f.plays(),1);
  assert.equal(f.viewer.snapshot().startupPlayableSeconds,20);
  assert.equal(f.viewer.snapshot().startupReserveWaitMs,2000);
 }finally{await f.viewer.close();}
});

test('a constrained opening only spends the startup allowance it has left',async()=>{
 let now=0;const f=fixture({now:()=>now});
 try{
  const at=await fillOpening(f,time=>{now=time;},{wallSpan:19500});
  assert.equal(f.plays(),0);
  now=at+499;f.viewer.tick();assert.equal(f.plays(),0);
  now=at+500;f.viewer.tick();assert.equal(f.plays(),1);
  assert.equal(f.viewer.snapshot().startupReserveWaitMs,500);
 }finally{await f.viewer.close();}
});

const ordinaryOpenings=[
 ['strong source path',{sourceTransfer:500}],['rapid catch-up',{wallSpan:6000}],
 ['late first fragment',{first:5}],['an already slow opening',{wallSpan:25000}],
 ['cached receipts',{remote:false}],['relay-only timing',{fromSource:false}],
];
for(const [label,options] of ordinaryOpenings)test(`normal startup reserve with ${label}`,async()=>{
 let now=0;const f=fixture({now:()=>now});
 try{
  await fillOpening(f,at=>{now=at;},options);
  assert.equal(f.plays(),1);
  assert.equal(f.viewer.snapshot().startupPlayableSeconds,20);
  assert.equal(f.viewer.snapshot().startupReserveWaitMs,null);
 }finally{await f.viewer.close();}
});

test('explicit playback intent takes precedence during the extra opening reserve wait',async()=>{
 let now=0;const f=fixture({now:()=>now});
 try{
  await fillOpening(f,at=>{now=at;});
  assert.equal(f.plays(),0);
  f.viewer.pause();now+=2000;f.viewer.tick();assert.equal(f.plays(),0);
  await f.viewer.play();assert.equal(f.plays(),1);
 }finally{await f.viewer.close();}
});

function nativeOpeningFixture(start,{config=normalized,device='laptop',endAt=n=>start+n*2,fromSource=true}={}){
 let clock=0,plays=0,position=0;
 const element=Object.assign(new EventTarget(),{
  src:'',paused:true,ended:false,seeking:false,muted:true,buffered:{length:0},
  play(){plays++;this.paused=false;this.dispatchEvent(new Event('playing'));return Promise.resolve();},
  pause(){this.paused=true;},removeAttribute(){this.src='';},load(){},
 });
 Object.defineProperty(element,'currentTime',{get:()=>position,set:value=>{
  position=value;element.seeking=true;
  setImmediate(()=>{element.seeking=false;element.dispatchEvent(new Event('seeked'));});
 }});
 class Source extends EventTarget {
  static isTypeSupported(){return true;}
  readyState='open';
  addSourceBuffer(){
   const buffer=Object.assign(new EventTarget(),{updating:false,buffered:element.buffered,
    appendBuffer(bytes){
     this.updating=true;
     queueMicrotask(()=>{
      if(bytes[0])element.buffered=this.buffered={length:1,start:()=>start,end:()=>endAt(bytes[0])};
      this.updating=false;this.dispatchEvent(new Event('updateend'));
     });
    },
   });
   return buffer;
  }
 }
 const original={window:globalThis.window,create:URL.createObjectURL,revoke:URL.revokeObjectURL};
 globalThis.window={MediaSource:Source};URL.createObjectURL=()=> 'blob:opening';URL.revokeObjectURL=()=>{};
 const f=fixture({config,device,element,playoutFactory:undefined,now:()=>clock});
 const descriptor={kind:'init',sequence:0,mediaStartMs:0,durationMs:0,track:'muxed',mime:'video/mp4; codecs="avc1.42E01E"',codecConfigId:'opening',lengthBytes:87500};
 async function append(sequence,at,timing={beganMs:at-1600,endedMs:at,remote:true,fromSource}){
  clock=at;const data=new Uint8Array(descriptor.lengthBytes);data[0]=sequence;
  await f.viewer.append(sequence?{...descriptor,...refillFragment(sequence)}:descriptor,data,timing);
 }
 return {element,viewer:f.viewer,append,tick:at=>{clock=at;f.viewer.tick();},plays:()=>plays,close:async()=>{
  try{await f.viewer.close();}finally{globalThis.window=original.window;URL.createObjectURL=original.create;URL.revokeObjectURL=original.revoke;}
 }};
}

for(const start of [0.04,0])test(`native startup counts the threshold append at media start ${start}`,async()=>{
 const f=nativeOpeningFixture(start);
 try{
  f.viewer.setStreamAvailable(true);f.viewer.setCaughtUp(true);
  await f.append(0,500);
  for(let seq=1;seq<=9;seq++){
   await f.append(seq,4000+(seq-1)*(start>0?2000:1875));
   if(seq===1)assert.equal(f.element.seeking,start>0,'native first append starts its positioning before returning');
   await new Promise(resolve=>setImmediate(resolve));
  }
  // Without an initial seek, the separate three-second gap checks that native
  // onStats still waits for the current append's receipt before deciding.
  await f.append(10,22000);
  assert.equal(f.plays(),0,'the native threshold update must allow the extra reserve decision');
  await f.append(11,23400);
  assert.equal(f.plays(),1);
  assert.equal(f.viewer.snapshot().startupReserveWaitMs,1400);
  assert.equal(f.viewer.snapshot().startupPlayableSeconds,22);
 }finally{await f.close();}
});


test('an explicit mute silences picture sound across a same-room sink replacement',async()=>{
 const guestIntent={paused:false,muted:true};
 const first=fixture({guestIntent});first.nodes.get('room-live-sound').click();
 assert.equal(first.element.muted,false);first.viewer.mute();await first.viewer.close();
 const replacement=fixture({guestIntent});
 try{assert.equal(replacement.element.muted,true);assert.equal(guestIntent.muted,true)}finally{await replacement.viewer.close()}
});

test('an autoplay refusal keeps the sound choice and waits for an explicit retry',async()=>{
 let calls=0;const guestIntent={paused:false,muted:false};
 const factory=o=>{return {stats:()=>({bufferedSeconds:25}),append:async()=>{},play:async()=>{calls++;if(calls===1){o.onState('play-blocked');throw Error('autoplay blocked')}o.element.paused=false;o.onState('playing')},pause:()=>{o.element.paused=true;o.onState('paused')},close:async()=>{},end(){}}};
 const f=fixture({guestIntent,playoutFactory:factory});
 try{
  f.viewer.setCaughtUp(true);f.viewer.setStreamAvailable(true);await new Promise(r=>setImmediate(r));
  assert.equal(calls,1);assert.equal(f.element.muted,false);assert.equal(guestIntent.muted,false);
  f.viewer.tick();await new Promise(r=>setImmediate(r));assert.equal(calls,1);
  f.nodes.get('room-live-play').click();await new Promise(r=>setImmediate(r));assert.equal(calls,2);assert.equal(f.element.muted,false);assert.equal(f.element.paused,false);
 }finally{await f.viewer.close()}
});

for(const device of ['phone','laptop'])test('Q30 starts at the configured 30-second threshold on '+device,async()=>{
  const f=fixture({device,config:{...normalized,delayLadderSeconds:config.delayLadderSeconds}});
  try{
    f.viewer.setStreamAvailable(true);f.viewer.setCaughtUp(true);
    assert.equal(f.viewer.snapshot().bufferTargetSeconds,30);
    f.buffer(29);assert.equal(f.plays(),0);
    f.buffer(30);await Promise.resolve();assert.equal(f.plays(),1);
  }finally{await f.viewer.close();}
});

const thirty={...normalized,delayLadderSeconds:[10,30,40,80,160,320]};
const smallLead=0.04,firstEdge=29.975509;
for(const device of ['phone','laptop'])test('30 second opening at the observed 40 ms media origin on '+device,async()=>{
 const f=nativeOpeningFixture(smallLead,{config:thirty,device,endAt:n=>n*2-0.024491,fromSource:false});
 try{
  f.viewer.setStreamAvailable(true);f.viewer.setCaughtUp(true);
  await f.append(0,500);
  for(let n=1;n<=14;n++){await f.append(n,1000+n*2000);await new Promise(resolve=>setImmediate(resolve));}
  assert.equal(f.plays(),0);
  assert.equal(f.element.currentTime,smallLead);
  await f.append(15,31000);
  assert.equal(f.plays(),1,'a complete opening must not wait for fragment 16');
  const s=f.viewer.snapshot();
  assert.equal(s.startupReason,'ordinary');
  assert.equal(s.bufferTargetSeconds,30);
  assert(Math.abs(s.bufferedSeconds-29.935509)<1e-6);
  assert.equal(s.startupPlayableSeconds,s.bufferedSeconds,'do not report the initial timestamp as buffered media');
  assert.equal(s.startupReserveWaitMs,null);
  await f.append(16,33000);assert.equal(f.plays(),1);
 }finally{await f.close();}
});

// Rounded arrival and continuous-end measurements from an opening over two
// shared 400 kbit/s relays. Delivery remains below programme speed.
const slowArrivals=[
 // request, receipt, append (ms), end of the first media range (s)
 [5131,6400,6404,1.995463],[5176,6566,6569,3.992379],[6812,9269,9271,5.989296],
 [9552,14121,14123,7.986212],[10841,14622,14624,9.983128],[14622,19045,19047,11.980044],
 [15512,19264,19266,13.976960],[17505,19865,19868,15.973876],[19264,21616,21619,17.994012],
 [20949,24949,24952,19.990928],[23179,26988,26990,21.987844],[24949,29085,29088,23.984760],
 [26988,31150,31152,25.981677],[31150,33431,33433,27.978593],[31660,36072,36081,29.975509],
 [34724,37696,37698,31.995645],[36072,39023,39029,33.992561],
];
for(const device of ['phone','laptop'])test('a slow '+device+' counts its native origin once at the computed reserve',async()=>{
 const f=nativeOpeningFixture(smallLead,{config:thirty,device,endAt:n=>slowArrivals[n-1][3]});
 try{
  f.viewer.setStreamAvailable(true);
  await f.append(0,500);
  let tick=1000;
  for(const [i,[beganMs,endedMs,at]] of slowArrivals.entries()){
   while(tick<at){f.tick(tick);tick+=1000;}
   await f.append(i+1,at,{beganMs,endedMs,remote:true,fromSource:i===7||i===15});
   await new Promise(resolve=>setImmediate(resolve));
   if(i<15)assert.equal(f.plays(),0,'fragment '+(i+1)+' still needs real growth');
   if(i===14)assert.equal(f.viewer.snapshot().state,'slow');
   if(i===15){
    // Worse window gained 5.990748 s. The target is 32.009252 s.
    assert.equal(f.plays(),1,'the end at 31.995645 s clears the existing 50 ms allowance');
    const s=f.viewer.snapshot();
    assert.equal(s.startupReason,'reserve');
    assert.equal(s.bufferTargetSeconds,30);
    assert(Math.abs(s.startupPlayableSeconds-31.955645)<1e-6,'report only playable time');
    assert.equal(s.startupReserveWaitMs,null);
   }
  }
  assert.equal(f.plays(),1);
 }finally{await f.close();}
});

async function slowBoundary({position=.04,start=position,sequence=1,shift=0,count=1,less=0,
 earlier=8.010884,recent=7.987665,end=29.975509,breakHistory=false}={}){
 let now=0;
 const f=fixture({config:thirty,now:()=>now});
 try{
  f.viewer.setStreamAvailable(true);
  f.element.currentTime=position;
  await f.viewer.append(refillFragment(sequence),new Uint8Array(90000));
  f.element.currentTime+=shift;
  for(let i=0;i<=16;i++){
   now=1000*i;
   if(i===12&&breakHistory){f.viewer.setNetworkPaused(true);f.viewer.setNetworkPaused(false);}
   const b=end-less-(i<8?earlier+recent:i<16?recent:0);
   f.element.buffered={length:count,start:n=>n?b+1:start,end:n=>n?b+3:b};
   f.buffer(b-f.element.currentTime);
  }
  await Promise.resolve();
  return f.viewer.snapshot();
 }finally{await f.viewer.close();}
}

test('a healthy pair of windows can clear the slow check at fragment 15',async()=>{
 const result=await slowBoundary();
 assert.equal(result.startupReason,'reserve');
 assert(Math.abs(result.startupPlayableSeconds-29.935509)<1e-6);
});

for(const [name,opts] of [
 ['insufficient actual end',{less:.014}],
 ['absent origin',{position:0,less:.04}],
 ['origin beyond one frame of tolerance',{position:.051}],
 ['later join',{sequence:5}],
 ['changed playhead',{shift:.001,start:.041}],
 ['shifted range start',{start:.039}],
 ['split media',{count:2}],
 ['a break in observation',{breakHistory:true}],
 ['one real fragment missing',{end:31.978,earlier:3.97}],
 ['too little growth in the first window',{end:34.04,earlier:3.94}],
 ['too little growth in the second window',{end:34.04,recent:3.94}],
])test('slow opening preserves the reserve for '+name,async()=>{
 const result=await slowBoundary(opts);
 assert.equal(result.startupReason,null);
});

test('30 second opening still gives a constrained source one additional reserve fragment',async()=>{
 const f=nativeOpeningFixture(smallLead,{config:thirty,endAt:n=>n*2-0.024491});
 try{
  f.viewer.setStreamAvailable(true);f.viewer.setCaughtUp(true);
  await f.append(0,500);
  for(let n=1;n<=15;n++){await f.append(n,1000+n*2000);await new Promise(resolve=>setImmediate(resolve));}
  assert.equal(f.plays(),0);
  assert.equal(f.viewer.snapshot().state,'filling');
  await f.append(16,32750);
  assert.equal(f.plays(),1,'credit the same media origin when checking the extra reserve');
  assert.equal(f.viewer.snapshot().startupReserveWaitMs,1750);
  assert(Math.abs(f.viewer.snapshot().startupPlayableSeconds-31.935509)<1e-6);
 }finally{await f.close();}
});

async function nearOpening({start=smallLead,seq=1,position=start,first=start,end=firstEdge,count=1,caughtUp=true}={}){
 const f=fixture({config:thirty});
 f.viewer.setStreamAvailable(true);f.viewer.setCaughtUp(caughtUp);
 f.element.currentTime=start;
 await f.viewer.append(refillFragment(seq),new Uint8Array(90000));
 f.element.currentTime=position;
 f.element.buffered={length:count,start:i=>i?end+1:first,end:i=>i?end+3:end};
 return {...f,fill:()=>f.buffer(end-position)};
}
for(const [label,opts] of [
 ['genuine shortfall',{end:29.949}],['no initial offset',{start:0,end:29.935509}],
 ['offset beyond the existing sample allowance',{start:0.051,end:29.98}],
 ['a missing opening fragment',{seq:2}],['a later join',{seq:17}],
 ['a split range',{count:2}],['no native range',{count:0}],
 ['a seek off the original edge',{position:0.055}],
 ['a moving range start',{first:0.045,position:0.045}],
])test('30 second opening keeps waiting for '+label,async()=>{
 const f=await nearOpening(opts);
 try{f.fill();assert.equal(f.plays(),0);assert.equal(f.viewer.snapshot().state,'filling');}
 finally{await f.viewer.close();}
});

test('30 second opening honours pause, network loss and ordinary delivery checks',async()=>{
 for(const mode of ['pause','network','speed']){
  const f=await nearOpening({caughtUp:mode!=='speed'});
  try{
   if(mode==='pause')f.viewer.pause();
   if(mode==='network')f.viewer.setNetworkPaused(true);
   f.fill();assert.equal(f.plays(),0,mode);
   if(mode==='pause')await f.viewer.play();
   if(mode==='network')f.viewer.setNetworkPaused(false);
   if(mode==='speed')f.viewer.setCaughtUp(true);
   assert.equal(f.plays(),1,mode);
  }finally{await f.viewer.close();}
 }
});

test('30 second opening offset does not lower the refill threshold after a stall',async()=>{
 const f=await nearOpening();
 try{
  f.buffer(30);await Promise.resolve();
  f.buffer(0);f.options.onState('buffering');f.element.paused=true;
  f.buffer(5.935509);
  assert.equal(f.viewer.snapshot().bufferTargetSeconds,6);
  assert.equal(f.plays(),1);
  f.buffer(5.96);assert.equal(f.plays(),2);
 }finally{await f.viewer.close();}
});

test('30 second opening does not use the offset to bypass the slow connection limit',async()=>{
 const f=await nearOpening({end:59.975509,caughtUp:false});
 try{
  f.fill();assert.equal(f.plays(),0);assert.equal(f.viewer.snapshot().state,'slow');
  f.viewer.setCaughtUp(true);assert.equal(f.plays(),1);
 }finally{await f.viewer.close();}
});

test('a post borrows sound, leaves the picture running and returns the same choice once',async()=>{
 const changes=[],guestIntent={paused:false,muted:true};
 const f=fixture({guestIntent,onSoundChange:v=>changes.push(v)});
 try{
  f.viewer.setStreamAvailable(true);f.viewer.setCaughtUp(true);f.buffer(25);await Promise.resolve();
  const button=f.nodes.get('room-live-sound');
  button.click();
  assert.equal(guestIntent.muted,false);
  f.viewer.setPostPlaying(true);f.viewer.setPostPlaying(true);
  assert.equal(f.element.muted,true);
  assert.equal(f.element.paused,false);
  assert.equal(button.disabled,true);button.click();
  assert.equal(f.element.muted,true);
  assert.deepEqual(guestIntent,{paused:false,muted:false});
  assert.deepEqual(changes,[true,false]);
  f.viewer.setPostPlaying(false);f.viewer.setPostPlaying(false);
  assert.equal(button.disabled,false);assert.equal(f.element.muted,false);
  assert.deepEqual(changes,[true,false,true]);
  assert.equal(f.plays(),1);
 }finally{await f.viewer.close()}
});

test('a post across a picture change cannot briefly turn the new sound on or lose an explicit mute',async()=>{
 const guestIntent={paused:false,muted:false};
 const before=fixture({guestIntent});
 before.viewer.setPostPlaying(true);
 await before.viewer.close();
 const after=fixture({guestIntent,postPlaying:true});
 try{
  after.viewer.setStreamAvailable(true);after.viewer.setCaughtUp(true);after.buffer(25);await Promise.resolve();
  assert.equal(after.element.muted,true);assert.equal(guestIntent.muted,false);
  after.viewer.setPostPlaying(false);assert.equal(after.element.muted,false);
  after.viewer.setPostPlaying(true);after.viewer.mute();after.viewer.setPostPlaying(false);
  assert.equal(after.element.muted,true);assert.equal(guestIntent.muted,true);
  before.viewer.setPostPlaying(false);assert.equal(before.element.muted,true);
 }finally{await after.viewer.close()}
});

test('a post never unmutes a quiet, paused or failed camera monitor',async()=>{
 for(const guestIntent of [undefined,{paused:true,muted:true}]){
  const f=fixture({guestIntent});
  try{
   f.viewer.setPostPlaying(true);f.viewer.setPostPlaying(false);
   assert.equal(f.element.muted,true);assert.equal(f.plays(),0);
   f.nodes.get('room-live-sound').click();assert.equal(f.element.muted,false);
   f.viewer.setPostPlaying(true);f.viewer.fail();f.viewer.setPostPlaying(false);
   assert.equal(f.element.muted,true);assert.equal(f.plays(),0);
  }finally{await f.viewer.close()}
 }
});
