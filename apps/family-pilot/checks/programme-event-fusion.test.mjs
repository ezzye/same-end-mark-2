import {build} from 'esbuild';
import assert from 'node:assert/strict';
import test from 'node:test';

const {outputFiles} = await build({
  stdin:{contents:`
    export * from './src/programme-event-fusion';
    export * from './src/screen-reading';
    export * from './src/match-contract';
    export * from './src/match-room';
    export * from './src/authority';
  `,resolveDir:process.cwd()},bundle:true,format:'esm',platform:'node',write:false,
});
const {
  createProgrammeEventFusion, readScreenReadingFrame,
  createMatchRoom, validateMatchUpdate, randomKey, b64,
}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));

const score = (homeGoals,awayGoals=0)=>({home:'HAL',away:'MAR',homeGoals,awayGoals});
const reading=(at,home=0,options={})=>{
  const seconds=40+at;
  return {kind:'scoreboard',atMs:at*1_000,clock:`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`,score:score(home),layout:'top/line',...options};
};
const words=(kind,start,text,end=start+1)=>({kind,startMs:start*1_000,endMs:end*1_000,text});
const crowd=(start,end)=>({kind:'crowd',startMs:start*1_000,endMs:end*1_000});
function detector(football=true){
  const events=[], frames=[];
  const fusion=createProgrammeEventFusion({football,onEvent(value,frame){events.push(value);frames.push(frame)}});
  const tick=at=>fusion.advance(at*1_000);
  const feed=(...observations)=>{for(const value of observations){fusion.observe(value);tick((value.endMs??value.atMs)/1000)}};
  const goals=()=>events.filter(event=>event.kind==='goal');
  return {fusion,events,frames,feed,tick,goals};
}
test('a confirmed local scoreboard can label a late audio event without changing its boundaries',()=>{
  const clean=detector(), overlay=detector();
  overlay.feed(reading(3),reading(7),reading(14,1),reading(18,1));
  overlay.feed(words('subtitle',12,'No goal, it has been disallowed!'),words('graphic',13,'INSTANT REPLAY'));
  for(const d of [clean,overlay]){
    d.feed(crowd(11,19));
    assert.equal(d.goals().length,0);
    d.fusion.observe(words('asr',12,'The hosts strike first!',13));d.tick(37);
  }
  assert.deepEqual(clean.goals(),[{kind:'goal',atMs:12_000,detectedAtMs:37_000,startMs:11_000,endMs:19_000,signals:['asr','crowd']}]);
  assert.deepEqual(overlay.goals(),[{
    ...clean.goals()[0],signals:['scoreboard','asr','crowd'],
    score:{home:'HAL',away:'MAR',fromHome:0,fromAway:0,toHome:1,toAway:0},
  }]);
  assert.deepEqual(overlay.frames[0],{lastOldMs:7_000,firstChangedMs:14_000,confirmedMs:18_000});
});
test('hosted commentary can describe a departing scorer and a new goal in the same window',()=>{
  for(const [text,expected] of [
    ['Their striker, who has scored their only goal, is coming off.',0],
    ['She has scored tonight and now goes off to applause.',0],
    ['The substitute has just scored!',1],
    ['Lee, who scored the opener, goes off. Her replacement scores for Town!',1],
  ]){
    const clips=[];
    const f=createProgrammeEventFusion({spokenLeadHighlights:()=>true,onEvent:()=>{},onScoringHighlight:at=>clips.push(at)});
    f.observe({...words('asr',11,text,15),coarse:true});f.advance(15000);
    assert.equal(clips.length,expected,text);
  }
});

