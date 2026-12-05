import test from 'node:test';
import assert from 'node:assert/strict';
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';
import {validateEditorResult} from '../editor-contract.mjs';
const envelope=(content,usage={})=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(content)}}],usage}));
const sample=text=>[{id:'private-id',revision:0,startMs:0,endMs:1000,text}];
const post=(source,text,headline='An update')=>({kind:'update',headline,text,significance:2,evidence:[{ref:'1',quote:source}],notes:[{op:'open',ref:'1',text:'A model note'}],explain:'',revises:''});
const context={brief:'private brief',story:[],profile:'football',notebook:{programme:'private notebook',people:[],threads:[],settled:[]}};
const invoke=(fetchImpl,source,text,options={})=>createDeepseekCommentary({apiKey:'test',fetchImpl,timeoutMs:options.timeoutMs??1000})({transcripts:sample(source),freshRefs:[1],purpose:'editor',context,...(options.signal?{signal:options.signal}:{})});
function provider(first,verdict,requests){return async(_url,init)=>{const body=JSON.parse(init.body);requests.push({body,signal:init.signal,headers:init.headers});return requests.length===1?envelope(first,{prompt_tokens:10,completion_tokens:3}):verdict instanceof Error?Promise.reject(verdict):envelope(verdict,{prompt_tokens:5,completion_tokens:2})}}

test('unsupported actor and premature warming fall back to cited source; supported paraphrase is retained',async()=>{
 for(const [source,text] of [['A short corner is taken against Westport.','Westport take a short corner.'],['Ellis is called up to warm up.','Ellis is already warming up.']]){
  const requests=[];const result=await invoke(provider(post(source,text),{supported:false},requests),source,text);assert.equal(requests.length,source.includes('Westport')?1:2);assert.equal(result.text,source);assert.equal(result.kind,'quote');assert.equal(result.headline,'From the commentary');assert.deepEqual(result.notes,[]);assert.deepEqual(result.usage,source.includes('Westport')?{promptTokens:10,completionTokens:3}:{promptTokens:15,completionTokens:5});
 }
 const source='The ball runs out of play.';const text='The ball goes out.';const requests=[];const result=await invoke(provider(post(source,text),{supported:true},requests),source,text);assert.equal(result.text,text);assert.equal(requests.length,2);
 const checked=requests[1].body;assert.deepEqual(JSON.parse(checked.messages[1].content),{headline:'From the commentary',text,sources:[{quote:source,passage:source}]});assert(!JSON.stringify(checked).includes('private-id'));assert(!JSON.stringify(checked).includes('private brief'));assert(!JSON.stringify(checked).includes('private notebook'));assert.equal(checked.max_tokens,32);assert.equal(requests[1].headers.authorization,'Bearer test');
});

test('malformed, unavailable or negative verifier never passes the paraphrase',async()=>{
 const source='The ball runs out of play.',text='The ball goes out.';
 for(const verdict of [{supported:'true'},{supported:true,extra:1},{},new Error('offline')]){const requests=[];const result=await invoke(provider(post(source,text),verdict,requests),source,text);assert.equal(result.text,source);assert.equal(result.headline,'From the commentary');}
 const long='The ball runs out of play. '+'Extra words. '.repeat(12);const req=[];await assert.rejects(invoke(provider({...post(long,'The ball goes out.'),evidence:[{ref:'1',quote:'The ball runs out of play.'}]},{supported:false},req),long,'The ball goes out.'),{code:'COMMENTARY_POLICY'});
});

test('no check for exact quote, explicit correction or empty output',async()=>{
 const source='The goalkeeper makes the save.';const quoted={...post(source,source),kind:'quote',headline:'Invented headline'};let count=0;const fetch=async()=>{count++;return envelope(quoted)};const result=await invoke(fetch,source,source);assert.equal(count,1);assert.equal(result.headline,'From the commentary');
 const correction='Correction: it was a corner, not a goal.';count=0;await invoke(async()=>{count++;return envelope({...post(correction,correction),kind:'correction'})},correction,correction);assert.equal(count,1);
 count=0;await invoke(async()=>{count++;return envelope({kind:'update',headline:'',text:'',significance:1,evidence:[],notes:[],explain:'',revises:''})},source,'');assert.equal(count,1);
});

