import {createHmac} from 'node:crypto';
import {roomStorageKey} from '../room-storage-key.mjs';
import {makeStateStore} from '../infra/state-store.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {makeAdapter} from '../infra/aws-control.mjs';
const sourceKey='A'.repeat(43),origin='https://example.lambda-url.eu-west-2.on.aws',secret='S'.repeat(43);

test('only the correct current room host can submit a public programme search', async () => {
  const queries = [];
  const f = fixture({adapter:{programmeLookup:async input => {
    queries.push(input);
    return {status:'empty',results:[],sources:[]};
  }}});
  const room = await f.create();
  const other = await f.create();
  const body = {roomId:room.roomId, hostToken:room.hostToken, query:'  Cup highlights  '};
  const path = '/api/programme-listing';
  assert.equal((await f.http(path, {...body, hostToken:room.viewerToken})).statusCode, 403);
  assert.equal((await f.http(path, {...body, roomId:other.roomId})).statusCode, 403);
  assert.equal((await f.http(path, {...body, transcripts:[]})).statusCode, 400);
  assert.equal((await f.http(path, body, {origin:'https://untrusted.example'})).statusCode, 403);
  assert.equal((await f.http(path, body)).statusCode, 200);
  f.advance(120001);
  assert.equal((await f.http(path, body)).statusCode, 403);
  assert.deepEqual(queries, [{query:'Cup highlights'}]);
});
test('the Bunny route gives signed URLs only to an authorised host while cleanup is healthy', async () => {
  let healthy = false, signed = 0;
  const pullBase = 'https://sameend-test-london.b-cdn.net', uploadOrigin = 'https://uk-s3.storage.bunnycdn.com';
  const webSource = {pullBase, uploadOrigin, prefix:'live', lifetimeSeconds:180, maxBytes:2*1024*1024,
    ready:async () => healthy, sign:async sha => { signed++; return uploadOrigin + '/test/live/' + sha + '.m4s'; }};
  const f = fixture({adapter:{webSource}}), room = await f.create(), other = await f.create();
  const path = '/api/web-source';
  const body = {roomId:room.roomId,hostToken:room.hostToken,sha256:'ab'.repeat(32),bytes:120000};
  const config = await f.http('/api/config');
  assert.deepEqual(JSON.parse(config.body).webSource, {pullBase, prefix:'live', lifetimeSeconds:180});
  assert.ok(config.headers['Content-Security-Policy'].includes(pullBase + ' ' + uploadOrigin));
  assert.equal((await f.http(path, {...body,hostToken:room.viewerToken})).statusCode, 403);
  assert.equal((await f.http(path, {...body,roomId:other.roomId})).statusCode, 403);
  const join=async(id,token)=>{
    assert.equal((await f.connect(id,await f.ticket(room,token))).statusCode,200);
    await f.auth(id,room,token);
  };
  assert.equal((await f.http(path,body)).statusCode,403);
  await join('live-host',room.hostToken);
  await join('live-a',await newInvite(f,room));
  assert.equal((await f.http(path,body)).statusCode,403);
  await join('live-b',await newInvite(f,room));
  assert.equal((await f.http(path, body)).statusCode, 503);
  healthy = true;
  assert.equal((await f.http(path,{...body,hostToken:room.viewerToken})).statusCode,403);
  assert.equal((await f.http(path, body, {origin:'https://untrusted.example'})).statusCode, 403);
  assert.equal((await f.http(path, {...body,bytes:3*1024*1024})).statusCode, 413);
  assert.equal((await f.http(path, body)).statusCode, 200);
  await director(f,room,'undertakings',{ownContent:true});
  assert.equal((await f.http(path,body)).statusCode,403);
  f.advance(120001);
  assert.equal((await f.http(path,{...body,roomId:other.roomId,hostToken:other.hostToken})).statusCode,403);
  assert.equal(signed, 1);
  assert.equal((await fixture().http(path,body)).statusCode, 404);
});
test('a listed public test requires the live host and a connected guest and stops immediately on unlisting',async()=>{
  let signed=0;
  const pullBase='https://sameend-test-london.b-cdn.net',uploadOrigin='https://uk-s3.storage.bunnycdn.com';
  const f=fixture({adapter:{webSource:{pullBase,uploadOrigin,prefix:'live',lifetimeSeconds:180,maxBytes:2097152,
    ready:async()=>true,sign:async hash=>{signed++;return uploadOrigin+'/test/live/'+hash+'.m4s';}}}});
  const r=await f.create(),other=await f.create();
  const request=async(hostToken=r.hostToken)=> (await f.http('/api/web-source',
    {roomId:r.roomId,hostToken,sha256:'24'.repeat(32),bytes:44000})).statusCode;
  const join=async(id,token)=>{
    assert.equal((await f.connect(id,await f.ticket(r,token))).statusCode,200);
    await f.auth(id,r,token);
  };
  await join('host',r.hostToken);
  await director(f,r,'undertakings',{ownContent:true});
  const publish=()=>director(f,r,'listing',{listed:true,title:'Generated video',description:'Playback check',host:'Host',coverEnabled:false});
  await publish();
  assert.equal(await request(),403);
  await join('first',r.viewerToken);
  assert.equal(await request(other.hostToken),403);
  assert.equal(await request(r.viewerToken),403);
  assert.equal(await request(),200);
  for(let n=2;n<=7;n++)await join('guest'+n,await newInvite(f,r));
  assert.equal(await request(),200);
  await director(f,r,'listing',{listed:false});
  assert.equal(await request(),403);
  await publish();
  await f.run({requestContext:{routeKey:'$disconnect',connectionId:'host'}});
  assert.equal(await request(),403);
  assert.equal(signed,2);
});

function fixture(options={}){let time=options.clock??Date.now(),hook,postHook;const db=new Map(),sent=[],disconnected=[];const store={async *listedRoomKeys(){yield* options.indexPages??[]},async get(k){await options.onGet?.(k);return structuredClone(db.get(k)||null)},async transact(ops){if(hook)await hook(ops);if(ops.some(o=>(db.get(o.key)?.version)!==o.expected))return false;for(const o of ops)if(o.check)continue;else if(o.remove)db.delete(o.key);else db.set(o.key,{version:(o.expected??0)+1,data:structuredClone(o.data)});return true}};const run=makeAdapter({store,secret,...options.adapter,signalUrl:'wss://example.execute-api.eu-west-2.amazonaws.com/pilot',post:async(id,data)=>{const value=JSON.parse(data);if(postHook)await postHook(id,value);sent.push([id,value])},disconnect:async id=>disconnected.push(id),readAsset:async()=>'<html></html>',now:()=>time});const http=async(path,body,extra={})=>run({rawPath:path,requestContext:{domainName:new URL(origin).host,http:{method:body?'POST':'GET',...(options.sourceIp?{sourceIp:options.sourceIp}:{})}},headers:{origin,...extra},...(body?{body:JSON.stringify(body)}:{})});const create=async()=>{const r=await http('/api/rooms',{sourceKey},{'x-create-key':secret});return JSON.parse(r.body)};const ticket=async(room,token)=>{const r=await http('/api/socket-ticket',{roomId:room.roomId,token,sourceKey,forwarding:true});return JSON.parse(r.body).ticket};const connect=async(id,t)=>run({requestContext:{routeKey:'$connect',connectionId:id},headers:{origin,'sec-websocket-protocol':`semk2, ${t}`}});const message=async(id,m)=>run({requestContext:{routeKey:'$default',connectionId:id},body:JSON.stringify(m)});const auth=(id,r,t)=>message(id,{type:'auth',roomId:r.roomId,token:t,sourceKey,forwarding:true});return {db,sent,disconnected,run,http,create,ticket,connect,message,auth,setHook:x=>hook=x,setPostHook:x=>postHook=x,advance:ms=>time+=ms,setTime:t=>time=t}}

