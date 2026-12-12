import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/stream-viewer.ts'],bundle:true,write:false,format:'esm',platform:'node',loader:{'.json':'json'}});
const {createStreamViewer}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const config=(await import('../streaming-config.json',{with:{type:'json'}})).default;
const normalized={...config,devices:Object.fromEntries(Object.entries(config.devices).map(([k,v])=>[k,{...v,cacheBytes:v.cacheMiB*1024*1024}]))};
function fixture(extra={}){
 const nodes=new Map();for(const id of ['room-live-player','room-live-play','room-live-pause','room-live-sound','room-live-go-live','room-live-overlay','room-live-status'])nodes.set(id,{hidden:false,dataset:{},style:{setProperty(){}},setAttribute(){},click(){this.onclick?.()}});
 globalThis.document={getElementById:id=>nodes.get(id)};
 let options,seconds=0,plays=0;const element={muted:false,paused:true,currentTime:0,buffered:{length:0}};
 const factory=o=>{options=o;return {stats:()=>({bufferedSeconds:seconds}),append:async()=>{},play:async()=>{plays++;element.paused=false;o.onState('playing')},pause:()=>{element.paused=true;o.onState('paused')},close:async()=>{},end(){}}};
 const viewer=createStreamViewer({element,config:normalized,device:'laptop',bitsPerSecond:496000,playoutFactory:factory,...extra});
 return {viewer,nodes,element,options,buffer:n=>{seconds=n;options.onStats({presentedFrames:0})},plays:()=>plays};
}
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

function nativeOpeningFixture(start,rangesFor=sequence=>[[start,start+sequence*2]],webSourceConfigured=false){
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
      if(bytes[0]){
       const ranges=rangesFor(bytes[0]);
       element.buffered=this.buffered={length:ranges.length,start:i=>ranges[i][0],end:i=>ranges[i][1]};
      }
      this.updating=false;this.dispatchEvent(new Event('updateend'));
     });
    },
   });
   return buffer;
  }
 }
 const original={window:globalThis.window,create:URL.createObjectURL,revoke:URL.revokeObjectURL};
 globalThis.window={MediaSource:Source};URL.createObjectURL=()=> 'blob:opening';URL.revokeObjectURL=()=>{};
 const f=fixture({element,playoutFactory:undefined,now:()=>clock});
 if(webSourceConfigured)f.viewer.setWebSourceConfigured(true,true);
 const descriptor={kind:'init',sequence:0,mediaStartMs:0,durationMs:0,track:'muxed',mime:'video/mp4; codecs="avc1.42E01E"',codecConfigId:'opening',lengthBytes:87500};
 async function append(sequence,at,timing){
  clock=at;const data=new Uint8Array(descriptor.lengthBytes);data[0]=sequence;
  await f.viewer.append(sequence?{...descriptor,...refillFragment(sequence),...timing}:descriptor,data,
   {beganMs:at-1600,endedMs:at,remote:true,fromSource:true});
 }
 return {element,viewer:f.viewer,append,plays:()=>plays,close:async()=>{
  try{await f.viewer.close();}finally{globalThis.window=original.window;URL.createObjectURL=original.create;URL.revokeObjectURL=original.revoke;}
 }};
}

// Playable seconds with the Mac capture held at its first video timestamp (0.04 s).
// Chromium reported these seconds ahead of the paused playhead in the third matched refusal run.
// The receipt records a 40 ms playhead, but not the native range start or signed timestamps.
// Replay a range starting at that playhead and a signed programme starting at zero.
const refusedOpening=[1.932243,3.929160,5.926076,7.946212,9.943128,11.940044,13.936960,15.933876,17.930792,19.927708];
const controlOpening=[1.955463,3.952379,5.949296,7.946212,9.966348,11.963264,13.960180,15.957096,17.954012,19.950928];