test('checker shares cancellation and the original timeout',async()=>{
 const source='The ball runs out of play.',text='The ball goes out.';let calls=0,checkSignal;const hanging=async(_u,init)=>{calls++;if(calls===1)return envelope(post(source,text));checkSignal=init.signal;return new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));};
 await assert.rejects(invoke(hanging,source,text,{timeoutMs:30}),{code:'COMMENTARY_TIMEOUT'});assert.equal(calls,2);assert.equal(checkSignal.aborted,true);
 calls=0;const controller=new AbortController();const promise=invoke(hanging,source,text,{signal:controller.signal});while(calls<2) await new Promise(resolve=>setTimeout(resolve,0));controller.abort();await assert.rejects(promise,{code:'COMMENTARY_ABORTED'});assert.equal(checkSignal.aborted,true);
});

test('invalid checker envelopes and other purposes cannot bypass or trigger the check',async()=>{
 const source='The ball runs out of play.',text='The ball goes out.';
 for(const bad of [new Response('not json'),new Response('',{status:503}),new Response(JSON.stringify({choices:[{finish_reason:'length',message:{role:'assistant',content:'{"supported":true}'}}]}))]){
  let count=0;const result=await invoke(async()=>++count===1?envelope(post(source,text)):bad,source,text);assert.equal(count,2);assert.equal(result.text,source);
 }
 let count=0;const generate=createDeepseekCommentary({apiKey:'test',fetchImpl:async()=>{count++;return envelope({text:'The ball goes out.',evidence:[{ref:'1',quote:source}]})}});
 await generate({transcripts:sample(source),purpose:'commentary'});assert.equal(count,1);
});

test('an unsupported correction label cannot evade the verifier',async()=>{
 const source='Ellis is called up to warm up.',text='Ellis is already warming up.';const requests=[];const fake={...post(source,text),kind:'correction'};const result=await invoke(provider(fake,{supported:false},requests),source,text);assert.equal(requests.length,2);assert.equal(result.text,source);assert.equal(result.kind,'quote');
});

test('checker receives matched quotations with full signed passages in signed time order',async()=>{
 const first={id:'a',revision:0,startMs:0,endMs:900,text:'A corner is awarded. It is not taken yet.'};
 const second={id:'b',revision:0,startMs:1000,endMs:1900,text:'Ellis is called up to warm up.'};
 const draft={kind:'update',headline:'Ellis prepares',text:'Ellis is already warming up.',significance:2,evidence:[{ref:'2',quote:'Ellis is called up to warm up.'},{ref:'1',quote:'A corner is awarded.'}],notes:[],explain:'',revises:''};
 const requests=[];const generate=createDeepseekCommentary({apiKey:'test',fetchImpl:provider(draft,{supported:false},requests)});
 await generate({transcripts:[second,first],freshRefs:[1,2],purpose:'editor',context});
 assert.deepEqual(JSON.parse(requests[1].body.messages[1].content).sources,[{quote:'A corner is awarded.',passage:first.text},{quote:second.text,passage:second.text}]);
});
test('a partial quotation is checked with its missing context',async()=>{
 const source='The referee says no. Was the ball over the line?';
 const draft={...post(source,'Was the ball over the line?'),kind:'quote',evidence:[{ref:'1',quote:'Was the ball over the line?'}]};
 const requests=[];const result=await invoke(provider(draft,{supported:false},requests),source,draft.text);
 assert.equal(requests.length,2);assert.deepEqual(JSON.parse(requests[1].body.messages[1].content).sources,[{quote:'Was the ball over the line?',passage:source}]);assert.equal(result.text,source);
});

test('default combined production timeout is eight seconds',async()=>{
 const original=globalThis.setTimeout,delays=[];globalThis.setTimeout=(callback,ms,...args)=>{delays.push(ms);return original(callback,ms,...args)};
 try{const source='The ball runs out of play.',text='The ball goes out.',requests=[];const generate=createDeepseekCommentary({apiKey:'test',fetchImpl:provider(post(source,text),{supported:true},requests)});await generate({transcripts:sample(source),freshRefs:[1],purpose:'editor',context});assert.deepEqual(delays,[8000]);assert.equal(requests.length,2);}finally{globalThis.setTimeout=original;}
});

