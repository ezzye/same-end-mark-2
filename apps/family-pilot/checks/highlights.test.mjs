// The page beside the stream keeps only the moments (ADR-130): the settings, what the Editor sends, when a summary is
// asked for, and the words that announce a break or the end. Clips and pictures are checked beside their own modules
// (clip-context-moments.test.mjs, programme-still-capture.test.mjs).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import shipped from '../streaming-config.json' with {type:'json'};
import {REPORT_LIMITS,REPORT_PLACEHOLDER,anchorQuote,isReportPlaceholder,validateReportContext} from '../report-contract.mjs';
import {createReportWriter,reportPrompt} from '../report-writer.mjs';
const {build}=createRequire(process.cwd()+'/package.json')('esbuild');
const client=await build({stdin:{contents:"export * from './src/transcript-room.ts';export * from './src/programme-position.ts';export * from './src/editor-clip-source.ts';export * from './src/authority.ts';export * from './src/commentary-room.ts';export * from './src/commentary-controller.ts';export * from './src/report-desk.ts';export {publicCommentary} from './src/public-narrative.ts';export * from './src/editor-context.ts';export * from './src/break-cue.ts';export * from './src/moment-speech-hint.ts';export * from './src/streaming-config.ts';export {highlightPacing,RICHER_PACING} from './src/clip-policy.ts'",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false});
const m=await import('data:text/javascript;base64,'+Buffer.from(client.outputFiles[0].contents).toString('base64'));
const edited=change=>{const copy=structuredClone(shipped);change(copy);return copy};

test('the shipped settings keep only the moments, and a config without the block is the fuller page',()=>{
 const h=m.readStreamingConfig().highlights;
 assert.deepEqual(h,{enabled:true,routineClips:false,routinePictures:false,clipsPerWindow:3,ordinaryClipsPerWindow:2,windowMs:900_000,pictureGapMs:120_000,writing:'moments',notableGapMs:300_000,summaryAfterMs:2_700_000,goalTension:false,crowdBed:false,scoreWatch:true});
 assert.equal(m.readStreamingConfig(edited(c=>{delete c.highlights})).highlights,m.FULL_PAGE);
 assert.equal(m.readStreamingConfig(edited(c=>{c.highlights.enabled=false})).highlights,m.FULL_PAGE,'switched off, every other setting in the block is ignored');
 assert.equal(m.FULL_PAGE.writing,'all');assert.equal(m.FULL_PAGE.routineClips,true);
 const refuse=(change,pattern)=>assert.throws(()=>m.readStreamingConfig(edited(change)),pattern);
 refuse(c=>{c.highlights.ordinaryClipsPerWindow=4},/ordinaryClipsPerWindow cannot be more/);
 refuse(c=>{c.highlights.writing='some'},/highlights\.writing/);
 refuse(c=>{c.highlights.windowMinutes=0},/highlights\.windowMinutes/);
 refuse(c=>{c.highlights.routineClips='no'},/highlights\.routineClips/);
 refuse(c=>{c.highlights.picturesAtLeastSecondsApart=1},/picturesAtLeastSecondsApart/);
 // The fuller cadence is still what a room gets when the block is off.
 assert.equal(m.RICHER_PACING.routine,undefined);assert.equal(m.RICHER_PACING.limit,8);
});

test('what is sent: key moments, corrections of what the room was told, round-ups, and outside football the notable developments',()=>{
 const post=(kind,significance,quote='The ball is played back to the goalkeeper.')=>({kind,significance,evidence:[{quote}]});
 const rule=(extra={})=>({profile:'football',roundUps:true,revisesPublished:false,sinceNotableMs:Infinity,notableGapMs:300_000,...extra});
 // Football: each of the owner's listed moments is sent when the words name it.
 for(const quote of ['Goal for Spain!','Rossi is through on goal.','The shot hits the crossbar.','The referee points to the penalty spot.','It is a penalty to Spain.','A red card for Rashford.','Rashford is sent off for a second yellow.','The final whistle goes.'])
  assert.equal(m.momentDecision(post('key-moment',3,quote),rule()),'send',quote);
 assert.equal(m.momentDecision(post('key-moment',3),rule()),'hold','a football key moment with no such words is held');
 for(const p of [post('update',1),post('update',2),post('atmosphere',2),post('scene',1),post('quote',1)])assert.equal(m.momentDecision(p,rule()),'hold',p.kind+p.significance);
 // Corrections: one that changes something the room was told is sent whatever its significance.
 assert.equal(m.momentDecision(post('correction',1),rule({revisesPublished:true})),'send','an overturned penalty reaches the room');
 assert.equal(m.momentDecision(post('correction',2),rule({revisesPublished:true})),'send');
 assert.equal(m.momentDecision(post('correction',3),rule()),'send');
 assert.equal(m.momentDecision(post('correction',2),rule()),'hold','a correction to something the room never saw is held');
 // Round-ups.
 assert.equal(m.momentDecision(post('recap',2),rule()),'send');
 assert.equal(m.momentDecision(post('recap',2),rule({roundUps:false})),'hold','with summaries written by the report desk the Editor’s own is not sent as well');
 // Every other programme: the Editor judges. Its key moments go, and a notable development now and then.
 for(const profile of ['general','drama','boxing']){
  assert.equal(m.momentDecision(post('key-moment',3),rule({profile})),'send',profile);
  assert.equal(m.momentDecision(post('update',2),rule({profile})),'send-notable',profile);
  assert.equal(m.momentDecision(post('update',3),rule({profile})),'send-notable',profile);
  assert.equal(m.momentDecision(post('update',2),rule({profile,sinceNotableMs:299_999})),'hold','not again within the gap');
  assert.equal(m.momentDecision(post('update',1),rule({profile})),'hold');
  assert.equal(m.momentDecision(post('atmosphere',2),rule({profile})),'hold');
  assert.equal(m.momentDecision(post('update',2),rule({profile,notableGapMs:0})),'hold','a gap of 0 switches notable developments off');
 }
});

test('the words that announce a break or the end are heard, and talk about them is not',()=>{
 const yes=[["And that's half-time here at the Emirates.",'half'],['The referee blows for half-time.','half'],["It's half time, one nil.",'half'],['End of the first half.','half'],
  ["There's the final whistle!",'full'],["It's all over at Wembley.",'full'],["That's full-time. Arsenal win.",'full'],['The final whistle goes and they have done it','full'],['And half-time.','half'],
  ['Full time here, and half-time seemed long ago','full']];
 for(const [words,kind] of yes)assert.equal(m.breakCue(words),kind,words);
 for(const words of ['Five minutes until half-time.','They were level at half-time last week.',"We'll see you at half-time.",'Since half-time they have been better.','Approaching full-time now.',
  'Before the break they had two chances.',"It's not full-time yet.",'and after the interval they improved','A lovely break down the left',"that's a break for Spain down the right","There's the break from Spain",'','x'.repeat(2001)])
  assert.equal(m.breakCue(words),undefined,words);
 assert.equal(m.breakCue(42),undefined);
 assert.equal(m.breakCue('If England score this game is over.'),undefined);
 const entry=(text,startMs)=>({text,startMs,endMs:startMs+1_000});
 assert.deepEqual(m.breakCueIn(entry('the interval.',2200),entry('The referee blows for',1000)),{kind:'half',split:true});
 assert.equal(m.breakCueIn(entry('the interval.',10000),entry('The referee blows for',1000)),undefined);
 assert.equal(m.breakCueIn(entry('half-time.',2200),entry('Five minutes until',1000)),undefined);
});


test('football cues: goals, clear chances, a penalty given, a sending-off and the final whistle; not talk, replays or appeals',()=>{
 for(const line of ['Goal for Spain!','Rossi scores for the home side.','The shot hits the crossbar.','Rossi is through on goal.',
  'The final whistle goes.','A red card for Rashford.','The referee points to the penalty spot.','Penalty to Spain!','It’s a penalty.','The referee gives a penalty.','He is sent off.','That is a second yellow and he walks.','They are down to ten men.','The penalty is overturned.'])assert.ok(m.isFootballMomentCue(line),line);
 for(const line of ['That replay was of a goal for Spain.','A shot might go just wide.','He goes down in the penalty area.','They appeal for a penalty.','Spain want a penalty there.','That could be a red card.','No penalty, says the referee.','He was not sent off.','Five minutes until the final whistle would suit them.','A corner for Spain.'])assert.ok(!m.isFootballMomentCue(line),line);
 assert.ok(m.isFootballDecisionCue('The final whistle goes.'));assert.ok(!m.isFootballDecisionCue('Goal for Spain!'),'a goal is not a decision cue');
 assert.equal(m.isFootballMomentCue('Ward scores from the rebound?'),false);
 assert.equal(m.isFootballMomentCue('Is it in? Ward scores on the rebound!'),true);
 assert.equal(m.isFootballMomentCue('The goal stands. The visitors are level!'),true);
 assert.equal(m.isFootballMomentCue('The goal stands?'),false);
 assert.equal(m.isFootballMomentCue('If the goal stands, the visitors are level.'),false);
 assert.equal(m.momentSpeechHint('The goal stands. The visitors are level!',true),undefined,'the decision alone does not request a second recording');
});

// The live desk, as editor-desk.test.mjs drives it: a real signed room and the real controller; only the provider is scripted.
async function room(){
 const source=await m.createSourceIdentity(),sent=[],transcripts=m.createTranscriptRoom(()=>{});
 const base={roomId:'room',sourceKey:source.publicKey,current:()=>true,peers:()=>['p'],send:(_p,s)=>{sent.push(s);return true},changed:()=>{}};
 transcripts.attach({...base,privateKey:source.privateKey});
 const host=m.createCommentaryRoom(()=>{});host.attach({...base,transcripts:()=>transcripts.list(),privateKey:source.privateKey});
 return {source,sent,transcripts,host};
}
async function desk(responder,extra={}){
 const f=await room(),bodies=[],statuses=[],original=globalThis.fetch;
 globalThis.fetch=async(_url,init)=>{const body=JSON.parse(init.body);bodies.push(body);return new Response(JSON.stringify({requestId:body.requestId,result:await responder(body,bodies.length)}),{status:200})};
 const c=m.createCommentaryController();
 c.attach({roomId:'room',sourceKey:f.source.publicKey,token:'t',config:{available:true,url:'https://owned.example/',editorialBatchMs:0,maxRequests:20},current:()=>true,active:()=>true,transcripts:()=>f.transcripts.list(),
  publish:(result,snapshot,current)=>f.host.publish(result,snapshot,current),status:s=>statuses.push(s),
  editor:{story:()=>m.editorStory(f.host.list(),f.host.proofState),brief:()=>'Cup tie',profile:()=>'football',revise:(id,post,snapshot,current)=>f.host.revise(id,post,snapshot,current),...extra}});
 c.enable(true);
 const until=async condition=>{for(let i=0;i<400&&!condition();i++)await new Promise(r=>setTimeout(r,5));assert.ok(condition(),'timed out')};
 return {f,c,bodies,statuses,until,async say(text,start,end){await f.transcripts.publish(text,start,end);c.observe()},close(){c.detach();globalThis.fetch=original}};
}
const fresh=body=>body.transcripts[body.freshRefs.at(-1)-1];
const result=(body,fields)=>{const t=fresh(body);return {kind:'update',headline:'A pass forward',significance:1,text:t.text,model:'deepseek-flash',evidence:[{id:t.id,revision:t.revision,quote:t.text}],...fields}};

test('with only the moments kept, the desk reads everything, notes it, and sends the key moment and the round-up',async()=>{
 const d=await desk((body,n)=>
  n===1?result(body,{headline:'Rossi drives forward',significance:2,notes:[{op:'person',name:'Rossi',note:'home forward',id:fresh(body).id,revision:0}]}):
  n===2?result(body,{kind:'atmosphere',headline:'The crowd is up',significance:2}):
  n===3?result(body,{kind:'key-moment',headline:'Rossi scores',significance:3}):
  result(body,{kind:'recap',headline:'Level at the break',significance:2}),{momentsOnly:()=>true});
 try{
  await d.say('Rossi carries the ball towards the area.',2000,6000);await d.until(()=>d.bodies.length===1&&d.c.heldBack()===1);
  assert.equal(d.f.host.list().length,0,'an update is read and not sent');
  await d.say('The crowd rises behind the goal.',8000,12000);await d.until(()=>d.c.heldBack()===2);
  assert.equal(d.f.host.list().length,0,'nor is atmosphere');
  assert.deepEqual(d.bodies[1].context.notebook.people,[{name:'Rossi',note:'home forward'}],'what was held back still taught the notebook');
  assert.deepEqual(d.bodies[1].context.story,[],'and is not offered back as something the room was told');
  await d.say('Rossi scores for the home side.',14000,18000);await d.until(()=>d.f.host.list().length===1);
  assert.equal(d.f.host.list()[0].headline,'Rossi scores');assert.equal(d.f.host.list()[0].kind,'key-moment');
  await d.say('The referee blows for half-time.',60000,64000);await d.until(()=>d.f.host.list().length===2);
  assert.equal(d.f.host.list()[1].kind,'recap','the round-up at the break is sent');
  assert.equal(d.c.heldBack(),2);
 }finally{d.close()}
});

test('a held-back passage is not asked for twice, the glossary card waits, and the fuller page is unchanged',async()=>{
 // A thin update would normally go back to the Editor once with notes. It will not be sent, so it is not asked for again.
 const thin=await desk(body=>result(body,{headline:'Thin',text:'Short.',evidence:[{id:fresh(body).id,revision:0,quote:fresh(body).text.slice(0,10)}]}),{momentsOnly:()=>true,liveText:true});
 try{await thin.say('The ball goes out for a throw-in on the left.',2000,6000);await thin.until(()=>thin.c.heldBack()===1);await new Promise(r=>setTimeout(r,60));assert.equal(thin.bodies.length,1);assert.equal(thin.f.host.list().length,0)}finally{thin.close()}
 const all=await desk(body=>result(body,{headline:'Rossi drives forward',significance:2}),{momentsOnly:()=>false});
 try{await all.say('Rossi carries the ball towards the area.',2000,6000);await all.until(()=>all.f.host.list().length===1);assert.equal(all.c.heldBack(),0)}finally{all.close()}
 const noRoundUp=await desk(body=>result(body,{kind:'recap',headline:'Level at the break',significance:2}),{momentsOnly:()=>true,roundUps:()=>false});
 try{await noRoundUp.say('The referee blows for half-time.',2000,6000);await noRoundUp.until(()=>noRoundUp.c.heldBack()===1);assert.equal(noRoundUp.f.host.list().length,0,'the report desk writes the summary instead')}finally{noRoundUp.close()}
});

test('a fresh near chance omitted by the Editor gets one retry without publishing routine or replay speech',async()=>{
 const chance='Okafor shoots. The shot hits the far post and bounces back into play.';
 const recap='Here is the replay. The shot hits the near post and bounces back.';
 const text='Okafor comes within inches of scoring when his effort strikes the upright. The rebound stays on the pitch.';
 const d=await desk((body,n)=>n===2?result(body,{kind:'key-moment',headline:'Okafor goes close',text,significance:3}):
  result(body,{kind:'quote',headline:'From the commentary'}),{momentsOnly:()=>true,liveText:true,ownWords:true});
 try{
  await d.say(chance,2000,6000);await d.until(()=>d.f.host.list().length===1);
  assert.equal(d.bodies.length,2);
  assert.match(d.bodies[1].context.revise[0],/fresh live chance/);
  assert.equal(d.f.host.list()[0].text,text);
  await d.say(recap,16000,20000);await d.until(()=>d.c.heldBack()===1);
  assert.equal(d.bodies.length,3);assert.equal(d.f.host.list().length,1);
  assert.equal(m.isFootballChanceCue('The shot clips the near post.'),true);
  assert.equal(m.isFootballChanceCue('A clean hit from Patel. It cannons off the upright and the keeper gathers the rebound.'),true);
  assert.equal(m.isFootballChanceCue('She drives her shot against the post. Back out it comes.'),true);
  assert.equal(m.isFootballChanceCue('She did not drive her shot against the post.'),false);
  assert.equal(m.momentSpeechHint('Here is the replay. She drives her shot against the post.',true),undefined);
  assert.equal(m.momentSpeechHint('Did she hit the post?',true),undefined);
  assert.equal(m.momentSpeechHint('She drives her shot against the post. Back out it comes.',true),'chance');
  assert.equal(m.momentSpeechHint('Goal for Marsh Rovers!',true),'goal');
  assert.equal(m.isFootballChanceCue('The shot might hit the far post.'),false);
  assert.equal(m.isFootballChanceCue(recap),false);
 }finally{d.close()}
});

test('a staggered chance stays out until the signed outcome arrives',async()=>{
 const setup='Kerr is through on goal for Harbor City.';
 const outcome='The shot is saved by Valdez with both hands. Valdez holds on.';
 const d=await desk((body,n)=>{
  if(n===1)return result(body,{headline:'Old play'});
  const evidence=body.transcripts.map(t=>({id:t.id,revision:t.revision,quote:t.text}));
  const text=n===2?'Kerr gets beyond the defence. There is only the goalkeeper left to beat.':
   'Valdez keeps Kerr’s effort out. The goalkeeper catches the ball cleanly.';
  return result(body,{kind:'key-moment',headline:n===2?'Kerr gets clear':'Valdez stops Kerr',significance:3,text,evidence});
 },{momentsOnly:()=>true,liveText:true,ownWords:true});
 try{
  await d.say('Rossi takes the throw-in near the halfway line.',2000,6000);
  await d.until(()=>d.c.heldBack()===1);
  await d.say(setup,62000,66000);await d.until(()=>d.c.heldBack()===2);
  assert.equal(d.f.host.list().length,0);
  await d.say(outcome,67000,71000);await d.until(()=>d.f.host.list().length===1);
  assert.deepEqual(d.bodies[2].transcripts.map(t=>t.text),[setup,outcome]);
  assert.deepEqual(d.f.host.list()[0].evidence.map(e=>e.quote),[setup,outcome]);
  assert.equal(d.bodies.length,3);
 }finally{d.close()}
});

test('a grounded goal with a separate final sentence is published as one readable paragraph',async()=>{
 const quote='Goal for Marsh Rovers! Lindqvist headed the corner in at the near post.';
 const first='Lindqvist meets the corner at the front of the goal.';
 const last='His header gives Marsh Rovers the advantage.';
 const d=await desk(body=>result(body,{kind:'key-moment',headline:'Lindqvist heads Rovers ahead',significance:3,text:first+'\n\n'+last}),
  {momentsOnly:()=>true,liveText:true,ownWords:true});
 try{
  await d.say(quote,2000,6000);await d.until(()=>d.f.host.list().length===1);
  assert.equal(d.f.host.list()[0].text,first+' '+last);
  assert.equal(d.bodies.length,1);
  assert.equal(m.publicCommentary(d.f.host.list()[0]),true);
 }finally{d.close()}
});

// The report desk, as async-reports.test.mjs drives it.
const PARAGRAPHS=['Spain go in ahead at the break after a half they controlled from the first whistle. The lead is one goal and, on the chances made, it could easily have been more than that.',
 'Morata had the first big chance, sliding a shot just wide of the far post after a patient move down the left. Pickford then turned away a header from close in to keep England level a while longer.',
 'The goal came from a corner that England never managed to clear. Morata was quickest to the loose ball and finished low into the net, and Spain have looked comfortable since.'];
const REPORT=PARAGRAPHS.join('\n\n');
const speak=async(f,lines,from=0)=>{let i=from;for(const text of lines){await f.transcripts.publish(text,i*10000,i*10000+9000);i++}return f.transcripts.list()};
const play=n=>Array.from({length:n},(_,i)=>`Passage ${i}: the home side work the ball wide and cross towards the near post once more tonight.`);
const MOMENTS=[{headline:'Morata goes close',text:'A shot slides just wide.'},{headline:'Morata scores',text:'Spain lead from a corner.'}];
function reports(f,{timing,summaries=()=>true,respond,pacing={summarySettleMs:0},active=()=>true,moments=()=>MOMENTS}={}){
 let clock=0;const events=[],requests=[],asked=[],backgrounds=[];
 const d=m.createReportDesk();
 const context={roomId:'room',sourceKey:f.source.publicKey,current:()=>true,football:()=>true,active,pacing,transcripts:()=>f.transcripts.list(),now:()=>clock,timing,summaries,
  request:async body=>{requests.push(body);events.push('request');return respond(body)},
  hold:async(post,snapshot,current)=>{const id=await f.host.hold(post,snapshot,current);events.push('hold');return id},
  fill:async(id,post,snapshot,current)=>{const filled=await f.host.fillReport(id,post,snapshot,current);if(filled)events.push('fill');return filled},
  abandon:async id=>{await f.host.remove(id);events.push('abandon')},
  orphans:()=>f.host.list().filter(isReportPlaceholder).map(e=>e.id),
  background:summary=>{backgrounds.push(summary);return {title:'Spain v England',profile:'football',names:['Morata','Pickford'],story:summary?moments():[{headline:'Latest',text:'The latest post.'}]}},
  answers:()=>[],ask:q=>asked.push(q)};
 const connect=()=>d.attach(context);connect();
 return {d,events,requests,backgrounds,connect,tick:ms=>{clock+=ms}};
}
const settle=async(until,ms=3000)=>{const end=Date.now()+ms;while(!until()){if(Date.now()>end)throw Error('timed out');await new Promise(r=>setTimeout(r,5))}};
const good=body=>({requestId:body.requestId,result:{headline:'Spain lead at the break',text:REPORT,evidence:[{id:body.transcripts.at(-1).id,revision:0,quote:anchorQuote(body.transcripts.at(-1).text)}],model:'deepseek-flash'}});

test('with only the moments kept, the report desk waits for the break and the end and writes one summary at each',async()=>{
 const f=await room();await speak(f,['Before the desk starts.']);
 const k=reports(f,{timing:()=>'breaks',respond:async body=>good(body)});
 k.d.enable(true);k.d.observe();
 await speak(f,play(40),1);k.d.observe();k.tick(600_000);k.d.observe();
 await new Promise(r=>setTimeout(r,40));
 assert.deepEqual(k.events,[],'ten minutes of play and four hundred words: no report, because nothing has ended');
 await speak(f,['Since half-time last week they have been better, he says.'],41);k.d.observe();await new Promise(r=>setTimeout(r,30));
 assert.deepEqual(k.events,[],'talk about half-time is not half-time');
 await speak(f,["And that's half-time here. Spain lead by one, and deservedly so on the balance of the half."],42);k.d.observe();
 await settle(()=>k.events.includes('fill'));
 assert.deepEqual(k.events,['hold','request','fill']);
 const body=k.requests[0];
 assert.equal(body.purpose,'report');assert.equal(body.context.summary,'half');
 assert.deepEqual(body.context.story.map(p=>p.headline),['Morata goes close','Morata scores'],'the summary is told the moments, not just the latest post');
 assert.ok(body.transcripts.length<=REPORT_LIMITS.excerpts);assert.ok(body.transcripts.at(-1).text.includes('half-time'),'and the closing minutes');
 assert.equal(f.host.list().at(-1).kind,'recap');assert.equal(f.host.list().at(-1).text,REPORT);
 assert.deepEqual(k.d.state().summarised,['half']);
 // A second mention of the break does not write a second summary.
 await settle(()=>!k.d.state().busy);
 await speak(f,play(8),43);await speak(f,["It's half-time, as we said, and the players are off."],51);k.d.observe();await new Promise(r=>setTimeout(r,40));
 assert.equal(k.requests.length,1);
 await speak(f,play(6),52);await speak(f,["There's the final whistle! Spain have won it."],58);k.d.observe();
 await settle(()=>k.requests.length===2&&k.events.filter(e=>e==='fill').length===2);
 assert.equal(k.requests[1].context.summary,'full');
 assert.deepEqual(k.d.state().summarised,['half','full']);
 k.d.detach();
});


test('a split announcement survives stopping capture, a failed request and reconnect without duplicate summaries',async()=>{
 const f=await room();
 let active=true,failures=0;
 const k=reports(f,{timing:()=>'breaks',active:()=>active,pacing:{summarySettleMs:30,summaryRetryMs:20},
  respond:async body=>{if(failures++<2)throw Error('Temporary provider failure');return good(body)}});
 try{
  k.d.enable(true);
  await speak(f,play(6));
  await speak(f,["The referee blows for","the interval."],6);
  k.d.observe();
  assert.equal(k.d.state().cue,'half');
  active=false;k.tick(31);k.d.observe();
  await settle(()=>k.events.includes('abandon'));
  assert.deepEqual(k.d.state().summarised,[]);
  k.tick(25);k.d.observe();
  await settle(()=>k.events.includes('fill'));
  const recap=f.host.list().filter(e=>!e.withdrawn).at(-1);
  assert.deepEqual(recap.evidence.map(e=>e.transcript.text),['The referee blows for','the interval.']);
  assert.equal(k.requests.length,3);
  await settle(()=>!k.d.state().busy);
  k.d.detach();k.connect();k.d.enable(true);active=true;
  await speak(f,["It's half time again."],8);k.d.observe();k.tick(100);
  await new Promise(r=>setTimeout(r,50));
  assert.equal(k.requests.length,3);
 }finally{k.d.detach()}
});

test('a programme change fences closing speech from the previous match even after reconnect',async()=>{
 const f=await room();
 const k=reports(f,{timing:()=>'breaks',respond:async body=>good(body)});
 try{
  k.d.enable(true);
  await speak(f,['The previous fixture finishes after several late goals.']);
  k.d.observe();k.d.resetSource();
  k.d.detach();k.connect();k.d.enable(true);
  await speak(f,play(5),1);
  await speak(f,["It’s half-time in this fixture."],6);k.d.observe();
  await settle(()=>k.events.includes('fill'));
  assert.equal(k.requests[0].context.summary,'half');
  assert.ok(k.requests[0].transcripts.every(item=>!item.text.includes('previous fixture')));
 }finally{k.d.detach()}
});

test('an older coordinator is never sent the summary key, and never asked at all when summaries are off',async()=>{
 const f=await room();
 const old=reports(f,{timing:()=>'breaks',summaries:()=>false,respond:async body=>good(body)});
 old.d.enable(true);old.d.observe();
 await speak(f,play(6));await speak(f,["That's full-time. Spain have won it by the one goal, and nobody here will argue with that."],6);old.d.observe();
 await settle(()=>old.events.includes('fill'));
 assert.equal(Object.hasOwn(old.requests[0].context,'summary'),false);
 assert.deepEqual(old.requests[0].context.story.map(p=>p.headline),['Latest']);
 old.d.detach();
 const g=await room();
 const never=reports(g,{timing:()=>'never',respond:async body=>good(body)});
 never.d.enable(true);never.d.observe();
 await speak(g,play(40));await speak(g,["That's full-time."],40);never.tick(900_000);never.d.observe();await new Promise(r=>setTimeout(r,40));
 assert.deepEqual(never.events,[]);never.d.detach();
});

test('a break with almost nothing said around it waits, then is forgotten',async()=>{
 const f=await room();
 const k=reports(f,{timing:()=>'breaks',respond:async body=>good(body),pacing:{summarySettleMs:0,summaryMinWords:40,summaryGiveUpMs:20}});
 k.d.enable(true);k.d.observe();
 await speak(f,["It's half-time."]);k.d.observe();
 assert.equal(k.d.state().cue,'half');
 k.tick(25);k.d.observe();await new Promise(r=>setTimeout(r,20));
 // dueIn runs again on the next observation and drops the cue.
 await speak(f,['Ball.'],1);k.d.observe();
 assert.equal(k.d.state().cue,undefined);assert.deepEqual(k.events,[]);
 k.d.detach();
});

test('the report contract takes a summary of two kinds and a longer story with it; the ordinary prompt is byte for byte as before',async()=>{
 const base={profile:'football',names:[],story:[],answers:[],asked:[]};
 assert.equal(validateReportContext({...base,summary:'half'}).summary,'half');
 assert.equal(validateReportContext({...base,summary:'full'}).summary,'full');
 assert.throws(()=>validateReportContext({...base,summary:'third'}),/Invalid report context/);
 const post=i=>({headline:'Moment '+i,text:'What happened in moment '+i+'.'});
 assert.throws(()=>validateReportContext({...base,story:Array.from({length:7},(_,i)=>post(i))}),/Invalid report context/,'a report is told six posts at most');
 assert.equal(validateReportContext({...base,summary:'half',story:Array.from({length:10},(_,i)=>post(i))}).story.length,10);
 assert.throws(()=>validateReportContext({...base,summary:'half',story:Array.from({length:11},(_,i)=>post(i))}),/Invalid report context/);
 const ordinary=reportPrompt('football');
 assert.equal(reportPrompt('football',undefined),ordinary);
 assert.ok(ordinary.includes('Write a report on these minutes as a good live-text journalist would file it.'));
 assert.ok(ordinary.includes('Do not repeat them: add what they left out and pull the minutes together.'));
 for(const [kind,words] of [['half','the half, or the part of the programme, that has just ended'],['full','the whole programme, which has just ended']]){
  const prompt=reportPrompt('football',kind);
  assert.ok(prompt.includes('Summarise '+words));
  assert.ok(prompt.includes('use the event order in `story`'));
  assert.equal(prompt.includes('Do not repeat them'),false,'a summary is told to retell the story, not to avoid it');
  for(const kept of ['It is your source, never your wording.','never invent an event, a score, a quote, a name or a number','A run of twelve consecutive words'])assert.ok(prompt.includes(kept),kept);
 }
 assert.equal(reportPrompt('football','__proto__'),ordinary,'an unknown kind is an ordinary report');
 // The writer passes the kind to the provider beside the story.
 let sent;
 const write=createReportWriter('deepseek',{apiKey:'k',fetchImpl:async(_url,init)=>{sent=JSON.parse(init.body);return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({headline:'Spain lead at the break',paragraphs:PARAGRAPHS,refs:['1'],question:''})}}]}),{status:200})}});
 const out=await write({transcripts:[{id:'t1',revision:0,startMs:0,endMs:9000,text:"And that's half-time here. Spain lead by one."}],context:{...base,summary:'half'}});
 assert.equal(out.text,REPORT);
 assert.equal(JSON.parse(sent.messages[1].content).summary,'half');
 assert.ok(sent.messages[0].content.includes('Summarise the half'));
});

