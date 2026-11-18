import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomBytes,createHash,sign} from 'node:crypto';
import canonicalize from 'canonicalize';
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';
import {build} from 'esbuild';
const built=await build({entryPoints:['infra/commentary-handler.mjs'],bundle:true,platform:'node',format:'esm',write:false});
const {makeCommentaryHandler}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const pair=generateKeyPairSync('ed25519'),sourceKey=pair.publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('base64url');
const token=randomBytes(32).toString('base64url'),viewer=randomBytes(32).toString('base64url'),hash=s=>createHash('sha256').update(s).digest('hex'),origin='https://family.example';
function fixture({clock=Date.UTC(2026,10,4,12),provider,reportError,additionalFrontendOrigins=[]}={}){
 let time=clock,calls=0,beforeTransact;const map=new Map(),transactions=[];
 const store={async get(k){return map.has(k)?structuredClone(map.get(k)):null},async transact(ops){if(beforeTransact)await beforeTransact();if(ops.some(o=>map.get(o.key)?.version!==o.expected))return false;transactions.push(structuredClone(ops));for(const o of ops)if(!o.check)map.set(o.key,{version:(o.expected??0)+1,data:structuredClone(o.data)});return true}};
 const create=(slot=0)=>{const roomId=slot+'-'+randomBytes(16).toString('base64url');map.set('ROOM#'+slot,{version:1,data:{roomId,sourceKey,profile:'semk2-room/1',started:true,hostHash:hash(token),viewerHash:hash(viewer),expiresAtMs:time+14400000,members:{h:{role:'host',ready:true}}}});return roomId};
 const proof=(roomId,text='The Green team lead two goals to one.',startMs=0,endMs=1000)=>{const e={type:'automatic-transcript',version:'semk2-transcript/1',roomId,sourceKey,id:randomBytes(32).toString('base64url'),revision:0,text,startMs,endMs};return {...e,signature:sign(null,Buffer.from(canonicalize({domain:'same-end.automatic-transcript.v1',entry:e})),pair.privateKey).toString('base64url')}};
 const handler=makeCommentaryHandler({store,origin,additionalFrontendOrigins,reportError,now:()=>time,generate:async input=>{calls++;if(provider)return provider(input);const t=input.transcripts[0];return {text:'According to the audio, the Green team lead.',model:'deepseek-flash',evidence:[{id:t.id,revision:t.revision,quote:'The Green team'}],usage:{promptTokens:1}}}});
 const event=(roomId,extra={})=>({rawPath:'/',requestContext:{http:{method:'POST'}},headers:{origin,authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({roomId,sourceKey,requestId:randomBytes(32).toString('base64url'),transcripts:[proof(roomId)]}),...extra});
 return {map,transactions,create,proof,event,handler,set beforeTransact(f){beforeTransact=f},get calls(){return calls},setTime:t=>{time=t},get time(){return time}};
}
test('only signed, matching, ready hosts may request commentary; media and viewer input fail before provider',async()=>{
 const f=fixture(),r=f.create(),e=f.event(r);for(const x of [{...e,headers:{...e.headers,origin:'https://other.example'}},{...e,headers:{...e.headers,authorization:'Bearer '+viewer}},{...e,body:e.body.replace('The Green team','Forged content')},{...e,body:JSON.stringify({...JSON.parse(e.body),audio:'not allowed'})},{...e,isBase64Encoded:true}])assert.notEqual((await f.handler(x)).statusCode,200);
 assert.equal(f.calls,0);const good=await f.handler(e);assert.equal(good.statusCode,200);assert(!('usage'in JSON.parse(good.body).result));assert.equal(f.calls,1);
 assert(f.transactions[0].every(o=>!JSON.stringify(o.data||{}).includes('Green')));
});
test('Editor accepts a standalone room only at its exact storage key',async()=>{
 const f=fixture({provider:({transcripts:[sample]})=>({
  kind:'update',headline:'Match update',significance:1,text:sample.text,
  model:'deepseek-flash',evidence:[{id:sample.id,revision:sample.revision,quote:sample.text}]
 })});
 f.create();
 const roomId=randomBytes(16).toString('base64url'),storageKey='ROOM#'+roomId,legacy=f.map.get('ROOM#0');
 const row={...legacy,data:{...legacy.data,creationClass:'public',roomId}};
 f.map.set(storageKey,row);
 const request=()=>{const event=f.event(roomId);return {...event,body:JSON.stringify({...JSON.parse(event.body),purpose:'editor',freshRefs:[1]})}};
 const accepted=await f.handler(request());
 assert.equal(accepted.statusCode,200);
 assert.equal(f.transactions[0][0].key,storageKey);
 f.map.set(storageKey,legacy);
 assert.equal((await f.handler(request())).statusCode,403);
 assert.equal(f.calls,1);
});
test('legacy visual context is removed before Editor and clip-caption generation',async()=>{
 const context={brief:'Fictional football',story:[],profile:'football'};
 const received=[],f=fixture({provider:input=>{
  received.push(input.context);
  const t=input.transcripts[0],result={text:t.text,evidence:[{id:t.id,revision:t.revision,quote:t.text}],model:'deepseek-flash'};
  return input.purpose==='editor'?{...result,kind:'update',headline:'Opening play',significance:1}:result;
 }});
 const roomId=f.create(),editorProof=f.proof(roomId,'The play moves down the wing.');
 const clip={type:'clip-audio-transcript',version:'semk2-clip-audio/1',roomId,sourceKey,clipId:randomBytes(32).toString('base64url'),manifestSha256:'a'.repeat(64),durationMs:10000,sampleStartMs:0,sampleEndMs:5000,id:randomBytes(32).toString('base64url'),revision:0,text:'The play moves down the wing.'};
 const clipProof={...clip,signature:sign(null,Buffer.from(canonicalize({domain:'same-end.clip-audio-transcript.v1',entry:clip})),pair.privateKey).toString('base64url')};
 for(const [purpose,transcript] of [['editor',editorProof],['clip-caption',clipProof]]){
  const e=f.event(roomId);
  e.body=JSON.stringify({...JSON.parse(e.body),purpose,transcripts:[transcript],
   context:{...context,screen:'Scoreboard: FOX 1–0 BIR · clock 34:12.',graphicText:'RED CARD. THE CAPTAIN IS SENT OFF.'}});
  assert.equal((await f.handler(e)).statusCode,200);
 }
 assert.deepEqual(received,[context,context]);
});

test('origin preflight permits precisely the required headers and no wildcard',async()=>{
 const f=fixture(),e={rawPath:'/',requestContext:{http:{method:'OPTIONS'}},headers:{origin,'access-control-request-method':'POST','access-control-request-headers':'authorization, content-type'}};const ok=await f.handler(e);assert.equal(ok.statusCode,204);assert.equal(ok.headers['Access-Control-Allow-Origin'],origin);assert.equal((await f.handler({...e,headers:{...e.headers,'access-control-request-headers':'x-unknown'}})).statusCode,403);
});
test('duplicate concurrent IDs claim one request ID atomically and bill once',async()=>{
 const f=fixture(),r=f.create(),e=f.event(r);const results=await Promise.all([f.handler(e),f.handler(e),f.handler(e)]);assert.deepEqual(results.map(r=>r.statusCode).sort(),[200,409,409]);assert.equal(f.calls,1);assert.equal(f.transactions.length,1);assert.equal(f.transactions[0].length,2);
 f.setTime(f.time+31000);assert.equal((await f.handler(e)).statusCode,409);assert.equal(f.calls,1);
});
test('provider failure consumes the reservation; a duplicate can never rebill it',async()=>{
 const f=fixture({provider:()=>{throw Error('private provider failure')}}),r=f.create(),e=f.event(r);const result=await f.handler(e);assert.equal(result.statusCode,503);assert(!result.body.includes('private'));assert.equal((await f.handler(e)).statusCode,409);assert.equal(f.calls,1);
});
test('a full public or owner room can send distinct requests immediately even with exhausted legacy counters', async () => {
 for(const roomClass of [undefined, 'public']) {
  const f=fixture(), room=f.create();
  if(roomClass) f.map.get('ROOM#0').data.creationClass=roomClass;
  const oldKeys=['AI_ROOM#'+room,'AI_SOURCE#'+room+'#'+hash(sourceKey),'AI_DAY#2026-11-04','AI_PUBLIC_DAY#2026-11-04'];
  for(const key of oldKeys) f.map.set(key,{version:7,data:{count:200000,lastAt:f.time}});
  for(let i=0;i<245;i++) assert.equal((await f.handler(f.event(room))).statusCode,200);
  assert.equal(f.calls,245);
  for(const key of oldKeys) assert.equal(f.map.get(key).version,7);
  for(const ops of f.transactions) {
   assert.equal(ops.length,2);
   assert.equal(ops[0].key,'ROOM#0');
   assert.match(ops[1].key,/^AI_REQ#/);
  }
 }
});
test('day rollover does not reset a request identity',async()=>{
 const f=fixture({clock:Date.UTC(2026,10,4,23,59,45)}),r=f.create(),e=f.event(r);
 assert.equal((await f.handler(e)).statusCode,200);f.setTime(f.time+31000);
 assert.equal((await f.handler(e)).statusCode,409);assert.equal((await f.handler(f.event(r))).statusCode,200);assert.equal(f.calls,2);
});
test('a room ending during provider work suppresses output without returning private errors',async()=>{
 let release;const ready=new Promise(r=>release=r);const f=fixture({provider:async({transcripts:[t]})=>{await ready;return {text:'No longer live',model:'deepseek-flash',evidence:[{id:t.id,revision:t.revision,quote:'The Green team'}]}}}),room=f.create(),pending=f.handler(f.event(room));await new Promise(r=>setTimeout(r,0));f.map.delete('ROOM#0');release();assert.equal((await pending).statusCode,409);assert.equal(f.calls,1);
});

test('authorization changing during reservation cannot disclose text or claim a request',async()=>{
 const f=fixture(),room=f.create();f.beforeTransact=()=>{f.map.delete('ROOM#0')};const result=await f.handler(f.event(room));assert.equal(result.statusCode,403);assert.equal(f.calls,0);assert.equal(f.transactions.length,0);assert.equal([...f.map.keys()].filter(k=>k.startsWith('AI_')).length,0);
});

test('provider diagnostics contain only allowlisted codes, never key, words or arbitrary error text',async()=>{
 const reports=[],f=fixture({provider:()=>{const e=Error('private phrase and key');e.code='secret-key';e.safeDetail='private phrase';throw e},reportError:r=>reports.push(r)});const room=f.create();await f.handler(f.event(room));assert.deepEqual(reports,[{code:'COMMENTARY_RESULT',detail:'UNSPECIFIED'}]);
 for(const thrown of [Object.assign(Error('private'),{safeDetail:{secret:'must not log',toString(){return 'HTTP_403'}}}),Object.defineProperty({},'code',{get(){throw Error('private getter')}})]){const logs=[],x=fixture({provider:()=>{throw thrown},reportError:r=>logs.push(r)});assert.equal((await x.handler(x.event(x.create()))).statusCode,503);assert.deepEqual(logs,[{code:'COMMENTARY_RESULT',detail:'UNSPECIFIED'}]);}
 const useful=[],g=fixture({provider:()=>{throw Object.assign(Error('not retained'),{code:'COMMENTARY_PROVIDER',safeDetail:'HTTP_403'})},reportError:r=>useful.push(r)});await g.handler(g.event(g.create()));assert.deepEqual(useful,[{code:'COMMENTARY_PROVIDER',detail:'HTTP_403'}]);
 for (const detail of ['SUPPORT_TOO_WIDE','EVIDENCE_SHAPE','EVIDENCE_QUOTE_LIMIT','RESULT_TOO_LARGE']) {
  const logs=[], f=fixture({provider:()=>{throw Object.assign(Error('private generated text'),{code:'COMMENTARY_RESPONSE',safeDetail:detail})},reportError:r=>logs.push(r)});
  const response=await f.handler(f.event(f.create()));
  assert.equal(response.statusCode,503);
  assert.deepEqual(JSON.parse(response.body),{code:'COMMENTARY_FAILED'});
  assert.deepEqual(logs,[{code:'COMMENTARY_RESPONSE',detail}]);
 }
});

test('overlapping AI requests retain their own origin across asynchronous provider work',async()=>{
 const releases=[];let entered=0,ready;const both=new Promise(r=>ready=r);
 const f=fixture({additionalFrontendOrigins:['https://sameend.com'],provider:({transcripts:[t]})=>new Promise(resolve=>{releases.push(()=>resolve({text:'According to the audio, the Green team lead.',model:'deepseek-flash',evidence:[{id:t.id,revision:t.revision,quote:'The Green team'}]}));if(++entered===2)ready()})});
 const a=f.event(f.create(0)),b=f.event(f.create(1));b.headers.origin='https://sameend.com';const pa=f.handler(a),pb=f.handler(b);await both;releases[1]();const rb=await pb;releases[0]();const ra=await pa;assert.equal(ra.statusCode,200);assert.equal(rb.statusCode,200);assert.equal(ra.headers['Access-Control-Allow-Origin'],origin);assert.equal(rb.headers['Access-Control-Allow-Origin'],'https://sameend.com');
});
test('event selection requires signed-host authorization and allows consecutive requests',async()=>{const f=fixture({provider:({transcripts,purpose})=>{assert.equal(purpose,'event-selection');return {event:{kind:'other',evidence:[{index:0,quote:transcripts[0].text.slice(0,14)}]}}}}),room=f.create(),e=f.event(room);e.body=JSON.stringify({...JSON.parse(e.body),purpose:'event-selection'});const ok=await f.handler(e);assert.equal(ok.statusCode,200);assert.equal(JSON.parse(ok.body).result.event.kind,'other');const next={...e,body:JSON.stringify({...JSON.parse(e.body),requestId:randomBytes(32).toString('base64url')})};assert.equal((await f.handler(next)).statusCode,200);assert.equal(f.calls,2)});


test('valid reversed signed excerpts reach the provider in offset order with evidence identity preserved',async()=>{
 let providerBody;
 const actual=createDeepseekCommentary({apiKey:'fixture-only',fetchImpl:async(_url,options)=>{
  providerBody=JSON.parse(options.body);
  return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({text:'The audio describes a restart.',evidence:[{ref:'2',quote:'The goalkeeper prepares the restart.'}]})}}]}));
 }});
 const f=fixture({provider:actual}),room=f.create();
 const earlier=f.proof(room,'A cross comes in.',60191,64191),later=f.proof(room,'The goalkeeper prepares the restart.',70191,77191);
 const reversed=Object.freeze([later,earlier]),e=f.event(room);
 e.body=JSON.stringify({...JSON.parse(e.body),transcripts:reversed,freshRefs:[1]});
 const result=await f.handler(e);assert.equal(result.statusCode,200);assert.equal(f.calls,1);
 assert.deepEqual(JSON.parse(providerBody.messages[1].content),[{ref:'1',text:earlier.text,fresh:false},{ref:'2',text:later.text,fresh:true}]);
 assert.deepEqual(JSON.parse(result.body).result.evidence,[{id:later.id,revision:later.revision,quote:later.text}]);
 assert.deepEqual(reversed,[later,earlier]);
 assert.match(providerBody.messages[0].content,/does not prove a shared recording or continuous action/);
 assert(!JSON.stringify(providerBody).includes(room));assert(!JSON.stringify(providerBody).includes(sourceKey));
 assert(!JSON.stringify(providerBody).includes(later.id));assert(!JSON.stringify(providerBody).includes('startMs'));
});

