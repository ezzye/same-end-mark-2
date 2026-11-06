import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomBytes,createHash,sign} from 'node:crypto';
import canonicalize from 'canonicalize';
import {build} from 'esbuild';
const built=await build({entryPoints:['infra/commentary-handler.mjs'],bundle:true,platform:'node',format:'esm',write:false});
const {makeCommentaryHandler}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const pair=generateKeyPairSync('ed25519'),sourceKey=pair.publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('base64url');
const token=randomBytes(32).toString('base64url'),viewer=randomBytes(32).toString('base64url'),hash=s=>createHash('sha256').update(s).digest('hex'),origin='https://family.example';
function fixture({clock=Date.UTC(2026,10,4,12),provider,reportError,additionalFrontendOrigins=[]}={}){
 let time=clock,calls=0,beforeTransact;const map=new Map(),transactions=[];
 const store={async get(k){return map.has(k)?structuredClone(map.get(k)):null},async transact(ops){if(beforeTransact)await beforeTransact();if(ops.some(o=>map.get(o.key)?.version!==o.expected))return false;transactions.push(structuredClone(ops));for(const o of ops)if(!o.check)map.set(o.key,{version:(o.expected??0)+1,data:structuredClone(o.data)});return true}};
 const create=(slot=0)=>{const roomId=slot+'-'+randomBytes(16).toString('base64url');map.set('ROOM#'+slot,{version:1,data:{roomId,sourceKey,profile:'semk2-room/1',started:true,hostHash:hash(token),viewerHash:hash(viewer),expiresAtMs:time+14400000,members:{h:{role:'host',ready:true}}}});return roomId};
 const proof=(roomId,text='The Green team lead two goals to one.')=>{const e={type:'automatic-transcript',version:'semk2-transcript/1',roomId,sourceKey,id:randomBytes(32).toString('base64url'),revision:0,text,startMs:0,endMs:1000};return {...e,signature:sign(null,Buffer.from(canonicalize({domain:'same-end.automatic-transcript.v1',entry:e})),pair.privateKey).toString('base64url')}};
 const handler=makeCommentaryHandler({store,origin,additionalFrontendOrigins,reportError,now:()=>time,generate:async input=>{calls++;if(provider)return provider(input);const t=input.transcripts[0];return {text:'According to the audio, the Green team lead.',model:'deepseek-flash',evidence:[{id:t.id,revision:t.revision,quote:'The Green team'}],usage:{promptTokens:1}}}});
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
 const f=fixture(),r=f.create(),e=f.event(r);const results=await Promise.all([f.handler(e),f.handler(e),f.handler(e)]);assert.deepEqual(results.map(r=>r.statusCode).sort(),[200,409,409]);assert.equal(f.calls,1);assert.equal(f.transactions.length,1);assert.equal(f.transactions[0].length,4);
 f.setTime(f.time+31000);assert.equal((await f.handler(e)).statusCode,409);assert.equal(f.calls,1);
});
test('provider failure consumes the reservation; a duplicate can never rebill it',async()=>{
 const f=fixture({provider:()=>{throw Error('private provider failure')}}),r=f.create(),e=f.event(r);const result=await f.handler(e);assert.equal(result.statusCode,503);assert(!result.body.includes('private'));assert.equal((await f.handler(e)).statusCode,409);assert.equal(f.calls,1);
});
test('room and shared UTC-day limits cannot be bypassed using another request or room',async()=>{
 const f=fixture(),r=f.create(),e=f.event(r);assert.equal((await f.handler(e)).statusCode,200);assert.equal((await f.handler(f.event(r))).statusCode,429);f.setTime(f.time+31000);f.map.set('AI_ROOM#'+r,{version:3,data:{count:240,lastAt:f.time-31000}});assert.equal((await f.handler(f.event(r))).statusCode,429);
 const other=f.create(1);f.map.set('AI_DAY#2026-11-04',{version:1,data:{count:512}});assert.equal((await f.handler(f.event(other))).statusCode,429);assert.equal(f.calls,1);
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
});

test('overlapping AI requests retain their own origin across asynchronous provider work',async()=>{
 const releases=[];let entered=0,ready;const both=new Promise(r=>ready=r);
 const f=fixture({additionalFrontendOrigins:['https://sameend.com'],provider:({transcripts:[t]})=>new Promise(resolve=>{releases.push(()=>resolve({text:'According to the audio, the Green team lead.',model:'deepseek-flash',evidence:[{id:t.id,revision:t.revision,quote:'The Green team'}]}));if(++entered===2)ready()})});
 const a=f.event(f.create(0)),b=f.event(f.create(1));b.headers.origin='https://sameend.com';const pa=f.handler(a),pb=f.handler(b);await both;releases[1]();const rb=await pb;releases[0]();const ra=await pa;assert.equal(ra.statusCode,200);assert.equal(rb.statusCode,200);assert.equal(ra.headers['Access-Control-Allow-Origin'],origin);assert.equal(rb.headers['Access-Control-Allow-Origin'],'https://sameend.com');
});