test('structured summaries assemble complete source sentences in signed story order',async()=>{
 const story=[
  {headline:'Okafor hits the post',text:'Okafor gets clear down the right. The shot comes back off the far post.'},
  {headline:'Lindqvist heads in',text:'Lindqvist meets a corner and heads it in at the near post.'},
  {headline:'Sadler makes a save',text:'Brennan is through on goal for Harbour Town. Sadler blocks the shot with his legs.'},
 ];
 const moments=[
  {ref:'3',sentences:[1,2],text:'A fabricated close-range shot and a run not in the event.'},
  {ref:'1',sentences:[2]},
  {ref:'2',sentences:[1]},
 ];
 const response={headline:'Rovers lead at the break',opening:{ref:'1',team:'Marsh Rovers',text:'Lindqvist headed in and Marsh Rovers lead two nil.'},moments,refs:['1']};
 let sent;
 const write=createReportWriter('deepseek',{apiKey:'k',fetchImpl:async(_url,init)=>{
  sent=JSON.parse(init.body);
  return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(response)}}]}));
 }});
 const input={transcripts:[{id:'half',revision:0,startMs:0,endMs:9000,text:"And that's half-time. Marsh Rovers lead by one goal to nil."}],
  context:{profile:'football',summary:'half',names:[],story,answers:[],asked:[]}};
 const out=await write(input);
 assert.deepEqual(JSON.parse(sent.messages[1].content).story.map(item=>item.ref),['1','2','3']);
 assert.ok(sent.messages[0].content.includes('Choose the sentence that best describes the outcome'));
 assert.equal(out.text.split('\n\n').length,2);
 assert.ok(out.text.indexOf('Okafor')<out.text.indexOf('Lindqvist')&&out.text.indexOf('Lindqvist')<out.text.indexOf('Brennan'));
 assert.ok(out.text.startsWith('Marsh Rovers lead 1–0 at half-time.'));
 assert.ok(!out.text.includes('two nil'));
 assert.ok(!out.text.includes('fabricated'));
 assert.ok(out.text.includes(story[0].text));
 assert.ok(out.text.includes(story[2].text));
 assert.equal(out.headline,'Marsh Rovers lead 1–0 at half-time');
 assert.equal(out.evidence[0].id,'half');
 for(const invalid of [
  [...moments.slice(0,2),{...moments[2],ref:'3'}],
  [...moments.slice(0,2),{...moments[2],ref:'4'}],
  [{ref:'3',sentences:[999],text:'Before the goal, Brennan was through for Harbour Town.'},...moments.slice(1)],
  [],
 ]){
  response.moments=invalid;
  const fallback=await write(input);
  assert.ok(fallback.text.includes(story[2].text),fallback.text);
  assert.ok(!fallback.text.includes('Before the goal'));
 }
 response.moments=moments;
 response.opening.team='Harbour Town';
 const withoutOpening=await write(input);
 assert.ok(withoutOpening.text.startsWith('Okafor'));
 assert.ok(!withoutOpening.text.includes('1–0'));
 response.opening.team='Harbour Town';
 const full={...input,context:{...input.context,summary:'full'}};
 const fromSpeech=text=>write({...full,transcripts:[{...input.transcripts[0],text}]});
 const turnaround=await fromSpeech("There's the final whistle! Harbour Town have won it by two goals to one, having been behind at half-time.");
 assert.ok(turnaround.text.startsWith('Harbour Town won 2–1 after trailing at half-time.'));
 assert.ok(turnaround.text.indexOf('Okafor')<turnaround.text.indexOf('Lindqvist')&&turnaround.text.indexOf('Lindqvist')<turnaround.text.indexOf('Brennan'));
 assert.ok(sent.messages[0].content.includes('Keep earlier chances brief'));
 const otherClub=await fromSpeech("Harbour Town won two goals to one, with Marsh Rovers having been behind at half-time.");
 assert.ok(otherClub.text.startsWith('Harbour Town won 2–1.'));
 const earlierMatch=await fromSpeech("Harbour Town won two goals to one. They had led at half-time last week.");
 assert.ok(earlierMatch.text.startsWith('Harbour Town won 2–1.'));

 const sparseText='Brennan broke into the area with Sadler waiting near the goal and drove a shot across him towards the far corner. Sadler stayed upright and blocked the attempt with his legs, keeping Marsh Rovers ahead in the match. The final words in this clipped sentence fall off';
 response.moments=[{ref:'1',sentences:[3],text:'Invented shot distance.'}];
 const sparse=await write({...input,context:{...input.context,story:[{headline:'Sadler blocks the shot',text:sparseText.slice(0,REPORT_LIMITS.storyChars)}]}});
 assert.deepEqual(JSON.parse(sent.messages[1].content).story[0].sentences,[
  'Brennan broke into the area with Sadler waiting near the goal and drove a shot across him towards the far corner.',
  'Sadler stayed upright and blocked the attempt with his legs, keeping Marsh Rovers ahead in the match.',
 ]);
 assert.equal(sparse.text,JSON.parse(sent.messages[1].content).story[0].sentences.join(' '));
 assert.equal(sparse.headline,'Half-time summary');

});