async function replayNativeOpening(f,{through=10,timing,before}={}){
 f.viewer.setStreamAvailable(true);f.viewer.setCaughtUp(true);
 await f.append(0,500);
 for(let seq=1;seq<=through;seq++){
  before?.(seq);
  await f.append(seq,4000+(seq-1)*2500,timing?.(seq));
  // The native first append positions the video at the beginning of its MSE range.
  await new Promise(resolve=>setImmediate(resolve));
  if(seq<10)assert.equal(f.plays(),0,'partial openings cannot use the full signed programme duration');
 }
}

for(const [name,samples,webSourceConfigured,firstPlayable] of [
 ['verified helper',refusedOpening,true,10],
 ['same capture without a helper',refusedOpening,false,11],
 ['ordinary peer control without a helper',controlOpening,false,10],
]){
 test(`Mac opening (${name}) starts at fragment ${firstPlayable}`,async()=>{
  const lead=[...samples,21.924624];
  const f=nativeOpeningFixture(0.04,seq=>[[0.04,0.04+lead[seq-1]]],webSourceConfigured);
  try{
   await replayNativeOpening(f);
   assert.equal(f.element.currentTime,0.04);
   assert.equal(f.plays(),firstPlayable===10?1:0);
   if(webSourceConfigured){
    assert.deepEqual(f.viewer.snapshot().openingSignedSpan,{startMs:0,endMs:20000,sequence:10});
   }else{
    assert.equal(f.viewer.snapshot().openingSignedSpan,undefined);
   }
   if(firstPlayable===11)await f.append(11,29000);
   const player=f.viewer.snapshot();
   assert.equal(f.plays(),1);
   assert.equal(player.startupReason,'ordinary');
   assert.ok(Math.abs(player.startupPlayableSeconds-lead[firstPlayable-1])<1e-6,'reported playable seconds reflect the browser range');
  }finally{await f.close();}
 });
}

for(const recovered of [false,true]){
 test('a configured but unavailable helper uses peer reserve until a verified read, recovered='+recovered,async()=>{
  const lead=[...refusedOpening,21.924624];
  const f=nativeOpeningFixture(0.04,seq=>[[0.04,0.04+lead[seq-1]]],true);
  try{
   f.viewer.setWebSourceConfigured(true,false);
   await replayNativeOpening(f,{before:seq=>{if(recovered&&seq===10)f.viewer.setWebSourceConfigured(true,true);}});
   assert.equal(f.plays(),recovered?1:0,'a failed helper cannot use the signed span to start early');
   assert.equal(f.viewer.snapshot().openingSignedSpan.sequence,10,'track the signed prefix for possible recovery');
   if(!recovered)await f.append(11,29000);
   assert.equal(f.plays(),1);
  }finally{await f.close();}
 });
}

test('a verified helper returning after the last opening append rechecks the existing reserve',async()=>{
 const f=nativeOpeningFixture(0.04,seq=>[[0.04,0.04+refusedOpening[seq-1]]],true);
 try{
  f.viewer.setWebSourceConfigured(true,false);
  await replayNativeOpening(f);
  assert.equal(f.plays(),0);
  f.viewer.setWebSourceConfigured(true,true);
  assert.equal(f.plays(),1,'no additional fragment or timer tick is needed after recovery');
  assert.ok(Math.abs(f.viewer.snapshot().startupPlayableSeconds-refusedOpening[9])<1e-6);
 }finally{await f.close();}
});