async function director(f,room,action,fields={}){
 const response=await f.http('/api/directory',{action,roomId:room.roomId,hostToken:room.hostToken,...fields});
 assert.equal(response.statusCode,200);
 return JSON.parse(response.body);
}
const newInvite=async(f,r)=>(await director(f,r,'invite-create')).token;

test('ticket single use, origin and token are enforced while three private-room guests reserve slots',async()=>{const f=fixture(),room=await f.create();assert.equal((await f.http('/api/socket-ticket',{roomId:room.roomId,sourceKey,token:'bad'})).statusCode,403);const t=await f.ticket(room,room.hostToken);assert.equal((await f.connect('h',t)).statusCode,200);assert.equal((await f.connect('replay',t)).statusCode,403);await f.auth('h',room,room.hostToken);assert.equal(f.sent.at(-1)[1].type,'welcome');const tickets=await Promise.all(Array.from({length:3},()=>f.ticket(room,room.viewerToken)));const results=await Promise.all(tickets.map((t,i)=>f.connect(`v${i}`,t)));assert.equal(results.filter(x=>x.statusCode===200).length,3);const other=await f.ticket(room,room.hostToken);assert.equal(other,undefined);});

test('membership, host heads, unknown recipients and disconnect cleanup',async()=>{const f=fixture(),r=await f.create(),ht=await f.ticket(r,r.hostToken);await f.connect('h',ht);await f.auth('h',r,r.hostToken);const vt=await f.ticket(r,r.viewerToken);await f.connect('v',vt);await f.auth('v',r,r.viewerToken);const viewer=f.sent.find(([id,m])=>id==='v'&&m.type==='welcome')[1],host=f.sent.find(([id,m])=>id==='h'&&m.type==='welcome')[1];assert.equal(viewer.peers[0].id,host.selfId);const head={version:'semk2-pilot/1',roomId:r.roomId,epochId:'B'.repeat(43),sequence:1,issuedAtMs:Date.now(),expiresAtMs:Date.now()+10000,ended:false,objects:[],signature:'C'.repeat(86)};assert.equal((await f.message('h',{type:'head',head})).statusCode,200);assert.equal(f.sent.at(-1)[1].type,'head');assert.equal((await f.message('v',{type:'head',head})).statusCode,403);assert.ok(f.disconnected.includes('v'));assert.equal((await f.message('h',{type:'signal',to:'missing',data:{fake:'x'}})).statusCode,403);});

test('late valid signal to a departed peer is ignored without dropping its sender',async()=>{const f=fixture(),r=await f.create(),ht=await f.ticket(r,r.hostToken);await f.connect('h',ht);await f.auth('h',r,r.hostToken);const vt=await f.ticket(r,r.viewerToken);await f.connect('v',vt);await f.auth('v',r,r.viewerToken);const host=f.sent.find(([id,m])=>id==='h'&&m.type==='welcome')[1],viewer=f.sent.find(([id,m])=>id==='v'&&m.type==='welcome')[1];await f.run({requestContext:{routeKey:'$disconnect',connectionId:'v'}});const delayed={candidate:{candidate:'candidate:1 1 udp 2122260223 192.0.2.1 5000 typ host generation 0',sdpMid:'0',sdpMLineIndex:0,usernameFragment:'abcd'}};assert.equal((await f.message('h',{type:'signal',to:viewer.selfId,data:delayed})).statusCode,200);assert.equal(f.disconnected.includes('h'),false);assert.ok(f.db.has('CONN#h'));assert.equal(f.sent.some(([id,m])=>id==='h'&&m.type==='error'),false);});

test('creation secret, expected origin, room and ticket expiry',async()=>{const f=fixture();assert.equal((await f.http('/api/rooms',{sourceKey})).statusCode,403);assert.equal((await f.http('/api/rooms',{sourceKey},{'x-create-key':secret,origin:'https://evil.invalid'})).statusCode,403);const r=await f.create(),t=await f.ticket(r,r.hostToken);f.advance(10001);assert.equal((await f.connect('h',t)).statusCode,403);f.advance(110000);assert.equal(await f.ticket(r,r.hostToken),undefined);assert.equal((await f.http('/api/rooms',{sourceKey},{'x-create-key':secret})).statusCode,201);});

test('empty started rooms expire after disconnect',async()=>{const f=fixture(),r=await f.create(),t=await f.ticket(r,r.hostToken);await f.connect('h',t);await f.auth('h',r,r.hostToken);await f.run({requestContext:{routeKey:'$disconnect',connectionId:'h'}});const replaced=await f.create();assert.match(replaced.roomId,/^[A-Za-z0-9_-]{22}$/);assert.notEqual(replaced.roomId,r.roomId);});
test('abandoned reserved connections cannot hold room capacity indefinitely',async()=>{const f=fixture(),r=await f.create(),t=await f.ticket(r,r.hostToken);await f.connect('h',t);f.advance(10001);const next=await f.ticket(r,r.hostToken);assert.ok(next);assert.equal((await f.connect('h2',next)).statusCode,200);assert.equal(f.db.has('CONN#h'),false);assert.ok(f.disconnected.includes('h'));f.advance(120000);assert.equal(await f.ticket(r,r.viewerToken),undefined);});

test('delayed older head never disconnects host or overwrites newer head',async()=>{const f=fixture(),r=await f.create(),t=await f.ticket(r,r.hostToken);await f.connect('h',t);await f.auth('h',r,r.hostToken);let release,started;const waiting=new Promise(resolve=>release=resolve),seen=new Promise(resolve=>started=resolve);let delayed=false;f.setHook(async ops=>{if(!delayed&&ops.some(o=>o.data?.head?.sequence===1)){delayed=true;started();await waiting;}});const head=n=>({version:'semk2-pilot/1',roomId:r.roomId,epochId:'B'.repeat(43),sequence:n,issuedAtMs:Date.now(),expiresAtMs:Date.now()+10000,ended:false,objects:[],signature:'C'.repeat(86)});const old=f.message('h',{type:'head',head:head(1)});await seen;assert.equal((await f.message('h',{type:'head',head:head(2)})).statusCode,200);release();assert.equal((await old).statusCode,200);assert.equal(f.db.get(roomStorageKey(r.roomId)).data.head.sequence,2);assert.equal(f.disconnected.includes('h'),false);});
test('room ticket issuance is bounded in each 10-second window',async()=>{const f=fixture(),r=await f.create();for(let i=0;i<16;i++)assert.ok(await f.ticket(r,r.viewerToken));const blocked=await f.http('/api/socket-ticket',{roomId:r.roomId,sourceKey,token:r.viewerToken});assert.equal(blocked.statusCode,429);f.advance(10000);assert.ok(await f.ticket(r,r.viewerToken));});
test('stale cleanup race does not disconnect a newly authenticated socket',async()=>{const f=fixture(),r=await f.create(),t=await f.ticket(r,r.viewerToken);await f.connect('v',t);f.advance(10001);const next=await f.ticket(r,r.viewerToken);let release,started;const waiting=new Promise(resolve=>release=resolve),seen=new Promise(resolve=>started=resolve);let delayed=false;f.setHook(async ops=>{if(!delayed&&ops.some(o=>o.key==='CONN#v'&&o.remove)){delayed=true;started();await waiting;}});const connect=f.connect('v2',next);await seen;assert.equal((await f.auth('v',r,r.viewerToken)).statusCode,200);release();assert.equal((await connect).statusCode,200);assert.equal(f.disconnected.includes('v'),false);assert.equal(f.db.has('CONN#v'),true);});