test('numeric-score policy decline consumes one reserved attempt and returns no generated prose',async()=>{
 let network=0;const reports=[];
 const actual=createDeepseekCommentary({apiKey:'fixture-only',fetchImpl:async()=>{
  network++;return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({text:'The audio says a save was made and the score is two goals to one.',evidence:[{ref:'1',quote:'A save is heard.'}]})}}]}));
 }});
 const f=fixture({provider:actual,reportError:r=>reports.push(r)}),room=f.create(),e=f.event(room);
 const raw=f.proof(room,'A save is heard. Other words are unclear.');
 e.body=JSON.stringify({...JSON.parse(e.body),transcripts:[raw]});
 const result=await f.handler(e);assert.equal(result.statusCode,422);
 assert.deepEqual(JSON.parse(result.body),{code:'COMMENTARY_DECLINED'});
 assert.deepEqual(reports,[{code:'COMMENTARY_POLICY',detail:'UNSPECIFIED'}]);
 assert.equal(f.calls,1);assert.equal(network,1);assert.equal(f.transactions.length,1);
 assert.equal((await f.handler(e)).statusCode,409);assert.equal(network,1);
 assert.equal(raw.text,'A save is heard. Other words are unclear.');
 assert(!result.body.includes('two goals'));assert(!JSON.stringify([...f.map.values()]).includes(raw.text));
});