test('coarse hosted speech requests goal footage but cannot verify a score',()=>{
  const clips=[], events=[];
  const fusion=createProgrammeEventFusion({spokenLeadHighlights:()=>true,onEvent:event=>events.push(event),
    onScoringHighlight:(at,span,coarse)=>clips.push({at,span,coarse})});
  fusion.observe(reading(3));fusion.observe(reading(7));
  fusion.observe({...words('asr',11,"What a goal! It's one nil!",15),coarse:true});
  fusion.observe(crowd(11,17));
  fusion.observe(reading(15,1));fusion.observe(reading(20,1));fusion.advance(23_000);fusion.advance(42_000);
  assert.deepEqual(clips,[{at:13000,span:{startMs:11000,endMs:15000},coarse:true}]);
  assert.deepEqual(events,[]);
});
test('an immediate goal call followed by a spoken scoreline needs independent support',()=>{
  for(const [line,surge,expected] of [
    ["It's in and it's two one!",true,1],["It's in and it's two one!",false,0],
    ["It's two one.",true,0],["If it's in and it's two one they could win.",true,0],
  ]){
    const {feed,tick,goals}=detector();
    if(surge)feed(crowd(10,12));
    feed(words('asr',13,line));tick(39);
    assert.equal(goals().length,expected,line);
  }
});
test('scoreboard changes alone do not create goals, even when confirmed',()=>{
  const {feed,tick,goals}=detector();
  feed(reading(3),reading(7),reading(11,1),reading(15,1));
  tick(33);
  assert.deepEqual(goals(),[]);
  feed(reading(34,0,{clock:'0:50'}),reading(38,0,{clock:'0:54'}),reading(42,1,{clock:'0:58'}),reading(46,1,{clock:'1:02'}));
  tick(70);
  assert.deepEqual(goals(),[]);
  feed(reading(71,1),reading(75,1),reading(79,2),reading(83,2));tick(105);
  assert.deepEqual(goals(),[]);
});
test('a subtitle or graphic cannot create or corroborate a goal',()=>{
  const {feed,tick,goals}=detector();
  feed(reading(1),reading(5),words('asr',9,'Goal for the home side!'),words('subtitle',10,'Goal for the home side!'),reading(16,1),reading(20,0));
  tick(35);
  feed(words('asr',41,'Goal for the home side!'),words('graphic',42,'GOAL'),words('subtitle',43,'They strike first!'),crowd(40,46));
  tick(68);
  feed(words('subtitle',70,'They have scored! They strike first!'),crowd(69,77));
  tick(102);
  assert.deepEqual(goals(),[]);
});
test('spoken replay and adjudication prevent new goals even during scoreboard changes',()=>{
  for(const veto of ['Here comes a replay.','The goal has been ruled out.']){
    const {feed,tick,goals}=detector();
    feed(reading(2),reading(6),words('asr',8,veto),words('asr',9,'The visitors strike first!'),
      words('graphic',10,'LIVE'),crowd(9,13),reading(15,1),reading(19,1));
    tick(45);
    assert.deepEqual(goals(),[]);
  }
});
test('separate current audio statements and crowd corroborate a goal while captions cover the score',()=>{
  const {feed,tick,goals}=detector();
  feed({kind:'scoreboard',atMs:1_000},words('asr',6,'What a goal!'),words('subtitle',7,'What a goal!'));
  feed(words('asr',9,'They take the lead.'),words('subtitle',12,'They take the lead.'),crowd(8,13));
  tick(34);
  assert.equal(goals().length,1);
  assert.deepEqual(goals()[0].signals,['asr','crowd']);
  assert.equal(goals()[0].score,undefined);
  feed(words('asr',39,'Nearly scored then.'),words('subtitle',43,'If they strike first they can win.'),crowd(38,46));
  tick(72);
  assert.equal(goals().length,1);
});
test('specific current outcome and crowd rise work without a prior board or mirrored caption',()=>{
  const {feed,tick,goals}=detector();
  feed(words('asr',13,'They pull one back!'),crowd(11,16));
  tick(40);
  assert.equal(goals().length,1);
  assert.deepEqual(goals()[0].signals,['asr','crowd']);
});
test('overlaid sales and ad-break announcements stay in programme',()=>{
  const {feed,events}=detector();
  feed(reading(1),reading(6),words('asr',7,'Free delivery available online.'),reading(9),
    words('graphic',10,'Terms and conditions apply.'),words('subtitle',12,"We'll be right back after the adverts."),
    words('graphic',13,'ADVERTISEMENT'),reading(14),reading(20));
  assert.deepEqual(events,[]);
});
test('advert transitions retain source times and overlap suppression ends on explicit return',()=>{
  const {fusion,feed,tick,events,goals}=detector();
  feed(reading(1),reading(5),words('asr',7,"We'll be right back after these adverts."));
  assert.equal(fusion.active(),true);
  assert.equal(fusion.overlaps(5_000,9_000),true);
  feed(words('asr',12,'Try it today, half price and free delivery.'),words('subtitle',13,'Half price and free delivery.'));
  feed(words('asr',16,'Goal for the home side!'),words('graphic',17,'GOAL'));
  feed(words('asr',27,'Welcome back to the stadium.'));
  assert.equal(fusion.active(),false);
  assert.equal(fusion.overlaps(10_000,11_000),true);
  assert.equal(fusion.overlaps(27_000,29_000),false);
  tick(100);
  assert.deepEqual(events.map(({kind,atMs})=>[kind,atMs]),[['ad-start',7_000],['ad-end',27_000]]);
  assert.deepEqual(goals(),[]);
});
test('continuous same-score coverage does not override crowd-backed spoken outcomes',()=>{
  const {fusion,feed,tick,events}=detector();
  feed(reading(1),reading(5),words('asr',8,'Coverage is brought to you by our partners.'),reading(10));
  feed(words('asr',12,'The home side have struck first!'),crowd(10,17),reading(15),reading(20),reading(25),reading(30),reading(35));
  tick(37);
  assert.equal(fusion.active(),false);
  assert.deepEqual(events.map(e=>[e.kind,e.atMs,e.signals]),[['goal',12_000,['asr','crowd']]]);
});
test('a new stable board and visible welcome back do not end a spoken advertising break',()=>{
  const {fusion,feed,tick,events}=detector();
  feed(reading(1),reading(5),words('asr',10,"We'll be right back after these adverts."));
  feed(words('graphic',18,'Terms and conditions apply.'),reading(42),reading(47),words('subtitle',48,'Welcome back to the stadium.'));
  tick(49);
  assert.equal(fusion.active(),true);
  tick(56);
  assert.equal(fusion.active(),false);
  assert.deepEqual(events.map(({kind,atMs,signals})=>[kind,atMs,signals]),[['ad-start',10_000,['asr']],['ad-end',56_000,['asr']]]);
});
test('non-football programmes still recognise adverts without announcing goals',()=>{
  const {feed,tick,events}=detector(false);
  feed(words('asr',4,'The hosts strike first!'),crowd(3,6),words('graphic',6,'GOAL'));
  feed(words('graphic',18,'ADVERTISEMENT'),words('asr',30,"We'll be right back after these adverts."));
  tick(90);
  assert.deepEqual(events.map(({kind,atMs})=>[kind,atMs]),[['ad-start',30_000],['ad-end',76_000]]);
});
test('structured screen reading ignores old subtitle and graphic inputs',async()=>{
  const top=new Blob(['top']), bottom=new Blob(['bottom']), captions=new Blob(['caption']);
  const recognised=[];
  const engine={recognise:async blob=>{
    const key=await blob.text();recognised.push(key);
    assert.notEqual(key,'caption');
    return {text:key==='top'?'10:22 HAL 1 - 0 MAR':'GOAL! The home side has scored!',confidence:90};
  }};
  // JavaScript callers from the previous release shape cannot observe prose.
  const oldObserver=()=>assert.fail('Screen prose escaped the local reader');
  const decision=await readScreenReadingFrame({top,bottom,subtitle:captions,upperSubtitle:captions,raisedSubtitle:captions},engine,()=>true,oldObserver);
  assert.deepEqual(decision.reading?.score,score(1));
  assert.equal(decision.reading.clock,'10:22');
  assert.deepEqual(recognised,['top','bottom']);
  const noBoard={recognise:async()=>({text:'The score is HAL 1 - 0 MAR at 10:22! Terms apply.',confidence:98})};
  assert.deepEqual(await readScreenReadingFrame({top,bottom},noBoard),{});
});
test('room receives a single source-signed detection and rejects modified timing/signals',async()=>{
  const keyPair=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
  const sourceKey=b64(new Uint8Array(await crypto.subtle.exportKey('raw',keyPair.publicKey)));
  const roomId=randomKey(), captureId=randomKey();
  const events=[], received=[];
  const host=createMatchRoom(), viewer=createMatchRoom(entry=>received.push(entry));
  const ready=()=>true;
  const context={roomId,sourceKey,current:ready,changed:()=>{}};
  viewer.attach({...context,peers:()=>['host'],isHostPeer:peer=>peer==='host',send:()=>true});
  host.attach({...context,privateKey:keyPair.privateKey,peers:()=>['viewer'],isHostPeer:()=>false,send:(_peer,raw)=>{
    events.push(raw);
    return viewer.receive('host',raw);
  }});
  const event={kind:'goal',captureId,atMs:12_000,startMs:11_000,endMs:14_000,detectedAtMs:35_000,
    signals:['asr','subtitle','graphic']};
  try{
    const signed=await host.publishProgrammeEvent(event);
    assert.equal(signed.kind,'programme-event');
    assert.equal(host.score(),undefined);
    assert.deepEqual(validateMatchUpdate(signed,roomId,sourceKey).programmeEvent,event);
    assert.equal(await host.publishProgrammeEvent(event),undefined);
    assert.throws(()=>validateMatchUpdate({...signed,programmeEvent:{...event,atMs:12_001}},roomId,sourceKey),/signature/);
    assert.throws(()=>validateMatchUpdate({...signed,programmeEvent:{...event,score:{home:'HAL',away:'MAR'}}},roomId,sourceKey),/Invalid programme event/);
    await new Promise(resolve=>setTimeout(resolve,350));
    assert.equal(events.length,1);
    assert.equal(received.length,1);
    assert.deepEqual(received[0].programmeEvent,event);
    viewer.receive('host',events[0]);
    assert.equal(received.length,1);
    assert.equal(viewer.score(),undefined);
    assert.equal(await host.publishProgrammeEvent({...event,atMs:12_005},()=>false).catch(()=>undefined),undefined);
  }finally{host.clearLeave();viewer.clearLeave()}

});
test('a sponsor ident needs transition evidence and a second ident returns to coverage',()=>{
  const {feed,tick,events,fusion}=detector();
  feed(words('asr',2,'This coverage is sponsored by a partner.'));
  tick(20);assert.equal(fusion.active(),false);
  feed(words('asr',30,'At half time it remains level.'),words('asr',35,'(upbeat music)'),words('asr',40,'A sponsor sponsors the broadcast coverage.'));
  assert.equal(fusion.active(),false);
  feed(words('asr',45,'Free delivery and terms and conditions apply.'));
  assert.equal(fusion.active(),true);
  tick(140);assert.equal(fusion.active(),true);
  feed(words('asr',185,'A sponsor sponsors the broadcast coverage.'));
  assert.equal(fusion.active(),false);
  assert.deepEqual(events.map(e=>e.kind),['ad-start','ad-end']);
  assert.equal(events[1].atMs,186_000);
});
test('competition needs a prize offer and finishes at the sign-off',()=>{
  const {feed,tick,events,fusion}=detector();
  feed(words('asr',3,'Here is our competition for the league title.'));
  tick(20);assert.equal(fusion.active(),false);
  feed(words('asr',30,'Take a look at our competition.'),words('asr',32,'Your chance to win an amazing prize.'));
  assert.equal(fusion.active(),true);
  feed(words('asr',62,'Entries close next week, good luck.'));
  assert.equal(fusion.active(),false);
  assert.deepEqual(events.map(e=>[e.kind,e.atMs]),[['ad-start',30_000],['ad-end',63_000]]);
});
test('a replay and live scoreboard with a sponsor ident do not start a break',()=>{
  const {feed,tick,events,fusion}=detector();
  feed(reading(1),reading(5),words('asr',7,'Another look at that replay.'),words('asr',8,'Coverage is sponsored by our partners.'),reading(10),reading(14));
  tick(25);assert.equal(fusion.active(),false);assert.deepEqual(events,[]);
});