// Issue 4 of the 4 December handoff: forty-five minutes with no announcement produced no summary at all.
test('forty-five minutes with nothing announced gets one timed round-up of the moments, and a late announcement does not write it again',async()=>{
 const f=await room();
 const k=reports(f,{timing:()=>'breaks',respond:async body=>good(body),pacing:{summarySettleMs:0,summaryAfterMs:2_700_000,summaryRecheckMs:300_000,summaryConfirmMs:900_000}});
 k.d.enable(true);k.d.observe();
 await speak(f,play(12));k.d.observe();
 k.tick(2_699_000);await speak(f,play(2),12);k.d.observe();await new Promise(r=>setTimeout(r,40));
 assert.deepEqual(k.events,[],'not before the period is up');
 k.tick(2_000);await speak(f,play(2),14);k.d.observe();
 await settle(()=>k.events.includes('fill'));
 assert.deepEqual(k.events,['hold','request','fill']);
 assert.equal(k.requests[0].context.summary,'so-far','it is asked for as a round-up of a programme still going on, not as a half that ended');
 assert.deepEqual(k.requests[0].context.story.map(p=>p.headline),['Morata goes close','Morata scores']);
 assert.equal(k.d.state().timed,true);assert.deepEqual(k.d.state().summarised,[]);
 await settle(()=>!k.d.state().busy);
 // Half-time is announced four minutes later: the same period. Confirmed, not summarised again.
 k.tick(240_000);await speak(f,["And that's half-time here. Spain lead by one at the break."],16);k.d.observe();await new Promise(r=>setTimeout(r,60));
 assert.equal(k.requests.length,1,'no duplicate');assert.deepEqual(k.d.state().summarised,['half']);assert.equal(k.d.state().cue,undefined);
 // A retry of the same words, and a reconnection, change nothing.
 k.d.observe();k.connect();k.d.enable(true);k.d.observe();await new Promise(r=>setTimeout(r,40));
 assert.equal(k.requests.length,1);
 k.d.detach();
});
test('the timer can start a timed recap without more speech and repeat after a second period with new moments',async()=>{
 const f=await room();let story=MOMENTS;
 const k=reports(f,{timing:()=>'breaks',respond:async body=>good(body),moments:()=>story,pacing:{summarySettleMs:0,summaryAfterMs:2_700_000}});
 try{
  k.d.enable(true);await speak(f,play(1));k.d.observe();
  k.tick(2_699_998);k.d.observe(); // Arms a timer without making anything due.
  k.tick(2); // Advance the desk clock without observing any new transcript.
  await settle(()=>k.events.filter(e=>e==='fill').length===1);
  await settle(()=>!k.d.state().busy);
  story=[{headline:'A late save',text:'Pickford turns a header away.'}];
  k.tick(2_700_001);k.d.observe();
  await settle(()=>k.events.filter(e=>e==='fill').length===2);
  assert.deepEqual(k.requests.map(body=>body.context.summary),['so-far','so-far']);
  assert.deepEqual(k.requests[1].context.story,story);
  await settle(()=>!k.d.state().busy);
  k.tick(15_000);await speak(f,["There's the final whistle!"],1);k.d.observe();
  assert.deepEqual(k.d.state().summarised.sort(),['full','half']);
  assert.equal(k.requests.length,2);
 }finally{k.d.detach()}
});
test('a break arriving during a timed write replaces its held place without a duplicate recap',async()=>{
 const f=await room();let finishTimed;
 const waiting=new Promise(resolve=>{finishTimed=resolve});
 const k=reports(f,{timing:()=>'breaks',pacing:{summarySettleMs:0,summaryAfterMs:2_700_000},
  respond:async body=>{if(body.context.summary==='so-far')await waiting;return good(body)}});
 try{
  k.d.enable(true);await speak(f,play(1));k.d.observe();
  k.tick(2_700_001);k.d.observe();
  await settle(()=>k.requests.length===1);
  await speak(f,["It's half-time. Spain lead from a corner."],1);k.d.observe();
  finishTimed();
  await settle(()=>k.events.filter(e=>e==='fill').length===1);
  assert.deepEqual(k.requests.map(body=>body.context.summary),['so-far','half']);
  assert.deepEqual(k.events,['hold','request','abandon','hold','request','fill']);
  assert.equal(f.host.list().filter(entry=>!entry.withdrawn).length,1);
 }finally{k.d.detach();finishTimed()}
});
test('a grounded single sentence fills a summary and remains publicly readable',async()=>{
 const f=await room(),text='Pickford tips the header over the bar.';
 const k=reports(f,{timing:()=>'breaks',respond:async body=>{
  const reply=good(body);reply.result.text=text;return reply;
 }});
 try{
  k.d.enable(true);await speak(f,["It's half-time."]);k.d.observe();
  await settle(()=>k.events.includes('fill'));
  const post=f.host.list().at(-1);
  assert.equal(post.text,text);
  assert.equal(m.publicCommentary(post),true);
 }finally{k.d.detach()}
});
test('a timed round-up waits for something to round up, an announced break replaces a pending one, and the end is still summarised when more has happened',async()=>{
 // Nothing posted: no round-up, and the check comes round again later.
 const f=await room();let story=[];
 const k=reports(f,{timing:()=>'breaks',respond:async body=>good(body),moments:()=>story,pacing:{summarySettleMs:0,summaryAfterMs:2_700_000,summaryRecheckMs:300_000,summaryConfirmMs:900_000}});
 k.d.enable(true);k.d.observe();
 await speak(f,play(6));k.d.observe();k.tick(2_701_000);await speak(f,play(2),6);k.d.observe();await new Promise(r=>setTimeout(r,40));
 assert.deepEqual(k.events,[],'no moments, no round-up');
 story=MOMENTS;k.tick(299_000);await speak(f,play(1),8);k.d.observe();await new Promise(r=>setTimeout(r,40));
 assert.deepEqual(k.events,[],'not before the recheck');
 k.tick(2_000);await speak(f,play(1),9);k.d.observe();
 await settle(()=>k.events.includes('fill'));
 assert.equal(k.requests[0].context.summary,'so-far');
 await settle(()=>!k.d.state().busy);
 // Twenty minutes on, with a new moment posted, the end is announced: outside the confirmation window and with news.
 story=[...MOMENTS,{headline:'Kane levels late',text:'England are level from the spot.'}];
 k.tick(1_200_000);await speak(f,["There's the final whistle! It finishes one each after that late penalty."],10);k.d.observe();
 await settle(()=>k.requests.length===2&&k.events.filter(e=>e==='fill').length===2);
 assert.equal(k.requests[1].context.summary,'full');
 k.d.detach();
 // The end announced soon after a timed round-up with nothing new since: confirmed, not written again.
 const g=await room();
 const q=reports(g,{timing:()=>'breaks',respond:async body=>good(body),pacing:{summarySettleMs:0,summaryAfterMs:2_700_000,summaryConfirmMs:900_000}});
 q.d.enable(true);q.d.observe();await speak(g,play(6));q.d.observe();q.tick(2_701_000);await speak(g,play(2),6);q.d.observe();
 await settle(()=>q.events.includes('fill'));await settle(()=>!q.d.state().busy);
 q.tick(60_000);await speak(g,["There's the final whistle! Spain have won it."],8);q.d.observe();await new Promise(r=>setTimeout(r,60));
 assert.equal(q.requests.length,1);assert.deepEqual(q.d.state().summarised.sort(),['full','half']);
 q.d.detach();
});
test('a recognised break with a quiet minute around it is still summarised when there are moments to retell, and forgotten when there is nothing',async()=>{
 const f=await room();
 const k=reports(f,{timing:()=>'breaks',respond:async body=>good(body)});
 k.d.enable(true);k.d.observe();
 await speak(f,["It's half-time."]);k.d.observe();
 await settle(()=>k.events.includes('fill'));
 assert.equal(k.requests[0].context.summary,'half','three spoken words, two posted moments: the summary is written from the moments');
 k.d.detach();
 const g=await room();
 const q=reports(g,{timing:()=>'breaks',respond:async body=>good(body),moments:()=>[],pacing:{summarySettleMs:0,summaryMinWords:40,summaryGiveUpMs:20}});
 q.d.enable(true);q.d.observe();await speak(g,["It's half-time."]);q.d.observe();
 assert.equal(q.d.state().cue,'half');
 q.tick(25);await speak(g,['Ball.'],1);q.d.observe();
 assert.equal(q.d.state().cue,undefined);assert.deepEqual(q.events,[]);
 q.d.detach();
});