test('v2 rooms require explicit matching profile at ticket and authentication; v1 stays default',async()=>{const f=fixture(),profile='independent-audio-v2';let created=await f.http('/api/rooms',{sourceKey,profile},{'x-create-key':secret});assert.equal(created.statusCode,201);const r=JSON.parse(created.body);assert.equal(r.profile,profile);const body={roomId:r.roomId,token:r.hostToken,sourceKey,forwarding:true};assert.equal((await f.http('/api/socket-ticket',body)).statusCode,403);assert.equal((await f.http('/api/socket-ticket',{roomId:r.roomId,token:r.hostToken,sourceKey,profile})).statusCode,400);assert.equal((await f.http('/api/socket-ticket',{...body,profile:'unknown'})).statusCode,400);const ticket=JSON.parse((await f.http('/api/socket-ticket',{...body,profile})).body).ticket;assert.equal((await f.connect('h',ticket)).statusCode,200);assert.equal((await f.message('h',{type:'auth',...body,profile})).statusCode,200);assert.equal(f.sent.at(-1)[1].profile,profile);const old=await f.create();assert.equal(old.profile,undefined);assert.equal((await f.http('/api/socket-ticket',{roomId:old.roomId,token:old.hostToken,sourceKey,forwarding:true,profile})).statusCode,403);});

test('v2 authenticated host publishes a head and exact replay is ignored',async()=>{const f=fixture(),profile='independent-audio-v2',created=await f.http('/api/rooms',{sourceKey,profile},{'x-create-key':secret}),r=JSON.parse(created.body),body={roomId:r.roomId,token:r.hostToken,sourceKey,forwarding:true,profile};const ticket=JSON.parse((await f.http('/api/socket-ticket',body)).body).ticket;await f.connect('h',ticket);await f.message('h',{type:'auth',...body});const now=Date.now(),map={timescale:48000,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000,editMediaTimeTicks:0,movieTimescale:1000};const track=name=>{const mime=name==='audio'?'audio/mp4; codecs="mp4a.40.2"':'video/mp4; codecs="avc1.42E01E"',init={kind:'init',track:name,sequence:0,mediaStartMs:0,durationMs:0,startTicks:0,durationTicks:0,mime,codecConfigId:name,lengthBytes:1,infoHash:'a'.repeat(40),sha256:'b'.repeat(64)};return {state:'running',error:null,mime,codecConfigId:name,map,init,media:[]};};const head={version:'semk2-pilot/2',roomId:r.roomId,sourceKey,epochId:'A'.repeat(43),sequence:1,issuedAtMs:now,expiresAtMs:now+10000,tracks:{muxed:track('muxed'),audio:track('audio')},signature:'A'.repeat(86)};assert.equal((await f.message('h',{type:'head',head})).statusCode,200);const before=structuredClone(f.db.get(roomStorageKey(r.roomId)));assert.equal((await f.message('h',{type:'head',head})).statusCode,200);assert.deepEqual(f.db.get(roomStorageKey(r.roomId)),before);assert.equal(f.disconnected.includes('h'),false);});

test('v2 signalling forwards both distinct lanes and rejects bare v1 signals; v1 rejects v2 wrapper',async()=>{const f=fixture(),profile='independent-audio-v2',r=JSON.parse((await f.http('/api/rooms',{sourceKey,profile},{'x-create-key':secret})).body);async function v2join(id,token){const body={roomId:r.roomId,token,sourceKey,forwarding:true,profile},ticket=JSON.parse((await f.http('/api/socket-ticket',body)).body).ticket;await f.connect(id,ticket);await f.message(id,{type:'auth',...body});return f.sent.find(([who,m])=>who===id&&m.type==='welcome')[1].selfId}await v2join('h',r.hostToken);const viewer=await v2join('v',r.viewerToken),signal={candidate:{candidate:'candidate:1 1 udp 1 192.0.2.1 4 typ host'}};for(const track of ['muxed','audio']){assert.equal((await f.message('h',{type:'signal',to:viewer,data:{track,signal}})).statusCode,200);assert.deepEqual(f.sent.at(-1)[1].data,{track,signal});}assert.equal((await f.message('h',{type:'signal',to:viewer,data:signal})).statusCode,403);const old=await f.create(),t=await f.ticket(old,old.hostToken);await f.connect('old',t);await f.auth('old',old,old.hostToken);assert.equal((await f.message('old',{type:'signal',to:'absent',data:{track:'audio',signal}})).statusCode,403);});

function v2Head(roomId,n){const now=Date.now(),map={timescale:48000,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000,editMediaTimeTicks:0,movieTimescale:1000};const track=name=>{const mime=name==='audio'?'audio/mp4; codecs="mp4a.40.2"':'video/mp4; codecs="avc1.42E01E"',init={kind:'init',track:name,sequence:0,mediaStartMs:0,durationMs:0,startTicks:0,durationTicks:0,mime,codecConfigId:name,lengthBytes:1,infoHash:'a'.repeat(40),sha256:'b'.repeat(64)};return {state:'running',error:null,mime,codecConfigId:name,map,init,media:[]}};return {version:'semk2-pilot/2',roomId,sourceKey,epochId:'A'.repeat(43),sequence:n,issuedAtMs:now,expiresAtMs:now+10000,tracks:{muxed:track('muxed'),audio:track('audio')},signature:'A'.repeat(86)};}
async function v2Session(){const f=fixture(),profile='independent-audio-v2',r=JSON.parse((await f.http('/api/rooms',{sourceKey,profile},{'x-create-key':secret})).body);for(const [id,token] of [['h',r.hostToken],['v',r.viewerToken]]){const body={roomId:r.roomId,token,sourceKey,forwarding:true,profile};const ticket=JSON.parse((await f.http('/api/socket-ticket',body)).body).ticket;assert.equal((await f.connect(id,ticket)).statusCode,200);assert.equal((await f.message(id,{type:'auth',...body})).statusCode,200);}return {f,r};}
test('v2 delayed CAS loser is ignored without writing or broadcasting and host continues',async()=>{const {f,r}=await v2Session(),h1=v2Head(r.roomId,1),h2=v2Head(r.roomId,2),h3=v2Head(r.roomId,3);let release,started;const waiting=new Promise(resolve=>release=resolve),seen=new Promise(resolve=>started=resolve);let delayed=false;f.setHook(async ops=>{if(!delayed&&ops.some(o=>o.data?.head?.sequence===1)){delayed=true;started();await waiting}});const old=f.message('h',{type:'head',head:h1});await seen;assert.equal((await f.message('h',{type:'head',head:h2})).statusCode,200);const committed=structuredClone(f.db.get(roomStorageKey(r.roomId))),sent=f.sent.length;release();assert.equal((await old).statusCode,200);assert.deepEqual(f.db.get(roomStorageKey(r.roomId)),committed);assert.equal(f.sent.length,sent);assert.equal(f.disconnected.includes('h'),false);assert.ok(f.db.has('CONN#h'));assert.equal(committed.data.members.h.ready,true);assert.equal((await f.message('h',{type:'head',head:h3})).statusCode,200);assert.equal(f.db.get(roomStorageKey(r.roomId)).data.head.sequence,3);assert.deepEqual(f.sent.filter(([id,m])=>id==='v'&&m.type==='head').map(([,m])=>m.head.sequence),[2,3]);});
test('v2 same sequence conflict, epoch change and malformed stale heads reject',async()=>{for(const kind of ['conflict','epoch','malformed']){const {f,r}=await v2Session(),head=v2Head(r.roomId,2);assert.equal((await f.message('h',{type:'head',head})).statusCode,200);const bad=structuredClone(head);if(kind==='conflict')bad.signature='B'.repeat(85)+'A';if(kind==='epoch'){bad.epochId='B'.repeat(42)+'A';bad.sequence=1}if(kind==='malformed'){bad.sequence=1;delete bad.tracks.audio.init}assert.equal((await f.message('h',{type:'head',head:bad})).statusCode,403,kind);assert.ok(f.disconnected.includes('h'),kind);}});

