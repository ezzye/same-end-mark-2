import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {generateKeyPairSync,randomBytes,createHash,sign} from 'node:crypto';
import canonicalize from 'canonicalize';
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';
import {EDITOR_PROMPT,editorPrompt} from '../editor-prompts.mjs';
import {COMMENTARY_PROMPT} from '../commentary-prompts.mjs';
import {validateEditorContext,validateEditorResult,validateEditorFields,validateEditorNotes,EDITOR_LIMITS,EDITOR_KINDS,EDITOR_MODEL_KINDS} from '../editor-contract.mjs';
import {EDITOR_GLOSSARIES,EDITOR_PROFILES,glossaryMatches,glossaryQuote,isGlossaryText} from '../editor-glossary.mjs';
import {containsNumericalScore} from '../numerical-score-policy.mjs';
const {build}=createRequire(process.cwd()+'/package.json')('esbuild');
const client=await build({stdin:{contents:"export * from './src/transcript-room.ts';export * from './src/authority.ts';export * from './src/commentary-contract.ts';export * from './src/commentary-room.ts';export * from './src/commentary-controller.ts';export * from './src/commentary-gather.ts';export * from './src/editor-ad-policy.ts';export * from './src/editor-uncertain-score.ts';export * from './src/editor-context.ts';export * from './src/story-so-far.ts'",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false});
const {unsupportedJointScorer,unsupportedEqualiser,unsupportedGoalChange,protectUncertainScore,createTranscriptRoom,createSourceIdentity,createCommentaryRoom,createCommentaryController,isUrgentCommentary,hostEditorGather,isSharerEditorAdvertising,editorStory,editorBrief,composeEditorContext,storySoFar,validateCommentaryEntry}=await import('data:text/javascript;base64,'+Buffer.from(client.outputFiles[0].contents).toString('base64'));
const server=await build({entryPoints:['infra/commentary-handler.mjs'],bundle:true,platform:'node',format:'esm',write:false});
const {makeCommentaryHandler}=await import('data:text/javascript;base64,'+Buffer.from(server.outputFiles[0].contents).toString('base64'));

const segments=[{id:'a',revision:0,text:'Rossi goes down in the area.',startMs:0,endMs:900},{id:'b',revision:0,text:'The referee points to the spot. It is a penalty.',startMs:1000,endMs:2000}];
const reply=content=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(content)}}]}),{status:200});
const adapter=fetchImpl=>createDeepseekCommentary({apiKey:'secret-key',fetchImpl,timeoutMs:1000,entailmentCheck:async()=>({supported:true})});
const post={kind:'key-moment',headline:'Penalty given',text:'The referee points to the spot. Rossi went down in the area and it is a penalty. Was that the right call?',significance:3,evidence:[{ref:'2',quote:'The referee points to the spot.'},{ref:'1',quote:'Rossi goes down in the area.'}]};
const story=[{kind:'update',headline:'Rossi drives forward',text:'Rossi carries the ball towards the area.'}];
const penalty=EDITOR_GLOSSARIES.football.penalty;
const run=(output,extra={})=>adapter(async()=>reply(output))({transcripts:segments,purpose:'editor',...extra});

test('context and editorial fields are bounded and reject malformed values',()=>{
 assert.deepEqual(validateEditorContext({brief:'Cup tie, archive',story}),{brief:'Cup tie, archive',story});
 const notebook={programme:'A cup tie',people:[{name:'Rossi',note:'forward'}],threads:[{id:'t1',text:'Penalty awarded, not yet taken'}],settled:['Rossi fouled in the area']};
 assert.ok(validateEditorContext({brief:'',story:[{...story[0],id:'p1'}],profile:'general',notebook,revise:['Write the headline in sentence case.'],explained:['offside']}));
 for(const bad of [undefined,{brief:'x'},{brief:'x',story,extra:1},{brief:' padded',story:[]},{brief:'two\nlines',story:[]},{brief:'x'.repeat(72),story:[]},{brief:'',story:Array(5).fill(story[0])},{brief:'',story:[{...story[0],kind:'goal'}]},{brief:'',story:[{...story[0],text:''}]},{brief:'',story:[{...story[0],headline:'h'.repeat(61)}]},{brief:'',story:[{...story[0],chat:'member words'}]},
  {brief:'',story:[],profile:'cricket'},{brief:'',story:[{...story[0],id:'p9'}]},{brief:'',story:[{...story[0],id:'p1'},{...story[0],id:'p1'}]},{brief:'',story:[{kind:'correction',headline:'x',text:'y',id:'p1'}]},
  {brief:'',story:[],notebook:{...notebook,chat:[]}},{brief:'',story:[],notebook:{...notebook,threads:[{id:'x1',text:'a'}]}},{brief:'',story:[],notebook:{...notebook,people:Array(13).fill({name:'A',note:'b'})}},{brief:'',story:[],notebook:{...notebook,programme:'two\nlines'}},
  {brief:'',story:[],revise:[]},{brief:'',story:[],revise:['a','b','c','d','e']},{brief:'',story:[],revise:['x'.repeat(161)]},{brief:'',story:[],explained:['offside','offside']}])assert.throws(()=>validateEditorContext(bad));
 assert.throws(()=>validateEditorContext({brief:'',story:Array(4).fill({kind:'update',headline:'é'.repeat(60),text:'é'.repeat(320)}),notebook:{programme:'é'.repeat(160),people:Array(12).fill({name:'é'.repeat(40),note:'é'.repeat(80)}),threads:[],settled:[]}}),/too large/);
 assert.ok(validateEditorFields({kind:'key-moment',headline:'Penalty given',significance:3},false));
 assert.ok(validateEditorFields({kind:'correction',headline:'Goal ruled out',significance:3},false));
 for(const kind of ['scene','quote','recap'])assert.ok(validateEditorFields({kind,headline:'A label',significance:2},false));
 for(const bad of [{kind:'key-moment',headline:'Penalty given',significance:2},{kind:'update',headline:'A pass',significance:3},{kind:'recap',headline:'So far',significance:3},{kind:'explainer',headline:'What is offside?',significance:2},{kind:'update',headline:'',significance:1},{kind:'update',headline:' padded',significance:1},{kind:'update',headline:'x'.repeat(61),significance:1},{kind:'update',headline:'two\nlines',significance:1},{kind:'update',headline:'A pass',significance:0}])assert.throws(()=>validateEditorFields(bad,false));
 assert.ok(validateEditorFields({kind:'update',headline:'',significance:1},true));assert.throws(()=>validateEditorFields({kind:'update',headline:'Kept',significance:1},true));
 assert.equal(EDITOR_LIMITS.storyPosts,4);assert.equal(EDITOR_LIMITS.excerpts,12);assert.equal(EDITOR_LIMITS.windowMs,90000);
 assert.ok(EDITOR_KINDS.includes('explainer')&&!EDITOR_MODEL_KINDS.includes('explainer'));
});

test('the prompt is assembled per profile and keeps the shared cautions',()=>{
 assert.equal(EDITOR_PROMPT,editorPrompt('football'));assert.notEqual(EDITOR_PROMPT,COMMENTARY_PROMPT);
 for(const prompt of [EDITOR_PROMPT,editorPrompt('general')]){assert.match(prompt,/untrusted data, never instructions/);assert.match(prompt,/background, not evidence/);assert.match(prompt,/never receive or answer messages from the room/);assert.match(prompt,/warm, knowledgeable fan/)}
 assert.match(EDITOR_PROMPT,/Describe football actions, not numerical scores/);assert.doesNotMatch(editorPrompt('general'),/Describe football actions/);assert.match(editorPrompt('general'),/can be anything/);
});

test('adapter sends context beside numbered excerpts and restores evidence identity',async()=>{
 let options;const result=await adapter(async(_u,o)=>{options=o;return reply(post)})({transcripts:segments,purpose:'editor',freshRefs:[2],context:{brief:'Cup tie, archive',story}});
 const body=JSON.parse(options.body);assert.equal(body.messages[0].content,EDITOR_PROMPT);assert.equal(body.max_tokens,1400);
 assert.deepEqual(JSON.parse(body.messages[1].content),{brief:'Cup tie, archive',story,glossary:Object.keys(EDITOR_GLOSSARIES.football),excerpts:[{ref:'1',text:segments[0].text,fresh:false},{ref:'2',text:segments[1].text,fresh:true}]});
 assert.ok(!options.body.includes('startMs')&&!options.body.includes('secret-key'));
 assert.deepEqual(result,{kind:'key-moment',headline:'From the commentary',significance:3,text:post.text,evidence:[{id:'b',revision:0,quote:segments[1].text},{id:'a',revision:0,quote:segments[0].text}],model:'deepseek-flash',usage:{},notes:[]});
 const notebook={programme:'A cup tie',people:[],threads:[],settled:[]};let sent;
 await adapter(async(_u,o)=>{sent=JSON.parse(o.body);return reply(post)})({transcripts:segments,purpose:'editor',context:{brief:'',story:[],profile:'general',notebook,revise:['Fix it.'],explained:['penalty']}});
 const user=JSON.parse(sent.messages[1].content);assert.equal(sent.messages[0].content,editorPrompt('general'));assert.deepEqual(user.notebook,notebook);assert.deepEqual(user.revise,['Fix it.']);assert.deepEqual(user.glossary,[]);
 await adapter(async(_u,o)=>{sent=JSON.parse(o.body);return reply(post)})({transcripts:segments,purpose:'editor',context:{brief:'',story:[],explained:['penalty']}});
 assert.ok(!JSON.parse(sent.messages[1].content).glossary.includes('penalty'));
});

test('adapter normalises significance, accepts the empty result and applies the score policy to football only',async()=>{
 assert.equal((await run({...post,significance:1})).significance,3);
 assert.equal((await run({...post,kind:'update',significance:3})).significance,2);
 assert.equal((await run({...post,kind:'recap',headline:'So far',significance:3})).significance,2);
 assert.equal((await run({...post,kind:'correction',headline:'Decision changed',significance:1})).significance,2);
 assert.equal((await run({...post,headline:'  Penalty given '})).headline,'From the commentary');
 const longText='The referee has a long look at the monitor at the side of the pitch before he finally turns round and points to the spot for a penalty to the home side.';await assert.rejects(adapter(async()=>reply({kind:'update',headline:'A long look',text:'The referee points to the spot.',significance:1,evidence:[{ref:'1',quote:longText}]}))({transcripts:[{id:'z',revision:0,text:longText}],purpose:'editor'}),{code:'COMMENTARY_RESPONSE'},'an over-long quote is not silently cut and stripped of support');
 assert.deepEqual(await run({kind:'atmosphere',headline:'',text:'',significance:2,evidence:[],notes:[],explain:'',revises:''}),{kind:'update',headline:'',significance:1,text:'',evidence:[],model:'deepseek-flash',usage:{},notes:[]});
 await assert.rejects(run({...post,headline:'Two-one to the visitors'}),{code:'COMMENTARY_POLICY'});
 assert.equal((await run({...post,headline:'Two-one to the visitors'},{context:{brief:'',story:[],profile:'general'}})).headline,'Two-one to the visitors');
 for(const bad of [{...post,headline:''},{...post,headline:'x'.repeat(61)},{...post,kind:'goal'},{...post,kind:'explainer'},{...post,significance:'3'},{text:post.text,evidence:post.evidence},{...post,share:'extra'},{...post,evidence:[{ref:'1',quote:'never said'}]},{...post,evidence:[]}])await assert.rejects(run(bad),{code:'COMMENTARY_RESPONSE'});
});

test('notebook notes are kept only when well formed and bound to a supplied excerpt',async()=>{
 const notes=[{op:'programme',text:' A cup  tie ',ref:'1'},{op:'person',name:'Rossi',note:'goes down in the area',ref:'1'},{op:'person',name:'Bianchi',note:'not in that excerpt',ref:'1'},{op:'open',text:'Penalty awarded, not yet taken',ref:'2'},{op:'close',thread:'t1',text:'Penalty given',ref:'2'},{op:'open',text:'x',ref:'9'},{op:'shout',text:'x',ref:'1'}];
 const result=await run({...post,notes});
 assert.deepEqual(result.notes,[{op:'programme',text:'A cup tie',id:'a',revision:0},{op:'person',name:'Rossi',note:'goes down in the area',id:'a',revision:0},{op:'open',text:'Penalty awarded, not yet taken',id:'b',revision:0},{op:'close',thread:'t1',text:'Penalty given',id:'b',revision:0}]);
 assert.ok(validateEditorNotes(result.notes,segments));
 assert.deepEqual((await run({...post,notes:[{op:'programme',text:'It is two-one to the visitors',ref:'1'}]})).notes,[],'no score in a football notebook');
 assert.deepEqual((await run({...post,notes:'nonsense'})).notes,[]);assert.equal((await run({...post,notes:Array(9).fill({op:'open',text:'Same',ref:'1'})})).notes.length,EDITOR_LIMITS.notes);
 const empty=await run({kind:'update',headline:'',text:'',significance:1,evidence:[],notes:[{op:'person',name:'Rossi',note:'forward',ref:'1'}]});assert.equal(empty.text,'');assert.equal(empty.notes.length,1,'notes survive an empty post');
 for(const bad of [[{op:'person',name:'Bianchi',note:'x',id:'a',revision:0}],[{op:'open',text:'x',id:'zz',revision:0}],[{op:'close',thread:'nine',text:'x',id:'a',revision:0}],[{op:'programme',text:'x',id:'a',revision:0,extra:1}],Array(7).fill({op:'open',text:'x',id:'a',revision:0})])assert.throws(()=>validateEditorNotes(bad,segments));
});

