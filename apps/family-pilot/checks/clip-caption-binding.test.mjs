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