test('lost sockets still count until the coordinator knows they left',async()=>{
 const f=fixture(),r=await f.create();
 const join=async(id,token)=>{const t=await f.ticket(r,token);assert.ok(t);assert.equal((await f.connect(id,t)).statusCode,200);assert.equal((await f.auth(id,r,token)).statusCode,200)};
 await join('host',r.hostToken);
 for(let i=0;i<3;i++)await join(`viewer${i}`,await newInvite(f,r));
 const invitation=await newInvite(f,r);
 f.advance(60000);
 const retry=await f.http('/api/socket-ticket',{roomId:r.roomId,token:invitation,sourceKey,forwarding:true});
 assert.equal(retry.statusCode,403);
 assert.equal(JSON.parse(retry.body).code,'room-full');
 assert.equal(Object.keys(f.db.get(roomStorageKey(r.roomId)).data.members).length,4);
 await f.run({requestContext:{routeKey:'$disconnect',connectionId:'viewer0'}});
 await join('replacement',invitation);
 assert.equal(Object.keys(f.db.get(roomStorageKey(r.roomId)).data.members).length,4);
});

for(const profile of [undefined,'independent-audio-v2'])test(`viewer resume replaces only its authenticated logical member with eight connected (${profile||'v1'})`,async()=>{
 const f=fixture(),r=profile?JSON.parse((await f.http('/api/rooms',{sourceKey,profile},{'x-create-key':secret})).body):await f.create();
 const key='K'.repeat(43),body=(token,extra={})=>({roomId:r.roomId,token,sourceKey,forwarding:true,...(profile?{profile}:{}),...extra});
 const ticket=async(token,extra={})=>f.http('/api/socket-ticket',body(token,extra));
 const join=async(id,token,extra={})=>{const response=await ticket(token,extra);assert.equal(response.statusCode,200);assert.equal((await f.connect(id,JSON.parse(response.body).ticket)).statusCode,200);assert.equal((await f.message(id,{type:'auth',...body(token)})).statusCode,200)};
 await join('host',r.hostToken);await director(f,r,'undertakings',{ownContent:true});
 await join('old',r.viewerToken,{viewerSessionKey:key});for(let i=0;i<6;i++)await join(`v${i}`,await newInvite(f,r));
 const distinct=await ticket(r.viewerToken,{viewerSessionKey:'X'.repeat(43)});assert.equal(distinct.statusCode,403);
 assert.equal(JSON.parse(distinct.body).code,'invitation-used');
 assert.equal(JSON.parse((await ticket(await newInvite(f,r))).body).code,'room-full');
 assert.equal((await ticket('bad',{viewerSessionKey:key})).statusCode,403);
 const first=JSON.parse((await ticket(r.viewerToken,{viewerSessionKey:key})).body).ticket;
 const second=JSON.parse((await ticket(r.viewerToken,{viewerSessionKey:key})).body).ticket;
 assert.equal((await f.connect('replacement',first)).statusCode,200);assert.equal((await f.connect('race',second)).statusCode,403);assert.equal((await f.connect('replay',first)).statusCode,403);
 assert.equal(Object.keys(f.db.get(roomStorageKey(r.roomId)).data.members).length,8);assert.equal(f.db.has('CONN#old'),false);assert.ok(f.disconnected.includes('old'));
 await f.run({requestContext:{routeKey:'$disconnect',connectionId:'old'}});assert.ok(f.db.has('CONN#replacement'));
 assert.equal((await f.message('old',{type:'ping'})).statusCode,403);
 // Lost welcome / auth: a fresh ticket still finds the new logical member.
 const retry=JSON.parse((await ticket(r.viewerToken,{viewerSessionKey:key})).body).ticket;
 assert.equal((await f.connect('next',retry)).statusCode,200);assert.equal((await f.message('next',{type:'auth',...body(r.viewerToken)})).statusCode,200);
 assert.equal(Object.keys(f.db.get(roomStorageKey(r.roomId)).data.members).length,8);
 assert.equal(JSON.stringify([...f.db.values()]).includes(key),false);
});

test('stale resume ticket cannot resurrect a disconnected member',async()=>{
 const f=fixture(),r=await f.create(),key='J'.repeat(43),body={roomId:r.roomId,token:r.viewerToken,sourceKey,forwarding:true,viewerSessionKey:key};
 let t=JSON.parse((await f.http('/api/socket-ticket',body)).body).ticket;await f.connect('v',t);await f.auth('v',r,r.viewerToken);
 t=JSON.parse((await f.http('/api/socket-ticket',body)).body).ticket;await f.run({requestContext:{routeKey:'$disconnect',connectionId:'v'}});
 assert.equal((await f.connect('stale',t)).statusCode,403);
});


test('late old peer-joined carries an older revision than replacement departure',async()=>{
 const f=fixture(),r=await f.create(),key='Q'.repeat(43),body={roomId:r.roomId,token:r.viewerToken,sourceKey,forwarding:true,viewerSessionKey:key};
 let t=await f.ticket(r,r.hostToken);await f.connect('host',t);await f.auth('host',r,r.hostToken);
 t=JSON.parse((await f.http('/api/socket-ticket',body)).body).ticket;await f.connect('old',t);
 let release,started;const gate=new Promise(resolve=>release=resolve),seen=new Promise(resolve=>started=resolve);
 f.setPostHook(async(id,m)=>{if(id==='host'&&m.type==='peer-joined'){f.setPostHook(null);started();await gate}});
 const oldAuth=f.auth('old',r,r.viewerToken);await seen;
 const replacement=JSON.parse((await f.http('/api/socket-ticket',body)).body).ticket;assert.equal((await f.connect('new',replacement)).statusCode,200);
 const departed=f.sent.find(([id,m])=>id==='host'&&m.type==='peer-left')[1];release();await oldAuth;
 const late=f.sent.find(([id,m])=>id==='host'&&m.type==='peer-joined')[1];assert.equal(late.peer.id,departed.id);assert.ok(late.revision<departed.revision);
});