test('cross-room proofs and unexpected room classes are refused before provider work',async()=>{
 const f=fixture(),r=f.create(0),other=f.create(1);f.map.get('ROOM#0').data.creationClass='public';
 const mismatch=f.event(other);mismatch.body=JSON.stringify({...JSON.parse(mismatch.body),roomId:r});assert.notEqual((await f.handler(mismatch)).statusCode,200);
 f.map.get('ROOM#1').data.creationClass='owner';
 assert.equal((await f.handler(f.event(other))).statusCode,503);assert.equal(f.calls,0);
});
test('a room revision change retries its conditional request claim',async()=>{
 const f=fixture(),room=f.create();
 let once=true;f.beforeTransact=()=>{if(once){once=false;f.map.get('ROOM#0').version++}};
 assert.equal((await f.handler(f.event(room))).statusCode,200);assert.equal(f.transactions.length,1);assert.equal(f.calls,1);
});
test('fresh source positions are validated before billing and passed only for commentary',async()=>{
 let received;const f=fixture({provider:async input=>{received=input;const t=input.transcripts[1];return {text:'The ball is cleared.',model:'deepseek-flash',evidence:[{id:t.id,revision:t.revision,quote:'cleared'}]}}}),room=f.create();
 const base=f.event(room),first=f.proof(room,'A cross.',0,1000),second=f.proof(room,'The ball is cleared.',1000,2000),body={...JSON.parse(base.body),transcripts:[first,second]};
 for(const freshRefs of [[],[0],[3],[1,1],['1'],['arbitrary-id']]){const e={...base,body:JSON.stringify({...body,freshRefs})};assert.equal((await f.handler(e)).statusCode,400);assert.equal(f.calls,0)}
 const badPurpose={...base,body:JSON.stringify({...body,purpose:'event-selection',freshRefs:[1]})};assert.equal((await f.handler(badPurpose)).statusCode,400);assert.equal(f.calls,0);
 const good={...base,body:JSON.stringify({...body,freshRefs:[2]})};assert.equal((await f.handler(good)).statusCode,200);assert.deepEqual(received.freshRefs,[2]);assert.equal(f.calls,1);
});