test('source-first keeps separate save and corner chronological and refuses invented score',async()=>{
 const sources=[{id:'a',revision:0,startMs:0,endMs:1000,text:'That is a fine save by the Fenwick goalkeeper. Her fingertips turn the ball over the bar.'},{id:'b',revision:0,startMs:1100,endMs:2000,text:'Mereford have made a bright start. The away team now have a corner.'}];
 const draft={kind:'update',headline:'Mereford start brightly',text:'Mereford make a bright start, and a corner follows — but the Fenwick goalkeeper is equal to it. A fine save to keep things level early.',significance:2,evidence:sources.map((s,i)=>({ref:String(i+1),quote:s.text})),notes:[],explain:'',revises:''};
 const requests=[];const generate=createDeepseekCommentary({apiKey:'test',fetchImpl:provider(draft,{supported:true},requests)});
 const result=await generate({transcripts:sources,freshRefs:[1,2],purpose:'editor',context});assert.equal(requests.length,1);assert.equal(result.text,sources[0].text);assert.equal(result.headline,'A fine save');assert.equal(result.evidence[0].id,'a');
 const single=[sources[0]];const fake={...draft,headline:'A save',text:'A fine save keeps the score level.',evidence:[{ref:'1',quote:single[0].text}]};const r=[];const one=createDeepseekCommentary({apiKey:'test',fetchImpl:provider(fake,{supported:true},r)});assert.equal((await one({transcripts:single,freshRefs:[1],purpose:'editor',context})).text,single[0].text);
});
test('source-first does not transfer passive corner or invent a warm-up instruction',async()=>{
 const examples=[['The corner is taken short. Westport keep the ball near the flag.','Westport take the corner short.'],['The bench calls to Ellis, who is warming up. Both teams are still playing.','Ellis is called to warm up by the bench while both teams play on.']];
 for(const [source,text] of examples){const requests=[];const result=await invoke(provider(post(source,text),{supported:true},requests),source,text);assert.equal(requests.length,1);assert.equal(result.text,source);assert.equal(result.kind,'quote');}
 const source='Ellis warms up by the bench.';const text='Ellis is warming up by the bench.';const requests=[];assert.equal((await invoke(provider(post(source,text),{supported:true},requests),source,text)).text,text);assert.equal(requests.length,2);
});

test('related fresh cited sources preserve both the development and aftermath as an update',async()=>{
 const cases=[
  [['It is not a goal. The ball rolls past the far post and over the line for a goal kick.','The goalkeeper waves the defenders up the pitch before taking the restart.'],'The goalkeeper waves the defenders up the pitch.'],
  [['It looked as if the ball had crossed the line, but the referee waves play on.','The goalkeeper gathers and takes a breath. No one celebrates.'],'The goalkeeper gathers and takes a breath.'],
  [['The bench calls to Ellis, who is warming up. Both teams are still playing.','Ellis sits down again. The manager carries on talking to the coaching staff.'],'Ellis sits down again.'],
 ];
 for(const [lines,text] of cases){
  const sources=lines.map((text,i)=>({id:'s'+i,revision:0,startMs:i*2000,endMs:i*2000+1000,text}));
  const draft={kind:'update',headline:'An update',text,significance:2,evidence:sources.map((s,i)=>({ref:String(i+1),quote:s.text})),notes:[],explain:'',revises:''};
  const requests=[];const generate=createDeepseekCommentary({apiKey:'test',fetchImpl:provider(draft,{supported:true},requests)});
  const result=await generate({transcripts:sources,freshRefs:[1,2],purpose:'editor',context});
  assert.equal(result.kind,'update');assert.equal(result.text,lines.join(' '));assert.deepEqual(result.evidence.map(e=>e.quote),lines);assert.equal(requests.length,1);const {usage,...wire}=result;assert.equal(validateEditorResult(wire,sources,[1,2]).kind,'update');
 }
});
test('unsafe, stale, unlinked or distant passages never join',async()=>{
 const source='It is not a goal. The ball rolls past the post.';const after='The goalkeeper waves the defenders up the pitch.';
 const base=[{id:'a',revision:0,startMs:0,endMs:1000,text:source},{id:'b',revision:0,startMs:2000,endMs:3000,text:after}];
 const draft={kind:'update',headline:'An update',text:'The goalkeeper waves the defenders up the pitch.',significance:2,evidence:base.map((s,i)=>({ref:String(i+1),quote:s.text})),notes:[],explain:'',revises:''};
 for(const variant of [base.map((s,i)=>i?{...s,startMs:30000,endMs:31000}:s),base.map((s,i)=>i?{...s,text:'The unrelated musicians tune their instruments.'}:s)]){
  const p={...draft,evidence:variant.map((s,i)=>({ref:String(i+1),quote:s.text}))};const req=[];const gen=createDeepseekCommentary({apiKey:'test',fetchImpl:provider(p,{supported:false},req)});const result=await gen({transcripts:variant,freshRefs:[1,2],purpose:'editor',context});assert.notEqual(result.text,variant.map(s=>s.text).join(' '));
 }
});