// Issue 3 of the 4 December handoff, and the owner's note of the same evening: outside football the Editor judges.
test('the football desk sends a penalty, a sending-off and the final whistle, and the correction that overturns one; an unrelated correction is held',async()=>{
 const script=[
  body=>result(body,{kind:'key-moment',headline:'Penalty to the home side',significance:3}),
  body=>result(body,{kind:'update',headline:'Keeping the ball',significance:1}),
  body=>result(body,{kind:'correction',headline:'Penalty overturned',significance:2,text:'The penalty to the home side is overturned after a check: Rossi was offside before the foul.'}),
  body=>result(body,{kind:'correction',headline:'Attendance corrected',significance:2,text:'The crowd tonight is forty-one thousand, the speakers say, correcting the figure given earlier.'}),
  body=>result(body,{kind:'key-moment',headline:'Okafor sent off',significance:3}),
  body=>result(body,{kind:'key-moment',headline:'Full time',significance:3}),
 ];
 const d=await desk((body,n)=>script[n-1](body),{momentsOnly:()=>true,notableGapMs:()=>300_000});
 try{
  const kinds=()=>d.f.host.list().map(e=>e.kind+':'+e.headline);
  await d.say('The referee points to the penalty spot after Rossi goes down.',2000,6000);await d.until(()=>d.f.host.list().length===1);
  await d.say('The home side keep the ball in midfield for now.',8000,12000);await d.until(()=>d.c.heldBack()===1);
  await d.say('The penalty is overturned, Rossi was offside before the foul.',14000,18000);await d.until(()=>d.f.host.list().length===2);
  assert.equal(d.f.host.list()[1].kind,'correction','significance 2, and it reaches the room because it overturns what the room was told');
  await d.say('Correction on the attendance, it is forty-one thousand tonight.',20000,24000);await d.until(()=>d.c.heldBack()===2);
  await d.say('That is a second yellow and Okafor is sent off.',26000,30000);await d.until(()=>d.f.host.list().length===3);
  await d.say('And there goes the final whistle.',32000,36000);await d.until(()=>d.f.host.list().length===4);
  assert.deepEqual(kinds(),['key-moment:Penalty to the home side','correction:Penalty overturned','key-moment:Okafor sent off','key-moment:Full time']);
  assert.equal(d.c.heldBack(),2);
 }finally{d.close()}
});
test('outside football the desk sends its own key moments and a notable development now and then, and holds the routine',async()=>{
 const script=[
  body=>result(body,{kind:'update',headline:'The band walks on',significance:2}),
  body=>result(body,{kind:'update',headline:'A second song',significance:2}),
  body=>result(body,{kind:'update',headline:'Tuning up',significance:1}),
  body=>result(body,{kind:'key-moment',headline:'The winner is announced',significance:3}),
 ];
 const d=await desk((body,n)=>script[n-1](body),{momentsOnly:()=>true,notableGapMs:()=>300_000,profile:()=>'general',brief:()=>'Awards night'});
 try{
  await d.say('Here they come, the band walk on to the stage now.',2000,6000);await d.until(()=>d.f.host.list().length===1);
  assert.equal(d.f.host.list()[0].headline,'The band walks on','a notable development is sent: the page is not left empty outside football');
  await d.say('They go straight into a second song without a word.',8000,12000);await d.until(()=>d.c.heldBack()===1);
  await d.say('A pause while the guitarist tunes up again.',14000,18000);await d.until(()=>d.c.heldBack()===2);
  await d.say('And the winner of the award tonight is announced.',20000,24000);await d.until(()=>d.f.host.list().length===2);
  assert.deepEqual(d.f.host.list().map(e=>e.kind),['update','key-moment'],'a key moment needs no football words outside football');
 }finally{d.close()}
 assert.equal(m.correctsPublished({headline:'Penalty overturned',text:'The penalty to Spain is cancelled.'},[{headline:'Penalty to Spain',text:'Rossi is brought down.'}]),true);
 assert.equal(m.correctsPublished({headline:'Attendance corrected',text:'The crowd is forty-one thousand.'},[{headline:'Penalty to Spain',text:'Rossi is brought down.'}]),false);
 assert.equal(m.correctsPublished({headline:'Penalty overturned',text:'The penalty is cancelled.'},[]),false,'nothing told, nothing to correct');
});