test('overlong or overlapping signed source windows fail before provider reservation',async()=>{
 const f=fixture(),room=f.create(),base=f.event(room);
 const long=f.proof(room,'A long source frame.',0,25001),outer=f.proof(room,'A long overlap.',0,26000),inner=f.proof(room,'A later short frame.',10000,11000);
 for(const transcripts of [[long],[outer,inner]]){const e={...base,body:JSON.stringify({...JSON.parse(base.body),transcripts,freshRefs:[1]})};assert.equal((await f.handler(e)).statusCode,400);assert.equal(f.calls,0)}
});

// The additional publisher has a distinct key and member session; neither a
// viewer token nor the room owner's departure grants or removes that authority.
test('additional publisher clip requests require the active coordinator session and current signed generation',async()=>{
 const f=fixture(),room=f.create(),session=randomBytes(32).toString('base64url'),member=hash(session),other=generateKeyPairSync('ed25519'),otherKey=other.publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('base64url'),peerId=randomBytes(12).toString('base64url');
 const ownerRoom=f.map.get('ROOM#0'),data=ownerRoom.data;delete data.members.h;data.members.v={id:peerId,role:'viewer',ready:true,sessionHash:member};
 const unsigned={version:'semk2-publisher/1',roomId:room,member,sourceKey:otherKey,generation:1,action:'grant',issuedAtMs:f.time,expiresAtMs:f.time+120000};
 const signedRecord={...unsigned,signature:sign(null,Buffer.from(canonicalize({domain:'same-end.publisher-authority.v1',record:unsigned})),pair.privateKey).toString('base64url')};data.publisherRegistry={revision:1,records:{[member]:signedRecord}};
 const sample={type:'clip-audio-transcript',version:'semk2-clip-audio/1',roomId:room,sourceKey:otherKey,clipId:randomBytes(32).toString('base64url'),manifestSha256:'a'.repeat(64),durationMs:20000,sampleStartMs:0,sampleEndMs:10000,id:randomBytes(32).toString('base64url'),revision:0,text:'The Green team lead two goals to one.'};
 const proof={...sample,signature:sign(null,Buffer.from(canonicalize({domain:'same-end.clip-audio-transcript.v1',entry:sample})),other.privateKey).toString('base64url')};
 const e=f.event(room),body={roomId:room,sourceKey:otherKey,requestId:randomBytes(32).toString('base64url'),purpose:'clip-caption',transcripts:[proof],publisher:{generation:1,peerId}};e.headers.authorization='Bearer '+session;e.body=JSON.stringify(body);
 for(const bad of [ {...e,headers:{...e.headers,authorization:'Bearer '+viewer}}, {...e,body:JSON.stringify({...body,publisher:{generation:2,peerId}})}, {...e,body:JSON.stringify({...body,publisher:{generation:1,peerId:randomBytes(12).toString('base64url')}})}, {...e,body:JSON.stringify({...body,sourceKey,transcripts:[proof]})}, {...e,body:JSON.stringify({...body,purpose:'commentary'})} ])assert.notEqual((await f.handler(bad)).statusCode,200);
 assert.equal(f.calls,0);assert.equal((await f.handler(e)).statusCode,200);assert.equal(f.calls,1);assert.equal((await f.handler(e)).statusCode,409);
 assert(!JSON.stringify([...f.map.values()]).includes(sample.text));
 // An existing source counter cannot block a new signed request.
 f.setTime(f.time+31000);f.map.set('AI_SOURCE#'+room+'#'+hash(otherKey),{version:2,data:{count:80}});
 assert.equal((await f.handler({...e,body:JSON.stringify({...body,requestId:randomBytes(32).toString('base64url')})})).statusCode,200);
 data.members.h={role:'host',ready:true};ownerRoom.version++;assert.equal((await f.handler(f.event(room))).statusCode,200);assert.equal(f.calls,3);
});