test('chat capability is optional and bound from ticket to authentication and membership',async()=>{
 const f=fixture(),r=await f.create(),base={roomId:r.roomId,token:r.hostToken,sourceKey,forwarding:true};
 assert.equal((await f.http('/api/socket-ticket',{...base,roomChatVersion:2})).statusCode,400);
 const t=JSON.parse((await f.http('/api/socket-ticket',{...base,roomChatVersion:1})).body).ticket;assert.equal((await f.connect('mismatch',t)).statusCode,200);assert.equal((await f.message('mismatch',{type:'auth',...base})).statusCode,403);
 const t2=JSON.parse((await f.http('/api/socket-ticket',{...base,roomChatVersion:1})).body).ticket;assert.equal((await f.connect('h',t2)).statusCode,200);assert.equal((await f.message('h',{type:'auth',...base,roomChatVersion:1})).statusCode,200);
 const old={roomId:r.roomId,token:r.viewerToken,sourceKey,forwarding:false},t3=JSON.parse((await f.http('/api/socket-ticket',old)).body).ticket;await f.connect('v',t3);await f.message('v',{type:'auth',...old});
 const welcome=f.sent.find(([id,m])=>id==='v'&&m.type==='welcome')[1];assert.equal(welcome.peers[0].roomChatVersion,1);const joined=f.sent.find(([id,m])=>id==='h'&&m.type==='peer-joined')[1];assert.equal(joined.peer.roomChatVersion,undefined);
});
test('v2 chat ticket rejects missing and extra fields',async()=>{
 const f=fixture(),profile='independent-audio-v2',r=JSON.parse((await f.http('/api/rooms',{sourceKey,profile},{'x-create-key':secret})).body),body={roomId:r.roomId,token:r.hostToken,sourceKey,forwarding:true,profile,roomChatVersion:1};
 assert.equal((await f.http('/api/socket-ticket',{...body,extra:1})).statusCode,400);const missing={...body};delete missing.forwarding;assert.equal((await f.http('/api/socket-ticket',missing)).statusCode,400);
});

test('chat room tickets bind profile and capability, and head is prohibited',async()=>{const f=fixture(),profile='semk2-room/1';assert.equal(JSON.parse((await f.http('/api/config',undefined,{},'GET')).body).chatRoomProfile,profile);const r=JSON.parse((await f.http('/api/rooms',{sourceKey,profile},{'x-create-key':secret})).body),base={roomId:r.roomId,token:r.hostToken,sourceKey,forwarding:true,profile};for(const bad of [base,{...base,roomChatVersion:2},{...base,roomChatVersion:1,extra:1},{...base,profile:'unknown',roomChatVersion:1}])assert.equal((await f.http('/api/socket-ticket',bad)).statusCode,400);const good={...base,roomChatVersion:1},ticket=JSON.parse((await f.http('/api/socket-ticket',good)).body).ticket;assert.equal((await f.connect('h',ticket)).statusCode,200);assert.equal((await f.message('h',{type:'auth',...good,profile:'independent-audio-v2'})).statusCode,403);const ticket2=JSON.parse((await f.http('/api/socket-ticket',good)).body).ticket;assert.equal((await f.connect('h2',ticket2)).statusCode,200);assert.equal((await f.message('h2',{type:'auth',...good})).statusCode,200);assert.equal(f.sent.find(([id,m])=>id==='h2'&&m.type==='welcome')[1].head,null);assert.equal((await f.message('h2',{type:'head',head:{}})).statusCode,403)});

