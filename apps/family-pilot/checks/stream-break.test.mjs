import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=async entry=>import('data:text/javascript;base64,'+Buffer.from((await build({entryPoints:[entry],bundle:true,write:false,format:'esm',platform:'node',loader:{'.json':'json'}})).outputFiles[0].text).toString('base64'));
const {createStreamBreak,createChoiceMemory}=await bundle('src/stream-break.ts');
const {createStreamViewer}=await bundle('src/stream-viewer.ts');
const raw=(await import('../streaming-config.json',{with:{type:'json'}})).default;
// These boundary fixtures deliberately exercise the legacy 20 s rung. Q30 is tested separately.
const config={...raw,delayLadderSeconds:[10,20,40,80,160,320],devices:Object.fromEntries(Object.entries(raw.devices).map(([k,v])=>[k,{...v,cacheBytes:v.cacheMiB*1024*1024}]))};

const playing=(bufferedSeconds=20)=>({playing:true,stalled:false,bufferedSeconds,waitSeconds:0,ready:true,hidden:false});
const stalled=(waitSeconds,bufferedSeconds=0)=>({playing:false,stalled:true,bufferedSeconds,waitSeconds,ready:false,hidden:false});
function rules(extra={}){let time=0;const b=createStreamBreak({config,now:()=>time,...extra});return {b,at:seconds=>{time=seconds*1000},step:(seconds,input)=>{time=seconds*1000;return b.update(input)}};}

test('the settings are the ones the owner chose: no answer means sound',()=>{
 assert.equal(config.break.chooseSeconds,5);assert.equal(config.break.hiddenAfterSeconds,10);
});

test('a picture running down is announced before it stops, and only while it is running down',()=>{
 const r=rules();r.step(0,playing(20));r.step(1,playing(19));r.step(2,playing(18));
 assert.equal(r.b.view().warning,undefined,'plenty left');
 r.step(3,playing(7));r.step(4,playing(6));
 assert.match(r.b.view().warning,/About 6 seconds left\. Sound and posts carry on\./);
 r.step(5,playing(7));r.step(6,playing(7.5));
 assert.equal(r.b.view().warning,undefined,'filling again');
});

test('a short wait is not worth a question',()=>{
 const r=rules();r.step(0,playing());r.step(1,stalled(6));
 assert.equal(r.b.view().mode,'picture');assert.equal(r.b.view().card,undefined);assert.equal(r.b.view().holdPicture,false);
});

test('a long wait offers the choice with an honest time, and no answer means sound',()=>{
 const r=rules();r.step(0,playing());r.step(1,stalled(25));
 const view=r.b.view();
 assert.equal(view.mode,'choosing');assert.equal(view.card.title,'The picture needs about 25 seconds');
 assert.equal(view.card.detail,'Sound carries on in 5 seconds unless you choose.');assert.equal(view.holdPicture,false);
 r.step(4,stalled(22));assert.equal(r.b.view().card.detail,'Sound carries on in 2 seconds unless you choose.');
 r.step(6,stalled(20));
 assert.equal(r.b.view().mode,'sound');assert.equal(r.b.view().holdPicture,true);assert.match(r.b.view().line,/^Listening\. Picture will return automatically when ready\.$/);
});

test('default sound restores ready picture and explicitly chosen sound does not',()=>{
 const ready={...stalled(0,20),ready:true};
 for(const select of [false,true]){
  const r=rules();r.step(0,playing());r.step(1,stalled(25));
  if(select)r.b.choose('sound');else r.step(6,stalled(20));
  assert.equal(r.b.view().mode,'sound');
  assert.equal(r.step(20,ready),select?undefined:'returned');
  assert.equal(r.b.view().mode,select?'sound':'picture');
  assert.equal(r.b.view().offerReturn,select);
 }
});

test('a wait that looked short and was not becomes a question',()=>{
 const r=rules();r.step(0,playing());r.step(1,stalled(4));r.step(5,stalled(4));
 assert.equal(r.b.view().mode,'picture','still inside a short wait');
 r.step(10,stalled(4));
 assert.equal(r.b.view().mode,'choosing');assert.equal(r.b.view().card.title,'The picture is taking longer than expected');
 r.b.choose('wait');r.step(30,stalled(4));assert.equal(r.b.view().mode,'waiting','asked once for this stop, not again');
});