test('headlines cannot infer a restart or arrive at a location from a trajectory',async()=>{
 for(const [source,headline] of [['The referee asks the wall to move back. The players take three steps back.','Wall pushed back for the free-kick'],['Mara collects the loose ball and runs towards the corner flag.','Mara at the corner']]){
  const text=source,requests=[];const draft=post(source,text,headline);const result=await invoke(provider(draft,{supported:true},requests),source,text);assert.equal(result.headline,'From the commentary');assert.equal(result.text,text);
 }
});
test('an uncited missing development is declined instead of publishing a half-truth',async()=>{
 const sources=[{id:'a',revision:0,startMs:0,endMs:1000,text:'It is not a goal. The ball rolls past the post.'},{id:'b',revision:0,startMs:2000,endMs:3000,text:'The goalkeeper waves the defenders up the pitch.'}];
 const draft={kind:'update',headline:'An update',text:sources[1].text,significance:1,evidence:[{ref:'2',quote:sources[1].text}],notes:[],explain:'',revises:''};
 const req=[];const gen=createDeepseekCommentary({apiKey:'test',fetchImpl:provider(draft,{supported:true},req)});await assert.rejects(gen({transcripts:sources,freshRefs:[1,2],purpose:'editor',context}),{code:'COMMENTARY_POLICY'});assert.equal(req.length,1);
});

test('garbled passing action stays in the raw transcript even when quoted or the verifier approves it',async()=>{
 const malformed=['Marapass is the ball to Joe on the left.','Much, Mara passes the ball to Joe on the left.'];
 for (const source of malformed) for (const kind of ['quote','update']) {
  const draft={...post(source,source),kind};
  await assert.rejects(invoke(provider(draft,{supported:true},[]),source,source),e=>e.code==='COMMENTARY_POLICY');
 }
 const good='Mara passes the ball to Joe on the left.';
 const accepted=await invoke(provider(post(good,good),{supported:true},[]),good,good);
 assert.equal(accepted.text,good);
});

test('visual context is discarded from the draft, source check and clip caption',async()=>{
 const screen='Scoreboard: FOX 1–0 BIR · clock 34:12.',graphicText='RED CARD. THE CAPTAIN IS SENT OFF.';
 const source='The ball runs out of play.', text='The ball goes out.', requests=[];
 const generate=createDeepseekCommentary({apiKey:'test',fetchImpl:provider(post(source,text),{supported:true},requests)});
 await generate({purpose:'editor',transcripts:sample(source),freshRefs:[1],context:{...context,screen,graphicText,revise:['Keep the supporting quote.']}});
 assert.equal(requests.length,2);
 assert.match(requests[0].body.messages[0].content,/subtitles, captions, graphics and scores are not sources/);
 assert.deepEqual(JSON.parse(requests[0].body.messages[1].content).revise,['Keep the supporting quote.']);

 const captionRequests=[];
 const caption=createDeepseekCommentary({apiKey:'test',fetchImpl:provider({text:source,evidence:[{ref:'1',quote:source}]},null,captionRequests)});
 await caption({purpose:'clip-caption',transcripts:[{...sample(source)[0],sampleStartMs:0,sampleEndMs:1000}],context:{...context,screen,graphicText}});
 assert.equal(captionRequests.length,1);
 for(const request of [...requests,...captionRequests]){
  const user=JSON.parse(request.body.messages[1].content);
  assert(!Object.hasOwn(user,'screen'));assert(!Object.hasOwn(user,'graphicText'));
  const wire=JSON.stringify(request.body);
  assert(!wire.includes(screen));assert(!wire.includes(graphicText));
 }
 for(const purpose of ['event-selection','commentary']){
  await assert.rejects(generate({purpose,transcripts:sample(source),context:{brief:'',story:[],graphicText}}),{code:'COMMENTARY_INPUT'});
 }
 assert.equal(requests.length,2);
});