const publicOptions={adapter:{publicCreation:true,publicIdentitySecret:'I'.repeat(43)},sourceIp:'192.0.2.10'};
test('public creation ignores exhausted and malformed legacy frequency records',async()=>{
 const start=Date.UTC(2026,10,4,12),day='2026-11-04',reads=[],writes=[];
 const f=fixture({...publicOptions,clock:start,onGet:key=>reads.push(key)});
 const digest=createHmac('sha256',publicOptions.adapter.publicIdentitySecret).update(day+'\0'+publicOptions.sourceIp).digest('hex');
 const records=[
  ['PUBLIC_DAY#'+day,{version:2,data:{count:100}}],
  ['PUBLIC_IP_WINDOW#'+day+'#'+digest,{version:4,data:{times:[start-3000,start-2000,start-1000]}}],
  ['PUBLIC_IP_DAY#'+day+'#'+digest,{version:10,data:{count:10}}],
 ];
 for(const [key,value] of records)f.db.set(key,structuredClone(value));
 f.setHook(ops=>writes.push(...ops.map(op=>op.key)));
 for(let i=0;i<5;i++)assert.equal((await f.http('/api/rooms',{sourceKey})).statusCode,201);
 for(const [key,value] of records)assert.deepEqual(f.db.get(key),value);
 const global=f.db.get('PUBLIC_DAY#'+day);
 global.data.count='corrupt';
 assert.equal((await f.http('/api/rooms',{sourceKey})).statusCode,201);
 assert.equal(global.data.count,'corrupt');
 assert.deepEqual(reads,[]);
 assert.equal(writes.length,6);
 assert(writes.every(key=>key.startsWith('ROOM#')));
});
test('public room creation has no fixed allocation and only reports bounded write contention',async()=>{
 const logs=[],options={...publicOptions,clock:Date.UTC(2026,10,4,12),adapter:{...publicOptions.adapter,logAdmission:x=>logs.push(x)}};
 const busy=fixture(options);busy.setHook(ops=>{const op=ops[0];busy.db.set(op.key,{version:1,data:{expiresAtMs:0}})});
 const r=await busy.http('/api/rooms',{sourceKey});assert.equal(JSON.parse(r.body).code,'contention');assert.equal(r.headers['Retry-After'],undefined);assert.equal(busy.db.size,8);
 assert.deepEqual(logs.map(x=>x.reasons),[['contention']]);assert(!('retryAt' in logs[0]));
});
test('over 100 public rooms can be created in one day with more than 32 started at once',async()=>{
 const reads=[],f=fixture({...publicOptions,clock:Date.UTC(2026,10,4,12),onGet:key=>reads.push(key)}),rooms=[];
 for(let i=0;i<32;i++)f.db.set(`ROOM#${i}`,{version:1,data:{expiresAtMs:Date.UTC(2026,10,4,13)}});
 for(let i=0;i<105;i++){
  const response=await f.http('/api/rooms',{sourceKey});
  assert.equal(response.statusCode,201);
  rooms.push(JSON.parse(response.body));
 }
 assert.deepEqual(reads,[]);
 assert.equal(new Set(rooms.map(room=>room.roomId)).size,105);
 for(const [index,room] of rooms.slice(0,40).entries()){
  assert.equal((await f.connect(`host-${index}`,await f.ticket(room,room.hostToken))).statusCode,200);
  assert.equal((await f.auth(`host-${index}`,room,room.hostToken)).statusCode,200);
 }
 assert.equal([...f.db.values()].filter(row=>row.data.started===true).length,40);
 assert(![...f.db.keys()].some(key=>key.startsWith('PUBLIC_')));
});
test('a failed conditional put retries with a different room ID and preserves the winner',async()=>{
 const f=fixture(publicOptions),winner={version:1,data:{marker:'winner'}};
 let collision;
 f.setHook(([op])=>{
  assert.equal(op.expected,undefined);
  if(!collision){collision=op.key;f.db.set(collision,structuredClone(winner));}
 });
 const response=await f.http('/api/rooms',{sourceKey});
 assert.equal(response.statusCode,201);
 assert.notEqual(roomStorageKey(JSON.parse(response.body).roomId),collision);
 assert.deepEqual(f.db.get(collision),winner);
});
test('prefixed room links still join and reject other IDs mapped to the same slot',async()=>{
 const f=fixture(),modern=await f.create(),row=f.db.get(roomStorageKey(modern.roomId));
 const room={...modern,roomId:'3-'+'E'.repeat(22)},altered={...room,roomId:'3-'+'F'.repeat(22)};
 f.db.set('ROOM#3',{...row,data:{...row.data,roomId:room.roomId}});
 assert.equal(await f.ticket(altered,room.hostToken),undefined);
 assert.equal((await f.connect('legacy',await f.ticket(room,room.hostToken))).statusCode,200);
 assert.equal((await f.auth('legacy',room,room.hostToken)).statusCode,200);
 assert.equal(f.db.get('ROOM#3').data.roomId,room.roomId);
 assert(!(await f.ticket({...room,roomId:'35-'+'E'.repeat(22)},room.hostToken)));
});
test('directory rereads index hits in bounded pages and omits stale or restricted rows',async()=>{
 const now=Date.UTC(2026,10,4,12),indexPages=[],reads=[];
 let inFlight=0,maxInFlight=0;
 const f=fixture({clock:now,indexPages,onGet:async key=>{
  reads.push(key);inFlight++;maxInFlight=Math.max(maxInFlight,inFlight);
  await new Promise(resolve=>setImmediate(resolve));
  inFlight--;
 }});
 const row=(roomId,extra={})=>({version:1,data:{
  roomId,started:true,expiresAtMs:now+60000,undertakings:{ownContent:true,atMs:now},members:{h:{role:'host',ready:true}},
  listing:{listed:true,title:'Room',description:'Open topic',host:'Host'},...extra
 }});
 const shown=Array.from({length:17},(_,index)=>'Room-'+String(index).padStart(17,'0'));
 for(const id of shown)f.db.set('ROOM#'+id,row(id));
 const legacy='31-'+'L'.repeat(22),pilot='32-'+'P'.repeat(22),missing='M'.repeat(22);
 const privateRoom='D'.repeat(22),expired='E'.repeat(22),mismatch='X'.repeat(22),departed='H'.repeat(22);
 f.db.set('ROOM#31',row(legacy));f.db.set('ROOM#32',row(pilot));
 f.db.set('ROOM#'+privateRoom,row(privateRoom,{listing:{listed:false}}));
 f.db.set('ROOM#'+expired,row(expired,{expiresAtMs:now}));
 f.db.set('ROOM#'+mismatch,row('Y'.repeat(22)));
 f.db.set('ROOM#'+departed,row(departed,{members:{v:{role:'viewer',ready:true}}}));
 indexPages.push(shown.slice(0,16).map(id=>'ROOM#'+id),[shown[16],missing,privateRoom,expired,mismatch,departed].map(id=>'ROOM#'+id).concat('ROOM#32','CONN#unrelated'));
 const response=await f.http('/api/directory');
 assert.equal(response.statusCode,200);
 assert.deepEqual(new Set(JSON.parse(response.body).rooms.map(room=>room.roomId)),new Set([legacy,...shown]));
 assert(reads.includes('ROOM#'+missing));
 assert(!reads.includes('ROOM#32'));
 assert(!reads.includes('CONN#unrelated'));
 assert.equal(maxInFlight,16);
});
test('DynamoDB listing query paginates keys and room puts set and remove the sparse marker',async()=>{
 const requests=[],cursor={pk:{S:'ROOM#first'},listedDirectory:{S:'listed'}};
 class QueryCommand {constructor(input){this.input=input}}
 class TransactWriteItemsCommand {constructor(input){this.input=input}}
 const db={async send(request){
  requests.push(request);
  if(request instanceof QueryCommand)return request.input.ExclusiveStartKey ?
   {Items:[{pk:{S:'ROOM#second'}}]} : {Items:[{pk:{S:'ROOM#first'}}],LastEvaluatedKey:cursor};
 }};
 const store=makeStateStore({db,table:'rooms',QueryCommand,TransactWriteItemsCommand});
 const results=[];
 for await(const page of store.listedRoomKeys())results.push(...page);
 assert.deepEqual(results,['ROOM#first','ROOM#second']);
 const [first,second]=requests.map(request=>request.input);
 assert.deepEqual(first,{TableName:'rooms',IndexName:'ListedRooms',KeyConditionExpression:'listedDirectory = :listed',
  ExpressionAttributeValues:{':listed':{S:'listed'}},ProjectionExpression:'pk',Limit:16});
 assert.deepEqual(second,{...first,ExclusiveStartKey:cursor});
 const op={key:'ROOM#first',expiresAtMs:123000,data:{listing:{listed:true}}};
 await store.transact([{...op,listedDirectory:true}]);
 await store.transact([{...op,expected:1,data:{listing:{listed:false}}}]);
 assert.deepEqual(requests[2].input.TransactItems[0].Put.Item.listedDirectory,{S:'listed'});
 assert(!Object.hasOwn(requests[3].input.TransactItems[0].Put.Item,'listedDirectory'));
});
test('anonymous creation is opt-in, requires AWS identity, and cannot downgrade bad host keys',async()=>{
 const off=fixture();assert.equal(JSON.parse((await off.http('/api/config')).body).publicCreation,false);assert.equal((await off.http('/api/rooms',{sourceKey})).statusCode,403);
 const missing=fixture({adapter:publicOptions.adapter});assert.equal((await missing.http('/api/rooms',{sourceKey},{'x-forwarded-for':'192.0.2.10'})).statusCode,403);
 const f=fixture(publicOptions);assert.equal(JSON.parse((await f.http('/api/config')).body).publicCreation,true);
 assert.equal((await f.http('/api/rooms',{sourceKey},{'x-create-key':'bad'})).statusCode,403);
 assert.equal((await f.http('/api/rooms',{sourceKey,creationClass:'private'})).statusCode,400);
 const r=await f.http('/api/rooms',{sourceKey});assert.equal(r.statusCode,201);assert.equal(f.db.get(roomStorageKey(JSON.parse(r.body).roomId)).data.creationClass,'public');assert(!JSON.stringify([...f.db]).includes(publicOptions.sourceIp));
 const owner=await f.http('/api/rooms',{sourceKey},{'x-create-key':secret});assert.equal(owner.statusCode,201);assert.equal(f.db.get(roomStorageKey(JSON.parse(owner.body).roomId)).data.creationClass,undefined);
 assert.throws(()=>fixture({adapter:{publicCreation:true,publicIdentitySecret:secret}}));
});
test('concurrent public creation across trusted addresses assigns unique room IDs',async()=>{
 const f=fixture({...publicOptions,clock:Date.UTC(2026,10,4,12)});
 const call=ip=>f.run({rawPath:'/api/rooms',requestContext:{domainName:new URL(origin).host,http:{method:'POST',sourceIp:ip}},headers:{origin},body:JSON.stringify({sourceKey})});
 const addresses=['192.0.2.10','192.0.2.11','2001:db8::1','2001:0db8:0:0:0:0:0:1'];
 const results=await Promise.all(Array.from({length:12},(_,index)=>call(addresses[index%addresses.length])));
 assert(results.every(r=>r.statusCode===201));
 assert.equal(new Set(results.map(r=>JSON.parse(r.body).roomId)).size,12);
 assert.equal(f.db.size,12);
 assert.equal((await call('not-an-ip')).statusCode,403);
 assert.equal((await call('fe80::1%zone')).statusCode,403);
});

test('public room class survives host ticket, socket join and ready membership updates',async()=>{
 const f=fixture(publicOptions),created=await f.http('/api/rooms',{sourceKey}),room=JSON.parse(created.body);
 const ticket=await f.ticket(room,room.hostToken);assert.equal(f.db.get(roomStorageKey(room.roomId)).data.creationClass,'public');
 assert.equal((await f.connect('host',ticket)).statusCode,200);assert.equal(f.db.get(roomStorageKey(room.roomId)).data.creationClass,'public');
 assert.equal((await f.auth('host',room,room.hostToken)).statusCode,200);assert.equal(f.db.get(roomStorageKey(room.roomId)).data.creationClass,'public');assert.equal(f.db.get(roomStorageKey(room.roomId)).data.members.host.ready,true);
});