test('a linked significance-two correction reaches the readable feed with its spoken label and whole ruling',async()=>{
 const correction='Correction. The panel did not choose Bell Street Hall for the winter music series. The final vote selected Green Lane Theatre. The opening concert will still be free.';
 const quote='Correction. The panel did not choose Bell Street Hall for the winter music series.';
 const d=await desk((body,n)=>n===1?
  result(body,{kind:'key-moment',headline:'Bell Street Hall gets the series',significance:3,text:'Bell Street Hall will host the winter music series. The panel has made its venue choice.'}):
  result(body,{kind:'correction',headline:'Correction',significance:2,text:correction,evidence:[{id:fresh(body).id,revision:0,quote}]}),
  {momentsOnly:()=>true,liveText:true,ownWords:true,profile:()=>'general'});
 try{
  await d.say('The panel has selected Bell Street Hall for the winter music series.',2000,6000);
  await d.until(()=>d.f.host.list().length===1);
  await d.say(correction,8000,12000);await d.until(()=>d.f.host.list().length===2);
  const post=d.f.host.list().at(-1);
  assert.equal(d.bodies.length,2,'the desk never asks the provider to rewrite exact correction wording');
  assert.equal(post.text,correction);
  assert.equal(m.publicCommentary(post),true);
 }finally{d.close()}
});