const longerPenaltyPassages = [
 'The referee points to the spot. It is a penalty for the home side after the defender brought the striker down inside the box.',
 'The captain steps up and scores the penalty. The keeper dives to his left and the ball goes into the opposite corner. The home side lead by one goal to nil.'
];
const scoredAction = 'The captain steps up and scores the penalty. The keeper dives to his left and the ball goes into the opposite corner.';
const penaltyDraft = (evidence, text = scoredAction) => ({
 kind:'key-moment', headline:'Penalty scored', significance:3, text, evidence
});
const timedPenaltyPassages = texts => texts.map((text, i) => ({text, id:'p'+i, revision:0, startMs:1000+i*8000, endMs:8000+i*8000}));

test('the Editor resolves integer reference spellings to their original excerpts without relaxing quote checks', async()=>{
 const transcripts=timedPenaltyPassages(longerPenaltyPassages);
 const first=longerPenaltyPassages[0].split('. ')[1], evidence=[{ref:1,quote:first},{ref:2,quote:scoredAction}];
 const draft=penaltyDraft(evidence,first+' '+scoredAction);
 const requests=[];
 const generate=createDeepseekCommentary({apiKey:'fixture',standard:'gist',fetchImpl:provider(draft,{supported:true},requests)});
 const result=await generate({purpose:'editor',transcripts,freshRefs:[1,2],context});
 assert.equal(result.kind,'key-moment');
 assert.equal(result.text,draft.text);
 assert.deepEqual(result.evidence,[{id:'p0',revision:0,quote:first},{id:'p1',revision:0,quote:scoredAction}]);
 assert.equal(requests.length,2);
 assert(!Object.hasOwn(result,'screen'));
});

test('the exact long live smoke fixture falls back to a complete scored penalty from fresh speech after malformed evidence', async()=>{
 const transcripts=timedPenaltyPassages(longerPenaltyPassages);
 for(const [evidence, detail] of [
  [[{ref:'1',quote:longerPenaltyPassages[0]},{ref:'2',quote:longerPenaltyPassages[1]}],'EVIDENCE_QUOTE_LIMIT'],
  [[{ref:'second',quote:scoredAction}],'EVIDENCE_SHAPE']
 ]){
  const draft=penaltyDraft(evidence);
  const requests=[];
  const generate=createDeepseekCommentary({apiKey:'fixture',standard:'gist',fetchImpl:provider(draft,{supported:true},requests)});
  const result=await generate({purpose:'editor',transcripts,freshRefs:[1,2],context});
  assert.equal(requests.length,1,'fallback makes no verifier/provider calls');
  assert.equal(result.kind,'quote');
  assert.equal(result.text,scoredAction);
  assert.equal(result.headline,'From the commentary');
  assert.deepEqual(result.evidence,[{id:'p1',revision:0,quote:scoredAction}]);
  const {usage,...post}=result;
  assert.deepEqual(validateEditorResult(post,transcripts,[1,2]),post);

  const strict=createDeepseekCommentary({apiKey:'fixture',fetchImpl:async()=>envelope(draft)});
  await assert.rejects(strict({purpose:'editor',transcripts,freshRefs:[1,2],context}),{code:'COMMENTARY_RESPONSE',safeDetail:detail});
 }
});

test('malformed drafts cannot recover a stale, replayed, conditional or denied score', async()=>{
 const lead=longerPenaltyPassages[0], scored=longerPenaltyPassages[1];
 const draft=penaltyDraft([{ref:'second',quote:scoredAction}]);
 for(const [texts,freshRefs] of [
  [[lead,scored],[1]],
  [[lead,'A replay shows the earlier penalty. '+scored],[1,2]],
  [[lead,'If the penalty stands, the home side might lead. '+scored],[1,2]],
  [[lead,scored+' The goal was disallowed.'],[1,2]],
  [[lead,scored+' The captain is later ruled offside.'],[1,2]],
  [[lead,scored+' The referee is checking the decision with VAR.'],[1,2]],
  [[lead,scored.replace('The home side lead by one goal to nil.','The home side lead by one goal to nil and the game is finished.')],[1,2]]
 ]){
  const transcripts=timedPenaltyPassages(texts);
  const generate=createDeepseekCommentary({apiKey:'fixture',standard:'gist',fetchImpl:async()=>envelope(draft)});
  await assert.rejects(generate({purpose:'editor',transcripts,freshRefs,context}),{code:'COMMENTARY_RESPONSE',safeDetail:'EVIDENCE_SHAPE'});
 }
});