for(const change of ['withdrawal','session replacement'])test('publisher '+change+' while provider works suppresses its result',async()=>{
 let release,entered;const ready=new Promise(r=>entered=r),wait=new Promise(r=>release=r);
 const f=fixture({provider:async({transcripts:[t]})=>{entered();await wait;return {text:'The Green team lead.',model:'deepseek-flash',evidence:[{id:t.id,revision:0,quote:'The Green team'}]}}}),room=f.create(),session=randomBytes(32).toString('base64url'),member=hash(session),identity=generateKeyPairSync('ed25519'),publicKey=identity.publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('base64url'),peerId=randomBytes(12).toString('base64url'),r=f.map.get('ROOM#0');
 r.data.members={v:{id:peerId,role:'viewer',ready:true,sessionHash:member}};const grant={version:'semk2-publisher/1',roomId:room,member,sourceKey:publicKey,generation:1,action:'grant',issuedAtMs:f.time,expiresAtMs:f.time+120000};r.data.publisherRegistry={revision:1,records:{[member]:{...grant,signature:sign(null,Buffer.from(canonicalize({domain:'same-end.publisher-authority.v1',record:grant})),pair.privateKey).toString('base64url')}}};
 const sample={type:'clip-audio-transcript',version:'semk2-clip-audio/1',roomId:room,sourceKey:publicKey,clipId:randomBytes(32).toString('base64url'),manifestSha256:'b'.repeat(64),durationMs:20000,sampleStartMs:0,sampleEndMs:10000,id:randomBytes(32).toString('base64url'),revision:0,text:'The Green team lead.'},proof={...sample,signature:sign(null,Buffer.from(canonicalize({domain:'same-end.clip-audio-transcript.v1',entry:sample})),identity.privateKey).toString('base64url')};
 const e=f.event(room);e.headers.authorization='Bearer '+session;e.body=JSON.stringify({roomId:room,sourceKey:publicKey,requestId:randomBytes(32).toString('base64url'),purpose:'clip-caption',transcripts:[proof],publisher:{generation:1,peerId}});const pending=f.handler(e);await ready;if(change==='session replacement')r.data.members.v.id=randomBytes(12).toString('base64url');else {const revoke={...grant,generation:2,action:'revoke'};r.data.publisherRegistry.records[member]={...revoke,signature:sign(null,Buffer.from(canonicalize({domain:'same-end.publisher-authority.v1',record:revoke})),pair.privateKey).toString('base64url')}}r.version++;release();assert.equal((await pending).statusCode,409);assert.equal(f.calls,1);
});