test('the measured civic drafts can select a signed source clip while both copied posts stay out of the feed',async()=>{
 const votes='The Civic Assembly has voted to reopen the Footbridge in March.';
 const hours='The foot bridge will open only in daytime for its first two weeks.';
 const headline='Assembly votes to reopen footbridge in March';
 const drafts=[
  votes+' For its first two weeks the bridge will open only in daytime.',
  votes+' For its first two weeks, the footbridge opens in daytime only.',
 ];
 const clipOffers=[];
 let cutter;
 const d=await desk((body,n)=>n<=2?{
  ...result(body,{kind:'update',significance:2,headline,text:drafts[n-1]}),
  evidence:body.transcripts.filter(t=>t.text===votes||t.text===hours).map(t=>({id:t.id,revision:t.revision,quote:t.text})),
 }:result(body,{kind:'update',significance:2,headline:'Another decision'}),{
  momentsOnly:()=>true,notableGapMs:()=>300_000,liveText:true,ownWords:true,profile:()=>'general',
  heldClip:(judgment,snapshot,current)=>cutter.checked(judgment,snapshot,current),
 });
 try{
  const recordingId=Buffer.alloc(32,4).toString('base64url'),positions=m.createProgrammePositions();
  const base={roomId:'room',sourceKey:d.f.source.publicKey,privateKey:d.f.source.privateKey,current:()=>true,peers:()=>[],send:()=>true,changed:()=>{}};
  const subject=id=>d.f.transcripts.list().find(entry=>entry.id===id);
  positions.attach({...base,subject:(_kind,id)=>subject(id)});
  cutter=m.createEditorClipSource({sparseNonFootball:()=>true,standing:()=>false,
   context:()=>({...base,recordingId,subject,position:id=>positions.get('transcript',id),
    retained:(_id,start,end)=>start>=5000&&end<=95000,now:()=>Date.now()}),
   offer:(event,current)=>{clipOffers.push({event,current});return current()},
  });
  for(const [text,startMs,endMs] of [
   ['The panel has taken its seats, the microphone is ready.',2742,7382],
   [votes,25742,30502],[hours,36742,40982],
   ['The chair moves to the minutes of the previous meeting.',66742,70482],
  ]){
   const entry=await d.f.transcripts.publish(text,startMs,endMs);
   const position=await positions.publish('transcript',entry.id,{recordingId,startMs,endMs,precision:'estimated',uncertaintyMs:1000});
   cutter.observe({entry,position,window:{continuity:1,startMs,endMs,omittedSegments:0}},()=>true);
  }
  d.c.observe();
  await d.until(()=>clipOffers.length===1);
  assert.equal(d.bodies.length,2);
  assert.equal(d.f.host.list().length,0,'no copied draft or neutral quote is signed as commentary');
  assert.ok(clipOffers[0].event.evidence.some(e=>e.quote===votes));
  assert.ok(clipOffers[0].event.evidence.every(e=>e.quote===votes||e.quote===hours));
  cutter.retry();
  assert.equal(clipOffers.length,1);
  await d.say('The assembly makes another decision about opening the library.',78000,83000);
  await d.until(()=>d.c.heldBack()===1);
  assert.equal(clipOffers.length,1,'the shared notable cadence prevents another immediate clip');
  await d.f.transcripts.correct(clipOffers[0].event.evidence[0].id,'Correction: The vote was postponed.');
  assert.equal(clipOffers[0].current(),false,'a changed source invalidates any unfinished export');
 }finally{d.close()}
});