test('AWS config uses the same validated policy and leaves room creation usable',async()=>{
 const configured={version:1,videoTargetSeconds:90,audioTargetSeconds:150,imageTargetSeconds:45,imageProbeMs:30000,audioProbeMs:60000,videoProbeMs:120000};
 for(const [input,expected] of [[configured,configured],[{...configured,version:2},null],[undefined,null]]){
  const f=fixture({adapter:{deliveryPolicy:input}}),response=await f.http('/api/config');assert.equal(response.statusCode,200);const c=JSON.parse(response.body);assert.equal(c.deliveryPolicy.version,1);assert.equal(c.deliveryPolicy.videoTargetSeconds,expected?.videoTargetSeconds??180);assert.ok((await f.create()).roomId);
 }
});


test('AWS adapter consumes operator policy JSON at startup and freezes its snapshot',async()=>{
 const prior=process.env.PILOT_DELIVERY_POLICY_JSON;
 const settings={version:1,videoTargetSeconds:90,audioTargetSeconds:150,imageTargetSeconds:45,imageProbeMs:30000,audioProbeMs:60000,videoProbeMs:120000};
 try {
  process.env.PILOT_DELIVERY_POLICY_JSON=JSON.stringify(settings);
  const f=fixture();
  process.env.PILOT_DELIVERY_POLICY_JSON='{';
  const data=JSON.parse((await f.http('/api/config')).body);
  assert.deepEqual(data.deliveryPolicy,settings);
  const fallback=fixture();
  assert.equal(JSON.parse((await fallback.http('/api/config')).body).deliveryPolicy.videoTargetSeconds,180);
 } finally {
  if(prior===undefined)delete process.env.PILOT_DELIVERY_POLICY_JSON;
  else process.env.PILOT_DELIVERY_POLICY_JSON=prior;
 }
});


test('AWS exposes an immutable validated audio ladder snapshot and keeps media off the coordinator',async()=>{
 const {DEFAULT_AUDIO_DELIVERY_POLICY:defaults}=await import('../audio-delivery-policy.mjs');const input={...defaults,upHoldMs:45000};const f=fixture({adapter:{audioDeliveryPolicy:input}});input.upHoldMs=60000;const c=JSON.parse((await f.http('/api/config')).body);assert.equal(c.audioDeliveryPolicy.upHoldMs,45000);assert.equal(c.audioDeliveryPolicy.initialProfile,'aac48mono');const bad=fixture({adapter:{audioDeliveryPolicy:{...defaults,version:99}}});assert.equal(JSON.parse((await bad.http('/api/config')).body).audioDeliveryPolicy.enabled,false);assert.ok((await f.create()).roomId);
});


test('actual AWS room welcomes start protected audio sessions for host and receiver',async()=>{
 const {build}=await import('esbuild');
 const built=await build({entryPoints:['src/audio-archive-session.ts'],bundle:true,platform:'node',format:'esm',write:false});
 const {createAudioArchiveSession}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
 const f=fixture(),profile='semk2-room/1';
 const created=await f.http('/api/rooms',{sourceKey,profile},{'x-create-key':secret});
 assert.equal(created.statusCode,201);const room=JSON.parse(created.body);
 assert.match(room.roomId,/^[A-Za-z0-9_-]{22}$/);
 for(const [connection,role,token] of [['audio-host','host',room.hostToken],['audio-viewer','viewer',room.viewerToken]]){
  const body={roomId:room.roomId,sourceKey,token,forwarding:true,roomChatVersion:1,profile};
  const ticket=await f.http('/api/socket-ticket',body);assert.equal(ticket.statusCode,200);
  assert.equal((await f.connect(connection,JSON.parse(ticket.body).ticket)).statusCode,200);
  assert.equal((await f.message(connection,{type:'auth',...body})).statusCode,200);
  const welcome=f.sent.find(([id,m])=>id===connection&&m.type==='welcome')[1];
  const session=createAudioArchiveSession(welcome,{roomId:room.roomId,sourceKey,role,generation:1,current:()=>true,canForward:()=>true});
  assert.equal(session.currentForNetwork(),true);
  assert.equal(session.expiresAtMs,room.expiresAtMs);
  session.invalidate();
 }
});

test('social room authority survives empty membership only until original expiry',async()=>{const f=fixture(),profile='semk2-room/1',r=JSON.parse((await f.http('/api/rooms',{sourceKey,profile},{'x-create-key':secret})).body),body=token=>({roomId:r.roomId,token,sourceKey,forwarding:true,profile,roomChatVersion:1});const ticket=async token=>JSON.parse((await f.http('/api/socket-ticket',body(token))).body).ticket;let t=await ticket(r.hostToken);assert.equal((await f.connect('host',t)).statusCode,200);assert.equal((await f.message('host',{type:'auth',...body(r.hostToken)})).statusCode,200);await f.run({requestContext:{routeKey:'$disconnect',connectionId:'host'}});assert.equal(f.db.get(roomStorageKey(r.roomId)).data.expiresAtMs,r.expiresAtMs);assert.equal(await ticket('invalid'),undefined);t=await ticket(r.viewerToken);assert.ok(t);assert.equal((await f.connect('viewer',t)).statusCode,200);assert.equal((await f.message('viewer',{type:'auth',...body(r.viewerToken)})).statusCode,200);const welcome=f.sent.filter(([id,m])=>id==='viewer'&&m.type==='welcome').at(-1)[1];assert.deepEqual(welcome.peers,[]);assert.equal(welcome.expiresAtMs,r.expiresAtMs);await f.run({requestContext:{routeKey:'$disconnect',connectionId:'viewer'}});f.setTime(r.expiresAtMs);assert.equal(await ticket(r.viewerToken),undefined);const replacement=await f.create();assert.match(replacement.roomId,/^[A-Za-z0-9_-]{22}$/);assert.notEqual(replacement.roomId,r.roomId)});

