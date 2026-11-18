import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const out=await build({entryPoints:['src/received-recap.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {buildReceivedRecap}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));
const t=(id,text,revision=0,sourceKey='source')=>({type:'automatic-transcript',version:'semk2-transcript/1',roomId:'room',sourceKey,id,revision,text,startMs:100,endMs:200,signature:'admitted'});
const row=(key,...members)=>({type:'transcript',key,value:{members}});
test('bounded individual source excerpts retain feed order and unknown sessions',()=>{const list=Array.from({length:7},(_,i)=>row('row'+i,t('id'+i,`A complete received sentence number ${i}.`,0,i===5?'other':'source')));const result=buildReceivedRecap(list);assert.deepEqual(result.items.map(x=>x.sourceId),['id2','id3','id4','id5','id6']);assert.equal(result.items[3].sourceKey,'other');assert.equal(result.items[3].captureSession,null);assert.match(result.limitation,/gaps between posts/i)});
test('current reconciled corrections replace the prior excerpt',()=>{const before=buildReceivedRecap([row('same',t('a','This is an old account.'))]);const after=buildReceivedRecap([row('same',t('a','This is a corrected account.',1))]);assert.equal(before.items[0].text,'This is an old account.');assert.equal(after.items[0].text,'This is a corrected account.')});
test('incomplete, unsupported, flagged and private content cannot become coverage',()=>{const result=buildReceivedRecap([row('a',t('a','A phrase with no ending')),row('b',{...t('b','There is a concern here.'),concern:'repetitive-speech'}), {type:'text',key:'chat',value:{text:'A private message appears here.'}},{type:'clip',key:'clip',value:{caption:'A source note here.'}},{type:'commentary',key:'ai',value:{text:'An AI assertion appears here.'}}]);assert.deepEqual(result.items,[])});
test('reports retain their minute and latest removal suppresses old versions',()=>{const base={type:'match-update',roomId:'r',sourceKey:'s',id:'score',revision:0,signature:'signed',issuedAtMs:1000,kind:'score',score:{home:'Home',away:'Away',homeGoals:1,awayGoals:0,minute:55},editorial:null};const row=value=>({type:'match',key:'match:'+value.id,value});const result=buildReceivedRecap([row(base)]);assert.equal(result.items[0].matchMinute,55);assert.equal(result.items[0].sharedAtMs,1000);assert.equal(result.items[0].kind,'sharer-report');const report={...base,id:'editorial',kind:'editorial',score:null,editorial:{title:'Update',text:'An account of play.',removed:false}};assert.equal(buildReceivedRecap([row({...report,revision:1,editorial:{...report.editorial,removed:true}})]).items.length,0)});
test('snapshot candidates remain available beyond newest five and preserve source identity',()=>{const list=Array.from({length:7},(_,i)=>row('k'+i,t('id'+i,`A complete received sentence number ${i}.`)));const result=buildReceivedRecap(list);assert.equal(result.candidates.length,7);assert.equal(result.items.length,5);assert.equal(result.candidates[0].sourceId,'id0')});
test('AI requires current evidence and clip description must bind to card',()=>{const evidence=t('proof','There is enough spoken material.');const comment={type:'ai-commentary',roomId:'room',sourceKey:'source',id:'ai',text:'An AI description of play.',revision:0,withdrawn:false,evidence:[{transcript:evidence,quote:evidence.text}]};const items=[{type:'commentary',key:'ai',value:comment}];assert.equal(buildReceivedRecap(items).items.length,0);assert.equal(buildReceivedRecap(items,{commentaryState:()=> 'stale'}).items.length,0);assert.equal(buildReceivedRecap(items,{commentaryState:()=> 'current'}).items[0].kind,'ai');assert.equal(buildReceivedRecap([{type:'clip',key:'c',value:{clipId:'c',manifest:{sha256:'a'}}}],{description:()=>({signature:'s',text:'A description of the clip.',evidence:[{}],clipId:'wrong'})}).items.length,0)});
test('keeps current score and two sources in discovery order while superseding older score',()=>{const score=(id,goals)=>({type:'match',key:id,value:{type:'match-update',roomId:'r',sourceKey:'home',id,revision:0,signature:'s',issuedAtMs:goals,kind:'score',score:{home:'A',away:'B',homeGoals:goals,awayGoals:0,minute:20},editorial:null}});const list=[score('old',1),score('new',2),row('other',t('other','A distinct source has spoken.',0,'away')),...Array.from({length:7},(_,i)=>row('h'+i,t('h'+i,`A complete received sentence number ${i}.`,0,'home')))];const result=buildReceivedRecap(list);assert(!result.candidates.some(x=>x.sourceId==='old'));assert(result.items.some(x=>x.sourceId==='new'));assert(result.items.some(x=>x.sourceKey==='away'));assert.equal(result.items.length,5);assert.deepEqual(result.items.map(x=>x.key),['new','other','h4','h5','h6'])});
test('only a position bound to this exact accepted transcript supplies a recording identity',()=>{const entry=t('id','This source said a sentence.');const rows=[row('k',entry)];const position={type:'programme-position',version:'semk2-programme-position/1',roomId:'room',sourceKey:'source',subject:{kind:'transcript',id:'id',signature:'admitted'},recordingId:'recording',startMs:1000,endMs:2000,precision:'estimated',uncertaintyMs:100,issuedAtMs:1,expiresAtMs:999999,signature:'signed'};let item=buildReceivedRecap(rows,{fragmentPosition:()=>position}).items[0];assert.equal(item.captureSession,'recording');assert.equal(item.position.uncertaintyMs,100);assert.equal(item.sourceStartMs,100);item=buildReceivedRecap(rows,{fragmentPosition:()=>({...position,subject:{...position.subject,signature:'different'}})}).items[0];assert.equal(item.captureSession,null);assert.equal(item.position,undefined)});
test('a delayed older score cannot supersede a higher authority sequence',()=>{const score=(id,sequence,goals)=>({type:'match',key:id,value:{type:'match-update',roomId:'r',sourceKey:'source',id,sequence,revision:0,signature:'s',issuedAtMs:sequence,kind:'score',score:{home:'A',away:'B',homeGoals:goals,awayGoals:0,minute:20},editorial:null}});const result=buildReceivedRecap([score('new',12,2),score('late',4,1)]);assert.deepEqual(result.candidates.map(x=>x.sourceId),['new'])});
test('bound model description must be complete to its end',()=>{const card={roomId:'r',sourceKey:'s',clipId:'c',manifest:{sha256:'hash'},durationMs:1000,issuedAtMs:1};const description={roomId:'r',sourceKey:'s',clipId:'c',manifestSha256:'hash',durationMs:1000,signature:'signed',type:'ai-clip-caption',evidence:[{}],text:'A complete sentence. An unfinished'};const items=[{type:'clip',key:'clip:c',value:card}];assert.equal(buildReceivedRecap(items,{description:()=>description}).items.length,0);description.text='A complete sentence.';assert.equal(buildReceivedRecap(items,{description:()=>description}).items[0].kind,'ai')});
test('current commentary replaces its explicitly linked transcript evidence in selection',()=>{const proof=t('proof','There is enough spoken material.');const commentary={type:'ai-commentary',roomId:'room',sourceKey:'source',id:'ai',text:'An AI description of play.',revision:0,withdrawn:false,edited:false,evidence:[{transcript:proof,quote:proof.text}]};const result=buildReceivedRecap([row('transcript',proof),{type:'commentary',key:'ai',value:commentary}],{commentaryState:()=> 'current'});assert.deepEqual(result.items.map(x=>x.sourceId),['ai']);assert.equal(result.items[0].edited,false);const edited=buildReceivedRecap([row('transcript',proof),{type:'commentary',key:'ai',value:{...commentary,edited:true}}],{commentaryState:()=> 'current'});assert.deepEqual(edited.candidates.map(x=>x.sourceId),['proof','ai'])});
test('uncertain starts and repetitive recognition are excluded',()=>{const repeated=Array(3).fill('these eight repeated words make this sentence rather repetitive').join(' ')+'.';const rows=[{type:'transcript',key:'uncertain',value:{uncertainStart:true,members:[t('a','A complete but uncertain beginning.')]}},row('repeat',t('b',repeated))];assert.equal(buildReceivedRecap(rows).items.length,0)});

test('a complete later correction remains attributed even across different transcript IDs',()=>{
  const first=row('first',t('a','Mara puts the ball in the net.'));
  const correction=row('second',t('b','Correction: the goal was ruled out for offside.'));
  const more=Array.from({length:6},(_,i)=>row('post'+i,t('x'+i,'Another complete report from the touchline.',0,'other')));
  const recap=buildReceivedRecap([first,correction,...more]);
  assert.equal(recap.items.length,5);
  assert.ok(recap.items.some(item=>item.correction&&item.sourceId==='b'&&item.sourceKey==='source'));
  assert.ok(!recap.items.some(item=>item.sourceId==='a'));
});

test('grouped excerpts keep their individual local discovery order through correction and split',async()=>{
  const bundle=await build({entryPoints:['src/room-timeline.ts'],bundle:true,platform:'node',format:'esm',write:false});
  const {createRoomTimeline}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
  const timeline=createRoomTimeline();
  const first={...t('first','The attack is moving forward. Some trailing words'),startMs:100,endMs:200};
  const later={...t('later','The goalkeeper makes a save.'),startMs:200,endMs:300};
  const note={type:'match-update',roomId:'room',sourceKey:'other',id:'note',revision:0,sequence:1,signature:'signed',issuedAtMs:1,kind:'editorial',editorial:{title:'Match note',text:'A report from the other sharer.',removed:false}};
  timeline.addTranscript(first);timeline.addMatch(note);timeline.addTranscript(later);
  const context={discoveryOrder:(kind,id)=>timeline.discoveryOrder?.(kind,id)};
  let rows=timeline.reconcile([],[],[first,later],[],[note]);
  assert.equal(rows.find(row=>row.type==='transcript').value.members.length,2);
  assert.deepEqual(buildReceivedRecap(rows,context).candidates.map(x=>x.sourceId),['note','later']);
  const corrected={...first,text:'The attack is moving forward.',revision:1};
  rows=timeline.reconcile([],[],[corrected,later],[],[note]);
  assert.deepEqual(buildReceivedRecap(rows,context).candidates.map(x=>x.sourceId),['first','note','later']);
  const split={...later,startMs:20000,endMs:20100,revision:1};
  rows=timeline.reconcile([],[],[corrected,split],[],[note]);
  assert.equal(rows.filter(x=>x.type==='transcript').length,2);
  assert.deepEqual(buildReceivedRecap(rows,context).candidates.map(x=>x.sourceId),['first','note','later']);
});

test('local observations cover clips, commentary and reports and are pruned with their subjects',async()=>{
  const bundle=await build({entryPoints:['src/room-timeline.ts'],bundle:true,platform:'node',format:'esm',write:false});
  const {createRoomTimeline}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
  const timeline=createRoomTimeline();
  const card={roomId:'room',sourceKey:'source',clipId:'clip',manifest:{sha256:'hash'},durationMs:1000,issuedAtMs:999};
  const description={roomId:'room',sourceKey:'source',clipId:'clip',manifestSha256:'hash',durationMs:1000,signature:'signed',type:'ai-clip-caption',evidence:[{}],text:'A complete clip description.'};
  const proof=t('proof','There is enough spoken material.');
  const ai={roomId:'room',sourceKey:'source',id:'ai',text:'An AI description of play.',withdrawn:false,evidence:[{transcript:proof,quote:proof.text}]};
  const note={roomId:'room',sourceKey:'other',id:'note',revision:0,sequence:1,signature:'signed',issuedAtMs:1,kind:'editorial',editorial:{title:'Note',text:'A report from the other sharer.',removed:false}};
  timeline.addClip(card);timeline.addCommentary(ai);timeline.addMatch(note);
  const context={description:()=>description,commentaryState:()=> 'current',discoveryOrder:(kind,id)=>timeline.discoveryOrder(kind,id)};
  const rows=timeline.reconcile([],[card],[],[ai],[note]);
  assert.deepEqual(buildReceivedRecap(rows,context).candidates.map(x=>x.sourceId),['clip','ai','note']);
  const original=timeline.discoveryOrder('commentary','ai');
  assert.equal(timeline.addCommentary({...ai,text:'A revised description of play.'}),false);
  timeline.reconcile([],[card],[],[{...ai,text:'A revised description of play.'}],[note]);
  assert.equal(timeline.discoveryOrder('commentary','ai'),original);
  timeline.reconcile([],[],[],[],[]);
  for(const [kind,id] of [['clip','clip'],['commentary','ai'],['match','note']])assert.equal(timeline.discoveryOrder(kind,id),undefined);
  timeline.addMatch(note);
  assert.ok(timeline.discoveryOrder('match','note')>original);
  timeline.clear();assert.equal(timeline.discoveryOrder('match','note'),undefined);
});

test('current signed Editor correction survives later routine posts while keeping score and another source',()=>{
  const proof=t('proof','The referee has ruled the goal out for offside.');
  const correction={type:'ai-commentary',version:'semk2-commentary/2',roomId:'room',sourceKey:'source',id:'correction',revision:0,text:'The goal was ruled out for offside.',kind:'correction',headline:'Goal ruled out',edited:false,withdrawn:false,evidence:[{transcript:proof,quote:proof.text}]};
  const score={type:'match',key:'score',value:{roomId:'room',sourceKey:'source',id:'score',revision:0,sequence:1,signature:'signed',issuedAtMs:1,kind:'score',score:{home:'A',away:'B',homeGoals:0,awayGoals:0,minute:20}}};
  const items=[row('proof',proof),{type:'commentary',key:'commentary:correction',value:correction},score,row('other',t('other','An account from another source.',0,'other')),...Array.from({length:6},(_,i)=>row('later'+i,t('later'+i,'A routine complete account of play.')))];
  const result=buildReceivedRecap(items,{commentaryState:()=> 'current'});
  assert.deepEqual(result.items.map(x=>x.sourceId),['correction','score','other','later4','later5']);
  assert.equal(result.items[0].correction,true);
  assert.equal(result.items[0].sourceKey,'source');
  assert(!result.candidates.some(x=>x.sourceId==='proof'));
  for(const state of ['stale','unknown'])assert(!buildReceivedRecap(items,{commentaryState:()=>state}).candidates.some(x=>x.sourceId==='correction'));
  const withPost=post=>buildReceivedRecap([{type:'commentary',key:'commentary:correction',value:post}],{commentaryState:()=> 'current'});
  assert.equal(withPost({...correction,withdrawn:true}).items.length,0);
  assert.notEqual(withPost({...correction,edited:true}).items[0].correction,true);
  assert.notEqual(withPost({...correction,version:'semk2-commentary/1'}).items[0].correction,true);
});

test('a transcript correction remains visible when cited by an Editor correction',()=>{
 const proof=t('proof','Correction: the goal was ruled out for offside.');
 const post={type:'ai-commentary',version:'semk2-commentary/2',roomId:'room',sourceKey:'source',id:'editor',text:'The goal was ruled out for offside.',kind:'correction',edited:false,withdrawn:false,evidence:[{transcript:proof,quote:proof.text}]};
 const result=buildReceivedRecap([row('proof',proof),{type:'commentary',key:'commentary:editor',value:post}],{commentaryState:()=> 'current'});
 assert.deepEqual(result.candidates.map(x=>x.sourceId),['proof','editor']);
});

test('reader recap links held corrections and AI without promoting their thin words',()=>{
 const correction=t('decision','Correction: it was a save, not a goal.'),thin=t('thin','A cross from the right.'),complete=t('complete','The home side wins the ball. A cross reaches the far post.');
 const e={roomId:'room',sourceKey:'source',id:'old-ai',version:'semk2-commentary/1',text:'A cross from the right.',revision:0,withdrawn:false,edited:false,evidence:[{transcript:thin,quote:thin.text}]};
 const recap=buildReceivedRecap([row('decision',correction),row('thin',thin),row('complete',complete),{type:'commentary',key:'old-ai',value:e}],{readableOnly:true,commentaryState:()=> 'current'});
 assert.deepEqual(recap.candidates.map(x=>x.sourceId),['decision','complete','old-ai']);
 assert.equal(recap.candidates[0].text,'Correction · open the signed source words');assert.equal(recap.candidates[0].correction,true);assert.equal(recap.candidates[1].text,complete.text);assert.equal(recap.candidates[2].text,'Earlier words · open the source');
});


test('reader recap keeps a multi-excerpt paragraph and its visible row target',()=>{
 const first=t('one','The home side wins the ball.'),last={...t('two','A cross reaches the far post.'),startMs:200,endMs:300};
 const recap=buildReceivedRecap([row('group',first,last)],{readableOnly:true});
 assert.equal(recap.items.length,1);assert.equal(recap.items[0].text,first.text+' '+last.text);assert.equal(recap.items[0].key,'group');assert.equal(recap.items[0].sourceId,'two');assert.equal(recap.items[0].captureSession,null);
});

test('received screen score keeps its signed post and match clock alongside a manual report',async()=>{
 const bundle=await build({
  stdin:{contents:"export * from './src/authority'; export * from './src/match-contract'; export * from './src/match-room'; export * from './src/room-timeline';",resolveDir:process.cwd(),sourcefile:'test.ts',loader:'ts'},
  bundle:true,platform:'node',format:'esm',write:false,
 });
 const {createSourceIdentity,signMatchUpdate,createMatchRoom,createRoomTimeline,randomKey}=
  await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
 const authority=await createSourceIdentity();
 const timeline=createRoomTimeline(), room=createMatchRoom(entry=>timeline.addMatch(entry));
 const roomId='room',sourceKey=authority.publicKey,issuedAtMs=Date.now();
 room.attach({roomId,sourceKey,current:()=>true,peers:()=>['sharer'],isHostPeer:peer=>peer==='sharer',send:()=>true,changed:()=>{}});
 const sign=(kind,sequence,score)=>signMatchUpdate({
  type:'match-update',version:'semk2-match/1',roomId,sourceKey,id:randomKey(),revision:0,
  sequence,issuedAtMs,expiresAtMs:issuedAtMs+60_000,kind,score,editorial:null,
 },authority.privateKey);
 const board={home:'ESP',away:'ENG',homeGoals:1,awayGoals:0,minute:42,second:7};
 const first=await sign('screen-score',0,{...board,homeGoals:0,minute:35});
 const manual=await sign('score',1,{home:'Spain',away:'England',homeGoals:0,awayGoals:0,minute:40});
 const delayed=await sign('screen-score',2,{...board,homeGoals:0,minute:41});
 const latest=await sign('screen-score',3,board);
 const read=()=>buildReceivedRecap(timeline.reconcile([],[],[],[],room.list()),{
  readableOnly:true,discoveryOrder:(kind,id)=>timeline.discoveryOrder(kind,id),
 });
 const receive=entry=>room.receive('sharer',JSON.stringify(entry));

 receive(first);
 receive({...latest,score:{...board,homeGoals:8}});
 assert.deepEqual(read().candidates.map(entry=>entry.sourceId),[first.id]);

 receive(latest);
 receive(delayed);
 receive(manual);
 assert.ok(room.list().some(entry=>entry.id===first.id));
 assert.ok(!room.list().some(entry=>entry.id===delayed.id));
 const recap=read();
 assert.deepEqual(recap.candidates.map(entry=>entry.sourceId),[first.id,latest.id,manual.id]);
 assert.equal(recap.candidates[0].earlierScreenReading,true);
 assert.deepEqual(recap.items.map(entry=>entry.sourceId),[latest.id,manual.id]);
 const [screen,report]=recap.items;
 assert.equal(screen.key,'screen-score:'+latest.id);
 assert.equal(screen.kind,'screen-score');
 assert.equal(screen.sourceKey,sourceKey);
 assert.equal(screen.text,'The shared scoreboard showed ESP 1–0 ENG at 42:07 on the match clock.');
 assert.equal(screen.sharedAtMs,issuedAtMs);
 assert.equal(screen.captureSession,null);
 assert.equal(screen.position,undefined);
 assert.equal(report.key,'match:'+manual.id);
 assert.equal(report.kind,'sharer-report');
 assert.equal(report.reportType,'score');
 room.clearLeave();
});

const screenRow=(id,sequence,score,sourceKey='source',roomId='room')=>({
 type:'match',key:'screen-score:'+id,value:{
  type:'match-update',version:'semk2-match/1',roomId,sourceKey,id,revision:0,sequence,
  issuedAtMs:sequence,expiresAtMs:60_000,kind:'screen-score',score,editorial:null,signature:'admitted',
 },
});
const boardReading={home:'ESP',away:'ENG',homeGoals:1,awayGoals:0,minute:42,second:7};

test('reversed sides keep the same team pair while other games, sharers and rooms stay independent',()=>{
 const board=boardReading;
 const primary=screenRow('primary',12,board);
 const reversed=screenRow('reversed',4,{...board,home:'ENG',away:'ESP',homeGoals:0,awayGoals:1});
 const otherFixture=screenRow('another-match',3,{...board,away:'FRA'});
 const otherSource=screenRow('another-source',2,board,'other');
 const otherRoom=screenRow('another-room',1,board,'source','other-room');
 const input=[primary,otherFixture,reversed,otherSource,otherRoom];
 const result=buildReceivedRecap(input);
 assert.deepEqual(result.items.map(entry=>entry.sourceId),['primary','another-match','another-source','another-room']);
});

test('catch up keeps the latest screen reading, earlier sharer report and correction within five updates',()=>{
 const reading=screenRow('board',2,boardReading);
 const manual={
  type:'match',key:'match:reported',value:{...reading.value,id:'reported',sequence:1,kind:'score',
   score:{home:'Spain',away:'England',homeGoals:0,awayGoals:0,minute:40}},
 };
 const correction=row('transcript:correction',t('correction','Correction: the goalkeeper saved the earlier effort.'));
 const other=row('transcript:other',t('other','The game has restarted after the check.',0,'other'));
 const later=Array.from({length:6},(_,i)=>row('transcript:later'+i,t('later'+i,'Another account from the touchline.')));
 const result=buildReceivedRecap([correction,manual,reading,other,...later]);
 assert.deepEqual(result.items.map(entry=>entry.sourceId),['correction','reported','board','other','later5']);
});

test('a lower team tally keeps the preceding different reading when the total stays the same',()=>{
 const earliest=screenRow('earliest',1,boardReading);
 const previous=screenRow('previous',2,{...boardReading,homeGoals:2,minute:60});
 const changed=screenRow('changed',3,{home:'ENG',away:'ESP',homeGoals:1,awayGoals:1,minute:41,second:4});
 const repeated=screenRow('repeated',4,{...boardReading,awayGoals:1,minute:41,second:5});
 const account=row('transcript:account',t('account','A cross reaches the far post.'));
 const orders={earliest:1,previous:2,account:3,changed:4,repeated:5};

 const recap=buildReceivedRecap([repeated,previous,account,earliest,changed],{
  discoveryOrder:(_kind,id)=>orders[id],
 });
 assert.deepEqual(recap.items.map(entry=>entry.sourceId),['previous','account','repeated']);
 const [earlier,,latest]=recap.items;
 assert.equal(earlier.key,'screen-score:previous');
 assert.equal(earlier.earlierScreenReading,true);
 assert.equal(earlier.text,'The shared scoreboard showed ESP 2–0 ENG at 60:07 on the match clock.');
 assert.equal(latest.key,'screen-score:repeated');
 assert.equal(latest.text,'The shared scoreboard showed ESP 1–1 ENG at 41:05 on the match clock.');
 assert.ok(!earlier.correction&&!latest.correction);
});

test('an earlier screen reading leaves room for manual, correction and two-source coverage at the recap limit',()=>{
 const previous=screenRow('previous',2,{...boardReading,homeGoals:2});
 const latest=screenRow('latest',3,boardReading);
 const manual={
  type:'match',key:'match:reported',value:{...previous.value,id:'reported',sequence:1,kind:'score',
   score:{home:'Spain',away:'England',homeGoals:0,awayGoals:0,minute:40}},
 };
 const correction=row('transcript:correction',t('correction','Correction: the goalkeeper saved the earlier effort.'));
 const other=row('transcript:other',t('other','The game has restarted after the check.',0,'other'));
 const later=row('transcript:later',t('later','Another account from the touchline.'));

 const recap=buildReceivedRecap([correction,manual,previous,latest,other,later]);
 assert.deepEqual(recap.items.map(entry=>entry.sourceId),['correction','reported','latest','other','later']);
 assert.equal(recap.candidates.find(entry=>entry.sourceId==='previous')?.earlierScreenReading,true);
});