test('half-time anticipation, music and sponsor read in a studio feature do not establish adverts',()=>{
  const {feed,tick,events,fusion}=detector();
  feed(words('asr',2,'We will discuss the first half at half time.'),words('asr',5,'(upbeat music)'),words('asr',8,'A sponsor sponsors the broadcast coverage.'));
  feed(words('asr',25,'An interview from the training ground.'),words('asr',35,'(upbeat music)'),words('asr',40,'Back in the studio.'));
  tick(210);assert.equal(fusion.active(),false);assert.deepEqual(events,[]);
});
test('a competition mentioned during a running match remains editorial',()=>{
  const {feed,tick,events,fusion}=detector();
  feed(reading(1),reading(5),words('asr',6,'Our competition tonight offers a chance to win a prize.'),reading(9));
  tick(12);assert.equal(fusion.active(),false);assert.deepEqual(events,[]);
});
test('an independently supported sponsor transition ends on studio return or an absolute cap',()=>{
  const a=detector();
  a.feed(words('asr',3,'At half time.'),words('asr',5,'(music)'),words('asr',8,'A sponsor sponsors the broadcast coverage.'),words('asr',15,'Free delivery and terms and conditions apply.'));
  a.feed(words('asr',45,'Back in the studio.'));assert.equal(a.fusion.active(),false);
  const b=detector();
  b.feed(words('asr',3,'At half time.'),words('asr',5,'(music)'),words('asr',8,'A sponsor sponsors the broadcast coverage.'),words('asr',15,'Free delivery and terms and conditions apply.'));
  b.tick(184);assert.equal(b.fusion.active(),false);assert.equal(b.events.at(-1).atMs,183_000);
});