test('simultaneous owner and authorised publisher can each send without a shared time slot',async()=>{
 const f=fixture(),room=f.create(),session=randomBytes(32).toString('base64url'),member=hash(session),identity=generateKeyPairSync('ed25519'),pubKey=identity.publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('base64url'),peerId=randomBytes(12).toString('base64url'),r=f.map.get('ROOM#0');
 r.data.members.v={id:peerId,role:'viewer',ready:true,sessionHash:member};const grant={version:'semk2-publisher/1',roomId:room,member,sourceKey:pubKey,generation:1,action:'grant',issuedAtMs:f.time,expiresAtMs:f.time+600000};r.data.publisherRegistry={revision:1,records:{[member]:{...grant,signature:sign(null,Buffer.from(canonicalize({domain:'same-end.publisher-authority.v1',record:grant})),pair.privateKey).toString('base64url')}}};
 const sample={type:'clip-audio-transcript',version:'semk2-clip-audio/1',roomId:room,sourceKey:pubKey,clipId:randomBytes(32).toString('base64url'),manifestSha256:'b'.repeat(64),durationMs:20000,sampleStartMs:0,sampleEndMs:10000,id:randomBytes(32).toString('base64url'),revision:0,text:'The Green team lead.'},proof={...sample,signature:sign(null,Buffer.from(canonicalize({domain:'same-end.clip-audio-transcript.v1',entry:sample})),identity.privateKey).toString('base64url')};
 const additional=()=>{const e=f.event(room);e.headers.authorization='Bearer '+session;e.body=JSON.stringify({roomId:room,sourceKey:pubKey,requestId:randomBytes(32).toString('base64url'),purpose:'clip-caption',transcripts:[proof],publisher:{generation:1,peerId}});return e};
 for(let i=0;i<2;i++){
  const both=await Promise.all([f.handler(f.event(room)),f.handler(additional())]);
  assert.deepEqual(both.map(reply=>reply.statusCode),[200,200]);
 }
 assert.equal(f.calls,4);
});
test('isolated pilot slots retain the same host authentication',async()=>{for(const slot of [32,33,34]){const f=fixture(),room=f.create(slot),event=f.event(room);assert.equal((await f.handler({...event,headers:{...event.headers,authorization:'Bearer '+viewer}})).statusCode,403);assert.equal((await f.handler(event)).statusCode,200)}const f=fixture(),room=f.create(35);assert.notEqual((await f.handler(f.event(room))).statusCode,200)});

test('exhausted providers return exact non-retryable unavailable and keep the room intact',async()=>{
 const f=fixture({provider:()=>{throw Object.assign(Error('funds'),{code:'COMMENTARY_UNAVAILABLE'})}}),room=f.create(),before=structuredClone(f.map.get('ROOM#0'));
 const result=await f.handler(f.event(room));assert.equal(result.statusCode,503);assert.equal(result.body,'{"code":"COMMENTARY_UNAVAILABLE"}');assert.deepEqual(f.map.get('ROOM#0'),before);assert.equal(f.calls,1);
});