test('a picture that returns while the question is open closes the question',()=>{
 const r=rules();r.step(0,playing());r.step(1,stalled(25));r.step(3,playing(6));
 assert.equal(r.b.view().mode,'picture');assert.equal(r.b.view().card,undefined);
});

test('a picture that keeps stopping is worth a question even when each wait is short',()=>{
 const r=rules();r.step(0,playing());r.step(1,stalled(4));r.step(5,playing(6));r.step(30,stalled(4));
 assert.equal(r.b.view().mode,'choosing');assert.equal(r.b.view().card.title,'The picture keeps stopping');
 const far=rules();far.step(0,playing());far.step(1,stalled(4));far.step(5,playing(6));far.step(200,stalled(4));
 assert.equal(far.b.view().mode,'picture','two short stops minutes apart are not a pattern');
});

test('on sound or words the picture waits to be asked back, and can be told not yet',()=>{
 const r=rules();r.step(0,playing());r.step(1,stalled(25));r.b.choose('words');
 assert.equal(r.b.view().mode,'words');assert.equal(r.b.view().offerReturn,false);
 r.step(20,{...stalled(0,20),stalled:false,ready:true});
 assert.equal(r.b.view().holdPicture,true,'ready is not a reason to pull them back');
 assert.equal(r.b.view().offerReturn,true);assert.equal(r.b.view().line,'Picture ready.');
 r.b.stay();assert.equal(r.b.view().offerReturn,false);
 r.at(20+config.break.offerAgainSeconds+1);assert.equal(r.b.view().offerReturn,true);
 r.b.back();assert.equal(r.b.view().mode,'picture');assert.equal(r.b.view().holdPicture,false);
});

test('choosing to wait keeps the picture in charge',()=>{
 const r=rules();r.step(0,playing());r.step(1,stalled(25));r.b.choose('wait');
 assert.equal(r.b.view().mode,'waiting');assert.equal(r.b.view().holdPicture,false);
 r.step(20,playing(6));assert.equal(r.b.view().mode,'picture');
});

test('someone who has chosen the same way twice is not asked a third time',()=>{
 let stored=null;const memory=createChoiceMemory({read:()=>stored,write:v=>{stored=v},after:2});
 assert.equal(memory.remembered(),undefined);memory.remember('sound');assert.equal(memory.remembered(),undefined);
 memory.remember('sound');assert.equal(memory.remembered(),'sound');
 const r=rules({remembered:memory.remembered,remember:memory.remember});r.step(0,playing());r.step(1,stalled(25));
 assert.equal(r.b.view().mode,'sound');assert.equal(r.b.view().soundChosen,true);assert.match(r.b.view().line,/^Switched to sound, as you chose before\. Listening\./);
 assert.equal(r.step(20,{...stalled(0,20),ready:true}),undefined);assert.equal(r.b.view().offerReturn,true);
 memory.remember('words');assert.equal(memory.remembered(),undefined,'a different choice means ask again');
 stored='not json';assert.equal(memory.remembered(),undefined);
});

test('a page out of sight stops the picture and brings it back by itself',()=>{
 const r=rules();r.step(0,playing());r.step(1,{...playing(),hidden:true});
 assert.equal(r.b.view().away,false,'a glance elsewhere changes nothing');
 r.step(12,{...playing(),hidden:true});
 assert.equal(r.b.view().away,true);assert.equal(r.b.view().holdPicture,true);assert.equal(r.b.view().offerReturn,false);
 assert.equal(r.b.view().line,'Picture paused while this page is out of sight.');
 assert.equal(r.step(40,playing()),'returned');
 assert.equal(r.b.view().mode,'picture');assert.equal(r.b.view().away,false);
});

test('someone who chose words is not moved by the page going out of sight and back',()=>{
 const r=rules();r.step(0,playing());r.step(1,stalled(25));r.b.choose('words');
 r.step(10,{...stalled(20),hidden:true});
 r.step(30,{...stalled(20),hidden:true});assert.equal(r.b.view().mode,'words');assert.equal(r.b.view().away,true);
 assert.equal(r.step(60,stalled(20)),'returned');assert.equal(r.b.view().mode,'words');
});

test('a stop that was announced is not counted as a surprise',()=>{
 const warned=rules();warned.step(0,playing(9));warned.step(1,playing(6));warned.step(2,playing(4));warned.step(3,playing(2));warned.step(4,stalled(4));
 assert.deepEqual(warned.b.counts(),{stalls:1,surprises:0});
 const sudden=rules();sudden.step(0,playing(20));sudden.step(1,stalled(4));
 assert.deepEqual(sudden.b.counts(),{stalls:1,surprises:1});
});