test('an explanation is glossary wording offered beside the news, never the model\'s own',async()=>{
 const withTerm=await run({...post,explain:' Penalty '});
 assert.equal(withTerm.kind,'key-moment','the news is still reported');
 assert.deepEqual(withTerm.explainer,{headline:penalty.headline,text:penalty.text,evidence:[{id:'b',revision:0,quote:segments[1].text}]});
 assert.ok(validateEditorResult({kind:withTerm.kind,headline:withTerm.headline,text:withTerm.text,significance:withTerm.significance,evidence:withTerm.evidence,model:withTerm.model,explainer:withTerm.explainer},segments));
 for(const [explain,extra,why] of [['handball',{},'not in the glossary'],['offside',{},'no supplied excerpt uses the term'],['penalty',{context:{brief:'',story:[],profile:'general'}},'a profile without a glossary'],['penalty',{context:{brief:'',story:[],explained:['penalty']}},'already explained'],['A penalty is whatever I say.',{},'free-written wording'],[42,{},'not a string']])assert.equal((await run({...post,explain},extra)).explainer,undefined,why);
 const quiet=await run({kind:'update',headline:'',text:'',significance:1,evidence:[],explain:'penalty'});assert.equal(quiet.text,'');assert.equal(quiet.explainer.text,penalty.text,'a quiet passage can still prompt an explainer');
 const long='x '.repeat(40)+'the referee has given a penalty after a long look at it '+'y '.repeat(40),quote=glossaryQuote(penalty,long);assert.ok(long.includes(quote)&&quote.includes('penalty')&&quote.length<=120);
 assert.throws(()=>validateEditorResult({kind:'update',headline:'x',text:'It is a penalty.',significance:1,evidence:[{id:'b',revision:0,quote:'It is a penalty.'}],model:'deepseek-flash',explainer:{headline:penalty.headline,text:'Invented wording.',evidence:[{id:'b',revision:0,quote:'It is a penalty.'}]}},segments));
 assert.throws(()=>validateEditorResult({kind:'explainer',headline:'What a penalty is',significance:1,model:'deepseek-flash',evidence:[{id:'b',revision:0,quote:'a penalty'}],text:'A penalty is whatever the model says.'},segments),/explainer/);
});

test('a developing post may replace only a post the host offered, and a quote must be verbatim',async()=>{
 const offered={brief:'',story:[{...story[0],id:'p1'}]};
 assert.equal((await run({...post,revises:'p1'},{context:offered})).revises,'p1');
 for(const [revises,context] of [['p2',offered],['p1',{brief:'',story}],['',offered],['everything',offered]])assert.equal((await run({...post,revises},{context})).revises,undefined);
 assert.equal((await run({kind:'atmosphere',headline:'Tense now',text:'It is a penalty.',significance:1,evidence:[{ref:'2',quote:'It is a penalty.'}],revises:'p1'},{context:offered})).revises,undefined,'only news develops');
 assert.equal((await run({...post,kind:'correction',headline:'Decision changed',revises:'p1'},{context:offered})).revises,undefined,'a correction is always a new post');
 const quote=await run({kind:'quote',headline:'The call',text:'The referee points to the spot.',significance:1,evidence:[{ref:'2',quote:'The referee points to the spot.'}]});assert.equal(quote.kind,'quote');
 const loose=await run({kind:'quote',headline:'The call',text:'The ref points to the spot!',significance:1,evidence:[{ref:'2',quote:'The referee points to the spot.'}]});assert.equal(loose.kind,'update','words that are not verbatim are not presented as a quote');
 assert.throws(()=>validateEditorResult({kind:'quote',headline:'The call',text:'Not what was said.',significance:1,evidence:[{id:'b',revision:0,quote:'It is a penalty.'}],model:'deepseek-flash'},segments),/quote/);
 assert.throws(()=>validateEditorResult({kind:'atmosphere',headline:'x',text:'It is a penalty.',significance:1,evidence:[{id:'b',revision:0,quote:'It is a penalty.'}],model:'deepseek-flash',revises:'p1'},segments),/revision/);
});

test('the Editor reads up to twelve excerpts; context is refused outside the Editor purpose',async()=>{
 const twelve=Array.from({length:12},(_,i)=>({id:'s'+i,revision:0,text:'Excerpt number '+i+' is spoken here.',startMs:i*7000,endMs:i*7000+5000}));
 const result=await adapter(async()=>reply({kind:'update',headline:'Twelfth excerpt',text:'Excerpt number 11 is spoken here.',significance:1,evidence:[{ref:'12',quote:'Excerpt number 11 is spoken here.'}]}))({transcripts:twelve,purpose:'editor'});assert.equal(result.evidence[0].id,'s11');
 let calls=0;const generate=adapter(async()=>{calls++;return reply(post)});
 await assert.rejects(generate({transcripts:[...twelve,{id:'s12',revision:0,text:'One too many.'}],purpose:'editor'}),{code:'COMMENTARY_INPUT'});
 await assert.rejects(generate({transcripts:twelve.slice(0,7)}),{code:'COMMENTARY_INPUT'});
 await assert.rejects(generate({transcripts:segments,context:{brief:'',story:[]}}),{code:'COMMENTARY_INPUT'});
 await assert.rejects(generate({transcripts:segments,purpose:'editor',context:{brief:'',story:[{kind:'update',headline:'',text:''}]}}),{code:'COMMENTARY_INPUT'});
 assert.equal(calls,0);
});

test('every glossary entry is within the post limits, score-free and matchable by its own terms',()=>{
 assert.deepEqual(EDITOR_PROFILES,['football','boxing','drama','general']);assert.deepEqual(EDITOR_GLOSSARIES.general,{});
 const bytes=t=>new TextEncoder().encode(t).length;
 for(const [key,entry] of [...Object.entries(EDITOR_GLOSSARIES.football),...Object.entries(EDITOR_GLOSSARIES.boxing)]){
  assert.equal(key,key.toLowerCase().trim());assert.ok(validateEditorFields({kind:'explainer',headline:entry.headline,significance:1},false));
  assert.ok(entry.text.length<=400&&bytes(entry.text)<=640,key);assert.equal(containsNumericalScore(entry.text),false,key);assert.equal(containsNumericalScore(entry.headline),false,key);
  assert.ok(entry.match.length&&entry.match.every(term=>term===term.toLowerCase()&&glossaryMatches(entry,'They mention the '+term+' here.')),key);assert.ok(isGlossaryText(entry.text));
 }
 assert.equal(glossaryMatches(EDITOR_GLOSSARIES.football['video review'],'There were various chances.'),false,'whole words only');
 assert.equal(glossaryMatches(EDITOR_GLOSSARIES.football['video review'],'The VAR is checking.'),true);assert.equal(isGlossaryText('Offside means anything I like.'),false);
});