test('general-programme evidence options resolve to bounded signed text for the source verifier',async()=>{
 const first='The Civic Assembly has voted to reopen the footbridge in March.';
 const second='The opening will be limited to daytime for the first two weeks.';
 const source=first+' '+second;
 const draft={...post('q2','For its first fortnight, the bridge will only open during the day.','Daytime crossings only'),notes:[]};
 const requests=[];
 const run=(body,verdict,log)=>createDeepseekCommentary({apiKey:'fixture',fetchImpl:provider(body,verdict,log)})({
  purpose:'editor',transcripts:sample(source),freshRefs:[1],context:{...context,profile:'general'},
 });
 const accepted=await run(draft,{supported:true},requests);
 const sent=JSON.parse(requests[0].body.messages[1].content).excerpts[0];
 assert.equal(sent.text,source);
 assert.deepEqual(sent.quoteChoices,{q1:first,q2:second});
 assert.deepEqual(accepted.evidence,[{id:'private-id',revision:0,quote:second}]);
 const checked=JSON.parse(requests[1].body.messages[1].content);
 assert.deepEqual(checked.quotations,[second]);
 assert.deepEqual(checked.fullPassages,[source]);
 const invalid={...draft,evidence:[{ref:'1',quote:'q3'}]};
 await assert.rejects(run(invalid,{supported:true},[]),{code:'COMMENTARY_RESPONSE',safeDetail:'UNMATCHED_QUOTE'});
 await assert.rejects(run(draft,{supported:false},[]),{code:'COMMENTARY_POLICY'});
});

test('an explicit general-programme correction retains its complete signed wording',async()=>{
 const source='Correction. The panel did not choose Bell Street Hall for the winter music series. The final vote selected Green Lane Theatre. The opening concert will still be free.';
 const overlongQuote='Correction. The panel did not choose Bell Street Hall for the winter music series. The final vote selected Green Lane Theatre.';
 const draft={...post(overlongQuote,source,'Correction'),kind:'correction',notes:[]};
 const requests=[];
 const generate=createDeepseekCommentary({apiKey:'fixture',fetchImpl:provider(draft,{supported:true},requests)});
 const result=await generate({purpose:'editor',transcripts:sample(source),freshRefs:[1],context:{...context,profile:'general'}});
 assert.equal(result.text,source);
 assert.equal(result.kind,'correction');
 assert.equal(result.significance,2);
 assert.ok(result.evidence[0].quote.length<=120);
 assert.ok(source.includes(result.evidence[0].quote));
 assert.equal(JSON.parse(requests[0].body.messages[1].content).excerpts[0].quoteChoices,undefined);
 assert.equal(requests.length,2,'the full correction is still checked against its exact signed passage');
});

test('an unsupported significant general-programme draft gets one narrower checked revision',async()=>{
 const transcripts=sample('The Assembly voted to reopen the bridge in March.');
 const first=post('q1','The Assembly voted to reopen the bridge in March and to hold a celebration.','Assembly approves a celebration');
 const revised=post('q1','The Assembly backs a March reopening for the bridge.','Assembly votes to reopen bridge');
 const replies=[first,{supported:false},revised,{supported:true}], requests=[];
 const generate=createDeepseekCommentary({apiKey:'fixture',standard:'gist',fetchImpl:async(_url,init)=>{
  requests.push(JSON.parse(init.body));return envelope(replies.shift(),{prompt_tokens:10,completion_tokens:3});
 }});
 const output=await generate({purpose:'editor',transcripts,freshRefs:[1],context:{...context,profile:'general'}});
 assert.equal(output.text,revised.text);
 assert.equal(requests.length,4);
 assert.match(requests[2].messages[0].content,/previous draft added facts outside/);
 assert.deepEqual(output.usage,{promptTokens:40,completionTokens:12});
});

