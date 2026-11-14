import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const out=await build({entryPoints:['src/clip-caption-binding.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {boundClipCaption,cardCaptionKey,captionBindingKey,recognitionDescription,isRecognition,chooseClipDescription}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));
test('same clip ID from different sources retains each authenticated caption under its full binding',()=>{
 const card={clipId:'same',roomId:'room',sourceKey:'one',manifest:{sha256:'hash'},durationMs:2000};
 const a={clipId:'same',roomId:'room',sourceKey:'one',manifestSha256:'hash',durationMs:2000,signature:'signed',text:'First',evidence:[{}]};
 const b={...a,sourceKey:'two',text:'Second'},other={...card,sourceKey:'two'};
 const entries=new Map([a,b].map(e=>[captionBindingKey(e),e]));
 assert.equal(boundClipCaption(card,entries.get(cardCaptionKey(card))),a);assert.equal(boundClipCaption(other,entries.get(cardCaptionKey(other))),b);
 assert.equal(boundClipCaption(card,b),undefined);assert.equal(boundClipCaption({...card,manifest:{sha256:'changed'}},a),undefined);
});


test('recognition presentation keeps exact source binding and distinguishes AI',()=>{
 const card={clipId:'same',roomId:'room',sourceKey:'one',manifest:{sha256:'hash'},durationMs:2000},proof={type:'clip-audio-transcript',version:'semk2-clip-audio/1',clipId:'same',roomId:'room',sourceKey:'one',manifestSha256:'hash',durationMs:2000,sampleStartMs:0,sampleEndMs:1000,text:'The crowd is watching the game.',signature:'signed'};const recognition=recognitionDescription(proof);assert.equal(boundClipCaption(card,recognition).text,proof.text);assert.equal(isRecognition(recognition),true);const ai={...recognition,type:'ai-clip-caption',text:'AI description'};assert.equal(chooseClipDescription(card,ai,[proof]).text,'AI description');assert.equal(chooseClipDescription(card,undefined,[proof]).text,proof.text);assert.equal(chooseClipDescription({...card,manifest:undefined},undefined,[proof]),undefined);assert.equal(boundClipCaption({...card,sourceKey:'other'},recognition),undefined);assert.equal(boundClipCaption({...card,manifest:{sha256:'other'}},recognition),undefined);
});


test('owner and additional source recognition with the same clip ID use the complete binding',()=>{
 const card={clipId:'same',roomId:'room',sourceKey:'owner',manifest:{sha256:'hash'},durationMs:2000};
 const owner={type:'clip-audio-transcript',version:'semk2-clip-audio/1',clipId:'same',roomId:'room',sourceKey:'owner',manifestSha256:'hash',durationMs:2000,text:'The owner describes this play.',signature:'one'};
 const additional={...owner,sourceKey:'additional',text:'The other source describes this play.',signature:'two'};
 assert.equal(chooseClipDescription(card,undefined,[additional,owner]).text,owner.text);
 assert.equal(chooseClipDescription({...card,sourceKey:'additional'},undefined,[owner,additional]).text,additional.text);
 assert.equal(chooseClipDescription({...card,sourceKey:'additional',manifest:{sha256:'different'}},undefined,[owner,additional]),undefined);
});

test('two validated passages keep exact evidence while normalising displayed sentence case',()=>{
 const card={clipId:'same',roomId:'room',sourceKey:'one',manifest:{sha256:'hash'},durationMs:2000},primary={type:'clip-audio-transcript',version:'semk2-clip-audio/1',clipId:'same',roomId:'room',sourceKey:'one',manifestSha256:'hash',durationMs:2000,text:'A pass into the box.',signature:'first'},secondary={...primary,text:'the goalkeeper makes a save.',signature:'second'},pair={type:'clip-audio-passages/1',primary,secondary};
 const result=chooseClipDescription(card,undefined,[primary],[pair]);assert.equal(result.text,'A pass into the box. The goalkeeper makes a save.');assert.equal(result.evidence[1].quote,'the goalkeeper makes a save.');assert.equal(result.evidence[1].transcript,secondary);assert.equal(chooseClipDescription(card,undefined,[{...primary,signature:'different'}],[pair]).text,primary.text);
});

test('source qualifications override legacy AI wording on the exact clip and retain source attribution',()=>{
 const card={roomId:'room',sourceKey:'host',clipId:'clip',durationMs:20000,manifest:{sha256:'hash'}};
 const base={type:'clip-audio-transcript',roomId:'room',sourceKey:'host',clipId:'clip',manifestSha256:'hash',durationMs:20000};
 const first={...base,signature:'opening',sampleStartMs:0,sampleEndMs:10000,text:'The commentator says it was a goal.'};
 const corrected={...base,signature:'outcome',sampleStartMs:10000,sampleEndMs:20000,text:'Correction: it was a save, not a goal.'};
 const ai={...base,type:'ai-clip-caption',signature:'signed',text:'They took a shot and scored.',evidence:[{transcript:first,quote:'a goal.'}]};
 const pair={type:'clip-audio-passages/1',primary:first,secondary:corrected};
 const result=chooseClipDescription(card,ai,[first],[pair]);
 assert.equal(result.text,first.text+' '+corrected.text);
 assert.ok(isRecognition(result));
 for (const text of ['No goal.','Not a goal.','No, it was a save.','The referee has ruled the goal out.','The goal was not given.','The earlier goal is shown again.','On the replay the keeper made a save.','It may have been a foul, but I cannot tell.']){
  const proof={...corrected,text};
  const entry={...ai,evidence:[{transcript:proof,quote:'a'}]};
  const selected=chooseClipDescription(card,entry,[]);
  assert.equal(selected.text,text); assert.equal(selected.evidence[0].quote,text); assert.ok(isRecognition(selected));
 }
 const fragment={...corrected,text:'Correction: the goalkeeper'};
 assert.equal(chooseClipDescription(card,{...ai,evidence:[{transcript:fragment,quote:'goalkeeper'}]},[first]),undefined);
 const unrelated={...corrected,sourceKey:'another'};
 const supported={...ai,text:first.text,evidence:[{transcript:first,quote:first.text}]};
 assert.equal(chooseClipDescription(card,supported,[unrelated]),supported);
});


test('disconnected citations cannot become one AI play, while a single supported event remains usable',()=>{
 const card={roomId:'room',sourceKey:'host',clipId:'clip',durationMs:30000,manifest:{sha256:'hash'}};
 const a={type:'clip-audio-transcript',roomId:'room',sourceKey:'host',clipId:'clip',durationMs:30000,manifestSha256:'hash',signature:'a',sampleStartMs:0,sampleEndMs:10000,text:'Green United win a corner.'};
 const b={...a,signature:'b',sampleStartMs:20000,sampleEndMs:30000,text:'The goalkeeper makes a save.'};
 const ai={...a,type:'ai-clip-caption',text:'The corner led to a save.',evidence:[{transcript:b,quote:b.text},{transcript:a,quote:a.text}]};
 assert.equal(chooseClipDescription(card,ai,[]).text,a.text);
 assert.ok(isRecognition(chooseClipDescription(card,ai,[])));
 const single={...ai,text:'The goalkeeper made a save.',evidence:ai.evidence.slice(0,1)};
 assert.equal(chooseClipDescription(card,single,[]),single);
});

test('a looped recognition can display an exact concise excerpt and keeps the full signed source',()=>{
 const opening='That was not a goal. The goalkeeper made a save. On the replay, the goalkeeper made a save.';
 const repeated=opening+' That was not a goal. The goalkeeper made a save. On the replay.';
 const proof={text:repeated};
 const shown=recognitionDescription(proof);
 assert.equal(shown.text,opening);
 assert.equal(shown.evidence[0].quote,repeated);
 assert.equal(shown.evidence[0].transcript,proof);
 for(const later of ['That was a goal.','That was not a goal. The goalkeeper made a second save.','That was not a goalkeeping error.']){
  const text=opening+' '+later;assert.equal(recognitionDescription({text}).text,text);
 }
});

test('a scoring claim needs a complete utterance in the signed clip sample',()=>{
 const card={roomId:'room',sourceKey:'host',clipId:'clip',durationMs:20000,manifest:{sha256:'hash'}};
 const base={type:'clip-audio-transcript',roomId:'room',sourceKey:'host',clipId:'clip',manifestSha256:'hash',durationMs:20000,signature:'sample',sampleStartMs:0,sampleEndMs:10000};
 const choose=(text,caption,quote=text)=>{
  const transcript={...base,text};
  const ai={...base,type:'ai-clip-caption',text:caption,signature:'caption',evidence:[{transcript,quote}]};
  return chooseClipDescription(card,ai,[]);
 };
 for(const [speech,caption] of [
  ['The goalkeeper saved a low shot.','Green scored the winning goal.'],
  ['The ball rolled across the goal line for a corner.','City scored.'],
  ['Nobody said Mr. Green scored.','Green scored.'],
  ['The announcer denied this report: “Listen. Green scored.”','Green scored.'],
  ['The goalkeeper saved a low shot.','Green found the net.'],
  ['The goalkeeper saved a low shot.','City make it two-nil.'],
  ['The goalkeeper saved a low shot.','Green have taken the lead.'],
  ['Nobody said that Green scored the winning goal.','Green scored the winning goal.'],
  ['Did Green score the winning goal?','Green scored the winning goal.'],
  ['Green scored from the spot. Blue cleared their lines.','Blue scored from the spot.'],
  ['Green scored from the spot.','Green scored from the spot. It was the winner.'],
 ]){
  const shown=choose(speech,caption);
  assert.ok(isRecognition(shown));assert.equal(shown.text,speech);assert.equal(shown.evidence[0].transcript.text,speech);
 }
 assert.ok(isRecognition(choose('Blue kick off. Green scored from the spot.','Green scored from the spot!')));
 assert.equal(choose('Green scored from the spot.','Green scored from the spot!').type,'ai-clip-caption');
 assert.ok(isRecognition(choose('Green scored from the spot.','Green scored from the spot.','from the spot')));
 assert.equal(choose('The goalkeeper saved a low shot.','The goalkeeper stopped a low shot.').type,'ai-clip-caption');
 assert.equal(choose('Near the goal','Green scored the winning goal.'),undefined);
});