test('a page with nowhere to show the choice never takes the picture away for a stall',()=>{
 const r=rules({offers:false});r.step(0,playing());r.step(1,stalled(60));r.step(30,stalled(60));
 assert.equal(r.b.view().mode,'picture');assert.equal(r.b.view().holdPicture,false);
});

// ---- the player ----
const IDS=['room-live-player','room-live-play','room-live-pause','room-live-sound','room-live-go-live','room-live-overlay','room-live-status','room-live-warning','room-live-break','room-live-break-title','room-live-break-detail','room-live-break-sound','room-live-break-words','room-live-break-wait','room-live-return','room-live-back','room-live-stay'];
function player(extra={}){
 const nodes=new Map();for(const id of IDS)nodes.set(id,{hidden:false,dataset:{},style:{setProperty(){}},setAttribute(){},click(){this.onclick?.()},textContent:''});
 const state={time:0,hidden:false,seconds:0,plays:0,pauses:0,breaks:[],posts:0,stored:null};
 globalThis.document={getElementById:id=>nodes.get(id)??null,addEventListener(){},removeEventListener(){}};
 let options;const element={muted:false,paused:true,currentTime:0,buffered:{length:0}};
 const stats=()=>({bufferedSeconds:state.seconds,presentedFrames:0});
 const factory=o=>{options=o;return {stats,append:async()=>{},play:async()=>{state.plays++;element.paused=false;o.onState('playing')},pause:()=>{state.pauses++;element.paused=true;o.onState('paused')},close:async()=>{},end(){}}};
 const viewer=createStreamViewer({element,config,device:'laptop',bitsPerSecond:496000,playoutFactory:factory,now:()=>state.time,hidden:()=>state.hidden,
  storage:{read:()=>state.stored,write:v=>{state.stored=v}},onBreakChange:(mode,chosen)=>state.breaks.push([mode,chosen]),postCount:()=>state.posts,...extra});
 const settle=()=>new Promise(r=>setImmediate(r));
 return {viewer,nodes,element,state,options:()=>options,settle,
  buffer:async n=>{state.seconds=n;options.onStats(stats());await settle()},
  async start(){viewer.setStreamAvailable(true);viewer.setCaughtUp(true);state.seconds=20;options.onStats(stats());await settle();},
  stall(){state.seconds=0;options.onStats(stats());options.onState('buffering');},
  later(seconds){state.time+=seconds*1000;viewer.tick();}};
}
// A slow room: the picture arrives at a fifth of its cost, so six seconds of it take thirty to arrive.
async function slow(p){
 for(let i=0;i<4;i++){const began=p.state.time;p.state.time+=10_000;await p.viewer.append({kind:'media'},new Uint8Array(90_000),{beganMs:began,endedMs:p.state.time});}
 p.viewer.setCaughtUp(false);
}

test('the player fills a long interruption with sound and restarts picture without a click',async()=>{
 const p=player();await p.start();await slow(p);assert.equal(p.state.plays,1);
 p.stall();
 assert.equal(p.nodes.get('room-live-break').hidden,false);
 assert.match(p.nodes.get('room-live-break-title').textContent,/^The picture needs about \d+ seconds$/);
 assert.equal(p.nodes.get('room-live-overlay').hidden,true,'the card stands in for the buffering line');
 p.later(6);
 assert.equal(p.viewer.snapshot().breakMode,'sound');assert.equal(p.nodes.get('room-live-break').hidden,true);
 assert.deepEqual(p.state.breaks.at(-1),['sound',false]);
 assert.match(p.nodes.get('room-live-status').textContent,/^Listening\. Picture will return automatically when ready\.$/);
 await p.buffer(5);
 assert.equal(p.state.plays,1,'the restart still requires sufficient picture');
 p.state.posts=3;await p.buffer(20);
 assert.equal(p.state.plays,2);assert.equal(p.viewer.snapshot().breakMode,'picture');assert.deepEqual(p.state.breaks.at(-1),['picture',false]);
 assert.equal(p.nodes.get('room-live-return').hidden,true);
 await p.viewer.close();
});

