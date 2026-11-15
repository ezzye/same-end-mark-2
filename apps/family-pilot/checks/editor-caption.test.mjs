import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {generateKeyPairSync,randomBytes,createHash,sign} from 'node:crypto';
import canonicalize from 'canonicalize';
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';
import {editorCaptionPrompt} from '../editor-prompts.mjs';
import {CLIP_CAPTION_PROMPT} from '../commentary-prompts.mjs';
import {hasNameFromOutsideClip} from '../editor-actor-policy.mjs';
const {build}=createRequire(process.cwd()+'/package.json')('esbuild');
const server=await build({entryPoints:['infra/commentary-handler.mjs'],bundle:true,platform:'node',format:'esm',write:false});
const {makeCommentaryHandler}=await import('data:text/javascript;base64,'+Buffer.from(server.outputFiles[0].contents).toString('base64'));

const reply=content=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(content)}}]}),{status:200});
const sample=text=>[{id:'c1',revision:0,text,sampleStartMs:0,sampleEndMs:5000}];
const notebook={programme:'Cup tie at Harbour Road: Halden host Marsh Town.',people:[{name:'Okoro',note:'Halden midfielder'},{name:'Vance',note:'Halden forward'}],threads:[{id:'t1',text:'Penalty awaited'}],settled:['An earlier chance']};
const context={brief:'Fictional cup tie',story:[],profile:'football',notebook};
// A scripted provider reply through the real adapter: what is accepted is the adapter's decision.
const caption=async(clipText,replyText,ctx=context)=>createDeepseekCommentary({apiKey:'k',timeoutMs:1000,fetchImpl:async()=>reply({text:replyText,evidence:[{ref:'1',quote:clipText}]})})({transcripts:sample(clipText),purpose:'clip-caption',...(ctx?{context:ctx}:{})});

test('the notebook may spell a name; the clip must establish who acted',async()=>{
 const anonymous='A shot from distance finds the net.';
 await assert.rejects(caption(anonymous,'Okoro strikes from distance and scores for Halden.'),{code:'COMMENTARY_POLICY'},'both names came only from the notebook');
 await assert.rejects(caption(anonymous,'Okoro strikes from distance and it goes in.'),{code:'COMMENTARY_POLICY'},'a person from the notebook');
 await assert.rejects(caption(anonymous,'A strike from distance finds the net for Halden.'),{code:'COMMENTARY_POLICY'},'a side from the programme line');
 await assert.rejects(caption(anonymous,'Halden take the lead with a shot from distance.'),{code:'COMMENTARY_POLICY'},'a known name opening the sentence');
 await assert.rejects(caption(anonymous,'A shot from distance by Rossi finds the net.'),{code:'COMMENTARY_POLICY'},'a name from nowhere');
 await assert.rejects(caption(anonymous,"Okoro's shot from distance finds the net."),{code:'COMMENTARY_POLICY'},'a possessive');
 assert.equal((await caption(anonymous,'A shot from distance finds the net.')).text,'A shot from distance finds the net.');
 assert.equal((await caption(anonymous,'From distance, a shot finds the net.')).text,'From distance, a shot finds the net.','an ordinary word may open the sentence');
 const named='Okoro again, from distance. It is in! Okoro scores, and Halden have the lead.';
 assert.equal((await caption(named,'Okoro scores from distance and Halden have the lead.')).text,'Okoro scores from distance and Halden have the lead.','names the clip itself uses are allowed');
 await assert.rejects(caption(anonymous,'A shot from distance finds the net in the cup tie.'),{code:'COMMENTARY_POLICY'},'the occasion came from the note, not the clip');
 await assert.rejects(caption(anonymous,'A midfielder finds the net from distance.'),{code:'COMMENTARY_POLICY'},'a role from a notebook note');
 await assert.rejects(caption(named,'Vance scores from distance and Halden have the lead.'),{code:'COMMENTARY_POLICY'},'another known name the clip does not use');
 await assert.rejects(caption('Okoro watches. A shot from distance is saved.','Okoro saves a shot from distance.'),{code:'COMMENTARY_POLICY'},'a name in the clip is not thereby the actor');
});

test('the lexical check itself',()=>{
 const clip=['A shot from distance finds the net.'];
 assert.equal(hasNameFromOutsideClip('A shot from distance finds the net.',clip,['Okoro']),false);
 assert.equal(hasNameFromOutsideClip('okoro shoots.',clip,['Okoro']),true,'case does not hide a known name');
 assert.equal(hasNameFromOutsideClip('The Net is found from distance.',clip,[]),false,'a capitalised word the clip uses');
 assert.equal(hasNameFromOutsideClip('What a finish. Distance is no problem.',clip,[]),false,'sentence openers are not treated as names');
 assert.equal(hasNameFromOutsideClip('A shot finds the net at Wembley.',clip,[]),true);
 assert.equal(hasNameFromOutsideClip('',clip,['Okoro']),false);assert.equal(hasNameFromOutsideClip(undefined,clip,['Okoro']),false);
 assert.equal(hasNameFromOutsideClip('A shot from distance finds the net in the cup tie.',clip,['Cup tie at Harbour Road']),true,'a fact from the programme line is not in the clip either');
 assert.equal(hasNameFromOutsideClip('A shot from distance finds the net.',clip,['A shot from the Halden end']),false,'background words the clip also uses, and function words, are fine');
 assert.equal(hasNameFromOutsideClip('Halden lead.',clip,['Halden host Marsh Town.']),true,'a background word opening the sentence');
});

