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
const client=await build({stdin:{contents:"export * from './src/transcript-room.ts';export * from './src/authority.ts';export * from './src/commentary-room.ts';export * from './src/commentary-controller.ts';export * from './src/report-desk.ts';export * from './src/editor-context.ts';export * from './src/break-cue.ts';export * from './src/moment-speech-hint.ts';export * from './src/streaming-config.ts';export {highlightPacing,RICHER_PACING} from './src/clip-policy.ts'",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false});
const m=await import('data:text/javascript;base64,'+Buffer.from(client.outputFiles[0].contents).toString('base64'));
const edited=change=>{const copy=structuredClone(shipped);change(copy);return copy};

test('the shipped settings keep only the moments, and a config without the block is the fuller page',()=>{
 const h=m.readStreamingConfig().highlights;
 assert.deepEqual(h,{enabled:true,routineClips:false,routinePictures:false,clipsPerWindow:3,ordinaryClipsPerWindow:2,windowMs:900_000,pictureGapMs:120_000,writing:'moments'});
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

test('a moment post is a key moment, a correction that overturns one, or a round-up',()=>{
 const post=(kind,significance)=>({kind,significance});
 for(const p of [post('key-moment',3),post('recap',2),post('correction',3)])assert.equal(m.isMomentPost(p),true,p.kind);
 for(const p of [post('update',1),post('update',2),post('atmosphere',2),post('scene',1),post('explainer',1),post('correction',2),post('quote',1)])assert.equal(m.isMomentPost(p),false,p.kind+p.significance);
 assert.equal(m.isMomentPost(post('recap',2),false),false,'with summaries written elsewhere the Editor’s own round-up is not sent as well');
 assert.equal(m.isMomentPost(post('key-moment',3),false),true);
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


test('football highlights require affirmative goal or major chance evidence',()=>{
 for(const line of ['Goal for Spain!', 'Rossi scores for the home side.', 'The shot hits the crossbar.', 'Rossi is through on goal.'])assert.ok(m.isFootballMomentCue(line),line);
 for(const line of ['The final whistle goes.', 'A red card for Rashford.', 'The referee points to the penalty spot.', 'That replay was of a goal for Spain.', 'A shot might go just wide.'])assert.ok(!m.isFootballMomentCue(line),line);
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

// The report desk, as async-reports.test.mjs drives it.
const PARAGRAPHS=['Spain go in ahead at the break after a half they controlled from the first whistle. The lead is one goal and, on the chances made, it could easily have been more than that.',
 'Morata had the first big chance, sliding a shot just wide of the far post after a patient move down the left. Pickford then turned away a header from close in to keep England level a while longer.',
 'The goal came from a corner that England never managed to clear. Morata was quickest to the loose ball and finished low into the net, and Spain have looked comfortable since.'];
const REPORT=PARAGRAPHS.join('\n\n');
const speak=async(f,lines,from=0)=>{let i=from;for(const text of lines){await f.transcripts.publish(text,i*10000,i*10000+9000);i++}return f.transcripts.list()};
const play=n=>Array.from({length:n},(_,i)=>`Passage ${i}: the home side work the ball wide and cross towards the near post once more tonight.`);
function reports(f,{timing,summaries=()=>true,respond,pacing={summarySettleMs:0},active=()=>true}={}){
 let clock=0;const events=[],requests=[],asked=[];
 const d=m.createReportDesk();
 const context={roomId:'room',sourceKey:f.source.publicKey,current:()=>true,active,pacing,transcripts:()=>f.transcripts.list(),now:()=>clock,timing,summaries,
  request:async body=>{requests.push(body);events.push('request');return respond(body)},
  hold:async(post,snapshot,current)=>{const id=await f.host.hold(post,snapshot,current);events.push('hold');return id},
  fill:async(id,post,snapshot,current)=>{const filled=await f.host.fillReport(id,post,snapshot,current);if(filled)events.push('fill');return filled},
  abandon:async id=>{await f.host.remove(id);events.push('abandon')},
  orphans:()=>f.host.list().filter(isReportPlaceholder).map(e=>e.id),
  background:summary=>({title:'Spain v England',profile:'football',names:['Morata','Pickford'],story:summary?[{headline:'Morata goes close',text:'A shot slides just wide.'},{headline:'Morata scores',text:'Spain lead from a corner.'}]:[{headline:'Latest',text:'The latest post.'}]}),
  answers:()=>[],ask:q=>asked.push(q)};
 const connect=()=>d.attach(context);connect();
 return {d,events,requests,connect,tick:ms=>{clock+=ms}};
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