test('an announced interval with music and a coverage ident can precede the first sales line',()=>{
  const d=detector();
  d.feed(words('asr',10,'As we head into the half-time interval.'),words('asr',34,'Half time, still goalless.'),
    words('asr',38,'[MUSIC]'),words('asr',45,'Our partner sponsors the coverage.'));
  assert.equal(d.fusion.active(),true);
  const preview=detector();
  preview.feed(words('asr',10,'If we head into the half-time interval level, there is all to play for.'),words('asr',34,'We look forward to half time.'),
    words('asr',38,'[MUSIC]'),words('asr',45,'Our partner sponsors the coverage.'));
  assert.deepEqual(preview.events,[]);
});
test('a closing ident needs both a presenter sign-off and supporting programme and music cues',()=>{
  for(const [listing,farewell,expected] of [
   ['Join us again next week.','Goodbye everyone.',true],
   ['Here is our interview.','Goodbye everyone.',false],
   ['Next Saturday is the semifinal.','The manager said goodbye.',false],
  ]){
    const d=detector();
    d.feed(words('asr',2,listing),words('asr',20,farewell),words('asr',39,'A partner sponsors our coverage.'),words('asr',44,'[MUSIC]'));
    assert.equal(d.fusion.active(),expected);
  }
});

test('subtitle handover cannot establish a break alongside music and a speech ident',()=>{
  const d=detector();
  d.feed(words('subtitle',8,'As we head into the half-time break.'),words('asr',22,'[MUSIC]'),
    words('asr',28,'A partner sponsors the broadcast coverage.'));
  assert.deepEqual(d.events,[]);
});
test('a lone sales line well after a studio sponsor cannot reopen the earlier boundary',()=>{
  const d=detector();
  d.feed(words('asr',2,'At half time.'),words('asr',5,'(music)'),words('asr',8,'A partner sponsors our coverage.'));
  d.feed(words('asr',85,'Free delivery and terms and conditions apply.'));
  assert.deepEqual(d.events,[]);
});