test('a football chance retry requests original copy and still verifies the cited outcome',async()=>{
 const source='Morrow’s shot hits the far post. Ahmed clears the rebound.';
 const revise=['Report the fresh live chance as a key moment only if clear. Cite the outcome itself and write one paragraph of two distinct sentences in your own words.'];
 const draft={...post('q1','The upright denies Morrow. Ahmed gets the loose ball away.','Woodwork saves the defence'),kind:'key-moment',significance:3};
 for(const supported of [true,false]){
  const requests=[];
  const generate=createDeepseekCommentary({apiKey:'test',standard:'gist',fetchImpl:provider(draft,{supported},requests)});
  const pending=generate({purpose:'editor',context:{...context,revise},transcripts:sample(source),freshRefs:[1]});
  if(supported)assert.equal((await pending).text,draft.text);
  else assert.equal((await pending).text,'');
  assert.match(requests[0].body.messages[0].content,/avoid any four consecutive words/);
  const input=JSON.parse(requests[0].body.messages[1].content);
  assert.deepEqual(Object.keys(input),['excerpts']);
  assert.deepEqual(input.excerpts[0].outcomeChoices,['q1']);
  assert.equal(requests.length,2);
  assert.equal(JSON.parse(requests[1].body.messages[1].content).sources[0].quote,source);
 }
 const requests=[];
 const generate=createDeepseekCommentary({apiKey:'test',standard:'gist',fetchImpl:provider(draft,{supported:true},requests)});
 assert.equal((await generate({
  purpose:'editor',context:{...context,revise},freshRefs:[1],
  transcripts:sample('Here is the replay. Morrow’s shot hits the far post. Ahmed clears the rebound.')
 })).text,'');
 assert.equal(requests.length,0);
});

test('a signed frame strike and clearance can recover a checked outcome-first post without another model draft',async()=>{
 const text='The shot hits the far post and bounces back into play. North Town have scrambled it away before Morrow can reach the rebound.';
 const revise=['Report the fresh live chance as a key moment only if clear.'];
 for(const supported of [true,false]){
  const requests=[];
  const generate=createDeepseekCommentary({apiKey:'test',standard:'gist',fetchImpl:async(_url,init)=>{
   requests.push(JSON.parse(init.body));return envelope({supported});
  }});
  const result=generate({purpose:'editor',context:{...context,revise},transcripts:sample(text),freshRefs:[1]});
  if(supported){
   const published=await result;
   assert.equal(published.kind,'key-moment');
   assert.match(published.text,/rebounds into play off the far upright/);
   assert.ok(text.includes(published.evidence[0].quote));
  }else assert.equal((await result).text,'');
  assert.equal(requests.length,1);
  assert.equal(requests[0].max_tokens,32);
  const input=JSON.parse(requests[0].messages[1].content);
  assert.equal(input.sources[0].passage,text);
  assert.match(input.sources[0].quote,/North Town have scrambled it away/);
 }
});

test('a confirmed stop can use the adjacent signed breakthrough and exclude an older play',async()=>{
 const old={id:'old',revision:0,startMs:0,endMs:1000,text:'Fletcher takes a throw near halfway.'};
 const setup={id:'setup',revision:0,startMs:60000,endMs:68000,text:'Green beats the defender and is through on goal for Shore Town.'};
 const save={id:'save',revision:0,startMs:69000,endMs:77000,text:'The shot is saved by Aziz with both hands. Aziz holds on and there is no rebound.'};
 const revise=['Report the fresh live chance as a key moment only if clear.'];
 const requests=[];
 const generate=createDeepseekCommentary({apiKey:'test',standard:'gist',fetchImpl:async(_url,init)=>{
  requests.push(JSON.parse(init.body));return envelope({supported:true});
 }});
 const result=await generate({purpose:'editor',context:{...context,revise},transcripts:[old,setup,save],freshRefs:[3]});
 assert.equal(result.text,'Aziz makes the stop with both hands and keeps possession. Green gets beyond a defender before the save.');
 assert.deepEqual(result.evidence.map(entry=>entry.id),['save','setup']);
 assert.equal(requests.length,1);
 const input=JSON.parse(requests[0].messages[1].content);
 assert.deepEqual(input.sources.map(source=>source.passage),[setup.text,save.text]);
});
