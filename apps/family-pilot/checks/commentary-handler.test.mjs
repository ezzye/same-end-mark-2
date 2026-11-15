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
function fixture({clock=Date.UTC(2026,10,4,12),provider,reportError,additionalFrontendOrigins=[],publicDayRequests}={}){
 let time=clock,calls=0,beforeTransact;const map=new Map(),transactions=[];
 const store={async get(k){return map.has(k)?structuredClone(map.get(k)):null},async transact(ops){if(beforeTransact)await beforeTransact();if(ops.some(o=>map.get(o.key)?.version!==o.expected))return false;transactions.push(structuredClone(ops));for(const o of ops)if(!o.check)map.set(o.key,{version:(o.expected??0)+1,data:structuredClone(o.data)});return true}};
 const create=(slot=0)=>{const roomId=slot+'-'+randomBytes(16).toString('base64url');map.set('ROOM#'+slot,{version:1,data:{roomId,sourceKey,profile:'semk2-room/1',started:true,hostHash:hash(token),viewerHash:hash(viewer),expiresAtMs:time+14400000,members:{h:{role:'host',ready:true}}}});return roomId};
 const proof=(roomId,text='The Green team lead two goals to one.',startMs=0,endMs=1000)=>{const e={type:'automatic-transcript',version:'semk2-transcript/1',roomId,sourceKey,id:randomBytes(32).toString('base64url'),revision:0,text,startMs,endMs};return {...e,signature:sign(null,Buffer.from(canonicalize({domain:'same-end.automatic-transcript.v1',entry:e})),pair.privateKey).toString('base64url')}};
 const handler=makeCommentaryHandler({store,origin,additionalFrontendOrigins,reportError,publicDayRequests,now:()=>time,generate:async input=>{calls++;if(provider)return provider(input);const t=input.transcripts[0];return {text:'According to the audio, the Green team lead.',model:'deepseek-flash',evidence:[{id:t.id,revision:t.revision,quote:'The Green team'}],usage:{promptTokens:1}}}});
 const event=(roomId,extra={})=>({rawPath:'/',requestContext:{http:{method:'POST'}},headers:{origin,authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({roomId,sourceKey,requestId:randomBytes(32).toString('base64url'),transcripts:[proof(roomId)]}),...extra});
 return {map,transactions,create,proof,event,handler,set beforeTransact(f){beforeTransact=f},get calls(){return calls},setTime:t=>{time=t},get time(){return time}};
}
test('only signed, matching, ready hosts may request commentary; media and viewer input fail before provider',async()=>{
 const f=fixture(),r=f.create(),e=f.event(r);for(const x of [{...e,headers:{...e.headers,origin:'https://other.example'}},{...e,headers:{...e.headers,authorization:'Bearer '+viewer}},{...e,body:e.body.replace('The Green team','Forged content')},{...e,body:JSON.stringify({...JSON.parse(e.body),audio:'not allowed'})},{...e,isBase64Encoded:true}])assert.notEqual((await f.handler(x)).statusCode,200);
 assert.equal(f.calls,0);const good=await f.handler(e);assert.equal(good.statusCode,200);assert(!('usage'in JSON.parse(good.body).result));assert.equal(f.calls,1);
 assert(f.transactions[0].every(o=>!JSON.stringify(o.data||{}).includes('Green')));
});
test('origin preflight permits precisely the required headers and no wildcard',async()=>{
 const f=fixture(),e={rawPath:'/',requestContext:{http:{method:'OPTIONS'}},headers:{origin,'access-control-request-method':'POST','access-control-request-headers':'authorization, content-type'}};const ok=await f.handler(e);assert.equal(ok.statusCode,204);assert.equal(ok.headers['Access-Control-Allow-Origin'],origin);assert.equal((await f.handler({...e,headers:{...e.headers,'access-control-request-headers':'x-unknown'}})).statusCode,403);
});
test('duplicate concurrent IDs reserve all quota records atomically and bill once',async()=>{
 const f=fixture(),r=f.create(),e=f.event(r);const results=await Promise.all([f.handler(e),f.handler(e),f.handler(e)]);assert.deepEqual(results.map(r=>r.statusCode).sort(),[200,409,409]);assert.equal(f.calls,1);assert.equal(f.transactions.length,1);assert.equal(f.transactions[0].length,5);
 f.setTime(f.time+31000);assert.equal((await f.handler(e)).statusCode,409);assert.equal(f.calls,1);
});
test('provider failure consumes the reservation; a duplicate can never rebill it',async()=>{
 const f=fixture({provider:()=>{throw Error('private provider failure')}}),r=f.create(),e=f.event(r);const result=await f.handler(e);assert.equal(result.statusCode,503);assert(!result.body.includes('private'));assert.equal((await f.handler(e)).statusCode,409);assert.equal(f.calls,1);
});
test('room and shared UTC-day limits cannot be bypassed using another request or room',async()=>{
 const f=fixture(),r=f.create(),e=f.event(r);assert.equal((await f.handler(e)).statusCode,200);assert.equal((await f.handler(f.event(r))).statusCode,429);f.setTime(f.time+31000);f.map.set('AI_ROOM#'+r,{version:3,data:{count:240,lastAt:f.time-31000}});assert.equal((await f.handler(f.event(r))).statusCode,429);
 const other=f.create(1);f.map.set('AI_DAY#2026-11-04',{version:1,data:{count:100000}});assert.equal((await f.handler(f.event(other))).statusCode,429);assert.equal(f.calls,1);
});
test('day rollover changes only the global bucket and never resets request identity',async()=>{
 const f=fixture({clock:Date.UTC(2026,10,4,23,59,45)}),r=f.create(),e=f.event(r);assert.equal((await f.handler(e)).statusCode,200);f.setTime(f.time+31000);assert.equal((await f.handler(e)).statusCode,409);assert.equal((await f.handler(f.event(r))).statusCode,200);assert(f.map.has('AI_DAY#2026-11-05'));
});
test('a room ending during provider work suppresses output without returning private errors',async()=>{
 let release;const ready=new Promise(r=>release=r);const f=fixture({provider:async({transcripts:[t]})=>{await ready;return {text:'No longer live',model:'deepseek-flash',evidence:[{id:t.id,revision:t.revision,quote:'The Green team'}]}}}),room=f.create(),pending=f.handler(f.event(room));await new Promise(r=>setTimeout(r,0));f.map.delete('ROOM#0');release();assert.equal((await pending).statusCode,409);assert.equal(f.calls,1);
});

test('authorization changing during quota reservation cannot disclose text or consume quota',async()=>{
 const f=fixture(),room=f.create();f.beforeTransact=()=>{f.map.delete('ROOM#0')};const result=await f.handler(f.event(room));assert.equal(result.statusCode,403);assert.equal(f.calls,0);assert.equal(f.transactions.length,0);assert.equal([...f.map.keys()].filter(k=>k.startsWith('AI_')).length,0);
});

test('provider diagnostics contain only allowlisted codes, never key, words or arbitrary error text',async()=>{
 const reports=[],f=fixture({provider:()=>{const e=Error('private phrase and key');e.code='secret-key';e.safeDetail='private phrase';throw e},reportError:r=>reports.push(r)});const room=f.create();await f.handler(f.event(room));assert.deepEqual(reports,[{code:'COMMENTARY_RESULT',detail:'UNSPECIFIED'}]);
 for(const thrown of [Object.assign(Error('private'),{safeDetail:{secret:'must not log',toString(){return 'HTTP_403'}}}),Object.defineProperty({},'code',{get(){throw Error('private getter')}})]){const logs=[],x=fixture({provider:()=>{throw thrown},reportError:r=>logs.push(r)});assert.equal((await x.handler(x.event(x.create()))).statusCode,503);assert.deepEqual(logs,[{code:'COMMENTARY_RESULT',detail:'UNSPECIFIED'}]);}
 const useful=[],g=fixture({provider:()=>{throw Object.assign(Error('not retained'),{code:'COMMENTARY_PROVIDER',safeDetail:'HTTP_403'})},reportError:r=>useful.push(r)});await g.handler(g.event(g.create()));assert.deepEqual(useful,[{code:'COMMENTARY_PROVIDER',detail:'HTTP_403'}]);
 const support=[],s=fixture({provider:()=>{throw Object.assign(Error('private generated text'),{code:'COMMENTARY_RESPONSE',safeDetail:'SUPPORT_TOO_WIDE'})},reportError:r=>support.push(r)});assert.equal((await s.handler(s.event(s.create()))).statusCode,503);assert.deepEqual(support,[{code:'COMMENTARY_RESPONSE',detail:'SUPPORT_TOO_WIDE'}]);
});

test('overlapping AI requests retain their own origin across asynchronous provider work',async()=>{
 const releases=[];let entered=0,ready;const both=new Promise(r=>ready=r);
 const f=fixture({additionalFrontendOrigins:['https://sameend.com'],provider:({transcripts:[t]})=>new Promise(resolve=>{releases.push(()=>resolve({text:'According to the audio, the Green team lead.',model:'deepseek-flash',evidence:[{id:t.id,revision:t.revision,quote:'The Green team'}]}));if(++entered===2)ready()})});
 const a=f.event(f.create(0)),b=f.event(f.create(1));b.headers.origin='https://sameend.com';const pa=f.handler(a),pb=f.handler(b);await both;releases[1]();const rb=await pb;releases[0]();const ra=await pa;assert.equal(ra.statusCode,200);assert.equal(rb.statusCode,200);assert.equal(ra.headers['Access-Control-Allow-Origin'],origin);assert.equal(rb.headers['Access-Control-Allow-Origin'],'https://sameend.com');
});
test('event selection shares signed-host authorization and room quota',async()=>{const f=fixture({provider:({transcripts,purpose})=>{assert.equal(purpose,'event-selection');return {event:{kind:'other',evidence:[{index:0,quote:transcripts[0].text.slice(0,14)}]}}}}),room=f.create(),e=f.event(room);e.body=JSON.stringify({...JSON.parse(e.body),purpose:'event-selection'});const ok=await f.handler(e);assert.equal(ok.statusCode,200);assert.equal(JSON.parse(ok.body).result.event.kind,'other');const next=f.event(room);assert.equal((await f.handler(next)).statusCode,429);assert.equal(f.calls,1)});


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

test('public AI reservation is atomic across rooms and leaves owner rooms usable',async()=>{
 const f=fixture({publicDayRequests:1}),a=f.create(0),b=f.create(1),owner=f.create(2);
 f.map.get('ROOM#0').data.creationClass='public';f.map.get('ROOM#1').data.creationClass='public';
 const results=await Promise.all([f.handler(f.event(a)),f.handler(f.event(b))]);assert.deepEqual(results.map(x=>x.statusCode).sort(),[200,429]);assert.equal(f.calls,1);assert.equal(f.map.get('AI_PUBLIC_DAY#2026-11-04').data.count,1);
 const limited=results.find(x=>x.statusCode===429);assert.equal(JSON.parse(limited.body).code,'COMMENTARY_PUBLIC_LIMIT');
 assert.equal((await f.handler(f.event(owner))).statusCode,200);assert.equal(f.calls,2);
});
test('public cap cannot be bypassed with purpose, changed request, cross-room credentials or bad room class',async()=>{
 const f=fixture({publicDayRequests:0}),r=f.create(0),other=f.create(1);f.map.get('ROOM#0').data.creationClass='public';
 for(const purpose of ['commentary','event-selection']){const e=f.event(r);e.body=JSON.stringify({...JSON.parse(e.body),purpose});assert.equal((await f.handler(e)).statusCode,429)}
 const mismatch=f.event(other);mismatch.body=JSON.stringify({...JSON.parse(mismatch.body),roomId:r});assert.notEqual((await f.handler(mismatch)).statusCode,200);
 f.map.get('ROOM#1').data.creationClass='owner';assert.equal((await f.handler(f.event(other))).statusCode,503);assert.equal(f.calls,0);
});
test('public AI failures consume the daily allowance and roll over by UTC day',async()=>{
 const f=fixture({clock:Date.UTC(2026,10,4,23,59),publicDayRequests:1,provider:()=>{throw Error('unavailable')}}),r=f.create();f.map.get('ROOM#0').data.creationClass='public';
 assert.equal((await f.handler(f.event(r))).statusCode,503);f.setTime(f.time+31000);assert.equal((await f.handler(f.event(r))).statusCode,429);assert.equal(f.calls,1);
 f.setTime(f.time+31000);assert.equal((await f.handler(f.event(r))).statusCode,503);assert.equal(f.calls,2);assert(f.map.has('AI_PUBLIC_DAY#2026-11-05'));
});
test('public class is version-checked as part of the AI reservation',async()=>{
 const f=fixture({publicDayRequests:0}),r=f.create();let once=true;f.beforeTransact=()=>{if(once){once=false;const item=f.map.get('ROOM#0');item.data.creationClass='public';item.version++}};
 assert.equal((await f.handler(f.event(r))).statusCode,429);assert.equal(f.calls,0);assert.equal([...f.map.keys()].some(k=>k.startsWith('AI_')),false);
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
 // One source cannot consume another's reserved portion of the room allowance.
 f.setTime(f.time+31000);f.map.set('AI_SOURCE#'+room+'#'+hash(otherKey),{version:2,data:{count:80}});
 assert.equal((await f.handler({...e,body:JSON.stringify({...body,requestId:randomBytes(32).toString('base64url')})})).statusCode,429);
 data.members.h={role:'host',ready:true};ownerRoom.version++;assert.equal((await f.handler(f.event(room))).statusCode,200);assert.equal(f.calls,2);
});

for(const change of ['withdrawal','session replacement'])test('publisher '+change+' while provider works suppresses its result',async()=>{
 let release,entered;const ready=new Promise(r=>entered=r),wait=new Promise(r=>release=r);
 const f=fixture({provider:async({transcripts:[t]})=>{entered();await wait;return {text:'The Green team lead.',model:'deepseek-flash',evidence:[{id:t.id,revision:0,quote:'The Green team'}]}}}),room=f.create(),session=randomBytes(32).toString('base64url'),member=hash(session),identity=generateKeyPairSync('ed25519'),publicKey=identity.publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('base64url'),peerId=randomBytes(12).toString('base64url'),r=f.map.get('ROOM#0');
 r.data.members={v:{id:peerId,role:'viewer',ready:true,sessionHash:member}};const grant={version:'semk2-publisher/1',roomId:room,member,sourceKey:publicKey,generation:1,action:'grant',issuedAtMs:f.time,expiresAtMs:f.time+120000};r.data.publisherRegistry={revision:1,records:{[member]:{...grant,signature:sign(null,Buffer.from(canonicalize({domain:'same-end.publisher-authority.v1',record:grant})),pair.privateKey).toString('base64url')}}};
 const sample={type:'clip-audio-transcript',version:'semk2-clip-audio/1',roomId:room,sourceKey:publicKey,clipId:randomBytes(32).toString('base64url'),manifestSha256:'b'.repeat(64),durationMs:20000,sampleStartMs:0,sampleEndMs:10000,id:randomBytes(32).toString('base64url'),revision:0,text:'The Green team lead.'},proof={...sample,signature:sign(null,Buffer.from(canonicalize({domain:'same-end.clip-audio-transcript.v1',entry:sample})),identity.privateKey).toString('base64url')};
 const e=f.event(room);e.headers.authorization='Bearer '+session;e.body=JSON.stringify({roomId:room,sourceKey:publicKey,requestId:randomBytes(32).toString('base64url'),purpose:'clip-caption',transcripts:[proof],publisher:{generation:1,peerId}});const pending=f.handler(e);await ready;if(change==='session replacement')r.data.members.v.id=randomBytes(12).toString('base64url');else {const revoke={...grant,generation:2,action:'revoke'};r.data.publisherRegistry.records[member]={...revoke,signature:sign(null,Buffer.from(canonicalize({domain:'same-end.publisher-authority.v1',record:revoke})),pair.privateKey).toString('base64url')}}r.version++;release();assert.equal((await pending).statusCode,409);assert.equal(f.calls,1);
});

test('simultaneous owner and additional publisher both obtain turns, and departure releases grace',async()=>{
 const f=fixture(),room=f.create(),session=randomBytes(32).toString('base64url'),member=hash(session),identity=generateKeyPairSync('ed25519'),pubKey=identity.publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('base64url'),peerId=randomBytes(12).toString('base64url'),r=f.map.get('ROOM#0');
 r.data.members.v={id:peerId,role:'viewer',ready:true,sessionHash:member};const grant={version:'semk2-publisher/1',roomId:room,member,sourceKey:pubKey,generation:1,action:'grant',issuedAtMs:f.time,expiresAtMs:f.time+600000};r.data.publisherRegistry={revision:1,records:{[member]:{...grant,signature:sign(null,Buffer.from(canonicalize({domain:'same-end.publisher-authority.v1',record:grant})),pair.privateKey).toString('base64url')}}};
 const sample={type:'clip-audio-transcript',version:'semk2-clip-audio/1',roomId:room,sourceKey:pubKey,clipId:randomBytes(32).toString('base64url'),manifestSha256:'b'.repeat(64),durationMs:20000,sampleStartMs:0,sampleEndMs:10000,id:randomBytes(32).toString('base64url'),revision:0,text:'The Green team lead.'},proof={...sample,signature:sign(null,Buffer.from(canonicalize({domain:'same-end.clip-audio-transcript.v1',entry:sample})),identity.privateKey).toString('base64url')};
 const additional=()=>{const e=f.event(room);e.headers.authorization='Bearer '+session;e.body=JSON.stringify({roomId:room,sourceKey:pubKey,requestId:randomBytes(32).toString('base64url'),purpose:'clip-caption',transcripts:[proof],publisher:{generation:1,peerId}});return e};
 const make=[()=>f.event(room),additional],first=await Promise.all(make.map(m=>f.handler(m())));assert.deepEqual(first.map(x=>x.statusCode).sort(),[200,429]);const winner=first.findIndex(x=>x.statusCode===200),loser=1-winner;assert.equal(JSON.parse(first[loser].body).retryAfterMs,30000);
 f.setTime(f.time+30000);const held=await f.handler(make[winner]());assert.equal(held.statusCode,429);assert.equal(JSON.parse(held.body).retryAfterMs,30000);assert.equal((await f.handler(make[loser]())).statusCode,200);
 f.setTime(f.time+30000);assert.equal((await f.handler(make[winner]())).statusCode,200);assert.equal(f.calls,3);
 // Once the other source leaves, the last source can use the next ordinary slot.
 if(winner===0)delete r.data.members.v;else delete r.data.members.h;r.version++;f.setTime(f.time+30000);assert.equal((await f.handler(make[winner]())).statusCode,200);assert.equal(f.calls,4);
});
test('isolated pilot slots retain the same host authentication',async()=>{for(const slot of [32,33,34]){const f=fixture(),room=f.create(slot),event=f.event(room);assert.equal((await f.handler({...event,headers:{...event.headers,authorization:'Bearer '+viewer}})).statusCode,403);assert.equal((await f.handler(event)).statusCode,200)}const f=fixture(),room=f.create(35);assert.notEqual((await f.handler(f.event(room))).statusCode,200)});

test('the daily gateway setting accepts zero and 100,000 and rejects values outside the range', () => {
 for (const value of [0, 100_000]) assert.doesNotThrow(() => makeCommentaryHandler({store: {}, origin, publicDayRequests: value}));
 for (const value of [-1, 0.5, 100_001]) assert.throws(() => makeCommentaryHandler({store: {}, origin, publicDayRequests: value}), /Invalid public AI limit/);
});

for (const publicRooms of [true, false]) {
 const bucket = publicRooms ? 'public' : 'all rooms';
 test('only one contender can reserve the final daily slot for ' + bucket, async () => {
  const f = fixture();
  const rooms = [f.create(0), f.create(1)];
  const globalKey = 'AI_DAY#2026-11-04';
  const publicKey = 'AI_PUBLIC_DAY#2026-11-04';
  f.map.set(globalKey, {version: 1, data: {count: 99_999}});
  if (publicRooms) {
   for (const slot of [0, 1]) f.map.get('ROOM#' + slot).data.creationClass = 'public';
   f.map.set(publicKey, {version: 1, data: {count: 99_999}});
  }
  const replies = await Promise.all(rooms.map(room => f.handler(f.event(room))));
  assert.deepEqual(replies.map(r => r.statusCode).sort(), [200, 429]);
  const denied = replies.find(r => r.statusCode === 429);
  assert.equal(JSON.parse(denied.body).code, publicRooms ? 'COMMENTARY_PUBLIC_LIMIT' : 'COMMENTARY_LIMIT');
  assert.equal(f.map.get(globalKey).data.count, 100_000);
  assert.equal(f.map.get(publicKey)?.data.count, publicRooms ? 100_000 : undefined);
  assert.equal(f.calls, 1);
 });
}