test('pressing a choice acts at once, is remembered, and Stay keeps the picture away',async()=>{
 const p=player();await p.start();await slow(p);p.stall();
 p.nodes.get('room-live-break-words').click();
 assert.equal(p.viewer.snapshot().breakMode,'words');assert.deepEqual(p.state.breaks.at(-1),['words',true]);assert.equal(JSON.parse(p.state.stored).at(-1),'words');
 await p.buffer(20);assert.equal(p.nodes.get('room-live-stay').textContent,'Stay on words');
 p.nodes.get('room-live-stay').click();assert.equal(p.nodes.get('room-live-return').hidden,true);assert.equal(p.state.plays,1);
 await p.viewer.close();
});

test('new posts during a break are counted on the way back',async()=>{
 const p=player();await p.start();await slow(p);p.state.posts=4;p.stall();p.nodes.get('room-live-break-sound').click();
 await p.buffer(20);p.state.posts=6;p.nodes.get('room-live-back').click();await p.settle();
 assert.equal(p.nodes.get('room-live-status').textContent,'2 new posts while you were away from the picture.');
 await p.viewer.close();
});

test('waiting for the picture restarts it as before',async()=>{
 const p=player();await p.start();await slow(p);p.stall();p.nodes.get('room-live-break-wait').click();
 assert.equal(p.viewer.snapshot().breakMode,'waiting');
 await p.buffer(6);assert.equal(p.state.plays,2);assert.equal(p.viewer.snapshot().breakMode,'picture');
 await p.viewer.close();
});

test('a hidden page pauses the picture and says it is away; coming back plays it without being asked',async()=>{
 const p=player();await p.start();assert.equal(p.state.plays,1);
 p.state.hidden=true;p.later(1);p.later(5);assert.equal(p.viewer.snapshot().away,false);
 p.later(6);
 assert.equal(p.viewer.snapshot().away,true);assert.equal(p.element.paused,true);assert.equal(p.viewer.snapshot().breakMode,'picture');
 assert.equal(p.nodes.get('room-live-return').hidden,true,'nobody is there to press it');
 p.state.hidden=false;p.later(1);await p.settle();
 assert.equal(p.viewer.snapshot().away,false);assert.equal(p.state.plays,2);assert.deepEqual(p.state.breaks.at(-1),['picture',false]);
 await p.viewer.close();
});

test('the viewer\'s own pause is not a break, and ends one',async()=>{
 const p=player();await p.start();await slow(p);p.stall();p.nodes.get('room-live-break-sound').click();
 p.viewer.pause();p.later(1);
 assert.equal(p.viewer.snapshot().breakMode,'picture');assert.equal(p.nodes.get('room-live-return').hidden,true);assert.deepEqual(p.state.breaks.at(-1),['picture',false]);
 await p.viewer.close();
});

test('closing a viewer on words releases its temporary sound override',async()=>{
 const p=player();await p.start();await slow(p);p.stall();p.nodes.get('room-live-break-words').click();
 assert.equal(p.viewer.snapshot().breakMode,'words');
 await p.viewer.close();
 assert.deepEqual(p.state.breaks.at(-1),['picture',false]);
});

test('a reopened player restores an explicit break without remembering it again',async()=>{
 const p=player();
 p.viewer.restoreBreak('sound',true);
 p.viewer.setWaitingForPicture('refilling');await p.start();
 assert.equal(p.state.plays,0);assert.equal(p.viewer.snapshot().breakMode,'sound');
 assert.deepEqual(p.state.breaks.at(-1),['sound',true]);assert.equal(p.state.stored,null);
 p.nodes.get('room-live-back').click();await p.settle();
 assert.equal(p.state.plays,1);assert.equal(p.viewer.snapshot().breakMode,'picture');
 await p.viewer.close();
});

test('a reopened player on temporary sound resumes as soon as the replacement buffer is ready',async()=>{
 const p=player();
 try{
  p.viewer.restoreBreak('sound',false);
  p.viewer.setWaitingForPicture('refilling');
  p.viewer.setStreamAvailable(true);p.viewer.setCaughtUp(true);
  await p.buffer(5);
  assert.equal(p.state.plays,0);
  assert.equal(p.viewer.snapshot().breakMode,'sound');
  await p.buffer(6);
  assert.equal(p.state.plays,1);
  assert.equal(p.viewer.snapshot().breakMode,'picture');
  assert.deepEqual(p.state.breaks,[['sound',false],['picture',false]]);
  assert.equal(p.state.stored,null);
 }finally{await p.viewer.close()}
});