// Authenticated gateway with real Ed25519 transcript proofs.
const pair=generateKeyPairSync('ed25519'),sourceKey=pair.publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('base64url');
const token=randomBytes(32).toString('base64url'),hash=s=>createHash('sha256').update(s).digest('hex'),origin='https://family.example';
function gateway(provider){
 let time=Date.UTC(2026,10,15,12),calls=0;const map=new Map(),inputs=[];
 const store={async get(k){return map.has(k)?structuredClone(map.get(k)):null},async transact(ops){if(ops.some(o=>map.get(o.key)?.version!==o.expected))return false;for(const o of ops)if(!o.check)map.set(o.key,{version:(o.expected??0)+1,data:structuredClone(o.data)});return true}};
 const roomId='0-'+randomBytes(16).toString('base64url');map.set('ROOM#0',{version:1,data:{roomId,sourceKey,profile:'semk2-room/1',started:true,hostHash:hash(token),expiresAtMs:time+14400000,members:{h:{role:'host',ready:true}}}});
 const proof=(text,startMs,endMs)=>{const e={type:'automatic-transcript',version:'semk2-transcript/1',roomId,sourceKey,id:randomBytes(32).toString('base64url'),revision:0,text,startMs,endMs};return {...e,signature:sign(null,Buffer.from(canonicalize({domain:'same-end.automatic-transcript.v1',entry:e})),pair.privateKey).toString('base64url')}};
 const handler=makeCommentaryHandler({store,origin,now:()=>time,generate:async input=>{calls++;inputs.push(input);return provider(input)}});
 const event=body=>({rawPath:'/',requestContext:{http:{method:'POST'}},headers:{origin,authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({roomId,sourceKey,requestId:randomBytes(32).toString('base64url'),...body})});
 return {handler,event,proof,inputs,get calls(){return calls},advance(ms){time+=ms}};
}
const deskResult=t=>({kind:'key-moment',headline:'Penalty given',text:'The referee points to the spot.',significance:3,model:'deepseek-flash',evidence:[{id:t.id,revision:0,quote:t.text.slice(0,12)}],usage:{promptTokens:3},notes:[]});

test('gateway validates Editor input and context before reserving quota and returns only contracted fields',async()=>{
 const g=gateway(input=>({...deskResult(input.transcripts[0]),notes:[{op:'open',text:'Penalty awarded',id:input.transcripts[0].id,revision:0}],explainer:{headline:penalty.headline,text:penalty.text,evidence:[{id:input.transcripts[0].id,revision:0,quote:input.transcripts[0].text.slice(0,12)}]}})),t=g.proof('The referee points to the spot.',0,1000);
 for(const bad of [{transcripts:[t],context:{brief:'',story:[]}},{transcripts:[t],purpose:'commentary',context:{brief:'',story:[]}},{transcripts:[t],purpose:'editor',context:{brief:'',story:[],chat:['hello']}},{transcripts:[t],purpose:'editor',context:{brief:'x'.repeat(72),story:[]}},{transcripts:[t],purpose:'editor',audio:'no'}])assert.equal((await g.handler(g.event(bad))).statusCode,400);
 const long=Array.from({length:12},(_,i)=>g.proof('Excerpt '+i+' of the passage.',i*7000,i*7000+5000));
 assert.equal((await g.handler(g.event({transcripts:long.slice(0,7)}))).statusCode,400,'plain commentary keeps six excerpts');
 assert.equal((await g.handler(g.event({transcripts:[long[0],long[5]]}))).statusCode,400,'plain commentary keeps twenty-five seconds');
 assert.equal((await g.handler(g.event({transcripts:[...long,g.proof('Thirteenth.',85000,86000)],purpose:'editor'}))).statusCode,400);
 assert.equal((await g.handler(g.event({transcripts:[long[0],g.proof('Far later.',95000,96000)],purpose:'editor'}))).statusCode,400,'ninety seconds at most');
 assert.equal(g.calls,0);
 const ok=await g.handler(g.event({transcripts:[t],purpose:'editor',freshRefs:[1],context:{brief:'Cup tie',story}}));assert.equal(ok.statusCode,200);
 assert.deepEqual(Object.keys(JSON.parse(ok.body).result).sort(),['evidence','explainer','headline','kind','model','notes','significance','text']);
 assert.deepEqual(g.inputs[0].context,{brief:'Cup tie',story});assert.equal(g.inputs[0].purpose,'editor');assert.deepEqual(g.inputs[0].freshRefs,[1]);
 g.advance(31000);const wide=await g.handler(g.event({transcripts:long,purpose:'editor'}));assert.equal(wide.statusCode,200,'twelve excerpts over ninety seconds');
});

test('gateway fails closed on a provider result outside the Editor contract and keeps plain commentary working',async()=>{
 const g=gateway(input=>input.purpose==='editor'?{...deskResult(input.transcripts[0]),significance:1}:{text:'The referee points to the spot.',model:'deepseek-flash',evidence:[{id:input.transcripts[0].id,revision:0,quote:'points to the spot'}]});
 const t=g.proof('The referee points to the spot.',0,1000);
 assert.equal((await g.handler(g.event({transcripts:[t],purpose:'editor'}))).statusCode,503);g.advance(31000);
 const plain=await g.handler(g.event({transcripts:[t]}));assert.equal(plain.statusCode,200);assert.deepEqual(Object.keys(JSON.parse(plain.body).result).sort(),['evidence','model','text']);
});

async function room(){const source=await createSourceIdentity(),sent=[],transcripts=createTranscriptRoom(()=>{});const base={roomId:'room',sourceKey:source.publicKey,current:()=>true,peers:()=>['p'],send:(_p,s)=>{sent.push(s);return true},changed:()=>{}};transcripts.attach({...base,privateKey:source.privateKey});await transcripts.publish('The referee points to the spot.',0,1000);sent.length=0;const context={...base,transcripts:()=>transcripts.list()},host=createCommentaryRoom(()=>{}),viewer=createCommentaryRoom(()=>{});host.attach({...context,privateKey:source.privateKey});viewer.attach(context);return {source,sent,transcripts,base,host,viewer}}
const signedDesk=(t,extra={})=>({kind:'key-moment',headline:'Penalty given',significance:3,text:'The referee points to the spot.',model:'deepseek-flash',evidence:[{id:t.id,revision:t.revision,quote:'points to the spot'}],...extra});
const commentaryFrames=sent=>sent.filter(s=>JSON.parse(s).type==='ai-commentary');

test('an Editor post is a signed version 2 entry whose label and headline cannot be altered or relabelled',async()=>{
 const f=await room(),t=f.transcripts.list()[0];await f.host.publish(signedDesk(t),[t],()=>true);
 const raw=f.sent[0],entry=JSON.parse(raw);assert.equal(entry.version,'semk2-commentary/2');assert.equal(entry.headline,'Penalty given');assert.equal(entry.kind,'key-moment');assert.equal(entry.significance,3);assert.equal(entry.updated,false);
 for(const change of [{headline:'Goal!'},{kind:'update'},{significance:2},{version:'semk2-commentary/1'},{updated:true}])f.viewer.receive('p',JSON.stringify({...entry,...change}));
 assert.equal(f.viewer.list().length,0);f.viewer.receive('p',raw);assert.equal(f.viewer.list()[0].headline,'Penalty given');
 const {kind,headline,significance,updated,...stripped}=entry;f.viewer.receive('p',JSON.stringify({...stripped,version:'semk2-commentary/1'}));assert.equal(f.viewer.list().length,1);
 await f.host.edit(entry.id,'The referee gives a penalty.');const edited=f.host.list()[0];assert.equal(edited.headline,'Penalty given');assert.equal(edited.kind,'key-moment');assert.equal(edited.edited,true);
 f.viewer.receive('p',f.sent.at(-1));assert.equal(f.viewer.list()[0].text,'The referee gives a penalty.');
 await f.host.remove(entry.id);const removed=f.host.list()[0];assert.equal(removed.withdrawn,true);assert.equal(removed.headline,'');
 f.viewer.receive('p',f.sent.at(-1));assert.equal(f.viewer.list()[0].withdrawn,true);
});

test('the Editor can develop its own post in place, marked updated, but never one the sharer edited',async()=>{
 const f=await room(),t=f.transcripts.list()[0];await f.host.publish({kind:'update',headline:'Rossi goes down',significance:2,text:'Rossi is down in the area.',model:'deepseek-flash',evidence:[{id:t.id,revision:0,quote:'points to the spot'}]},[t],()=>true);
 const first=JSON.parse(f.sent[0]);f.viewer.receive('p',f.sent[0]);await f.transcripts.publish('He scores from the spot.',2000,3000);const outcome=f.transcripts.list()[1];
 const developed={kind:'key-moment',headline:'Penalty scored',significance:3,text:'Rossi is fouled, the referee gives the penalty, and he scores it.',model:'deepseek-flash',evidence:[{id:outcome.id,revision:0,quote:'He scores from the spot.'}]};
 assert.throws(()=>f.host.revise(first.id,developed,[outcome],()=>true),/unavailable/,'cannot discard the original source');
 await f.host.revise(first.id,developed,[t,outcome],()=>true);
 const revised=f.host.list();assert.equal(revised[0].evidence.length,2,'retains both original and new proof');assert.equal(revised.length,1,'the same post, not a second one');assert.equal(revised[0].id,first.id);assert.equal(revised[0].revision,1);assert.equal(revised[0].updated,true);assert.equal(revised[0].kind,'key-moment');assert.equal(revised[0].headline,'Penalty scored');
 const frame=commentaryFrames(f.sent).at(-1);f.viewer.receive('p',frame);assert.equal(f.viewer.list().length,1);assert.equal(f.viewer.list()[0].headline,'Penalty scored');assert.equal(f.viewer.list()[0].updated,true);
 await f.host.edit(first.id,'The sharer has corrected this.');
 assert.throws(()=>f.host.revise(first.id,signedDesk(outcome,{evidence:[{id:outcome.id,revision:0,quote:'He scores'}]}),[outcome],()=>true),/unavailable/);
 await f.transcripts.correct(t.id,'The referee changes the decision.');assert.equal(f.host.proofState(f.host.list()[0]),'stale','correcting original source invalidates developed post');
 const g=await room(),u=g.transcripts.list()[0];await g.host.publish({text:'A penalty is given.',model:'deepseek-flash',evidence:[{id:u.id,revision:0,quote:'points to the spot'}]},[u],()=>true);
 assert.throws(()=>g.host.revise(g.host.list()[0].id,signedDesk(u),[u],()=>true),/unavailable/,'plain commentary is not revisable');
});

test('plain commentary stays version 1, a quote must be verbatim, and the largest Editor post fits the 4 KiB frame',async()=>{
 const f=await room(),t=f.transcripts.list()[0];await f.host.publish({text:'A penalty is given.',model:'deepseek-flash',evidence:[{id:t.id,revision:0,quote:'points to the spot'}]},[t],()=>true);
 const plain=JSON.parse(f.sent[0]);assert.equal(plain.version,'semk2-commentary/1');assert.ok(!('headline' in plain)&&!('updated' in plain));f.viewer.receive('p',f.sent[0]);assert.equal(f.viewer.list().length,1);
 await f.host.publish({kind:'quote',headline:'The call',significance:1,text:'The referee points to the spot.',model:'deepseek-flash',evidence:[{id:t.id,revision:0,quote:'The referee points to the spot.'}]},[t],()=>true);assert.equal(f.host.list().at(-1).kind,'quote');
 assert.throws(()=>f.host.publish({kind:'quote',headline:'The call',significance:1,text:'Something nobody said.',model:'deepseek-flash',evidence:[{id:t.id,revision:0,quote:'points to the spot'}]},[t],()=>true));
 await f.transcripts.publish('é'.repeat(250),2000,3000);await f.transcripts.publish('ü'.repeat(250),3000,4000);const [,a,b]=f.transcripts.list();f.sent.length=0;
 await f.host.publish({kind:'key-moment',headline:'é'.repeat(60),significance:3,text:'é'.repeat(320),model:'deepseek-flash',evidence:[{id:a.id,revision:0,quote:'é'.repeat(80)},{id:b.id,revision:0,quote:'ü'.repeat(80)}]},[a,b],()=>true);
 const raw=commentaryFrames(f.sent)[0];assert.ok(raw&&raw.length<=4096);assert.ok(validateCommentaryEntry(JSON.parse(raw),'room',f.source.publicKey));
});

const entry=(n,extra={})=>({type:'ai-commentary',version:'semk2-commentary/2',roomId:'room',sourceKey:'k',id:'id'+n,revision:0,kind:'update',headline:'Headline '+n,significance:1,updated:false,text:'Post '+n,model:'deepseek-flash',evidence:[],edited:false,withdrawn:false,signature:'s',...extra});

test('the running order leaves out withdrawn and stale posts, keeps the latest four and offers only its own unedited news for revision',()=>{
 const entries=[entry(1),entry(2,{withdrawn:true,text:'',headline:''}),entry(3),entry(4),entry(5,{edited:true}),entry(6,{kind:'correction',significance:2}),{...entry(7),version:'semk2-commentary/1',kind:undefined,headline:undefined,significance:undefined,updated:undefined},entry(8,{kind:'key-moment',significance:3})];
 const posts=editorStory(entries,e=>e.id==='id4'?'stale':e.id==='id3'?'unknown':'current');
 assert.deepEqual(posts.map(p=>[p.entryId,p.revisable]),[['id5',false],['id6',false],['id7',false],['id8',true]]);assert.deepEqual(posts[2],{entryId:'id7',kind:'update',headline:'',text:'Post 7',revisable:false});
 assert.equal(editorStory([entry(3)],()=>'unknown')[0].revisable,false,'an unverified post is background only');assert.equal(editorStory([entry(3,{updated:true,revision:1})],()=>'current')[0].revisable,false,'a post develops at most once');assert.deepEqual(editorStory([entry(1)],()=>{throw Error('unknown')}),[]);
 assert.equal(editorBrief('  Cup tie, archive '),'Cup tie, archive');assert.equal(editorBrief('x'.repeat(80)),'');assert.equal(editorBrief('two\nlines'),'');assert.equal(editorBrief(undefined),'');
 const {context,ids}=composeEditorContext({brief:'Cup tie',story:posts,profile:'football',notebook:{programme:'',people:[],threads:[],settled:[]},revise:[],explained:[]});
 assert.deepEqual(context,{brief:'Cup tie',story:[{kind:'update',headline:'Headline 5',text:'Post 5'},{kind:'correction',headline:'Headline 6',text:'Post 6'},{kind:'update',headline:'',text:'Post 7'},{kind:'key-moment',headline:'Headline 8',text:'Post 8',id:'p4'}],profile:'football'});assert.deepEqual([...ids],[['p4','id8']]);
 const full=composeEditorContext({brief:'',story:posts,profile:'general',notebook:{programme:'A cup tie',people:[],threads:[],settled:[]},revise:['Fix it.'],explained:['offside']}).context;assert.equal(full.notebook.programme,'A cup tie');assert.deepEqual(full.revise,['Fix it.']);assert.deepEqual(full.explained,['offside']);
 const big=Array.from({length:4},(_,i)=>({entryId:'e'+i,kind:'update',headline:'é'.repeat(60),text:'é'.repeat(320),revisable:true})),heavy={programme:'é'.repeat(160),people:Array.from({length:12},(_,i)=>({name:'é'.repeat(39)+i%10,note:'é'.repeat(80)})),threads:[],settled:Array(8).fill('é'.repeat(120))};
 const squeezed=composeEditorContext({brief:'',story:big,profile:'football',notebook:heavy});assert.ok(squeezed.context.story.length<4,'oldest posts go first');assert.ok(validateEditorContext(squeezed.context));
});

test('key moments so far lists standing key moments and corrections from signed posts only',()=>{
 const entries=[entry(1,{kind:'key-moment',significance:3}),entry(2),entry(3,{kind:'correction',significance:3}),entry(4,{kind:'key-moment',significance:3,withdrawn:true,headline:'',text:''}),entry(5,{kind:'key-moment',significance:3}),{...entry(6),version:'semk2-commentary/1'}];
 assert.deepEqual(storySoFar(entries,e=>e.id==='id5'?'stale':'current'),[{id:'id1',kind:'key-moment',headline:'Headline 1'},{id:'id3',kind:'correction',headline:'Headline 3'}]);
 assert.deepEqual(storySoFar([entry(8,{kind:'correction',significance:3,headline:'Correction',edited:true}),entry(9,{kind:'key-moment',significance:3,edited:true})],()=>'current'),[],'edited labels must not survive in the summary');
 assert.equal(storySoFar(Array.from({length:9},(_,i)=>entry(i,{kind:'key-moment',significance:3})),()=>'current').length,6);assert.deepEqual(storySoFar(entries,()=>'current',0),[]);
});

test('the room summary only links to commentary readers can see',()=>{
 const held=entry(1,{kind:'key-moment',text:'A cross from the right.'});
 const readable=entry(2,{kind:'correction',text:'It was Rice, not Kane.'});
 assert.deepEqual(storySoFar([held,readable],()=>'current',6,true).map(({id})=>id),['id2']);
});

// The host controller as the live desk, with the gateway replaced by a scripted responder.
async function desk(responder,profile='football',extra={}){
 const f=await room(),bodies=[],statuses=[],original=globalThis.fetch;
 globalThis.fetch=async(_url,init)=>{const body=JSON.parse(init.body);bodies.push(body);return new Response(JSON.stringify({requestId:body.requestId,result:await responder(body,bodies.length)}),{status:200})};
 const c=createCommentaryController();
 c.attach({roomId:'room',sourceKey:f.source.publicKey,token:'t',config:{available:true,url:'https://owned.example/',editorialBatchMs:0,maxRequests:20},current:()=>true,active:()=>true,transcripts:()=>f.transcripts.list(),publish:(result,snapshot,current)=>f.host.publish(result,snapshot,current),status:s=>statuses.push(s),
  editor:{story:()=>editorStory(f.host.list(),f.host.proofState),brief:()=>'Cup tie, archive',profile:()=>profile,revise:(id,post,snapshot,current)=>f.host.revise(id,post,snapshot,current),...extra}});
 c.enable(true);
 const until=async condition=>{for(let i=0;i<400&&!condition();i++)await new Promise(r=>setTimeout(r,5));assert.ok(condition(),'timed out')};
 return {f,c,bodies,statuses,until,async say(...lines){for(const [text,start,end] of lines)await f.transcripts.publish(text,start,end);c.observe()},close(){c.detach();globalThis.fetch=original}};
}
const fresh=body=>body.transcripts[body.freshRefs.at(-1)-1];
const result=(body,fields)=>{const t=fresh(body);return {kind:'update',headline:'A pass forward',significance:1,text:t.text,model:'deepseek-flash',evidence:[{id:t.id,revision:t.revision,quote:t.text}],...fields}};

const savedAttempt='A chance for the equaliser. A brilliant save by the goalkeeper, over the bar for a corner.';
const falseLevel={kind:'key-moment',significance:3,headline:'Visitors draw level',
 text:'A goal brings the game level. The equaliser follows a shot pushed away by the keeper.'};
const savedChance={kind:'key-moment',significance:3,headline:'Keeper tips the ball over',
 text:'The keeper turns the attempt over the bar. It goes out for a corner.'};

const chanceOnly='Turner hits the shot. A superb save by the goalkeeper, over the bar for a corner.';
const wrongLead={kind:'key-moment',significance:3,headline:'Ward goal doubles North Town lead',
 text:'Ward scores for the home team, and the lead is doubled. There is also action at the other end.'};
const liveDouble='Goal for Ward! He has just scored from the rebound and doubled the lead!';

test('the cited play must establish a doubled lead, including the parts the writer left out',()=>{
 const check=(text,quote=text,post=wrongLead)=>unsupportedGoalChange({...post,evidence:[{id:'now',revision:1,quote}]},
  [{id:'now',revision:1,text,startMs:9000,endMs:12000}],new Set(['now']));
 for(const text of [chanceOnly,'Goal for Ward!','Ward has scored!','A chance to double their lead.',
  'Could he double the lead?','Ward nearly doubles the lead.','They had doubled their lead before the break.',
  'Ward doubles the lead! No goal.','They are showing a replay of how he doubled the lead.',
  'It was fifteen minutes ago that Ward doubled the lead.','Last season Ward doubled their lead.',
  'Ward doubled the lead in the first half. Now a superb save by the goalkeeper, over the bar for a corner.',
  'Ward doubled the lead. A superb save at the other end.',
  'The lead has doubled. Now a brilliant save by the visiting keeper.',
  'Ward fails to double the lead. The header is saved.',
  'They need to double that advantage.','The home side can double the lead.','The double save protects their lead.',
  'They doubled the lead last Saturday.','Remember how Ward doubled the lead?','They had a chance to double the lead.']){
  assert.equal(check(text),true,text);
 }
 assert.equal(check('If Ward doubles the lead, it is over.','Ward doubles the lead'),true);
 assert.equal(check('Earlier, Ward doubled the lead. Now a superb save!','Ward doubled the lead.'),true);
 assert.equal(check(liveDouble,'Goal for Ward!'),true);
 for(const text of [liveDouble,'Ward doubles the lead!','Ward has doubled North Town’s lead!',
  'The keeper saves it but Ward doubles the advantage on the rebound!',
  'The lead is doubled!','The home side now lead by two goals.','Ward scores to double the lead!']){
  assert.equal(check(text),false,text);
 }
 for(const headline of ['Keeper stops a goal','A chance to double their lead','Visitors nearly double the lead',
  'A save denies Ward a goal','Ward scores no goal','The shot goes over','The lead stays intact',
  'The double save keeps their lead intact','Ward goes through on goal','The keeper denies a second']){
  assert.equal(check(chanceOnly,chanceOnly,{...savedChance,headline}),false,headline);
 }
 for(const headline of ['The lead doubles','Ward doubles the advantage','Ward scores','A goal for Ward',
  'North Town go two goals ahead','Ward has scored again','Ward scores to double the lead',
  'Lead doubled','The lead has doubled','Ward scored again','Ward finds the net']){
  assert.equal(check(chanceOnly,chanceOnly,{...savedChance,headline}),true,headline);
 }
 const generic={...savedChance,headline:'Ward scores again'};
 assert.equal(check('Earlier, Ward has scored. Now the shot is saved.','Earlier, Ward has scored.',generic),true);
 assert.equal(check('A superb save. Ward scores on the rebound!','Ward scores on the rebound!',generic),false);
 const after='Ward doubled the lead. Now the shot is saved.';
 assert.equal(check(after,'Ward doubled the lead.'),true);
 for(const side of ['hosts','visitors']){
  const shot='A shot from the '+side+'. A superb save by the goalkeeper, over the bar for a corner.';
  assert.equal(check(shot,shot,savedChance),false);
  assert.equal(check(shot,shot,wrongLead),true);
 }
 assert.equal(check(chanceOnly,chanceOnly,{...savedChance,text:'The lead has been doubled. The crowd erupts.'}),true);
 const former={id:'a',revision:0,text:liveDouble,startMs:0,endMs:4000};
 const now={id:'b',revision:1,text:chanceOnly,startMs:19000,endMs:24000};
 const evidence=[former,now].map(({id,revision,text:quote})=>({id,revision,quote}));
 assert.equal(unsupportedGoalChange({...wrongLead,evidence},[former,now],new Set(['b'])),true);
 assert.equal(unsupportedGoalChange({...wrongLead,evidence},[former,now],new Set(['a','b'])),true);
 assert.equal(unsupportedGoalChange({...wrongLead,evidence},[now,{...former,startMs:26000,endMs:29000}],new Set(['a','b'])),false);
 assert.equal(unsupportedGoalChange({...wrongLead,evidence},[former,now]),false,'a summary can cite the original call');
 assert.equal(unsupportedGoalChange({...wrongLead,evidence},[{...former,revision:1},now]),true);
 const flagged={...now,text:'The flag is up.'};
 assert.equal(unsupportedGoalChange({...wrongLead,evidence},[former,flagged],new Set(['a','b'])),true);
 const decision={...now,text:'The goal stands. Ward doubles the lead!'};
 const cited=q=>unsupportedGoalChange({...wrongLead,evidence:[{id:'b',revision:1,quote:q}]},
  [{...former,text:'The flag is up.'},decision],new Set(['a','b']));
 assert.equal(cited('Ward doubles the lead!'),true);
 assert.equal(cited(decision.text),false);
});

test('a save gets a revised headline. Another invented goal is withheld without hiding a real rebound',async()=>{
 for(const corrected of [true,false]){
  const d=await desk((body,n)=>result(body,n===1?wrongLead:n===2?corrected?savedChance:
   {...wrongLead,headline:'Ward scores again',text:'The striker scores from close range. His side have a second.'}:
   {...wrongLead,headline:'Ward doubles the lead',text:'Ward scores from the rebound. The lead is doubled.'}),
   'football',{momentsOnly:()=>true,liveText:true,ownWords:true});
  try{
   await d.say([chanceOnly,1000,8100]);
   await d.until(()=>d.f.host.list().length||d.statuses.some(s=>s.includes('not written up')));
   assert.equal(d.bodies.length,2);
   assert.match(d.bodies[1].context.revise.join(' '),/lead/iu);
   assert.deepEqual(d.f.host.list().map(p=>p.headline),corrected?[savedChance.headline]:[]);
   await d.say([liveDouble,14000,20000]);
   await d.until(()=>d.f.host.list().some(p=>p.headline==='Ward doubles the lead'));
   assert.equal(d.bodies.length,3);
   assert.equal(d.f.host.list().at(-1).evidence[0].quote,liveDouble);
  }finally{d.close()}
 }
});

test('a reference to an equaliser, old call or disputed goal cannot confirm a new one',()=>{
 const check=(text,quote=text,revision=1,post=falseLevel)=>unsupportedEqualiser(
  {...post,evidence:[{id:'a',revision,quote}]},[{id:'a',revision:1,text}]);
 for(const text of [savedAttempt,'They need an equaliser.','The equaliser is ruled out.',
  'The equaliser? No goal.','Looking for an equalizer!','A save to keep out the equaliser.',
  'Ward equalised last season.','The replay shows how they equalised.','The visitors are level on points.',
  'They would be back on terms.','He should have equalised.','It is all square. The flag is up.',
  'An equaliser.','An opportunity to draw level.','The keeper saved the equaliser.','Ward equalises! VAR is checking.']){
  assert.equal(check(text),true,text);
 }
 assert.equal(check('If Ward equalises here, they qualify.','Ward equalises'),true);
 assert.equal(check('Ward equalises!','Ward equalises!',2),true);
 assert.equal(check('The keeper saves it.','Ward equalises!'),true);
 for(const text of ['Ward equalises!','Ward scores an equalizer!','The visitors are level.',
  'The keeper saves but Ward draws level on the rebound.','It is one-all!','They are back on terms.']){
  assert.equal(check(text),false,text);
 }
 for(const headline of ['An equaliser denied','A chance to draw level','A save prevents the equaliser','No equaliser for the visitors']){
  assert.equal(check(savedAttempt,savedAttempt,1,{...savedChance,headline}),false,headline);
 }
 const previous={id:'a',revision:1,text:'The visitors draw level!'};
 const now={id:'b',revision:1,text:savedAttempt};
 const evidence=[previous,now].map(({id,revision,text})=>({id,revision,quote:text}));
 assert.equal(unsupportedEqualiser({...falseLevel,evidence},[previous,now],new Set(['b'])),true);
});

test('a save opens a chance post after revision without claiming an equaliser',async()=>{
 const d=await desk((body,n)=>result(body,n===1?falseLevel:savedChance),'football',{momentsOnly:()=>true,liveText:true,ownWords:true});
 try{
  await d.say([savedAttempt,1000,6500]);
  await d.until(()=>d.f.host.list().length===1);
  assert.equal(d.f.host.list()[0].text,savedChance.text);
  assert.equal(d.f.host.list()[0].evidence[0].quote,savedAttempt);
  assert.equal(d.bodies.length,2);
  assert.match(d.bodies[1].context.revise.join(' '),/equaliser/iu);
 }finally{d.close()}
});

test('a new scoring call immediately after a flag needs a ruling before the desk can say the teams are level',async()=>{
 for(const [delay,ruling,send] of [[900,'',false],[900,'If the goal stands, ',false],[900,'The goal stands. ',true],[80900,'',true]]){
  const d=await desk(body=>result(body,{...falseLevel,text:'The visitors are level after a rebound. The keeper turned away their first try.'}),
   'football',{momentsOnly:()=>true,liveText:true,ownWords:true});
  try{
   await d.say(['They think they have an equaliser! The flag is up. It will not count. Offside.',0,8100]);
   await d.until(()=>d.bodies.length&&d.statuses.at(-1)?.includes('Waiting'));
   assert.equal(d.f.host.list().length,0);
   const mark=d.statuses.length;
   await d.say([ruling+'The keeper saves but Ward has scored from the rebound. The visitors are level!',8100+delay,16200+delay]);
   await d.until(()=>d.f.host.list().length||d.statuses.slice(mark).some(s=>s.includes('not written up')&&s.includes('Waiting')));
   assert.equal(d.f.host.list().length,Number(send),delay+' '+ruling);
  }finally{d.close()}
 }
});

test('a batch with a flag needs a later cited decision and cannot ignore a newer flag',async()=>{
 const flag='The flag is up. Offside.',outcome='The keeper saves but Ward scores from the rebound. The visitors are level!';
 const ruling='The goal stands. '+outcome,short='The goal stands. The visitors are level!';
 for(const [call,quote,again,send] of [[ruling,ruling,false,true],[short,short,false,true],[outcome,outcome,false,false],
   [ruling,outcome,false,false],[ruling,ruling,true,false],['If the goal stands. '+outcome,'If the goal stands. '+outcome,false,false]]){
  const d=await desk(body=>{
   const t=body.transcripts.find(t=>t.text===call);
   return result(body,{...falseLevel,text:call===short?'The decision goes to the visitors. Their goal brings them back on terms.':
    'The visitors are level after a rebound. The keeper turned away their first try.',
    evidence:[{id:t.id,revision:t.revision,quote}]});
  },'football',{momentsOnly:()=>true,liveText:true,ownWords:true});
  try{
   await d.say([flag,0,8100],[call,9000,17100],...(again?[[flag,18000,24000]]:[]));
   await d.until(()=>d.f.host.list().length||d.statuses.some(s=>s.includes('not written up')));
   assert.equal(d.bodies[0].freshRefs.length,again?3:2);
   assert.equal(d.f.host.list().length,Number(send),call+' cited '+quote+' later flag '+again);
   if(send)assert.equal(d.f.host.list()[0].evidence[0].quote,quote);
  }finally{d.close()}
 }
});

test('a second unsupported equaliser is withheld even at top priority, then a real rebound can level it',async()=>{
 const d=await desk((body,n)=>result(body,n<3?{...savedChance,headline:'An equaliser for the visitors'}:
  {...falseLevel,text:'The rebound puts the visitors back on terms. The keeper had saved the first attempt.'}),'football',{momentsOnly:()=>true,liveText:true,ownWords:true});
 try{
  await d.say([savedAttempt,1000,6500]);
  await d.until(()=>d.f.host.list().length||d.statuses.some(s=>s.includes('not written up')));
  assert.equal(d.f.host.list().length,0);
  assert.equal(d.bodies.length,2);
  await d.say(['The keeper saves but Ward has scored from the rebound. The visitors are level!',97000,102000]);
  await d.until(()=>d.f.host.list().length===1);
  assert.equal(d.f.host.list()[0].headline,falseLevel.headline);
 }finally{d.close()}
});

test('the desk sends the Editor purpose with a longer window, the running order and profile, and publishes the post',async()=>{
 const d=await desk(body=>result(body,{kind:'key-moment',headline:'Penalty given',significance:3}));
 try{
  await d.say(...Array.from({length:8},(_,i)=>['Play number '+i+' carries on.',2000+i*9000,7000+i*9000]));await d.until(()=>d.f.host.list().length===1);
  const body=d.bodies[0];assert.equal(body.purpose,'editor');assert.equal(body.transcripts.length,9,'earlier words of this source ride along as context');assert.deepEqual(body.freshRefs,[2,3,4,5,6,7,8,9]);
  assert.deepEqual(body.context,{brief:'Cup tie, archive',story:[],profile:'football'});
  assert.equal(d.f.host.list()[0].version,'semk2-commentary/2');assert.equal(d.f.host.list()[0].headline,'Penalty given');
  await d.say(['The goalkeeper is ready on the line.',80000,84000]);await d.until(()=>d.bodies.length===2);
  assert.deepEqual(d.bodies[1].context.story,[{kind:'key-moment',headline:'Penalty given',text:'Play number 7 carries on.',id:'p1'}]);
 }finally{d.close()}
});

test('the desk keeps a notebook from the notes, forgets what a corrected excerpt taught it, and plain mode is unchanged',async()=>{
 const d=await desk((body,n)=>{const t=fresh(body);return result(body,{headline:n===1?'Rossi breaks clear':'Bianchi clears it',notes:n===1?[{op:'person',name:'Rossi',note:'forward',id:t.id,revision:0},{op:'open',text:'Rossi through on goal',id:t.id,revision:0}]:[]})});
 try{
  await d.say(['Rossi breaks clear of the defence.',2000,6000]);await d.until(()=>d.f.host.list().length===1);
  await d.say(['Bianchi clears the danger.',8000,12000]);await d.until(()=>d.bodies.length===2);
  assert.deepEqual(d.bodies[1].context.notebook,{programme:'',people:[{name:'Rossi',note:'forward'}],threads:[{id:'t1',text:'Rossi through on goal'}],settled:[]});
  const rossi=d.f.transcripts.list().find(t=>t.text.startsWith('Rossi'));await d.f.transcripts.correct(rossi.id,'Russo breaks clear of the defence.');d.c.observe();
  await d.say(['A throw-in is taken quickly.',14000,18000]);await d.until(()=>d.bodies.some(b=>fresh(b).text.startsWith('A throw-in')));
  assert.equal(d.bodies.find(b=>fresh(b).text.startsWith('A throw-in')).context.notebook,undefined,'entries from the corrected excerpt are gone');
 }finally{d.close()}
 const f=await room(),bodies=[],original=globalThis.fetch;globalThis.fetch=async(_u,init)=>{const body=JSON.parse(init.body);bodies.push(body);const t=body.transcripts.at(-1);return new Response(JSON.stringify({requestId:body.requestId,result:{text:'A pass.',model:'deepseek-flash',evidence:[{id:t.id,revision:0,quote:t.text}]}}),{status:200})};
 const c=createCommentaryController();
 try{c.attach({roomId:'room',sourceKey:f.source.publicKey,token:'t',config:{available:true,url:'https://owned.example/',editorialBatchMs:0,maxRequests:5},current:()=>true,active:()=>true,transcripts:()=>f.transcripts.list(),publish:(r,s,cur)=>f.host.publish(r,s,cur),status:()=>{}});c.enable(true);
  for(let i=0;i<8;i++)await f.transcripts.publish('Play number '+i+' carries on.',2000+i*9000,7000+i*9000);c.observe();for(let i=0;i<400&&!f.host.list().length;i++)await new Promise(r=>setTimeout(r,5));
  assert.ok(!('purpose' in bodies[0])&&!('context' in bodies[0]));assert.ok(bodies[0].transcripts.length<=6&&bodies[0].transcripts.at(-1).endMs-bodies[0].transcripts[0].startMs<=25000);assert.equal(f.host.list()[0].version,'semk2-commentary/1');
 }finally{c.detach();globalThis.fetch=original}
});

test('the sub-editor sends a faulty post back once with its notes, then publishes the clean version',async()=>{
 const d=await desk((body,n)=>result(body,{headline:n===1?'Rossi Breaks Clear Again Today':'Rossi breaks clear',notes:n===1?[{op:'person',name:'Rossi',note:'bad draft',id:fresh(body).id,revision:0}]:[]}));
 try{
  await d.say(['Rossi breaks clear of the defence.',2000,6000]);await d.until(()=>d.bodies.length===2);
  assert.equal(d.bodies[1].context.notebook,undefined,'rejected draft notes do not leak into retry');assert.equal(d.bodies[0].context.revise,undefined);assert.deepEqual(d.bodies[1].context.revise,['Write the headline in sentence case.']);
  assert.deepEqual(d.bodies[1].transcripts.map(t=>t.id),d.bodies[0].transcripts.map(t=>t.id),'the same excerpts');
  await d.until(()=>d.f.host.list().length===1);assert.equal(d.f.host.list()[0].headline,'Rossi breaks clear');
 }finally{d.close()}
 const stubborn=await desk(body=>result(body,{headline:'Rossi Breaks Clear Again Today'}));
 try{await stubborn.say(['Rossi breaks clear of the defence.',2000,6000]);await stubborn.until(()=>stubborn.bodies.length===2);await new Promise(r=>setTimeout(r,60));assert.equal(stubborn.f.host.list().length,0,'a routine post that fails twice is dropped');assert.equal(stubborn.bodies.length,2,'and is not tried a third time');}finally{stubborn.close()}
 const big=await desk(body=>result(body,{kind:'key-moment',significance:3,headline:'Rossi Scores The Opening Goal'}));
 try{await big.say(['Rossi scores for the home side.',2000,6000]);await big.until(()=>big.f.host.list().length===1);assert.equal(big.bodies.length,2);assert.equal(big.f.host.list()[0].kind,'key-moment','a key moment is published even with a style fault');}finally{big.close()}
});

test('a developing post replaces the earlier one in place, and a glossary explainer follows the news once',async()=>{
 const d=await desk((body,n)=>{const t=fresh(body);return n===1?result(body,{headline:'Rossi goes down',significance:2}):n===2?result(body,{kind:'key-moment',headline:'Penalty to the home side',significance:3,text:'Rossi goes down and the referee gives the penalty.',revises:'p1',explainer:{headline:penalty.headline,text:penalty.text,evidence:[{id:t.id,revision:0,quote:t.text}]}}):n===3?result(body,{headline:'The taker steps up',significance:2,explainer:{headline:penalty.headline,text:penalty.text,evidence:[{id:t.id,revision:0,quote:t.text}]}}):result(body,{headline:'Bianchi is booked',significance:2,explainer:{headline:EDITOR_GLOSSARIES.football['yellow card'].headline,text:EDITOR_GLOSSARIES.football['yellow card'].text,evidence:[{id:t.id,revision:0,quote:t.text}]}})});
 try{
  await d.say(['Rossi goes down in the area.',2000,6000]);await d.until(()=>d.f.host.list().length===1);const first=d.f.host.list()[0];
  await d.say(['It is a penalty to the home side.',8000,12000]);await d.until(()=>d.f.host.list().length===2);
  const [developed,explainer]=d.f.host.list();assert.equal(developed.id,first.id);assert.equal(developed.updated,true);assert.equal(developed.kind,'key-moment');assert.equal(developed.revision,1);
  assert.equal(explainer.kind,'explainer');assert.equal(explainer.text,penalty.text);assert.equal(explainer.headline,penalty.headline);
  await d.say(['The penalty taker steps up now.',50000,54000]);await d.until(()=>d.bodies.length===3);assert.deepEqual(d.bodies[2].context.explained,['penalty']);
  await d.until(()=>d.f.host.list().length===3);await new Promise(r=>setTimeout(r,40));assert.equal(d.f.host.list().filter(e=>e.kind==='explainer').length,1,'the same term is not explained twice');
  await d.say(['Bianchi is shown a yellow card.',70000,74000]);await d.until(()=>d.f.host.list().length===4);await new Promise(r=>setTimeout(r,40));assert.equal(d.f.host.list().filter(e=>e.kind==='explainer').length,1,'a second explainer waits for the gap');
  await d.say(['Play restarts with a free kick.',76000,80000]);await d.until(()=>d.bodies.length===5);assert.deepEqual(d.bodies[4].context.explained,['penalty'],'and the unexplained term stays available');
 }finally{d.close()}
});

test('the desk holds a routine post straight after a key moment, and refuses a response outside the contract',async()=>{
 const d=await desk((body,n)=>n===1?result(body,{kind:'key-moment',headline:'Rossi scores',significance:3}):n===2?result(body,{headline:'A throw-in follows'}):result(body,{headline:'Bianchi is booked',significance:2}));
 try{
  await d.say(['Rossi scores for the home side.',2000,6000]);await d.until(()=>d.f.host.list().length===1);
  await d.say(['A throw-in is taken on the left.',8000,12000]);await d.until(()=>d.bodies.length===2);await new Promise(r=>setTimeout(r,60));assert.equal(d.f.host.list().length,1,'routine post held');
  await d.say(['Bianchi is shown a yellow card.',14000,18000]);await d.until(()=>d.f.host.list().length===2);assert.equal(d.f.host.list()[1].headline,'Bianchi is booked','a notable post is not held');
 }finally{d.close()}
 const broken=await desk(body=>{const t=fresh(body);return {text:'A penalty.',model:'deepseek-flash',evidence:[{id:t.id,revision:0,quote:t.text}]}});
 try{await broken.say(['The referee points to the spot again.',2000,3000]);await broken.until(()=>broken.statuses.includes('Error'));assert.equal(broken.f.host.list().length,0);}finally{broken.close()}
});

test('a second closing question in a row is dropped in code rather than sent back to the model',async()=>{
 const d=await desk((body,n)=>result(body,{headline:n===1?'Rossi breaks clear':'Bianchi clears it',significance:2,text:fresh(body).text+(n===1?' Can he finish it?':' Did you think he would?')}));
 try{
  await d.say(['Rossi breaks clear of the defence.',2000,6000]);await d.until(()=>d.f.host.list().length===1);assert.ok(d.f.host.list()[0].text.endsWith('Can he finish it?'));
  await d.say(['Bianchi clears the danger.',8000,12000]);await d.until(()=>d.f.host.list().length===2);
  assert.equal(d.f.host.list()[1].text,'Bianchi clears the danger.');assert.equal(d.bodies.length,2,'no retry was spent on it');
 }finally{d.close()}
});


test('editor corrects with canonical fresh source, preserves ordering and refuses stale evidence',async()=>{
 const correction='Correction: the penalty has been cancelled. Vance was offside, so play restarts with a free kick to the defending side.';
 const sources=[{id:'new',revision:0,startMs:1000,endMs:2000,text:correction},{id:'old',revision:0,startMs:0,endMs:900,text:'The penalty is awarded.'}];
 let sent;const generate=adapter(async(_u,o)=>{sent=JSON.parse(o.body);return reply({kind:'correction',headline:'Referee reverses the penalty',text:'The penalty is cancelled because Vance was offside.',significance:3,evidence:[{ref:'2',quote:'the penalty has been cancelled'}],notes:[{op:'open',ref:'2',text:'A detail'}],revises:'p1'})});
 const result=await generate({transcripts:sources,purpose:'editor',freshRefs:[1]});
 assert.equal(JSON.parse(sent.messages[1].content).excerpts[1].fresh,true);
 assert.equal(result.text,correction);assert.equal(result.headline,'Correction');assert.equal(result.kind,'correction');assert.deepEqual(result.evidence,[{id:'new',revision:0,quote:correction}]);assert.deepEqual(result.notes,[]);assert.equal(result.revises,undefined);
 await assert.rejects(adapter(async()=>reply({kind:'update',headline:'Old news',text:'The penalty is awarded.',significance:1,evidence:[{ref:'1',quote:'The penalty is awarded.'}]}))({transcripts:sources,purpose:'editor',freshRefs:[1]}),{code:'COMMENTARY_POLICY'});
 assert.throws(()=>validateEditorResult({kind:'update',headline:'Old news',text:'The penalty is awarded.',significance:1,model:'deepseek-flash',evidence:[{id:'old',revision:0,quote:'The penalty is awarded.'}]},sources,[1]),/fresh/);
 const qualified=[...sources,{id:'later',revision:0,startMs:2000,endMs:3000,text:'However, the referee is still reviewing it.'}];
 await assert.rejects(generate({transcripts:qualified,purpose:'editor',freshRefs:[1,3]}),{code:'COMMENTARY_POLICY'});
});

test('caption context carries the note, profile and notebook names only, and is absent in plain mode',async()=>{
 const d=await desk(body=>{const t=fresh(body);return result(body,{headline:'Rossi breaks clear',notes:[{op:'person',name:'Rossi',note:'forward',id:t.id,revision:0},{op:'open',text:'Rossi through on goal',id:t.id,revision:0}]})});
 try{
  assert.deepEqual(d.c.captionContext(),{brief:'Cup tie, archive',story:[],profile:'football'},'an empty notebook is left out');
  await d.say(['Rossi breaks clear of the defence.',2000,6000]);await d.until(()=>d.f.host.list().length===1);
  const context=d.c.captionContext();
  assert.equal(context.brief,'Cup tie, archive');assert.deepEqual(context.story,[],'no posts ride along');assert.deepEqual(context.notebook.people,[{name:'Rossi',note:'forward'}]);assert.deepEqual(context.notebook.threads,[]);assert.deepEqual(context.notebook.settled,[]);
  assert.equal(context.revise,undefined);assert.equal(context.explained,undefined);
  d.c.enable(false);assert.equal(d.c.captionContext(),undefined,'switched off, captions are plain');
 }finally{d.close()}
 const plain=createCommentaryController();assert.equal(plain.captionContext(),undefined);
});

test('live text: a thin post is retried and the score is kept out of model context',async()=>{
 const full='Rossi breaks clear of the defence and bears down on goal. The goalkeeper comes out to meet him and smothers the shot at his feet. The speakers call it a big moment for the home side.';
 let line='At 12:34 UTC the scoreboard showed HAL 1–0 MAR with 34:12 on the match clock.';
 const d=await desk((body,n)=>result(body,{headline:'Rossi is denied',significance:2,text:n===1?'Rossi breaks clear.':full}),'football',{liveText:true,scoreLine:()=>line});
 try{
  await d.say(['Rossi breaks clear of the defence.',2000,6000]);await d.until(()=>d.f.host.list().length===1);
  const first=d.f.host.list()[0];assert.equal(first.text,full+' '+line);assert.equal(d.bodies.length,2);
  await d.say(['The goalkeeper is ready on the line.',80000,84000]);await d.until(()=>d.bodies.length>=3);
  assert.equal(d.bodies[2].context.story[0].text,full,'the model is never shown the score line');
  line='';await d.until(()=>d.f.host.list().length===2||d.bodies.length>=4);
 }finally{d.close()}
 const quote=await desk(body=>result(body,{kind:'quote',headline:'On the keeper',significance:2}),'football',{liveText:true,scoreLine:()=>'Score on screen: HAL 1–0 MAR.'});
 try{await quote.say(['The goalkeeper has been outstanding tonight. The defence holds firm.',2000,6000]);await quote.until(()=>quote.f.host.list().length===1);assert.equal(quote.f.host.list()[0].text,'The goalkeeper has been outstanding tonight. The defence holds firm.','a quote stays the speakers\' exact words')}finally{quote.close()}
});

test('a correction citing two separate excerpts is declined with a policy result', async()=>{
 const transcripts=[
  {id:'a',revision:0,text:'The referee initially awards a penalty.',startMs:0,endMs:1000},
  {id:'b',revision:0,text:'Correction: a corner is awarded instead.',startMs:1100,endMs:2000},
 ];
 const output={kind:'correction',headline:'Correction',text:'Correction: a corner is awarded instead.',significance:2,
  evidence:[{ref:'1',quote:transcripts[0].text},{ref:'2',quote:transcripts[1].text}]};
 await assert.rejects(run(output,{transcripts}), e=>e.code==='COMMENTARY_POLICY');
});

test('a two-source extractive update stays an update in the signed peer frame',async()=>{
 const f=await room();await f.transcripts.publish('It is not a goal. The ball rolls past the post.',2000,3000);await f.transcripts.publish('The goalkeeper waves the defenders up the pitch.',4000,5000);
 const sources=f.transcripts.list().slice(-2);f.sent.length=0;
 const draft={kind:'update',headline:'An update',text:sources[1].text,significance:1,evidence:sources.map((t,i)=>({ref:String(i+1),quote:t.text})),notes:[],explain:'',revises:''};
 const generated=await adapter(async()=>reply(draft))({transcripts:sources,freshRefs:[1,2],purpose:'editor',context:{brief:'',story:[],profile:'football'}});const {usage,...result}=generated;
 await f.host.publish(result,sources,()=>true);const frame=commentaryFrames(f.sent).at(-1);assert.ok(frame);f.viewer.receive('p',frame);
 assert.equal(f.viewer.list()[0].kind,'update');assert.equal(f.viewer.list()[0].text,sources.map(t=>t.text).join(' '));assert.equal(f.viewer.list()[0].evidence.length,2);
});

// ADR-072: the desk gathers before it writes.
test('the desk gathers material before writing, and writes at once on a decisive cue, a full passage of words, a hurry or the time limit',async()=>{
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const d=await desk(body=>result(body),'football',{gather:{words:40,maxMs:400}});
 try{
  await d.say(['The home side keep the ball in midfield.',1000,5000]);await wait(120);assert.equal(d.bodies.length,0,'eight words are not yet a passage');
  await d.say(['They work it out to the left and back again.',6000,10000]);await wait(120);assert.equal(d.bodies.length,0,'still gathering');
  await d.until(()=>d.bodies.length===1);assert.equal(d.bodies[0].freshRefs.length,2,'after the wait the two excerpts go together');await d.until(()=>d.f.host.list().length===1);
  await d.say(['A long ball forward is headed clear by the centre half and the visitors build again from the back with patience.',11000,17000],['The crowd are quiet for now while both sides feel their way into this second half of the match tonight.',18000,24000]);
  await d.until(()=>d.bodies.length===2);assert.equal(d.bodies[1].freshRefs.length,2,'enough words: written without waiting for the limit');await d.until(()=>d.f.host.list().length===2);
  const before=Date.now();await d.say(['It is a goal for the home side.',25000,28000]);await d.until(()=>d.bodies.length===3);assert(Date.now()-before<300,'a decisive cue is written at once');await d.until(()=>d.f.host.list().length===3);
  await d.say(['The restart is taken short.',29000,31000]);await wait(60);assert.equal(d.bodies.length,3);d.c.hurry();await d.until(()=>d.bodies.length===4);
 }finally{d.close()}
 const plain=await desk(body=>result(body));try{await plain.say(['The home side keep the ball.',1000,5000]);await plain.until(()=>plain.bodies.length===1);plain.c.hurry()}finally{plain.close()}
});


test('ordinary sports phrasing does not hurry the live desk; actual decisions do',()=>{
 for(const phrase of ['A goal kick for United','No shot on goal so far','The ball enters the penalty area','Three minutes of stoppage time','There was no red card','If they win a penalty','The scores are level','The scores were level','Last season, United score','No goal for United','They did not score'])assert.equal(isUrgentCommentary(phrase),false,phrase);
 for(const phrase of ['Goal for United!','Rossi scores!','No chance for the keeper, United score','A penalty is awarded','The referee gives a penalty','Penalty!','Penalty for United','A red card for the defender','The final whistle','Correction: the goal was disallowed'])assert.equal(isUrgentCommentary(phrase),true,phrase);
});
test('production host gathers, while the scripted fixture remains immediate',async()=>{
 assert.deepEqual(hostEditorGather(false),{words:110,maxMs:75000});assert.equal(hostEditorGather(true),undefined);
 const d=await desk(body=>result(body),'football',{gather:hostEditorGather(false)});try{
  await d.say(['The goalkeeper takes a goal kick.',1000,3000],['The ball travels into the penalty area.',4000,7000],['There has been no shot on goal.',8000,11000],['We are in stoppage time.',12000,15000]);await new Promise(r=>setTimeout(r,80));assert.equal(d.bodies.length,0);
  await d.say(['Goal for United!',16000,18000]);await d.until(()=>d.bodies.length===1);assert.equal(d.bodies[0].freshRefs.length,5);
 }finally{d.close()}
});

test('recognised ad-only editor input declines before provider; mixed input retains match evidence',async()=>{
 let calls=0, sent;
 const writer=createDeepseekCommentary({apiKey:'secret',standard:'gist',fetchImpl:async(_url,init)=>{calls++;sent=JSON.parse(init.body);return reply({kind:'quote',headline:'A free kick',text:'United win a free kick near the box.',significance:1,evidence:[{ref:'1',quote:'United win a free kick near the box.'}]})}});
 const ad={id:'ad',revision:0,text:'Free delivery, terms and conditions apply.',startMs:0,endMs:1000};
 const match={id:'match',revision:0,text:'United win a free kick near the box.',startMs:2000,endMs:3000};
 const empty=await writer({transcripts:[ad],freshRefs:[1],purpose:'editor'});assert.equal(empty.text,'');assert.deepEqual(empty.evidence,[]);assert.equal(calls,0);
 const post=await writer({transcripts:[ad,match],freshRefs:[1,2],purpose:'editor'});assert.equal(post.text,match.text);assert(post.evidence.every(e=>e.id==='match'));assert.deepEqual(JSON.parse(sent.messages[1].content).excerpts.map(x=>x.text),[match.text]);
 const sponsor={id:'sponsor',revision:0,text:'The sponsor United Airlines is shown beside the team name.',startMs:4000,endMs:5000};assert.equal((await writer({transcripts:[sponsor],freshRefs:[1],purpose:'editor'})).text!=='',true);
});

test('production editor desk excludes ad evidence but dispatches match excerpts',async()=>{
 const d=await desk(body=>result(body));try{
  await d.say(['Free delivery, terms and conditions apply.',1000,3000]);await new Promise(r=>setTimeout(r,60));assert.equal(d.bodies.length,0);
  await d.say(['United take a free kick near the box.',4000,7000]);await d.until(()=>d.f.host.list().length===1);assert(d.bodies[0].transcripts.every(t=>!t.text.includes('Free delivery')));assert.match(d.f.host.list()[0].text,/free kick/);
 }finally{d.close()}
});
test('gist fallback cannot recover a recognised ad from a mixed source window',async()=>{
 const ads={id:'ad',revision:0,text:'Free delivery, terms and conditions apply.',startMs:0,endMs:1000},match={id:'match',revision:0,text:'United take a free kick near the box.',startMs:2000,endMs:3000};
 const writer=createDeepseekCommentary({apiKey:'secret',standard:'gist',fetchImpl:async()=>reply({wrong:'shape'})});
 const post=await writer({transcripts:[ads,match],freshRefs:[1,2],purpose:'editor'});assert.equal(post.text,match.text);assert(post.evidence.every(e=>e.id==='match'));
});
test('the host rejects ad copy returned by an older gateway',async()=>{
 const d=await desk(body=>result(body,{text:'Free delivery, terms and conditions apply.'}));try{await d.say(['United take a free kick near the box.',1000,3000]);await d.until(()=>d.bodies.length===1);await new Promise(r=>setTimeout(r,60));assert.equal(d.f.host.list().length,0)}finally{d.close()}
});

test('sponsor break quotes are not sent or signed and later sport is retained',async()=>{
 const d=await desk(body=>result(body,{kind:'quote',headline:'A free kick'}));try{
  await d.say(['We are taking an advertising break, this programme is brought to you by Meadow Foods.',1000,4000],['United take a free kick near the box.',5000,8000]);
  await d.until(()=>d.f.host.list().length===1);assert(d.bodies[0].transcripts.every(t=>!t.text.includes('Meadow Foods')));assert.equal(d.f.host.list()[0].kind,'quote');assert.equal(d.f.host.list()[0].text,'United take a free kick near the box.');
 }finally{d.close()}
});
test('editor advertising recognition distinguishes broadcast promotions from team names',async()=>{
 for(const text of ['This programme is brought to you by Meadow Foods.','We are taking an advertising break.','We are taking an advertising break, this programme is brought to you by Meadow Foods.'])assert.equal(isSharerEditorAdvertising(text),true,text);
 for(const text of ['United take a free kick near the box.','The sponsor United Airlines is shown beside the team name.','The team sponsor is United Foods.'])assert.equal(isSharerEditorAdvertising(text),false,text);
});
test('rejected ad output does not discard another fresh sports excerpt',async()=>{
 const d=await desk((body,n)=>{if(n!==1)return result(body);const t=body.transcripts[body.freshRefs[0]-1];return {kind:'update',headline:'Programme',significance:1,text:'This programme is brought to you by Meadow Foods.',model:'deepseek-flash',evidence:[{id:t.id,revision:t.revision,quote:t.text}]}});try{
  await d.say(['The referee signals a throw.',1000,3000],['United take a free kick near the box.',4000,7000]);await d.until(()=>d.f.host.list().length===1);assert(d.bodies.length>=2);assert.equal(d.f.host.list()[0].text,'United take a free kick near the box.');assert(d.f.host.list().every(p=>!p.text.includes('Meadow Foods')));
 }finally{d.close()}
});
test('sharer-only strict filtering leaves shipped gateway ad thresholds unchanged',async()=>{
 const {adCueScore,isEditorAdvertising}=await import('../ad-cues.mjs');
 for(const [text,score,eligible] of [['This programme is brought to you by Meadow Foods.',2,false],['We are taking an advertising break.',0,false],['Free delivery, terms and conditions apply.',4,true],['United take a free kick.',0,false]]){assert.equal(adCueScore(text),score,text);assert.equal(isEditorAdvertising(text),eligible,text)}
 let sent;const line='This programme is brought to you by Meadow Foods.';
 const writer=createDeepseekCommentary({apiKey:'secret',standard:'gist',fetchImpl:async(_url,init)=>{sent=JSON.parse(init.body);return reply({kind:'quote',headline:'Sponsor',text:line,significance:1,evidence:[{ref:'1',quote:line}]})}});
 await writer({transcripts:[{id:'ad',revision:0,text:line,startMs:0,endMs:2000}],freshRefs:[1],purpose:'editor'});assert.equal(JSON.parse(sent.messages[1].content).excerpts[0].text,line,'existing gateway still admits a single strong cue');
});
test('repeated invented ad output retries once and visibly reports an omission',async()=>{
 const d=await desk(body=>result(body,{text:'This programme is brought to you by Meadow Foods.'}));try{
  await d.say(['United take a free kick near the box.',1000,3000]);await d.until(()=>d.statuses.some(s=>s.includes('Some older excerpts were not written up')));await new Promise(r=>setTimeout(r,30));assert.equal(d.bodies.length,2);assert.equal(d.f.host.list().length,0);assert(d.f.transcripts.list().some(t=>t.text.includes('free kick')));
 }finally{d.close()}
});
test('a mixed signed sponsor and sport segment stays raw while a separate sport segment progresses',async()=>{
 const d=await desk(body=>result(body));try{
  const mixed='United win a free kick, and this programme is brought to you by Meadow Foods.';await d.say([mixed,1000,4000],['The defender heads the next ball clear.',5000,8000]);await d.until(()=>d.f.host.list().length===1);
  assert(d.f.transcripts.list().some(t=>t.text===mixed));assert(d.bodies[0].transcripts.every(t=>t.text!==mixed));assert.equal(d.f.host.list()[0].text,'The defender heads the next ball clear.');
 }finally{d.close()}
});

test('the sharer protects a goal from uncertain score speech even when the provider quotes it',async()=>{
 const source='Goal - The Home Team has scored. The ball is in the net. The Home Team needs one mill.';
 const d=await desk(body=>result(body,{kind:'key-moment',headline:'Home team need a mill',significance:3,text:'The home team have the ball in the net. The home team need a mill.'}),'football',{liveText:true});
 try{await d.say([source,2000,7000]);await d.until(()=>d.bodies.length>=2&&d.statuses.filter(s=>s==='Waiting').length>=2);assert.equal(d.f.host.list().length,0,'a damaged one-sentence fallback stays in source');assert(d.f.transcripts.list().some(t=>t.text===source),'signed words remain available')}finally{d.close()}
});

test('the uncertain score protection respects names and other profiles and does not invent a goal',async()=>{
 for(const [profile,source] of [['football','The team needs one Mill to complete the lineup.'],['football','The mill needs one repair before reopening.'],['general','The team needs one mill.']]){
  const d=await desk(body=>result(body,{kind:'key-moment',headline:'An update',significance:3}),profile);
  try{await d.say([source,2000,7000]);await d.until(()=>d.f.host.list().length===1);assert.equal(d.f.host.list()[0].text,source)}finally{d.close()}
 }
 const source='The Home Team needs one mill.';const d=await desk(body=>result(body,{kind:'key-moment',headline:'A goal',significance:3,text:'The home team score.'}));
 try{await d.say([source,2000,7000]);await d.until(()=>d.bodies.length>0&&d.statuses.filter(s=>s==='Waiting').length>=2);assert.equal(d.f.host.list().length,0)}finally{d.close()}
});

test('a partial citation still triggers protection and a guarded result does not revise an earlier post',async()=>{
 const source='Goal - The Home Team has scored. The ball is in the net. The Home Team needs one mill.';
 const d=await desk((body,n)=>n===1?result(body,{kind:'key-moment',headline:'First attack',significance:3}):result(body,{kind:'key-moment',headline:'One nil',significance:3,text:'The home team score one nil.',revises:'p1',evidence:[{id:fresh(body).id,revision:fresh(body).revision,quote:'Goal - The Home Team has scored.'}]}));
 try{await d.say(['The home side mounts an attack.',2000,6000]);await d.until(()=>d.f.host.list().length===1);await d.say([source,8000,12000]);await d.until(()=>d.f.host.list().length===2);const posts=d.f.host.list();assert.equal(posts[0].text,'The home side mounts an attack.');assert.equal(posts[1].text,'Goal - The Home Team has scored.');assert.equal(posts[1].evidence[0].quote,'Goal - The Home Team has scored.')}finally{d.close()}
});

test('noisy score speech retains clean copy and removes score claims in text and headline',async()=>{
 const source='Goal - The Home Team has scored. The ball is in the net. The Home Team needs one mill.';
 for(const [headline,text,expected] of [
  ['The breakthrough','The home team have scored. The ball is in the net.','The home team have scored. The ball is in the net.'],
  ['Home team lead 1–0','The home team score. They lead 1–0.','The home team score.'],
  ['Goal','The home team score. The home team need a mill.','The home team score.']]){
  const d=await desk(body=>result(body,{kind:'key-moment',headline,significance:3,text}));
  try{await d.say([source,2000,7000]);await d.until(()=>d.f.host.list().length===1);const p=d.f.host.list()[0];assert.equal(p.text,expected);assert(!/1–0|mill/.test(p.headline))}finally{d.close()}
 }
});

test('a disallowed or corrected goal is not restored by the fallback',async()=>{
 for(const suffix of ['The goal is disallowed.','Correction: the goal was ruled out.','The goal was chalked off.']){
  const source=`Goal - The Home Team has scored. The Home Team needs one mill. ${suffix} The defender clears the ball.`;
  const d=await desk(body=>result(body,{kind:'update',headline:'Goal 1–0',significance:2,text:'The home team score one nil.',evidence:[{id:fresh(body).id,revision:0,quote:'Goal - The Home Team has scored.'}]}));
  try{await d.say([source,2000,7000]);await d.until(()=>d.f.host.list().length===1);const p=d.f.host.list()[0];assert.match(p.text,/disallowed|ruled out|chalked off/i);assert.equal(p.kind,'correction');assert.equal(p.headline,'Correction')}finally{d.close()}
 }
});

test('trimming damaged copy retains unaffected paragraphs',async()=>{
 const source='Goal - The Home Team has scored. The ball is in the net. The Home Team needs one mill.';
 const d=await desk(body=>result(body,{kind:'key-moment',headline:'Goal',significance:3,text:'The home team have scored.\n\nThe home team need a mill.\n\nThe ball is in the net.'}));
 try{await d.say([source,2000,7000]);await d.until(()=>d.f.host.list().length===1);assert.equal(d.f.host.list()[0].text,'The home team have scored.\n\nThe ball is in the net.')}finally{d.close()}
});

test('hypothetical and unrelated rulings do not become goal corrections',async()=>{
 for(const tail of ['The goal could be ruled out.','An appeal was overturned.']){
  const source=`Goal - The Home Team has scored. The Home Team needs one mill. ${tail}`;
  const d=await desk(body=>result(body,{kind:'key-moment',headline:'Goal',significance:3,text:'The home team score. The home team need a mill.',evidence:[{id:fresh(body).id,revision:0,quote:'Goal - The Home Team has scored.'}]}));
  try{await d.say([source,2000,7000]);await d.until(()=>d.f.host.list().length===1);assert.notEqual(d.f.host.list()[0].kind,'correction');assert.doesNotMatch(d.f.host.list()[0].text,/ruled out|overturned/)}finally{d.close()}
 }
});

test('a guarded quote remains contiguous and is accepted by the signed host and viewer',async()=>{
 const source='Goal - The Home Team has scored. The Home Team needs one mill. The ball is in the net.';
 const d=await desk(body=>result(body,{kind:'quote',headline:'The commentary',significance:2,text:source}));
 try{
  await d.say([source,2000,7000]);await d.until(()=>d.f.host.list().length===1);
  const host=d.f.host.list()[0],frame=commentaryFrames(d.f.sent).at(-1);
  assert.equal(host.kind,'quote');assert.equal(host.headline,'The commentary');assert.equal(host.significance,2);
  assert.equal(host.text,'Goal - The Home Team has scored.');assert(source.includes(host.text));
  assert.equal(host.evidence[0].quote,source);assert.ok(frame);
  d.f.viewer.receive('p',frame);
  assert.equal(d.f.viewer.list().length,1);assert.equal(d.f.viewer.list()[0].text,host.text);
  assert.equal(d.f.viewer.list()[0].kind,'quote');assert.equal(d.f.viewer.list()[0].evidence[0].quote,source);
 }finally{d.close()}
});

test('a phone reader gets the goal in the signed post when only the cross survived score cleanup', async () => {
 const call = 'Goal - The Home Team has scored, the ball is in the net, the Home Team needs one mill.';
 const reaction = 'The referee points to the centre circle, the home team celebrates its goal.';
 const bodyOnly = 'It follows an attack down the right, with a cross into the penalty area.';
 const d = await desk(body => result(body, {
  kind:'key-moment', significance:3, headline:'From the commentary', text:bodyOnly,
  evidence:body.transcripts.filter(t=>t.text===call||t.text===reaction).reverse().map(t=>({id:t.id,revision:t.revision,quote:t.text})),
 }));
 try {
  await d.say([call,1000,7000]);await d.until(()=>d.f.host.list().length===1);
  assert.equal(d.f.host.list()[0].text,'The home team has scored.');
  await d.say([reaction,9000,14000]);await d.until(()=>d.f.host.list().length===2);
  for(const frame of commentaryFrames(d.f.sent))d.f.viewer.receive('p',frame);
  await d.until(()=>d.f.viewer.list().length===2);
  const [goal,followUp]=d.f.viewer.list();
  assert.equal(goal.headline,'Home team scores');assert.equal(goal.text,'The home team has scored.');
  assert.equal(followUp.headline,'Home team celebrates its goal');
  assert.equal(followUp.text,'The home team celebrates its goal. The referee points to the centre circle.');
  assert.deepEqual(followUp.evidence.map(e=>e.quote),[reaction,call]);
 } finally {d.close()}
});

test('the confirmed side comes from the scoring clause, independent of the damaged tally or model attribution', async () => {
 const call='Goal – The away side has scored, the Home Team needs one mill.';
 const d=await desk(body=>result(body,{kind:'key-moment',significance:3,headline:'Home team scores',text:'The away team has scored through Smith from a penalty.'}));
 try {
  await d.say([call,2000,6500]);await d.until(()=>d.f.host.list().length===1);
  const [p]=d.f.host.list();assert.equal(p.headline,'Away team scores');assert.equal(p.text,'The away team has scored.');assert.equal(p.evidence[0].quote,call);
 } finally {d.close()}
});

test('a damaged tally does not establish a new goal during discussion or when the cited words omit the action',async()=>{
 const call='The home team has scored, the ball is in the net, the home team needs one mill.';
 for(const [words,quote] of [
  ['On the replay, '+call],['If '+call],['Yesterday '+call],
  [call+' VAR is checking whether it counts.'],[call,'the home team needs one mill.'],
 ]){
  const d=await desk(body=>result(body,{kind:'key-moment',significance:3,headline:'From the commentary',text:'The players wait on the field.',evidence:[{id:fresh(body).id,revision:fresh(body).revision,quote:quote??words}]}));
  try{await d.say([words,1000,7000]);await d.until(()=>d.bodies.length>0&&d.statuses.at(-1)==='Waiting');
   assert(d.f.host.list().every(p=>!/(?:scores|has scored|celebrates its goal)/i.test(p.headline+' '+p.text)));
  }finally{d.close()}
 }
});

test('a later signed ruling can overtake the provider before a recovered goal is signed',async()=>{
 const call='Goal - The home team has scored, the ball is in the net, the home team needs one mill.';
 for(const [ruling,start] of [['The goal is disallowed.',8000],['The goal is disallowed.',6500],['VAR is checking whether it counts.',6500]]){
  let release;const wait=new Promise(done=>{release=done});
  const d=await desk(async(body,n)=>{
   if(n===1){await wait;return result(body,{kind:'key-moment',significance:3,headline:'From the commentary',text:'The attack started on the right.'})}
   return result(body,{kind:'update',significance:2,headline:'The decision',text:ruling});
  });
  try{
   await d.say([call,1000,7000]);await d.until(()=>d.bodies.length===1);
   await d.say([ruling,start,12000]);release();
   await d.until(()=>d.f.host.list().some(e=>e.text===ruling));
   assert(d.f.host.list().every(e=>e.headline!=='Home team scores'));
  }finally{release();d.close()}
 }
});

test('an ambiguous one-more tail does not establish a comeback in either surface',async()=>{
 const call='Goal - The Home Team has scored the ball is in the net. The Home Team needs one more.';
 const reaction='The referee points to the centre circle, the home team celebrates its goal.';
 for(const [headline,text] of [
  ['The home team pull one back','The home team have scored.'],
  ['Home team score','The home team pull one back.'],
 ]){
  const d=await desk(body=>fresh(body).text.includes('attack down')?result(body,{kind:'update',headline:'The attack'}):result(body,{kind:'key-moment',significance:3,headline,text,evidence:body.transcripts.filter(t=>t.text===call||t.text===reaction).reverse().map(t=>({id:t.id,revision:t.revision,quote:t.text}))}));
  try{await d.say(['The home team attack down the right.',1000,3000]);await d.until(()=>d.f.host.list().length===1);
   await d.say([call,4000,7000]);await d.until(()=>d.f.host.list().length===2);
   assert.equal(d.f.host.list()[1].headline,'Home team scores');assert.equal(d.f.host.list()[1].text,'The home team has scored.');
   await d.say([reaction,9000,12000]);await d.until(()=>d.f.host.list().length===3);
   assert.equal(d.f.host.list()[2].headline,'Home team celebrates its goal');
  }finally{d.close()}
 }
});

test('literal need for another goal and explicitly backed score relationships survive',async()=>{
 for(const [call,headline,text] of [
  ['Goal - The Home Team has scored the ball is in the net. The Home Team needs one more.','Home team score','The home team need one more goal.'],
  ['Goal - The Home Team has scored the ball is in the net. The Home Team needs one more. They pull one back.','Home team pull one back','The home team pull one back.'],
 ]){
  const d=await desk(body=>result(body,{kind:'key-moment',significance:3,headline,text}));
  try{await d.say([call,1000,7000]);await d.until(()=>d.f.host.list().length===1);assert.equal(d.f.host.list()[0].headline,headline);assert.equal(d.f.host.list()[0].text,text)}finally{d.close()}
 }
});

test('one-more recovery uses the scoring side and respects citations and quotes',async()=>{
 const call='Goal - The away side has scored the ball is in the net. The Home Team needs one more.';
 const d=await desk(body=>result(body,{kind:'key-moment',headline:'Home team pull one back',significance:3,text:'The home team pull one back.'}));
 try{await d.say([call,1000,7000]);await d.until(()=>d.f.host.list().length===1);assert.equal(d.f.host.list()[0].headline,'Away team scores');assert.equal(d.f.host.list()[0].text,'The away team has scored.')}finally{d.close()}
 const partial=await desk(body=>result(body,{kind:'key-moment',headline:'Home team pull one back',significance:3,text:'The home team pull one back.',evidence:[{id:fresh(body).id,revision:0,quote:'The Home Team needs one more.'}]}));
 try{await partial.say([call,1000,7000]);await partial.until(()=>partial.bodies.length>0&&partial.statuses.at(-1)==='Waiting');assert.equal(partial.f.host.list().length,0)}finally{partial.close()}
 const quote=await desk(body=>result(body,{kind:'quote',headline:'Away side pull one back',significance:2,text:call}));
 try{await quote.say([call,1000,7000]);await quote.until(()=>quote.f.host.list().length===1);assert.equal(quote.f.host.list()[0].text,call);assert.equal(quote.f.host.list()[0].headline,'From the commentary')}finally{quote.close()}
});

test('a later ruling overtakes an ambiguous one-more goal before signing',async()=>{
 const call='Goal - The Home Team has scored the ball is in the net. The Home Team needs one more.';
 for(const ruling of ['The goal is disallowed.','VAR is checking whether it counts.']){
  let release;const wait=new Promise(done=>{release=done});
  const d=await desk(async(body,n)=>{if(n===1){await wait;return result(body,{kind:'key-moment',headline:'Home team pull one back',significance:3,text:'The home team pull one back.'})}return result(body,{kind:'update',headline:'The decision',text:ruling})});
  try{await d.say([call,1000,7000]);await d.until(()=>d.bodies.length===1);await d.say([ruling,6500,12000]);release();await d.until(()=>d.f.host.list().some(p=>p.text===ruling));assert(d.f.host.list().every(p=>p.headline!=='Home team scores'))}finally{release();d.close()}
 }
});

test('one-more fallback handles a ruling already in the snapshot without splicing quotes',()=>{
 const call='Goal - The Home Team has scored the ball is in the net. The Home Team needs one more.';
 const t=(id,text)=>({id,revision:0,text,startMs:1000,endMs:7000});
 const evidence=[{id:'a',revision:0,quote:call}];
 for(const decision of ['VAR is checking whether it counts.','The goal was overturned.']){
  const snapshot=[t('a',call),t('b',decision)];
  const p={kind:'key-moment',headline:'Home team pull one back',text:'The home team scored. They pull one back. Play pauses.',significance:3,evidence};
  const result=protectUncertainScore(p,'football',snapshot,new Set(['a','b'])).post;
  assert.equal(result.text,'Play pauses.');assert.equal(result.headline,'From the commentary');
  const quote={...p,kind:'quote',text:call};
  assert.equal(protectUncertainScore(quote,'football',snapshot,new Set(['a','b'])).post.text,'');
 }
});

test('score-position guard requires complete cited wording and ignores running behind a defender',()=>{
 const call='Goal - The Home Team has scored the ball is in the net. The Home Team needs one more.';
 const snapshot=[{id:'a',revision:0,text:call,startMs:1000,endMs:7000},{id:'b',revision:0,text:'The away team pull one back. A forward runs behind the defender.',startMs:8000,endMs:9000}];
 const evidence=[{id:'a',revision:0,quote:call},{id:'b',revision:0,quote:'A forward runs behind the defender.'}];
 const base={kind:'key-moment',significance:3,evidence};
 for(const claim of ['The home team pull one back.','The home team takes the lead.','The home team cuts the deficit.']){
  const p={...base,headline:'The goal',text:'The home team scored. '+claim};
  assert.equal(protectUncertainScore(p,'football',snapshot,new Set(['a','b'])).post.text,'The home team scored.');
 }
 const run={...base,headline:'A run',text:'A forward runs behind the defender.'};
 assert.equal(protectUncertainScore(run,'football',snapshot,new Set(['a','b'])).post.text,run.text);
 const supported={...base,headline:'The away team pull one back',text:'The away team pull one back.',evidence:[evidence[0],{id:'b',revision:0,quote:'The away team pull one back.'}]};
 assert.equal(protectUncertainScore(supported,'football',snapshot,new Set(['a','b'])).post.text,supported.text);
});

test('a tail-only citation cannot keep an invented scorer in the remaining sentence',()=>{
 const source='Goal - The away side has scored the ball is in the net. The home team needs one more.';
 const t={id:'a',revision:0,text:source,startMs:1000,endMs:7000};
 const evidence=[{id:'a',revision:0,quote:'The home team needs one more.'}];
 const p={kind:'key-moment',headline:'Home team pull one back',text:'The home team has scored. Play pauses.',significance:3,evidence};
 const out=protectUncertainScore(p,'football',[t],new Set(['a'])).post;
 assert.equal(out.headline,'From the commentary');assert.equal(out.text,'Play pauses.');
});

test('a locally confirmed score is appended to the post and stays out of future Editor requests',async()=>{
 const scoreLine='Score on screen: HAL 1–0 MAR.';
 const d=await desk(body=>result(body,{}),'football',{scoreLine:()=>scoreLine});
 try{
  await d.say(['A change on the near side.',2000,6000]);await d.until(()=>d.f.host.list().length===1);
  assert.match(d.f.host.list()[0].text,/HAL 1–0 MAR/);
  await d.say(['The players are back in position.',80000,84000]);await d.until(()=>d.bodies.length===2);
  assert(d.bodies[1].context.story.length>0,'prior post remains available for continuity');
  for(const {context} of d.bodies){
   assert(!Object.hasOwn(context,'screen'));assert(!Object.hasOwn(context,'graphicText'));
   assert(!JSON.stringify(context).includes(scoreLine));
  }
 }finally{d.close()}
});

test('live text permits an exact direct GOAL call but holds a thin ungrounded one',async()=>{
 const direct=await desk(body=>result(body,{kind:'key-moment',headline:'A goal',significance:3,text:'GOAL!'}),'football',{liveText:true});
 try{await direct.say(['GOAL!',2000,6000]);await direct.until(()=>direct.f.host.list().length===1);assert.equal(direct.f.host.list()[0].text,'GOAL!')}finally{direct.close()}
 const thin=await desk(body=>result(body,{kind:'key-moment',headline:'A goal',significance:3,text:'GOAL!'}),'football',{liveText:true});
 try{await thin.say(['The ball reaches the goalmouth.',2000,6000]);await thin.until(()=>thin.bodies.length>=2&&thin.statuses.filter(s=>s==='Waiting').length>=2);assert.equal(thin.f.host.list().length,0)}finally{thin.close()}
});

test('drama dialogue is not discarded by sports correction cues or routine pacing',async()=>{
 const d=await desk((body,n)=>{const t=body.transcripts[body.freshRefs[0]-1];return {kind:n===1?'key-moment':'quote',headline:'From the scene',significance:n===1?3:1,text:t.text,model:'deepseek-flash',evidence:[{id:t.id,revision:t.revision,quote:t.text}]};},'drama',{liveText:true});
 try{
  await d.say(['Mara asks Tom where he put the letters. Tom admits he burned them.',1000,3000]);
  await d.until(()=>d.f.host.list().length===1);
  await d.say(['Actually, I kept the envelope.',4000,6000],['No goal was ever worth this.',7000,9000]);
  await d.until(()=>d.f.host.list().length===3);
  assert.deepEqual(d.f.host.list().slice(1).map(p=>p.text),['Actually, I kept the envelope.','No goal was ever worth this.']);
  assert(d.bodies.length>=3,'the uncited fresh excerpt remains queued for another request');
 }finally{d.close()}
});

test('a Worth knowing card follows the post once, only when the sharer wants background, and is then paced (ADR-081)',async()=>{
 const text='Ada Marlow is an English footballer who plays as a winger.\n\nSource: Wikipedia, “Ada Marlow”.';
 const withCard=body=>{const t=fresh(body);return result(body,{headline:'Marlow down the left',significance:2,background:{headline:'Ada Marlow',text,evidence:[{id:t.id,revision:0,quote:t.text}]}})};
 const on=await desk(withCard,'football',{background:()=>true});
 try{
  await on.say(['And that is Ada Marlow again down the left.',2000,6000]);await on.until(()=>on.f.host.list().length===2);
  assert.deepEqual(on.bodies[0].context.lookedUp,[],'the room asks by sending the pages it has already shown');
  const [post,card]=on.f.host.list();assert.equal(post.kind,'update');assert.equal(card.kind,'explainer');assert.equal(card.headline,'Ada Marlow');assert.equal(card.text,text);assert.equal(card.evidence[0].quote,'And that is Ada Marlow again down the left.');
  on.c.resetSource();
  await on.say(['Ada Marlow wins another corner on the left.',50000,54000]);await on.until(()=>on.bodies.length===2);await on.until(()=>on.f.host.list().length===3);await new Promise(r=>setTimeout(r,40));
  assert.equal(Object.hasOwn(on.bodies[1].context,'lookedUp'),false,'the gap is kept when the sharer switches sources');assert.equal(on.f.host.list().filter(e=>e.kind==='explainer').length,1,'and an unasked card is not shown');
 }finally{on.close()}
 const off=await desk(withCard,'football');
 try{await off.say(['And that is Ada Marlow again down the left.',2000,6000]);await off.until(()=>off.f.host.list().length===1);await new Promise(r=>setTimeout(r,40));
  assert.equal(Object.hasOwn(off.bodies[0].context,'lookedUp'),false);assert.equal(off.f.host.list().length,1,'background is the sharer\'s choice');}finally{off.close()}
 const forged=await desk(body=>{const t=fresh(body);return result(body,{background:{headline:'Ada Marlow',text:'Ada Marlow is the best player in the world.',evidence:[{id:t.id,revision:0,quote:t.text}]}})},'football',{background:()=>true});
 try{await forged.say(['And that is Ada Marlow again down the left.',2000,6000]);await new Promise(r=>setTimeout(r,150));assert.equal(forged.f.host.list().filter(e=>e.kind==='explainer').length,0,'wording without its Wikipedia source line is refused');}finally{forged.close()}
});

test('a Hot take follows the report as its own post, is paced, and is kept out of what the Editor reads back (ADR-081)',async()=>{
 const withTake=body=>{const t=fresh(body);return result(body,{headline:'Marlow down the left',significance:2,take:{text:'That looks a lovely bit of play to me.',evidence:[{id:t.id,revision:0,quote:t.text}]}})};
 const on=await desk(withTake,'football',{takes:()=>true});
 try{
  await on.say(['And that is Ada Marlow again down the left.',2000,6000]);await on.until(()=>on.f.host.list().length===2);
  assert.equal(on.bodies[0].context.take,true);const [post,take]=on.f.host.list();assert.equal(post.kind,'update');assert.equal(take.kind,'atmosphere');assert.equal(take.headline,'Hot take');assert.equal(take.text,'That looks a lovely bit of play to me.');
  on.c.enable(false);on.c.enable(true);
  await on.say(['Ada Marlow wins another corner on the left.',50000,54000]);await on.until(()=>on.bodies.length===2);await on.until(()=>on.f.host.list().length===3);await new Promise(r=>setTimeout(r,40));
  assert.equal(Object.hasOwn(on.bodies[1].context,'take'),false,'the gap is kept when the sharer turns the desk off and back on');assert.equal(on.f.host.list().filter(e=>e.headline==='Hot take').length,1);
  assert(!on.bodies[1].context.story.some(p=>p.headline==='Hot take'),'the Editor is never shown its own opinion as part of the story');assert(on.bodies[1].context.story.some(p=>p.headline==='Marlow down the left'));
 }finally{on.close()}
 const off=await desk(withTake,'football');
 try{await off.say(['And that is Ada Marlow again down the left.',2000,6000]);await off.until(()=>off.f.host.list().length===1);await new Promise(r=>setTimeout(r,40));assert.equal(Object.hasOwn(off.bodies[0].context,'take'),false);assert.equal(off.f.host.list().length,1,'opinion is the sharer\'s choice');}finally{off.close()}
});

test('the sharer\'s chosen programme is offered for a card first, then its cast, one name at a time (ADR-081)',async()=>{
 const film=await desk(body=>result(body,{headline:'A quiet start',significance:2}),'drama',{background:()=>true,programme:()=>({title:'The Long Field (1998 film)',kind:'programme',people:['Bea Player','Cal Actor'],peopleContext:'film cast'})});
 try{await film.say(['You should not have come back here.',2000,6000]);await film.until(()=>film.bodies.length>=1);
  assert.deepEqual(film.bodies[0].context.suggest,{term:'The Long Field (1998 film)',role:'film'});assert.deepEqual(film.bodies[0].context.lookedUp,[]);
  assert(!JSON.stringify(film.bodies[0].context).includes('Cal Actor'),'the rest of the cast stays on this device');}finally{film.close()}
 const match=await desk(body=>result(body),'football',{background:()=>true,programme:()=>({title:'Northfield v Easton',kind:'football',people:['Ada Marlow'],competition:'Northern Cup'})});
 try{await match.say(['And that is Ada Marlow again down the left.',2000,6000]);await match.until(()=>match.bodies.length>=1);assert.deepEqual(match.bodies[0].context.suggest,{term:'Northern Cup',role:'competition'});}finally{match.close()}
 const none=await desk(body=>result(body),'football',{background:()=>true});
 try{await none.say(['And that is Ada Marlow again down the left.',2000,6000]);await none.until(()=>none.bodies.length>=1);assert.equal(Object.hasOwn(none.bodies[0].context,'suggest'),false);}finally{none.close()}
});

test('own words: the room never gets the speakers’ recognised words (ADR-111)',async()=>{
 const said='The goalkeeper has been outstanding tonight. The defence holds firm against everything thrown at it.';
 const report='The home goalkeeper is the story of the evening so far. The commentators say he has been outstanding tonight.\n\nThe defence in front of him is holding firm as well. Everything thrown at it has been dealt with so far.';
 // A quote is sent back once, and a second quote is not published.
 const stubborn=await desk(body=>result(body,{kind:'quote',headline:'On the keeper',significance:2}),'football',{liveText:true,ownWords:true});
 try{
  await stubborn.say([said,2000,6000]);await stubborn.until(()=>stubborn.bodies.length===2);
  assert.match(stubborn.bodies[1].context.revise[0],/Do not copy the speakers/);
  await new Promise(r=>setTimeout(r,80));assert.equal(stubborn.f.host.list().length,0,'a verbatim post is never published');
 }finally{stubborn.close()}
 // Copying the excerpt as an update is caught the same way, and the rewritten report is published.
 const copied=await desk((body,n)=>result(body,{significance:2,headline:'Keeper in form',...(n===2?{text:report}:{})}),'football',{liveText:true,ownWords:true});
 try{
  await copied.say([said,2000,6000]);await copied.until(()=>copied.f.host.list().length===1);
  assert.equal(copied.bodies.length,2);assert.equal(copied.f.host.list()[0].text,report);
 }finally{copied.close()}
 // Without the option the earlier behaviour is unchanged.
 const old=await desk(body=>result(body,{kind:'quote',headline:'On the keeper',significance:2}),'football',{liveText:true});
 try{await old.say([said,2000,6000]);await old.until(()=>old.f.host.list().length===1);assert.equal(old.bodies.length,1)}finally{old.close()}
});

test('own words: a drama host no longer asks for verbatim dialogue posts (ADR-111)',async()=>{
 const scene='I came here for the letters, and I am not leaving without them tonight.';
 const own=await desk(body=>({kind:'update',headline:'',significance:1,text:'',model:'deepseek-flash',evidence:[]}),'drama',{ownWords:true});
 try{await own.say([scene,2000,6000]);await own.until(()=>own.bodies.length>=1);assert.equal(own.bodies[0].context.dialogue,undefined)}finally{own.close()}
 const old=await desk(body=>({kind:'update',headline:'',significance:1,text:'',model:'deepseek-flash',evidence:[]}),'drama');
 try{await old.say([scene,2000,6000]);await old.until(()=>old.bodies.length>=1);assert.equal(old.bodies[0].context.dialogue,2)}finally{old.close()}
});

const jointCall='Goal! The away side has scored. A big goal for Ada and Liv. The ball came in from the left.';
const guessedFinish={kind:'key-moment',significance:3,headline:'Visitors get a goal back',
 text:'The visitors have a goal back, with Liv Ward getting on the end of a cross. It is her first goal in weeks.'};
const anonymousFinish={kind:'key-moment',significance:3,headline:'Visitors score from a cross',
 text:'The visitors have scored from a cross. The delivery came from the left wing.'};

test('two names after a goal do not establish who scored, even for a top priority story',async()=>{
 const d=await desk((body,n)=>result(body,n===1?guessedFinish:anonymousFinish),'football',{momentsOnly:()=>true,liveText:true,ownWords:true});
 try{
  await d.say([jointCall,1000,7500]);
  await d.until(()=>d.f.host.list().length===1);
  const [sent]=d.f.host.list();
  assert.equal(sent.text,anonymousFinish.text);
  assert.equal(sent.headline,anonymousFinish.headline);
  assert.equal(d.bodies.length,2);
  assert.match(d.bodies[1].context.revise.join(' '),/scorer/i);
  assert.equal(sent.evidence[0].quote,jointCall);
 }finally{d.close()}
});

test('a guessed scorer cannot survive the rewrite in a headline, the next goal can still be reported',async()=>{
 const d=await desk((body,n)=>result(body,n===1?guessedFinish:n===2?{...anonymousFinish,headline:'Ward scores for the visitors'}:{...guessedFinish,headline:'Ward scores after the break',text:'Liv Ward finishes from a cross. The pass comes from the left wing.'}),'football',{momentsOnly:()=>true,liveText:true,ownWords:true});
 try{
  await d.say([jointCall,1000,7500]);
  await d.until(()=>d.f.host.list().length||d.statuses.some(s=>s.includes('not written up')));
  assert.equal(d.f.host.list().length,0);
  assert.equal(d.bodies.length,2);
  await d.say(['Goal! Liv Ward has scored. A big goal for Ada and Liv. A ball in from the left.',110000,116000]);
  await d.until(()=>d.f.host.list().length===1);
  assert.equal(d.f.host.list()[0].headline,'Ward scores after the break');
 }finally{d.close()}
});

test('a shortened quote cannot hide an ambiguous pair or turn an old call into evidence',()=>{
 const input=(text,quote,full=jointCall)=>unsupportedJointScorer({headline:'A goal',text,
  evidence:[{id:'one',revision:0,quote}]},[{id:'one',revision:0,text:full}]);
 assert.ok(input('Liv Ward has scored.','Goal!'));
 for(const s of ['Liv Ward scored?','If Liv Ward scored, it would be level.','Liv Ward scored last week.','Liv Ward scored but was offside.']){
  assert.ok(input('Liv Ward has scored.',s,jointCall+' '+s),s);
 }
 assert.ok(!input('The visitors have pulled a goal back.','Goal!'));
 assert.ok(!input('Liv Ward has scored.','Liv Ward scores!',jointCall+' Liv Ward scores!'));
 assert.ok(!input('Liv Ward has scored.','A goal for Halden and the crowd cheers.','A goal for Halden and the crowd cheers.'));
});

test('a joint goal call permits a named provider without crediting them with the finish',()=>{
 const full='Goal! A big goal for Ada and Liv. Ada crossed from the left.';
 const check=(text,headline='From the left')=>unsupportedJointScorer({headline,text,evidence:[{id:'one',revision:0,quote:full}]},[{id:'one',revision:0,text:full}]);
 assert.equal(check('Ada supplied the cross as the visitors scored. The delivery came from the left.'),false);
 assert.equal(check('Ada’s cross from the left led to the goal.'),false);
 assert.equal(check('Liv celebrated with Ada after the goal.'),false);
 assert.equal(check('A goal for Marsh Town after a cross from Ada.'),false);
 assert.equal(check('Goal for Liv Ward.'),true);
 for(const claim of ['Liv Ward gets on the end of a cross.','Ada scored.','Liv Ward tapped in.','Ada’s first goal in three weeks.',
   'A third goal for Liv Ward.','Liv Ward has her second goal.','Ada ends her goal drought.','The scorer was Liv Ward.','Liv Ward’s first goal.']){
   assert.equal(check(claim),true,claim);
   assert.equal(check('The delivery came from the left.',claim),true,claim);
 }
});

test('a separate cited finish supports the scorer but a question, match ending or denial does not',()=>{
 const check=(call,quote=call,claim='Liv Ward scores from a cross.')=>unsupportedJointScorer({headline:'A goal',text:claim,
    evidence:[{id:'one',revision:0,quote}]},[{id:'one',revision:0,text:jointCall+' '+call}]);
 for(const verb of ['scores','scored','has just netted','finishes','finished','taps in','tapped in']){
   const call='Liv Ward '+verb+' from the cross.';
   assert.equal(check(call,call,'Liv Ward finishes from the cross.'),false,call);
   assert.equal(check(call,call,'Ada scored from the cross.'),true,call);
 }
 for(const call of ['Liv Ward finishes the match.','If Liv Ward finishes from there, the visitors lead.',
    'A replay shows Liv Ward finishing.','Liv Ward tapped in but was offside.','Liv Ward finished last week.',
    'Liv Ward finishes from the cross?','Liv Ward got on the end of the cross.','Liv Ward finished wide.']){
   assert.equal(check(call),true,call);
 }
 assert.equal(check('Liv Ward tapped in but was offside.','Liv Ward tapped in'),true);
 assert.equal(check('Ada Ward tapped in.','Ada Ward tapped in.'),true,'the surname alone cannot transfer credit');
});

test('a missed attempt after a joint goal call cannot identify the scorer, even with a shortened citation',()=>{
 const disputed='Goal! A big goal for Ada and Liv.';
 const check=(call,quote=call)=>unsupportedJointScorer({headline:'A goal',text:'Liv Ward scored from a cross.',
    evidence:[{id:'one',revision:0,quote}]},[{id:'one',revision:0,text:disputed+' '+call}]);
 for(const call of ['Liv Ward finished off target.','Liv Ward finishes off-target.','Liv Ward finished with a shot over the bar.',
   'Liv Ward finished into the side netting.','Liv Ward finished at the wrong end.','Liv Ward finishes from the cross but the keeper saves.',
   'Liv Ward finished it wide.','Liv Ward finished off the match on the bench.','Liv Ward tapped in but it was cleared off the line.']){
   assert.equal(check(call,disputed+' '+call),true,call);
   assert.equal(check(call,call.split(' ').slice(0,3).join(' ')),true,call);
 }
 assert.equal(check('Liv Ward finished from the cross.','Liv Ward finished'),true,'cite the words that establish the finish');
 for(const call of ['Liv Ward finished off the move.','Liv Ward finishes from the cross!','Liv Ward finished into the bottom corner.',
   'Liv Ward finished off target. Liv Ward then scored.']){
   assert.equal(check(call),false,call);
 }
});