test('with context the request uses the Editor caption prompt and sends names only; without it nothing changes',async()=>{
 const clipText='Okoro scores from distance.';let sent;
 const generate=createDeepseekCommentary({apiKey:'k',timeoutMs:1000,fetchImpl:async(_u,o)=>{sent=JSON.parse(o.body);return reply({text:'Okoro scores from distance.',evidence:[{ref:'1',quote:clipText}]})}});
 const plain=await generate({transcripts:sample(clipText),purpose:'clip-caption'});
 assert.equal(sent.messages[0].content,CLIP_CAPTION_PROMPT);assert.deepEqual(JSON.parse(sent.messages[1].content),[{ref:'1',text:clipText,sampleStartMs:0,sampleEndMs:5000}]);assert.deepEqual(Object.keys(plain).sort(),['evidence','model','text','usage']);
 const desk=await generate({transcripts:sample(clipText),purpose:'clip-caption',context});
 assert.equal(sent.messages[0].content,editorCaptionPrompt('football'));assert.match(sent.messages[0].content,/The clip must establish who acted/);assert.equal(sent.max_tokens,512);
 assert.deepEqual(JSON.parse(sent.messages[1].content),{brief:'Fictional cup tie',notebook:{programme:notebook.programme,people:notebook.people},excerpts:[{ref:'1',text:clipText,sampleStartMs:0,sampleEndMs:5000}]},'threads and settled items are not sent');
 assert.deepEqual(Object.keys(desk).sort(),['evidence','model','text','usage'],'the result shape is the plain caption shape');
 for(const bad of [{brief:'',story:[{kind:'update',headline:'x',text:'y'}]},{brief:'',story:[],revise:['Fix it.']},{brief:'',story:[],explained:['offside']}])await assert.rejects(generate({transcripts:sample(clipText),purpose:'clip-caption',context:bad}),{code:'COMMENTARY_INPUT'});
 await assert.rejects(generate({transcripts:sample(clipText),purpose:'event-selection',context:{brief:'',story:[]}}),{code:'COMMENTARY_INPUT'});
 await assert.rejects(caption('It is two-one now.','It is two-one now.'),{code:'COMMENTARY_POLICY'},'football captions still decline scores');
 assert.equal((await caption('It is two-one now.','It is two-one now.',{brief:'',story:[],profile:'general'})).text,'It is two-one now.');
 assert.doesNotMatch(editorCaptionPrompt('general'),/Describe football actions/);
 await assert.rejects(caption('A shot from distance finds the net.','Okoro scores for Halden.',null).then(r=>{assert.equal(r.text,'Okoro scores for Halden.');throw Object.assign(Error('plain path unchanged'),{code:'UNCHANGED'})}),{code:'UNCHANGED'},'the plain caption path has no context and is not altered by this check');
});

// Authenticated gateway with a real signed clip sample.
const pair=generateKeyPairSync('ed25519'),sourceKey=pair.publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('base64url');
const token=randomBytes(32).toString('base64url'),hash=s=>createHash('sha256').update(s).digest('hex'),origin='https://family.example';
test('the gateway accepts caption context without posts and passes it to the provider',async()=>{
 let time=Date.UTC(2026,10,15,12);const map=new Map(),inputs=[];
 const store={async get(k){return map.has(k)?structuredClone(map.get(k)):null},async transact(ops){if(ops.some(o=>map.get(o.key)?.version!==o.expected))return false;for(const o of ops)if(!o.check)map.set(o.key,{version:(o.expected??0)+1,data:structuredClone(o.data)});return true}};
 const roomId='0-'+randomBytes(16).toString('base64url');map.set('ROOM#0',{version:1,data:{roomId,sourceKey,profile:'semk2-room/1',started:true,hostHash:hash(token),expiresAtMs:time+14400000,members:{h:{role:'host',ready:true}}}});
 const entry={type:'clip-audio-transcript',version:'semk2-clip-audio/1',roomId,sourceKey,clipId:randomBytes(32).toString('base64url'),manifestSha256:'a'.repeat(64),durationMs:20000,sampleStartMs:0,sampleEndMs:5000,id:randomBytes(32).toString('base64url'),revision:0,text:'Okoro scores from distance.'};
 const proof={...entry,signature:sign(null,Buffer.from(canonicalize({domain:'same-end.clip-audio-transcript.v1',entry})),pair.privateKey).toString('base64url')};
 const handler=makeCommentaryHandler({store,origin,now:()=>time,generate:async input=>{inputs.push(input);return {text:'Okoro scores from distance.',model:'deepseek-flash',evidence:[{id:proof.id,revision:0,quote:'Okoro scores'}],usage:{}}}});
 const event=body=>({rawPath:'/',requestContext:{http:{method:'POST'}},headers:{origin,authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({roomId,sourceKey,requestId:randomBytes(32).toString('base64url'),transcripts:[proof],purpose:'clip-caption',...body})});
 for(const bad of [{context:{brief:'',story:[{kind:'update',headline:'x',text:'y'}]}},{context:{brief:'',story:[],revise:['Fix it.']}},{context:{brief:'',story:[],chat:['hello']}}])assert.equal((await handler(event(bad))).statusCode,400);
 assert.equal(inputs.length,0,'refused before any provider call');
 const ok=await handler(event({context}));assert.equal(ok.statusCode,200);assert.deepEqual(inputs[0].context,context);assert.equal(inputs[0].purpose,'clip-caption');
 assert.deepEqual(Object.keys(JSON.parse(ok.body).result).sort(),['evidence','model','text']);
 time+=31000;const plain=await handler(event({}));assert.equal(plain.statusCode,200);assert.equal(inputs[1].context,undefined);
});