test('ordinary, quoted, replayed or differently cited copied drafts do not select clips',async()=>{
 const copied='The chair asks the panel to check the microphone. Everyone waits while it is adjusted.';
 for(const mode of ['routine','quote','replay','replay-introduction','changed-citation']){
  let clips=0;
  const speech=mode==='replay'?'Replay of the earlier decision. '+copied:copied;
  const d=await desk((body,n)=>{
   const t=body.transcripts.at(-1),quote=mode==='changed-citation'&&n>1?
    'Everyone waits while it is adjusted.':speech;
   return result(body,{kind:mode==='quote'?'quote':'update',significance:mode==='routine'||mode==='quote'?1:2,
    headline:'The panel waits',text:speech,evidence:[{id:t.id,revision:t.revision,quote}]});
  },{momentsOnly:()=>true,notableGapMs:()=>300_000,liveText:true,ownWords:true,profile:()=>'general',heldClip:()=>{clips++;return true}});
  try{
   if(mode==='replay-introduction')await d.f.transcripts.publish('Here is the replay of the earlier vote.',100,1800);
   await d.say(speech,2000,6000);
   await d.until(()=>d.bodies.length===(mode==='routine'||mode==='quote'?1:2)&&d.statuses.at(-1)==='Waiting');
   assert.equal(clips,0,mode);
   assert.equal(d.f.host.list().length,0,mode);
  }finally{d.close()}
 }
});