test('concurrent approvals honor private capacity without disclosing membership to invalid tokens',async()=>{
 const f=fixture(),r=await f.create(),hostTicket=await f.ticket(r,r.hostToken);
 await f.connect('host',hostTicket);await f.auth('host',r,r.hostToken);
 const invitations=await Promise.all(Array.from({length:4},()=>newInvite(f,r)));
 const tickets=await Promise.all(invitations.map(token=>f.ticket(r,token)));
 const results=await Promise.all(tickets.map(async(ticket,index)=>{
  const id=`group-${index}`;
  const opened=await f.connect(id,ticket);
  return opened.statusCode===200?f.auth(id,r,invitations[index]):opened;
 }));
 assert.equal(results.filter(result=>result.statusCode===200).length,3);
 assert.equal(f.sent.filter(([,m])=>m.type==='welcome'&&m.role==='viewer').length,3);
 const invalid=await f.http('/api/socket-ticket',{roomId:r.roomId,token:'invalid',sourceKey,forwarding:true});
 assert.equal(invalid.statusCode,403);
 assert.deepEqual(JSON.parse(invalid.body),{error:'Join unavailable'});
});
test('member history bindings are registered only for authenticated sessions and survive author departure',async()=>{
 const f=fixture(),profile='semk2-room/1',r=JSON.parse((await f.http('/api/rooms',{sourceKey,profile},{'x-create-key':secret})).body);
 async function add(id,token){const body={roomId:r.roomId,token,sourceKey,profile,forwarding:true,roomChatVersion:1};const ticket=JSON.parse((await f.http('/api/socket-ticket',body)).body).ticket;assert.equal((await f.connect(id,ticket)).statusCode,200);assert.equal((await f.message(id,{type:'auth',...body})).statusCode,200);return f.sent.findLast(([peer,m])=>peer===id&&m.type==='welcome')[1].selfId}
 const host=await add('h',r.hostToken),viewer=await add('v',r.viewerToken),key=Buffer.alloc(32,7).toString('base64url');
 assert.equal((await f.message('v',{type:'member-bind',key})).statusCode,200);let snapshot=f.sent.findLast(([id,m])=>id==='v'&&m.type==='member-bindings')[1];assert.equal(snapshot.records[0].peerId,viewer);assert.equal(snapshot.records[0].role,'viewer');assert.equal(snapshot.records[0].key,key);assert.notEqual(viewer,host);
 const roomKey=roomStorageKey(r.roomId),version=f.db.get(roomKey).version,sent=f.sent.length;
 for(let i=0;i<20;i++)assert.equal((await f.message('v',{type:'member-bind',key})).statusCode,200);
 assert.equal(f.db.get(roomKey).version,version,'duplicate registrations do not write');assert.equal(f.sent.length,sent,'duplicate registrations do not broadcast');
 assert.equal((await f.message('v',{type:'member-bindings-sync'})).statusCode,200);assert.equal(f.sent.at(-1)[1].type,'member-bindings');const synced=f.sent.length;
 assert.equal((await f.message('v',{type:'member-bindings-sync'})).statusCode,200);assert.equal(f.sent.length,synced,'recovery snapshots are rate limited');
 await f.run({requestContext:{routeKey:'$disconnect',connectionId:'v'}});assert.equal((await f.message('v',{type:'member-bind',key})).statusCode,403);const newcomer=await add('n',await newInvite(f,r));assert.equal((await f.message('n',{type:'member-bindings-sync'})).statusCode,200);snapshot=f.sent.findLast(([id,m])=>id==='n'&&m.type==='member-bindings')[1];assert.equal(snapshot.records[0].peerId,viewer);assert.notEqual(newcomer,viewer);assert(!JSON.stringify(snapshot).includes('token'));
});

test('TURN is only delivered to admitted members and refresh is rate limited',async()=>{
 let calls=0;const turn={iceServers:[{urls:['turn:relay.example:443?transport=tcp'],username:'u',credential:'p'}],expiresAtMs:Date.now()+300000};const f=fixture({adapter:{iceServers:[{urls:'stun:example'}],turnProvider:async()=>{calls++;return turn}}}),r=await f.create();
 assert.equal((await f.message('nobody',{type:'ice-config-request'})).statusCode,403);assert.equal(calls,0);
 const t=await f.ticket(r,r.hostToken);await f.connect('h',t);assert.equal(calls,0);await f.auth('h',r,r.hostToken);
 const w=f.sent.find(([id,m])=>id==='h'&&m.type==='welcome')[1];assert.equal(w.iceRefresh,true);assert.equal(w.iceStaticCount,1);assert.deepEqual(w.iceServers,[{urls:'stun:example'},...turn.iceServers]);assert.equal(w.iceExpiresAtMs,turn.expiresAtMs);
 await f.message('h',{type:'ice-config-request'});assert.equal(f.sent.at(-1)[1].type,'ice-config');assert.equal(calls,2);await f.message('h',{type:'ice-config-request'});assert.equal(calls,2);f.advance(30000);await f.message('h',{type:'ice-config-request'});assert.equal(calls,3);
});

test('TURN provider failure preserves authenticated direct welcome',async()=>{
 const f=fixture({adapter:{iceServers:[{urls:'stun:example'}],turnProvider:async()=>{throw Error('down')}}}),r=await f.create(),t=await f.ticket(r,r.hostToken);await f.connect('h',t);assert.equal((await f.auth('h',r,r.hostToken)).statusCode,200);const w=f.sent.at(-1)[1];assert.deepEqual(w.iceServers,[{urls:'stun:example'}]);assert.equal(w.iceRefresh,true);await f.message('h',{type:'ice-config-request'});assert.deepEqual(f.sent.at(-1)[1],{type:'ice-config',iceServers:[]});
});

test('cached screenshot requests are rejected and cannot invoke a provider',async()=>{
 let calls=0;const f=fixture({adapter:{screenVisionReader:async()=>{calls++;throw Error('must not call')}}});
 const reply=await f.http('/api/screen-reading',{image:'cached'});assert.equal(reply.statusCode,404);assert.equal(calls,0);
 assert.equal(JSON.parse((await f.http('/api/config',undefined,{},'GET')).body).screenVisionAvailable,false);
});

test('AWS picture policy allows only the four Wikimedia image store paths',async()=>{
 const response=await fixture().http('/api/config');
 assert.equal(response.statusCode,200);
 const allowed=[
  'https://thumb.wikimedia.org/wikipedia/commons/thumb/',
  'https://thumb.wikimedia.org/wikipedia/en/thumb/',
  'https://upload.wikimedia.org/wikipedia/commons/',
  'https://upload.wikimedia.org/wikipedia/en/',
 ];
 const directives=Object.fromEntries(response.headers['Content-Security-Policy'].split(';').map(value=>value.trim().split(/ +/u)).map(([name,...values])=>[name,values]));
 assert.deepEqual(directives['connect-src'].filter(value=>value.includes('wikimedia.org')),allowed);
 assert.deepEqual(directives['img-src'].filter(value=>value.includes('wikimedia.org')),allowed);
 assert.equal(response.headers['Referrer-Policy'],'no-referrer');
});


test('negotiated membership refresh retries transient read and delivery failures without evicting its caller',async()=>{
 let failRead=false;
 const f=fixture({onGet:async key=>{if(failRead&&key.startsWith('ROOM#'))throw Error('temporary read failure');}});
 const r=await f.create();
 const body={roomId:r.roomId,token:r.hostToken,sourceKey,forwarding:true,membershipPages:1};
 const ticket=JSON.parse((await f.http('/api/socket-ticket',body)).body).ticket;
 assert.equal((await f.connect('host',ticket)).statusCode,200);
 assert.equal((await f.message('host',{type:'auth',...body})).statusCode,200);
 const welcome=f.sent.findLast(([id,m])=>id==='host'&&m.type==='welcome')[1];
 const sync=()=>f.message('host',{type:'ping',membershipSync:1});
 failRead=true;
 assert.equal((await sync()).statusCode,503);
 failRead=false;
 f.setPostHook(async(id,m)=>{if(id==='host'&&m.type==='membership-refresh')throw Error('temporary post failure');});
 assert.equal((await sync()).statusCode,503);
 f.setPostHook(undefined);
 assert.equal((await sync()).statusCode,200);
 assert.deepEqual(f.sent.at(-1),['host',{type:'membership-refresh',selfId:welcome.selfId,revision:welcome.revision,participants:1,peers:[]}]);
 assert.equal(f.db.get(roomStorageKey(r.roomId)).data.participantCount,1);
 assert.equal(f.disconnected.includes('host'),false);
 f.setPostHook(async(id,m)=>{if(id==='host'&&m.type==='membership-refresh')throw Object.assign(Error('gone'),{name:'GoneException'});});
 assert.equal((await sync()).statusCode,200);
 assert.equal(f.db.has('CONN#host'),false);
});