test('a cash prize split between two adjacent speech windows corroborates a sponsor ident',()=>{
  const d=detector();
  d.feed(words('asr',2,'A partner sponsors the broadcast coverage.'),words('asr',5,'This week’s 12 million',10),words('asr',10,'pound jackpot.'));
  assert.equal(d.fusion.active(),true);
});

test('a penalty record and reaction before the kick do not publish a goal, including across ASR windows',()=>{
 for(const lines of [
   [[9,'He has scored his previous nine penalties.']],
   [[9,'He has scored 27 of 32 from the spot.']],
   [[9,'She has scored twenty-seven.']],
   [[9,'He has scored.'],[10,'Twenty seven of thirty two from the spot.']],
 ]){
   const {feed,tick,goals}=detector();
   feed(reading(1),reading(4),crowd(7,14));
   for(const [at,line] of lines)feed(words('asr',at,line));
   tick(40);assert.deepEqual(goals(),[],JSON.stringify(lines));
   feed(crowd(50,56),words('asr',52,'The visitors strike first!'));
   tick(78);assert.equal(goals().length,1);assert.equal(goals()[0].atMs,52_000);
 }
});

test('a misheard goal call and its scoreline select footage only with the recent matching spoken baseline',()=>{
  const line='Gulfo Green United, Green United now let Blue City by two goals to one.';
  const baseline='This is a fictional football match. Green United and Blue City are level at one goal each.';
  for(const [prior,call,veto,expected] of [
    [baseline,line,'',true],
    ['',line,'',false],
    [baseline.replace('one','two'),line,'',false],
    [baseline,line.replace('let Blue City','let Red Town'),'',false],
    [baseline,'Green United now lead Blue City by two goals to one.','',false],
    [baseline,line,'Here comes a replay.',false],
    [baseline,line,'The goal has been ruled out.',false],
  ]){
    const clips=[],events=[];
    const d=createProgrammeEventFusion({spokenLeadHighlights:()=>true,onEvent:event=>events.push(event),onScoringHighlight:(at,span)=>clips.push({at,span})});
    if(prior)d.observe(words('asr',1,prior,6));
    if(veto)d.observe(words('asr',23,veto,24));
    d.observe(words('asr',24,call,29));
    d.observe(words('asr',25,call,30)); // The next recognition window can repeat a call.
    d.advance(47_000);
    assert.equal(d.awaitingAudioGoal(25_000),expected,'the board gives a corroborated spoken cut time to claim the same play');
    d.advance(50_000);d.advance(70_000);
    assert.deepEqual(clips,expected?[{at:24_000,span:{startMs:24_000,endMs:29_000}}]:[],JSON.stringify([prior,call,veto]));
    assert.deepEqual(events,[]);
  }
});

test('two crowd-backed calls inside the old time-only duplicate window retain two verified transitions',()=>{
  const {fusion,feed,tick,goals}=detector();
  feed(reading(5),reading(9),reading(14,1),reading(18,1),reading(24,1),
    reading(29,1,{score:score(1,1)}),reading(33,1,{score:score(1,1)}));
  for(const input of [words('asr',12,'The hosts strike first!'),crowd(11,15),
    words('asr',27,'They level the scores!'),crowd(26,31)])fusion.observe(input);
  tick(38);tick(53);tick(54);
  assert.deepEqual(goals().map(event=>[event.atMs,event.score?.toHome,event.score?.toAway]),[[12_000,1,0],[27_000,1,1]]);
});