test('a football ending needs an announcement about this match, even when there is no score in the headline',()=>{
 for(const line of [
  'Stay with us to the end of the game.', 'He will give them a test right to the end of the match.',
  "It's all over the pitch at the moment.",'It is all over the place in midfield.',
  'At the other ground there goes the final whistle.', 'When the final whistle goes we will see.',
  'Do they think the game is over?', 'They think it is all over.', 'The match is over if this goes in.',
  'It is full time work keeping him quiet.', 'You need to be switched on until the final whistle goes.',
  'In a replay of the last match, there goes the final whistle.', 'A full-time score prediction now.',
  'If there goes the final whistle and Halden will celebrate, they have won.',
  'At another ground there goes the final whistle and the crowd will celebrate.',
  'Full time in three minutes.', 'There goes the final whistle?', "It's full-time in thirty seconds.",
  "It's all over if they concede a second.", 'They say it is full-time at the other ground.',
  'The end of the game is a long way off.', 'We have reached the end of the game plan.',
 ]){
  assert.equal(m.breakCue(line,true),undefined,line);
  assert.equal(m.footballTimingFaults('Full-time summary\nThe sides have five attempts each.',[line],'full').length,1,line);
  if(line.includes('final whistle'))assert.equal(m.isFootballDecisionCue(line),false,line);
 }
 for(const line of ["That's full-time.","It's all over at Wembley.",'The referee blows the final whistle.',
  "There's the final whistle!",'There goes the final whistle.', 'The final whistle has gone!',
  'There goes the final whistle and Halden will celebrate.',
  'The game has ended.', 'And that is the end of the match.', 'Full time here. The home side have won.',
  'Another effort is wide. And that is full time.']){
  assert.equal(m.breakCue(line,true),'full',line);
  assert.deepEqual(m.footballTimingFaults('Full-time summary\nThe sides have five attempts each.',[line],'full'),[],line);
  if(line.includes('final whistle'))assert.equal(m.isFootballDecisionCue(line),true,line);
 }
 assert.equal(m.breakCue('The fight is over.'),'full');
 assert.equal(m.breakCue('The fight is over.',true),undefined);
 assert.equal(m.breakCue('A word on the end of the game. There goes the final whistle.',true),'full');
 assert.equal(m.breakCue('At the end of the game he may tire. And that is half-time.',true),'half');
});

test('a spoken preview cannot consume the football summaries, even when the phrase is split',async()=>{
 const f=await room(),k=reports(f,{timing:()=>'breaks',respond:async body=>good(body)});
 try{
  k.d.enable(true);
  await speak(f,play(6));
  await speak(f,['The centre backs will keep chasing him right to','the end of the game.', 'When the final','whistle goes we can discuss that.'],6);
  k.d.observe();
  assert.equal(k.d.state().cue,undefined);
  assert.deepEqual(k.d.state().summarised,[]);
  assert.deepEqual(k.events,[]);
  await speak(f,["That is half-time."],10);k.d.observe();
  await settle(()=>k.events.includes('fill'));
  await speak(f,['The ball goes out of play. There goes the','final whistle!'],11);k.d.observe();
  await settle(()=>k.events.filter(e=>e==='fill').length===2);
  assert.deepEqual(k.requests.map(b=>b.context.summary),['half','full']);
  assert.deepEqual(k.d.state().summarised,['half','full']);
 }finally{k.d.detach()}
});
