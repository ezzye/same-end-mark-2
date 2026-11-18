import {build} from 'esbuild';
import assert from 'node:assert/strict';
import test from 'node:test';

const {outputFiles} = await build({
  stdin:{contents:`
    export * from './src/programme-event-fusion';
    export * from './src/programme-cue-text';
    export * from './src/screen-reading';
    export * from './src/match-contract';
    export * from './src/match-room';
    export * from './src/authority';
  `,resolveDir:process.cwd()},bundle:true,format:'esm',platform:'node',write:false,
});
const {
  createProgrammeEventFusion, programmeCueText, readScreenReadingFrame,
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
test('agrees across scoreboard, late ASR, visible subtitles and a crowd surge during an OCR gap',()=>{
  const {fusion,feed,tick,goals,frames}=detector();
  feed(reading(3),reading(7),{kind:'scoreboard',atMs:12_000},{kind:'scoreboard',atMs:17_000});
  feed(words('subtitle',14,'What a goal!',16),crowd(11,19),reading(29,1),reading(33,1));
  assert.equal(goals().length,0);
  fusion.observe(words('asr',12,'Goal for the home side!',13));tick(36);
  assert.deepEqual(goals(),[{
    kind:'goal',atMs:12_000,detectedAtMs:36_000,startMs:7_000,endMs:33_000,
    signals:['scoreboard','asr','subtitle','crowd'],
    score:{home:'HAL',away:'MAR',fromHome:0,fromAway:0,toHome:1,toAway:0},
  }]);
  assert.deepEqual(frames[0],{lastOldMs:7_000,firstChangedMs:29_000,confirmedMs:33_000});
  feed(words('asr',43,'Here comes the replay of that goal.'),words('subtitle',48,'What a goal!'),crowd(44,51));
  feed(reading(44,0,{clock:'0:42'}),reading(49,0,{clock:'0:47'}),reading(53,1),reading(57,1));tick(80);
  assert.equal(goals().length,1);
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
test('score confirmation needs a real increment and cannot re-announce a rebound after replay or correction',()=>{
  const {feed,tick,goals}=detector();
  feed(reading(3),reading(7),reading(11,1),reading(15,1));
  tick(33);
  assert.equal(goals().length,1);
  assert.deepEqual(goals()[0].signals,['scoreboard']);
  assert.equal('scorer' in goals()[0],false);
  feed(reading(34,0,{clock:'0:50'}),reading(38,0,{clock:'0:54'}),reading(42,1,{clock:'0:58'}),reading(46,1,{clock:'1:02'}));
  tick(70);
  assert.equal(goals().length,1);
  feed(reading(71,1),reading(75,1),reading(79,2),reading(83,2));tick(105);
  assert.equal(goals().length,2);
});
test('one unsupported call, mirrored ASR/subtitle, a replay, an overturned call and a score flash produce no new goal',()=>{
  const {feed,tick,goals}=detector();
  feed(reading(1),reading(5),words('asr',9,'Goal for the home side!'),words('subtitle',10,'Goal for the home side!'),reading(16,1),reading(20,0));
  tick(35);
  feed(words('graphic',40,'REPLAY'),words('asr',41,'Goal for the home side!'),words('graphic',42,'GOAL'),crowd(40,46));
  tick(68);
  feed(reading(70),reading(75),words('asr',77,'They have scored!'),reading(78,1),words('asr',82,'The goal has been ruled out'),reading(83,1),reading(86,0),reading(90,0));
  tick(102);
  assert.deepEqual(goals(),[]);
});
test('can use an independent goal graphic and current audio when the scoreboard is unreadable',()=>{
  const {feed,tick,goals}=detector();
  feed({kind:'scoreboard',atMs:1_000},words('asr',4,'Goal for Halton!'),words('graphic',6,'GOAL'));
  tick(29);
  assert.equal(goals().length,1);
  assert.deepEqual(goals()[0].signals,['asr','graphic']);
  assert.equal(goals()[0].score,undefined);
});
test('separate current statements corroborate a goal while captions cover the score',()=>{
  const {feed,tick,goals}=detector();
  feed({kind:'scoreboard',atMs:1_000},words('asr',6,'What a goal!'),words('subtitle',7,'What a goal!'));
  feed(words('asr',9,'They take the lead.'),words('subtitle',12,'They take the lead.'));
  tick(34);
  assert.equal(goals().length,1);
  assert.deepEqual(goals()[0].signals,['asr','subtitle']);
  assert.equal(goals()[0].score,undefined);
  feed(words('asr',39,'Nearly scored then.'),words('subtitle',43,'If they strike first they can win.'),crowd(38,46));
  tick(72);
  assert.equal(goals().length,1);
});
test('specific current outcome and crowd rise work without a prior board or mirrored caption',()=>{
  const {feed,tick,goals}=detector();
  feed(words('subtitle',13,'They pull one back!'),crowd(11,16));
  tick(40);
  assert.equal(goals().length,1);
  assert.deepEqual(goals()[0].signals,['subtitle','crowd']);
});
test('overlaid promotions with a continuous running match clock stay in programme',()=>{
  const {feed,events}=detector();
  feed(reading(1),reading(6),words('asr',7,'Free delivery available online.'),reading(9),
    words('graphic',10,'Terms and conditions apply.'),reading(14),reading(20));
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
test('continuous same-score coverage overrides a crowd-backed shout and isolated sponsorship stays in programme',()=>{
  const {fusion,feed,tick,events}=detector();
  feed(reading(1),reading(5),words('asr',8,'Coverage is brought to you by our partners.'),reading(10));
  feed(words('asr',12,'Goal for the home side!'),crowd(10,17),reading(15),reading(20),reading(25),reading(30),reading(35));
  tick(37);
  assert.equal(fusion.active(),false);
  assert.deepEqual(events,[]);
});
test('absent spoken return, a new stable board can end an advertising break',()=>{
  const {fusion,feed,tick,events}=detector();
  feed(reading(1),reading(5),words('subtitle',10,'Buy online today. Free delivery.'));
  feed(words('asr',10,'Buy online today. Free delivery.'));
  assert.equal(fusion.active(),false);
  feed(words('graphic',18,'Terms and conditions apply.'),reading(42),reading(47));
  tick(49);
  assert.equal(fusion.active(),false);
  assert.deepEqual(events.map(({kind,atMs})=>[kind,atMs]),[['ad-start',5_000],['ad-end',42_000]]);
});
test('non-football programmes still recognise adverts without announcing goals',()=>{
  const {feed,tick,events}=detector(false);
  feed(words('asr',4,'What a goal!'),words('graphic',6,'GOAL'));
  feed(words('graphic',30,'ADVERTISEMENT'));
  tick(90);
  assert.deepEqual(events.map(({kind,atMs})=>[kind,atMs]),[['ad-start',30_000],['ad-end',76_000]]);
});
test('visible text acquisition channels keep upper captions and suppress duplicate graphic readings',async()=>{
  const candidates=programmeCueText(undefined,[{text:'WHAT A GOAL!\nREPLAY',confidence:89}],{text:'What a goal!',confidence:84});
  assert.deepEqual(candidates,[{kind:'subtitle',text:'What a goal!'},{kind:'graphic',text:'REPLAY'}]);
  const top=new Blob(['top']), bottom=new Blob(['bottom']), subtitle=new Blob(['no subtitle']), upper=new Blob(['caption']);
  const recognised=[];
  const engine={recognise:async blob=>{
    const key=await blob.text();recognised.push(key);
    if(key==='caption')return {text:'Goal for the home side!',confidence:89};
    if(key==='top')return {text:'10:22 HAL 1 - 0 MAR',confidence:90};
    if(key==='no subtitle')throw Error('visual OCR unavailable');
    return {text:'',confidence:0};
  }};
  let visual;
  const decision=await readScreenReadingFrame({top,bottom,subtitle,upperSubtitle:upper},engine,()=>true,text=>visual=text);
  assert.deepEqual(visual,[{kind:'subtitle',text:'Goal for the home side!'}]);
  assert.deepEqual(decision.reading?.score,score(1));
  assert.deepEqual(recognised,['top','bottom','no subtitle','caption']);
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
    signals:['asr','graphic']};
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

test('subtitle handover and speech ident retain both sources in the break alert',()=>{
  const d=detector();
  d.feed(words('subtitle',8,'As we head into the half-time break.'),words('asr',22,'[MUSIC]'),
    words('asr',28,'A partner sponsors the broadcast coverage.'));
  assert.deepEqual(d.events[0]?.signals,['asr','subtitle']);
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