// Fragment boundaries from two H.264/44.1 kHz AAC fixtures emitted by Mediabunny 1.65.
// The muxer's earliest timestamp starts at zero; the overlap of both tracks starts at the later sample.
for(const {trackStart,edges,starts} of [
 {trackStart:0.04,edges:[0,1.973696,3.970612,5.967528,7.964444,9.961361,11.981497,13.978413,15.975329,17.972245,19.969161],starts:true},
 {trackStart:0,edges:[0,1.927256,3.924172,5.921088,7.941224,9.938141,11.935057,13.931973,15.928889,17.925805,19.922721],starts:false},
]){
 test(`Muxed opening uses the signed timestamps with a ${trackStart*1000} ms track offset`,async()=>{
  const f=nativeOpeningFixture(trackStart,seq=>[[trackStart,edges[seq]]],true);
  try{
   await replayNativeOpening(f,{timing:seq=>({
    mediaStartMs:Math.round(edges[seq-1]*1000),durationMs:Math.round((edges[seq]-edges[seq-1])*1000)
   })});
   const snapshot=f.viewer.snapshot();
   assert.equal(snapshot.openingSignedSpan.endMs,Math.round(edges[10]*1000));
   assert.equal(f.plays(),starts?1:0);
   if(starts)assert.ok(Math.abs(snapshot.startupPlayableSeconds-(edges[10]-trackStart))<1e-6);
  }finally{await f.close();}
 });
}

test('signed opening diagnostics are detached and a gap invalidates the recorded span',async()=>{
 const f=nativeOpeningFixture(0.04,undefined,true);
 try{
  f.viewer.setStreamAvailable(true);await f.append(0,500);
  assert.equal(f.viewer.snapshot().openingSignedSpan,undefined);
  await f.append(1,4000);await new Promise(resolve=>setImmediate(resolve));
  const span=f.viewer.snapshot().openingSignedSpan;
  assert.deepEqual(span,{startMs:0,endMs:2000,sequence:1});
  span.endMs=70000;
  assert.equal(f.viewer.snapshot().openingSignedSpan.endMs,2000);
  await f.append(2,6500,{mediaStartMs:2400});
  assert.equal(f.viewer.snapshot().openingSignedSpan,undefined);
 }finally{await f.close();}
});

const incompleteOpenings=[
 {name:'unshifted range below the existing allowance',start:0},
 {name:'signed timeline shorter than the opening target',timing:seq=>seq===10?{durationMs:1700}:undefined},
 {name:'timestamp gap between signed fragments',timing:seq=>seq>=6?{mediaStartMs:(seq-1)*2000+300}:undefined},
 {name:'first nine descriptors even if the browser range looks longer',through:9,range:seq=>[[0.04,0.04+refusedOpening[seq===9?9:seq-1]]]},
 {name:'separate browser ranges around a real hole',range:seq=>seq===10?[[0.04,18],[18.8,19.967708]]:[[0.04,0.04+refusedOpening[seq-1]]]},
 {name:'native range still a quarter second short',range:seq=>[[0.04,0.04+(seq===10?19.75:refusedOpening[seq-1])]]},
 {name:'deliberate pause before the final append',pause:true},
];
for(const scenario of incompleteOpenings){
 test(`A/V opening alignment keeps the player waiting for ${scenario.name}`,async()=>{
  const start=scenario.start??0.04;
  const f=nativeOpeningFixture(start,scenario.range??(seq=>[[start,start+refusedOpening[seq-1]]]),true);
  try{
   await replayNativeOpening(f,{through:scenario.through,timing:scenario.timing,before:seq=>{if(scenario.pause&&seq===10)f.viewer.pause();}});
   assert.equal(f.plays(),0);
   assert.equal(f.viewer.snapshot().startupReason,null);
  }finally{await f.close();}
 });
}

test('the first timestamp offset does not lower a later refill target',async()=>{
 const f=nativeOpeningFixture(0.04,seq=>[[0.04,0.04+controlOpening[seq-1]]],true);
 try{
  await replayNativeOpening(f);assert.equal(f.plays(),1);
  f.element.currentTime=f.element.buffered.end(0)-5.927708;
  await new Promise(resolve=>setImmediate(resolve));
  f.element.dispatchEvent(new Event('waiting'));f.viewer.tick();
  assert.equal(f.viewer.snapshot().bufferTargetSeconds,6);
  assert.equal(f.plays(),1,'a later stall still needs the ordinary refill reserve');
 }finally{await f.close();}
});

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


test('clip focus silences picture sound across a same-room sink replacement',async()=>{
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
