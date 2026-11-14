import {createHmac} from 'node:crypto';
import test from 'node:test';import assert from 'node:assert/strict';import {makeAdapter} from '../infra/aws-control.mjs';
const sourceKey='A'.repeat(43),origin='https://example.lambda-url.eu-west-2.on.aws',secret='S'.repeat(43);
function fixture(options={}){let time=options.clock??Date.now(),hook,postHook;const db=new Map(),sent=[],disconnected=[];const store={async get(k){return structuredClone(db.get(k)||null)},async transact(ops){if(hook)await hook(ops);if(ops.some(o=>(db.get(o.key)?.version)!==o.expected))return false;for(const o of ops)if(o.check)continue;else if(o.remove)db.delete(o.key);else db.set(o.key,{version:(o.expected??0)+1,data:structuredClone(o.data)});return true}};const run=makeAdapter({store,secret,...options.adapter,signalUrl:'wss://example.execute-api.eu-west-2.amazonaws.com/pilot',post:async(id,data)=>{const value=JSON.parse(data);if(postHook)await postHook(id,value);sent.push([id,value])},disconnect:async id=>disconnected.push(id),readAsset:async()=>'<html></html>',now:()=>time});const http=async(path,body,extra={})=>run({rawPath:path,requestContext:{domainName:new URL(origin).host,http:{method:body?'POST':'GET',...(options.sourceIp?{sourceIp:options.sourceIp}:{})}},headers:{origin,...extra},...(body?{body:JSON.stringify(body)}:{})});const create=async()=>{const r=await http('/api/rooms',{sourceKey},{'x-create-key':secret});return JSON.parse(r.body)};const ticket=async(room,token)=>{const r=await http('/api/socket-ticket',{roomId:room.roomId,token,sourceKey,forwarding:true});return JSON.parse(r.body).ticket};const connect=async(id,t)=>run({requestContext:{routeKey:'$connect',connectionId:id},headers:{origin,'sec-websocket-protocol':`semk2, ${t}`}});const message=async(id,m)=>run({requestContext:{routeKey:'$default',connectionId:id},body:JSON.stringify(m)});const auth=(id,r,t)=>message(id,{type:'auth',roomId:r.roomId,token:t,sourceKey,forwarding:true});return {db,sent,disconnected,run,http,create,ticket,connect,message,auth,setHook:x=>hook=x,setPostHook:x=>postHook=x,advance:ms=>time+=ms,setTime:t=>time=t}}

test('ticket single use, origin, token and room capacity are enforced atomically',async()=>{const f=fixture(),room=await f.create();assert.equal((await f.http('/api/socket-ticket',{roomId:room.roomId,sourceKey,token:'bad'})).statusCode,403);const t=await f.ticket(room,room.hostToken);assert.equal((await f.connect('h',t)).statusCode,200);assert.equal((await f.connect('replay',t)).statusCode,403);await f.auth('h',room,room.hostToken);assert.equal(f.sent.at(-1)[1].type,'welcome');const tickets=await Promise.all(Array.from({length:8},()=>f.ticket(room,room.viewerToken)));const results=await Promise.all(tickets.map((t,i)=>f.connect(`v${i}`,t)));assert.equal(results.filter(x=>x.statusCode===200).length,7);const other=await f.ticket(room,room.hostToken);assert.equal(other,undefined);});

test('membership, host heads, unknown recipients and disconnect cleanup',async()=>{const f=fixture(),r=await f.create(),ht=await f.ticket(r,r.hostToken);await f.connect('h',ht);await f.auth('h',r,r.hostToken);const vt=await f.ticket(r,r.viewerToken);await f.connect('v',vt);await f.auth('v',r,r.viewerToken);const viewer=f.sent.find(([id,m])=>id==='v'&&m.type==='welcome')[1],host=f.sent.find(([id,m])=>id==='h'&&m.type==='welcome')[1];assert.equal(viewer.peers[0].id,host.selfId);const head={version:'semk2-pilot/1',roomId:r.roomId,epochId:'B'.repeat(43),sequence:1,issuedAtMs:Date.now(),expiresAtMs:Date.now()+10000,ended:false,objects:[],signature:'C'.repeat(86)};assert.equal((await f.message('h',{type:'head',head})).statusCode,200);assert.equal(f.sent.at(-1)[1].type,'head');assert.equal((await f.message('v',{type:'head',head})).statusCode,403);assert.ok(f.disconnected.includes('v'));assert.equal((await f.message('h',{type:'signal',to:'missing',data:{fake:'x'}})).statusCode,403);});

test('late valid signal to a departed peer is ignored without dropping its sender',async()=>{const f=fixture(),r=await f.create(),ht=await f.ticket(r,r.hostToken);await f.connect('h',ht);await f.auth('h',r,r.hostToken);const vt=await f.ticket(r,r.viewerToken);await f.connect('v',vt);await f.auth('v',r,r.viewerToken);const host=f.sent.find(([id,m])=>id==='h'&&m.type==='welcome')[1],viewer=f.sent.find(([id,m])=>id==='v'&&m.type==='welcome')[1];await f.run({requestContext:{routeKey:'$disconnect',connectionId:'v'}});const delayed={candidate:{candidate:'candidate:1 1 udp 2122260223 192.0.2.1 5000 typ host generation 0',sdpMid:'0',sdpMLineIndex:0,usernameFragment:'abcd'}};assert.equal((await f.message('h',{type:'signal',to:viewer.selfId,data:delayed})).statusCode,200);assert.equal(f.disconnected.includes('h'),false);assert.ok(f.db.has('CONN#h'));assert.equal(f.sent.some(([id,m])=>id==='h'&&m.type==='error'),false);});

test('creation secret, expected origin, room and ticket expiry',async()=>{const f=fixture();assert.equal((await f.http('/api/rooms',{sourceKey})).statusCode,403);assert.equal((await f.http('/api/rooms',{sourceKey},{'x-create-key':secret,origin:'https://evil.invalid'})).statusCode,403);const r=await f.create(),t=await f.ticket(r,r.hostToken);f.advance(10001);assert.equal((await f.connect('h',t)).statusCode,403);f.advance(110000);assert.equal(await f.ticket(r,r.hostToken),undefined);for(let i=0;i<32;i++)await f.create();assert.equal((await f.http('/api/rooms',{sourceKey},{'x-create-key':secret})).statusCode,429);});

test('empty started rooms release their slot after disconnect',async()=>{const f=fixture(),r=await f.create(),t=await f.ticket(r,r.hostToken);await f.connect('h',t);await f.auth('h',r,r.hostToken);await f.run({requestContext:{routeKey:'$disconnect',connectionId:'h'}});const replaced=await f.create();assert.ok(replaced.roomId.startsWith('0-'));assert.notEqual(replaced.roomId,r.roomId);});
test('abandoned reserved connections cannot hold room capacity indefinitely',async()=>{const f=fixture(),r=await f.create(),t=await f.ticket(r,r.hostToken);await f.connect('h',t);f.advance(10001);const next=await f.ticket(r,r.hostToken);assert.ok(next);assert.equal((await f.connect('h2',next)).statusCode,200);assert.equal(f.db.has('CONN#h'),false);assert.ok(f.disconnected.includes('h'));f.advance(120000);assert.equal(await f.ticket(r,r.viewerToken),undefined);});

test('delayed older head never disconnects host or overwrites newer head',async()=>{const f=fixture(),r=await f.create(),t=await f.ticket(r,r.hostToken);await f.connect('h',t);await f.auth('h',r,r.hostToken);let release,started;const waiting=new Promise(resolve=>release=resolve),seen=new Promise(resolve=>started=resolve);let delayed=false;f.setHook(async ops=>{if(!delayed&&ops.some(o=>o.data?.head?.sequence===1)){delayed=true;started();await waiting;}});const head=n=>({version:'semk2-pilot/1',roomId:r.roomId,epochId:'B'.repeat(43),sequence:n,issuedAtMs:Date.now(),expiresAtMs:Date.now()+10000,ended:false,objects:[],signature:'C'.repeat(86)});const old=f.message('h',{type:'head',head:head(1)});await seen;assert.equal((await f.message('h',{type:'head',head:head(2)})).statusCode,200);release();assert.equal((await old).statusCode,200);assert.equal(f.db.get('ROOM#0').data.head.sequence,2);assert.equal(f.disconnected.includes('h'),false);});
test('room ticket issuance is bounded in each 10-second window',async()=>{const f=fixture(),r=await f.create();for(let i=0;i<16;i++)assert.ok(await f.ticket(r,r.viewerToken));const blocked=await f.http('/api/socket-ticket',{roomId:r.roomId,sourceKey,token:r.viewerToken});assert.equal(blocked.statusCode,429);f.advance(10000);assert.ok(await f.ticket(r,r.viewerToken));});
test('stale cleanup race does not disconnect a newly authenticated socket',async()=>{const f=fixture(),r=await f.create(),t=await f.ticket(r,r.viewerToken);await f.connect('v',t);f.advance(10001);const next=await f.ticket(r,r.viewerToken);let release,started;const waiting=new Promise(resolve=>release=resolve),seen=new Promise(resolve=>started=resolve);let delayed=false;f.setHook(async ops=>{if(!delayed&&ops.some(o=>o.key==='CONN#v'&&o.remove)){delayed=true;started();await waiting;}});const connect=f.connect('v2',next);await seen;assert.equal((await f.auth('v',r,r.viewerToken)).statusCode,200);release();assert.equal((await connect).statusCode,200);assert.equal(f.disconnected.includes('v'),false);assert.equal(f.db.has('CONN#v'),true);});

test('v2 rooms require explicit matching profile at ticket and authentication; v1 stays default',async()=>{const f=fixture(),profile='independent-audio-v2';let created=await f.http('/api/rooms',{sourceKey,profile},{'x-create-key':secret});assert.equal(created.statusCode,201);const r=JSON.parse(created.body);assert.equal(r.profile,profile);const body={roomId:r.roomId,token:r.hostToken,sourceKey,forwarding:true};assert.equal((await f.http('/api/socket-ticket',body)).statusCode,403);assert.equal((await f.http('/api/socket-ticket',{roomId:r.roomId,token:r.hostToken,sourceKey,profile})).statusCode,400);assert.equal((await f.http('/api/socket-ticket',{...body,profile:'unknown'})).statusCode,400);const ticket=JSON.parse((await f.http('/api/socket-ticket',{...body,profile})).body).ticket;assert.equal((await f.connect('h',ticket)).statusCode,200);assert.equal((await f.message('h',{type:'auth',...body,profile})).statusCode,200);assert.equal(f.sent.at(-1)[1].profile,profile);const old=await f.create();assert.equal(old.profile,undefined);assert.equal((await f.http('/api/socket-ticket',{roomId:old.roomId,token:old.hostToken,sourceKey,forwarding:true,profile})).statusCode,403);});

test('v2 authenticated host publishes a head and exact replay is ignored',async()=>{const f=fixture(),profile='independent-audio-v2',created=await f.http('/api/rooms',{sourceKey,profile},{'x-create-key':secret}),r=JSON.parse(created.body),body={roomId:r.roomId,token:r.hostToken,sourceKey,forwarding:true,profile};const ticket=JSON.parse((await f.http('/api/socket-ticket',body)).body).ticket;await f.connect('h',ticket);await f.message('h',{type:'auth',...body});const now=Date.now(),map={timescale:48000,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000,editMediaTimeTicks:0,movieTimescale:1000};const track=name=>{const mime=name==='audio'?'audio/mp4; codecs="mp4a.40.2"':'video/mp4; codecs="avc1.42E01E"',init={kind:'init',track:name,sequence:0,mediaStartMs:0,durationMs:0,startTicks:0,durationTicks:0,mime,codecConfigId:name,lengthBytes:1,infoHash:'a'.repeat(40),sha256:'b'.repeat(64)};return {state:'running',error:null,mime,codecConfigId:name,map,init,media:[]};};const head={version:'semk2-pilot/2',roomId:r.roomId,sourceKey,epochId:'A'.repeat(43),sequence:1,issuedAtMs:now,expiresAtMs:now+10000,tracks:{muxed:track('muxed'),audio:track('audio')},signature:'A'.repeat(86)};assert.equal((await f.message('h',{type:'head',head})).statusCode,200);const before=structuredClone(f.db.get('ROOM#0'));assert.equal((await f.message('h',{type:'head',head})).statusCode,200);assert.deepEqual(f.db.get('ROOM#0'),before);assert.equal(f.disconnected.includes('h'),false);});

test('v2 signalling forwards both distinct lanes and rejects bare v1 signals; v1 rejects v2 wrapper',async()=>{const f=fixture(),profile='independent-audio-v2',r=JSON.parse((await f.http('/api/rooms',{sourceKey,profile},{'x-create-key':secret})).body);async function v2join(id,token){const body={roomId:r.roomId,token,sourceKey,forwarding:true,profile},ticket=JSON.parse((await f.http('/api/socket-ticket',body)).body).ticket;await f.connect(id,ticket);await f.message(id,{type:'auth',...body});return f.sent.find(([who,m])=>who===id&&m.type==='welcome')[1].selfId}await v2join('h',r.hostToken);const viewer=await v2join('v',r.viewerToken),signal={candidate:{candidate:'candidate:1 1 udp 1 192.0.2.1 4 typ host'}};for(const track of ['muxed','audio']){assert.equal((await f.message('h',{type:'signal',to:viewer,data:{track,signal}})).statusCode,200);assert.deepEqual(f.sent.at(-1)[1].data,{track,signal});}assert.equal((await f.message('h',{type:'signal',to:viewer,data:signal})).statusCode,403);const old=await f.create(),t=await f.ticket(old,old.hostToken);await f.connect('old',t);await f.auth('old',old,old.hostToken);assert.equal((await f.message('old',{type:'signal',to:'absent',data:{track:'audio',signal}})).statusCode,403);});

function v2Head(roomId,n){const now=Date.now(),map={timescale:48000,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000,editMediaTimeTicks:0,movieTimescale:1000};const track=name=>{const mime=name==='audio'?'audio/mp4; codecs="mp4a.40.2"':'video/mp4; codecs="avc1.42E01E"',init={kind:'init',track:name,sequence:0,mediaStartMs:0,durationMs:0,startTicks:0,durationTicks:0,mime,codecConfigId:name,lengthBytes:1,infoHash:'a'.repeat(40),sha256:'b'.repeat(64)};return {state:'running',error:null,mime,codecConfigId:name,map,init,media:[]}};return {version:'semk2-pilot/2',roomId,sourceKey,epochId:'A'.repeat(43),sequence:n,issuedAtMs:now,expiresAtMs:now+10000,tracks:{muxed:track('muxed'),audio:track('audio')},signature:'A'.repeat(86)};}
async function v2Session(){const f=fixture(),profile='independent-audio-v2',r=JSON.parse((await f.http('/api/rooms',{sourceKey,profile},{'x-create-key':secret})).body);for(const [id,token] of [['h',r.hostToken],['v',r.viewerToken]]){const body={roomId:r.roomId,token,sourceKey,forwarding:true,profile};const ticket=JSON.parse((await f.http('/api/socket-ticket',body)).body).ticket;assert.equal((await f.connect(id,ticket)).statusCode,200);assert.equal((await f.message(id,{type:'auth',...body})).statusCode,200);}return {f,r};}
test('v2 delayed CAS loser is ignored without writing or broadcasting and host continues',async()=>{const {f,r}=await v2Session(),h1=v2Head(r.roomId,1),h2=v2Head(r.roomId,2),h3=v2Head(r.roomId,3);let release,started;const waiting=new Promise(resolve=>release=resolve),seen=new Promise(resolve=>started=resolve);let delayed=false;f.setHook(async ops=>{if(!delayed&&ops.some(o=>o.data?.head?.sequence===1)){delayed=true;started();await waiting}});const old=f.message('h',{type:'head',head:h1});await seen;assert.equal((await f.message('h',{type:'head',head:h2})).statusCode,200);const committed=structuredClone(f.db.get('ROOM#0')),sent=f.sent.length;release();assert.equal((await old).statusCode,200);assert.deepEqual(f.db.get('ROOM#0'),committed);assert.equal(f.sent.length,sent);assert.equal(f.disconnected.includes('h'),false);assert.ok(f.db.has('CONN#h'));assert.equal(committed.data.members.h.ready,true);assert.equal((await f.message('h',{type:'head',head:h3})).statusCode,200);assert.equal(f.db.get('ROOM#0').data.head.sequence,3);assert.deepEqual(f.sent.filter(([id,m])=>id==='v'&&m.type==='head').map(([,m])=>m.head.sequence),[2,3]);});
test('v2 same sequence conflict, epoch change and malformed stale heads reject',async()=>{for(const kind of ['conflict','epoch','malformed']){const {f,r}=await v2Session(),head=v2Head(r.roomId,2);assert.equal((await f.message('h',{type:'head',head})).statusCode,200);const bad=structuredClone(head);if(kind==='conflict')bad.signature='B'.repeat(85)+'A';if(kind==='epoch'){bad.epochId='B'.repeat(42)+'A';bad.sequence=1}if(kind==='malformed'){bad.sequence=1;delete bad.tracks.audio.init}assert.equal((await f.message('h',{type:'head',head:bad})).statusCode,403,kind);assert.ok(f.disconnected.includes('h'),kind);}});

test('handover reproduction: lost ready connections retain capacity without disconnect',async()=>{
 const f=fixture(),r=await f.create();
 const join=async(id,token)=>{const t=await f.ticket(r,token);assert.ok(t);assert.equal((await f.connect(id,t)).statusCode,200);assert.equal((await f.auth(id,r,token)).statusCode,200)};
 await join('host',r.hostToken);
 // The interface disappears: no $disconnect or GoneException reaches the coordinator.
 for(let i=0;i<7;i++)await join(`viewer${i}`,r.viewerToken);
 assert.equal(Object.keys(f.db.get('ROOM#0').data.members).length,8);
 f.advance(60000);
 const retry=await f.http('/api/socket-ticket',{roomId:r.roomId,token:r.viewerToken,sourceKey,forwarding:true});
 assert.equal(retry.statusCode,403);
 assert.equal(Object.keys(f.db.get('ROOM#0').data.members).length,8);
 // Once the exact old connection is actually removed, the same invitation works.
 await f.run({requestContext:{routeKey:'$disconnect',connectionId:'viewer0'}});
 const recovered=await f.ticket(r,r.viewerToken);assert.ok(recovered);
 assert.equal((await f.connect('replacement',recovered)).statusCode,200);
 assert.equal((await f.auth('replacement',r,r.viewerToken)).statusCode,200);
 assert.equal(Object.keys(f.db.get('ROOM#0').data.members).length,8);
});


test('handover reproduction: repeated ordinary rejoins consume multiple ready slots',async()=>{
 const f=fixture(),r=await f.create();
 const join=async(id,token)=>{const t=await f.ticket(r,token);assert.ok(t);assert.equal((await f.connect(id,t)).statusCode,200);assert.equal((await f.auth(id,r,token)).statusCode,200)};
 await join('host',r.hostToken);
 // Model one viewer reconnecting repeatedly before the lost sockets are reported.
 for(let i=0;i<7;i++)await join(`old-path-${i}`,r.viewerToken);
 assert.equal(Object.keys(f.db.get('ROOM#0').data.members).length,8);
 assert.equal((await f.http('/api/socket-ticket',{roomId:r.roomId,token:r.viewerToken,sourceKey,forwarding:true})).statusCode,403);
});

for(const profile of [undefined,'independent-audio-v2'])test(`viewer resume replaces only its authenticated logical member at full capacity (${profile||'v1'})`,async()=>{
 const f=fixture(),r=profile?JSON.parse((await f.http('/api/rooms',{sourceKey,profile},{'x-create-key':secret})).body):await f.create();
 const key='K'.repeat(43),body=(token,extra={})=>({roomId:r.roomId,token,sourceKey,forwarding:true,...(profile?{profile}:{}),...extra});
 const ticket=async(token,extra={})=>f.http('/api/socket-ticket',body(token,extra));
 const join=async(id,token,extra={})=>{const response=await ticket(token,extra);assert.equal(response.statusCode,200);assert.equal((await f.connect(id,JSON.parse(response.body).ticket)).statusCode,200);assert.equal((await f.message(id,{type:'auth',...body(token)})).statusCode,200)};
 await join('host',r.hostToken);await join('old',r.viewerToken,{viewerSessionKey:key});for(let i=0;i<6;i++)await join(`v${i}`,r.viewerToken);
 const denied=await ticket(r.viewerToken,{viewerSessionKey:'X'.repeat(43)});assert.equal(denied.statusCode,403);
 assert.equal((await ticket('bad',{viewerSessionKey:key})).statusCode,403);
 const first=JSON.parse((await ticket(r.viewerToken,{viewerSessionKey:key})).body).ticket;
 const second=JSON.parse((await ticket(r.viewerToken,{viewerSessionKey:key})).body).ticket;
 assert.equal((await f.connect('replacement',first)).statusCode,200);assert.equal((await f.connect('race',second)).statusCode,403);assert.equal((await f.connect('replay',first)).statusCode,403);
 assert.equal(Object.keys(f.db.get('ROOM#0').data.members).length,8);assert.equal(f.db.has('CONN#old'),false);assert.ok(f.disconnected.includes('old'));
 await f.run({requestContext:{routeKey:'$disconnect',connectionId:'old'}});assert.ok(f.db.has('CONN#replacement'));
 assert.equal((await f.message('old',{type:'ping'})).statusCode,403);
 // Lost welcome / auth: a fresh ticket still finds the new logical member.
 const retry=JSON.parse((await ticket(r.viewerToken,{viewerSessionKey:key})).body).ticket;
 assert.equal((await f.connect('next',retry)).statusCode,200);assert.equal((await f.message('next',{type:'auth',...body(r.viewerToken)})).statusCode,200);
 assert.equal(Object.keys(f.db.get('ROOM#0').data.members).length,8);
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
test('public denial reports the actual rolling window reset and bounded request correlation',async()=>{
 const logs=[],start=Date.UTC(2026,10,4,23,55),f=fixture({...publicOptions,clock:start,adapter:{...publicOptions.adapter,logAdmission:x=>logs.push(x)}});
 const call=id=>f.run({rawPath:'/api/rooms',requestContext:{requestId:id,domainName:new URL(origin).host,http:{method:'POST',sourceIp:publicOptions.sourceIp}},headers:{origin},body:JSON.stringify({sourceKey})});
 for(let i=0;i<3;i++){assert.equal((await call('req-123=')).statusCode,201);f.advance(1000)}
 const before=structuredClone([...f.db]),r=await call('req-123='),body=JSON.parse(r.body);
 assert.equal(r.statusCode,429);assert.equal(body.code,'address-window');assert.deepEqual(body.reasons,['address-window']);assert.equal(body.retryAt,new Date(start+600000).toISOString());assert.match(body.error,/2026-11-05T00:05:00\.000Z \(UTC\)/);assert.equal(r.headers['Retry-After'],'597');assert.equal(body.requestId,'req-123=');assert.deepEqual([...f.db],before);
 assert.deepEqual(logs[0],{event:'public-admission-denied',requestId:'req-123=',reasons:['address-window'],time:new Date(start+3000).toISOString(),retryAt:body.retryAt});
 assert(!JSON.stringify(logs).includes(publicOptions.sourceIp));assert(!JSON.stringify(logs).includes(sourceKey));
 const bad=JSON.parse((await call('unsafe request id')).body);assert.equal(bad.requestId,undefined);assert.equal(logs[1].requestId,undefined);
 f.setTime(start+600000);assert.equal((await call('req-next')).statusCode,201);
});
test('overlapping burst and service-wide limits report the later retry time',async()=>{
 const start=Date.UTC(2026,10,4,12),logs=[],f=fixture({...publicOptions,clock:start,adapter:{...publicOptions.adapter,logAdmission:x=>logs.push(x)}});
 for(let i=0;i<3;i++)assert.equal((await f.http('/api/rooms',{sourceKey})).statusCode,201);
 f.db.set('PUBLIC_DAY#2026-11-04',{version:1,data:{count:100}});
 const before=structuredClone([...f.db]),r=await f.http('/api/rooms',{sourceKey}),body=JSON.parse(r.body);
 assert.equal(r.statusCode,429);assert.deepEqual(body.reasons,['address-window','global-day']);assert.equal(body.code,'address-window');assert.equal(body.retryAt,'2026-11-05T00:00:00.000Z');assert.match(body.error,/2026-11-05T00:00:00\.000Z \(UTC\)/);assert.equal(r.headers['Retry-After'],String((Date.UTC(2026,10,5)-start)/1000));assert.deepEqual([...f.db],before);assert.deepEqual(logs[0].reasons,body.reasons);
});
test('public capacity and transaction contention have distinct untimed denials',async()=>{
 const logs=[],options={...publicOptions,clock:Date.UTC(2026,10,4,12),adapter:{...publicOptions.adapter,logAdmission:x=>logs.push(x)}},full=fixture(options);
 for(let i=0;i<32;i++)full.db.set(`ROOM#${i}`,{version:1,data:{expiresAtMs:Date.UTC(2026,10,4,13)}});
 let r=await full.http('/api/rooms',{sourceKey});assert.equal(JSON.parse(r.body).code,'room-capacity');assert.equal(r.headers['Retry-After'],undefined);assert.equal(full.db.size,32);
 const busy=fixture(options);busy.setHook(ops=>{const op=ops[0];busy.db.set(op.key,{version:(busy.db.get(op.key)?.version??0)+1,data:{expiresAtMs:0}})});
 r=await busy.http('/api/rooms',{sourceKey});assert.equal(JSON.parse(r.body).code,'contention');assert.equal(r.headers['Retry-After'],undefined);assert.equal([...busy.db.keys()].some(k=>k.startsWith('PUBLIC_')),false);
 assert.deepEqual(logs.map(x=>x.reasons),[['room-capacity'],['contention']]);assert(logs.every(x=>!('retryAt' in x)));
});
test('anonymous creation is opt-in, requires AWS identity, and cannot downgrade bad host keys',async()=>{
 const off=fixture();assert.equal(JSON.parse((await off.http('/api/config')).body).publicCreation,false);assert.equal((await off.http('/api/rooms',{sourceKey})).statusCode,403);
 const missing=fixture({adapter:publicOptions.adapter});assert.equal((await missing.http('/api/rooms',{sourceKey},{'x-forwarded-for':'192.0.2.10'})).statusCode,403);
 const f=fixture(publicOptions);assert.equal(JSON.parse((await f.http('/api/config')).body).publicCreation,true);
 assert.equal((await f.http('/api/rooms',{sourceKey},{'x-create-key':'bad'})).statusCode,403);
 assert.equal((await f.http('/api/rooms',{sourceKey,creationClass:'private'})).statusCode,400);
 const r=await f.http('/api/rooms',{sourceKey});assert.equal(r.statusCode,201);assert.equal(f.db.get('ROOM#0').data.creationClass,'public');assert(!JSON.stringify([...f.db]).includes(publicOptions.sourceIp));
 const owner=await f.http('/api/rooms',{sourceKey},{'x-create-key':secret});assert.equal(owner.statusCode,201);assert.equal(f.db.get('ROOM#1').data.creationClass,undefined);
 assert.throws(()=>fixture({adapter:{publicCreation:true,publicIdentitySecret:secret}}));
});
test('concurrent public admissions enforce rolling IP and atomic room quotas',async()=>{
 const f=fixture({...publicOptions,clock:Date.UTC(2026,10,4,12)});
 const responses=await Promise.all(Array.from({length:12},()=>f.http('/api/rooms',{sourceKey})));
 assert.equal(responses.filter(x=>x.statusCode===201).length,3);assert.equal([...f.db.keys()].filter(k=>k.startsWith('ROOM#')).length,3);
 assert.equal(f.db.get('PUBLIC_DAY#2026-11-04').data.count,3);
 f.advance(599999);assert.equal((await f.http('/api/rooms',{sourceKey})).statusCode,429);f.advance(1);assert.equal((await f.http('/api/rooms',{sourceKey})).statusCode,201);
});
test('rolling ten-minute admission survives midnight and day limits expire logically',async()=>{
 const f=fixture({...publicOptions,clock:Date.UTC(2026,10,4,23,59,59)});
 for(let i=0;i<3;i++)assert.equal((await f.http('/api/rooms',{sourceKey})).statusCode,201);
 f.advance(1000);assert.equal((await f.http('/api/rooms',{sourceKey})).statusCode,429);
 f.advance(599000);assert.equal((await f.http('/api/rooms',{sourceKey})).statusCode,201);
});
test('public daily and global limits remain atomic despite different rooms and addresses',async()=>{
 const f=fixture({...publicOptions,clock:Date.UTC(2026,10,4,12)});f.db.set('PUBLIC_DAY#2026-11-04',{version:1,data:{count:99}});
 const responses=await Promise.all(Array.from({length:8},()=>f.http('/api/rooms',{sourceKey})));
 assert.equal(responses.filter(x=>x.statusCode===201).length,1);assert.equal(f.db.get('PUBLIC_DAY#2026-11-04').data.count,100);assert.equal([...f.db.keys()].filter(k=>k.startsWith('ROOM#')).length,1);
 assert.equal((await f.http('/api/rooms',{sourceKey},{'x-create-key':secret})).statusCode,201);
 f.advance(86400000);assert.equal((await f.http('/api/rooms',{sourceKey})).statusCode,201);
});
test('a returning public host can start again after ten rooms without modifying legacy address-day records',async()=>{
 const day='2026-11-04',f=fixture({...publicOptions,clock:Date.UTC(2026,10,4,6)});
 const create=()=>f.http('/api/rooms',{sourceKey});
 for(let i=0;i<10;i++){assert.equal((await create()).statusCode,201);f.advance(600000)}
 assert(![...f.db.keys()].some(k=>k.startsWith('PUBLIC_IP_DAY#')));
 // Model a host who already reached the old cap before the coordinator was updated.
 const digest=createHmac('sha256',publicOptions.adapter.publicIdentitySecret).update(day+'\0'+publicOptions.sourceIp).digest('hex');
 const legacyKey='PUBLIC_IP_DAY#'+day+'#'+digest,legacy={version:10,data:{count:10}};
 f.db.set(legacyKey,structuredClone(legacy));
 assert.equal((await create()).statusCode,201);assert.deepEqual(f.db.get(legacyKey),legacy);
 assert.equal(f.db.get('PUBLIC_DAY#'+day).data.count,11);
});

test('global creation quota is shared across independent AWS source addresses',async()=>{
 const f=fixture({...publicOptions,clock:Date.UTC(2026,10,4,12)});f.db.set('PUBLIC_DAY#2026-11-04',{version:1,data:{count:99}});
 const call=ip=>f.run({rawPath:'/api/rooms',requestContext:{domainName:new URL(origin).host,http:{method:'POST',sourceIp:ip}},headers:{origin},body:JSON.stringify({sourceKey})});
 const results=await Promise.all(['192.0.2.10','192.0.2.11','2001:db8::1'].map(call));assert.equal(results.filter(r=>r.statusCode===201).length,1);assert.equal(f.db.get('PUBLIC_DAY#2026-11-04').data.count,100);
});
test('equivalent network addresses share rolling limits and corrupt quota metadata fails closed',async()=>{
 const f=fixture({...publicOptions,clock:Date.UTC(2026,10,4,12)});
 const call=ip=>f.run({rawPath:'/api/rooms',requestContext:{domainName:new URL(origin).host,http:{method:'POST',sourceIp:ip}},headers:{origin},body:JSON.stringify({sourceKey})});
 for(let i=0;i<3;i++)assert.equal((await call('2001:db8::1')).statusCode,201);
 assert.equal((await call('2001:0db8:0:0:0:0:0:1')).statusCode,429);assert.equal((await call('not-an-ip')).statusCode,403);
 f.db.get('PUBLIC_DAY#2026-11-04').data.count='corrupt';assert.equal((await call('192.0.2.12')).statusCode,503);
});

test('public room class survives host ticket, socket join and ready membership updates',async()=>{
 const f=fixture(publicOptions),created=await f.http('/api/rooms',{sourceKey}),room=JSON.parse(created.body);
 const ticket=await f.ticket(room,room.hostToken);assert.equal(f.db.get('ROOM#0').data.creationClass,'public');
 assert.equal((await f.connect('host',ticket)).statusCode,200);assert.equal(f.db.get('ROOM#0').data.creationClass,'public');
 assert.equal((await f.auth('host',room,room.hostToken)).statusCode,200);assert.equal(f.db.get('ROOM#0').data.creationClass,'public');assert.equal(f.db.get('ROOM#0').data.members.host.ready,true);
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
 assert.match(room.roomId,/^0-[A-Za-z0-9_-]{22}$/);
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

test('social room authority survives empty membership only until original expiry',async()=>{const f=fixture(),profile='semk2-room/1',r=JSON.parse((await f.http('/api/rooms',{sourceKey,profile},{'x-create-key':secret})).body),body=token=>({roomId:r.roomId,token,sourceKey,forwarding:true,profile,roomChatVersion:1});const ticket=async token=>JSON.parse((await f.http('/api/socket-ticket',body(token))).body).ticket;let t=await ticket(r.hostToken);assert.equal((await f.connect('host',t)).statusCode,200);assert.equal((await f.message('host',{type:'auth',...body(r.hostToken)})).statusCode,200);await f.run({requestContext:{routeKey:'$disconnect',connectionId:'host'}});assert.equal(f.db.get('ROOM#0').data.expiresAtMs,r.expiresAtMs);assert.equal(await ticket('invalid'),undefined);t=await ticket(r.viewerToken);assert.ok(t);assert.equal((await f.connect('viewer',t)).statusCode,200);assert.equal((await f.message('viewer',{type:'auth',...body(r.viewerToken)})).statusCode,200);const welcome=f.sent.filter(([id,m])=>id==='viewer'&&m.type==='welcome').at(-1)[1];assert.deepEqual(welcome.peers,[]);assert.equal(welcome.expiresAtMs,r.expiresAtMs);await f.run({requestContext:{routeKey:'$disconnect',connectionId:'viewer'}});f.setTime(r.expiresAtMs);assert.equal(await ticket(r.viewerToken),undefined);const replacement=await f.create();assert.ok(replacement.roomId.startsWith('0-'));assert.notEqual(replacement.roomId,r.roomId)});

test('AWS capacity race is diagnosed by the existing bounded ticket retry without leaking to invalid tokens',async()=>{
 const f=fixture(),r=await f.create(),tickets=await Promise.all(Array.from({length:9},()=>f.ticket(r,r.viewerToken)));
 for(let i=0;i<8;i++){assert.equal((await f.connect('capacity-'+i,tickets[i])).statusCode,200);await f.auth('capacity-'+i,r,r.viewerToken);}
 // WebSocket upgrades cannot expose their HTTP body to browser JS. The app's
 // one existing retry asks for a fresh ticket and receives the precise status.
 assert.equal((await f.connect('raced',tickets[8])).statusCode,403);
 const request=token=>f.http('/api/socket-ticket',{roomId:r.roomId,token,sourceKey,forwarding:true});
 const invalid=await request('invalid');assert.equal(invalid.statusCode,403);assert.equal(JSON.parse(invalid.body).code,undefined);
 const full=await request(r.viewerToken);assert.equal(full.statusCode,403);assert.deepEqual(JSON.parse(full.body),{error:'This room is full. Try again when someone leaves.',code:'room-full'});
});

test('member history bindings are registered only for authenticated sessions and survive author departure',async()=>{
 const f=fixture(),profile='semk2-room/1',r=JSON.parse((await f.http('/api/rooms',{sourceKey,profile},{'x-create-key':secret})).body);
 async function add(id,token){const body={roomId:r.roomId,token,sourceKey,profile,forwarding:true,roomChatVersion:1};const ticket=JSON.parse((await f.http('/api/socket-ticket',body)).body).ticket;assert.equal((await f.connect(id,ticket)).statusCode,200);assert.equal((await f.message(id,{type:'auth',...body})).statusCode,200);return f.sent.findLast(([peer,m])=>peer===id&&m.type==='welcome')[1].selfId}
 const host=await add('h',r.hostToken),viewer=await add('v',r.viewerToken),key=Buffer.alloc(32,7).toString('base64url');
 assert.equal((await f.message('v',{type:'member-bind',key})).statusCode,200);let snapshot=f.sent.findLast(([id,m])=>id==='v'&&m.type==='member-bindings')[1];assert.equal(snapshot.records[0].peerId,viewer);assert.equal(snapshot.records[0].role,'viewer');assert.equal(snapshot.records[0].key,key);assert.notEqual(viewer,host);
 const roomKey=`ROOM#${r.roomId.split('-')[0]}`,version=f.db.get(roomKey).version,sent=f.sent.length;
 for(let i=0;i<20;i++)assert.equal((await f.message('v',{type:'member-bind',key})).statusCode,200);
 assert.equal(f.db.get(roomKey).version,version,'duplicate registrations do not write');assert.equal(f.sent.length,sent,'duplicate registrations do not broadcast');
 assert.equal((await f.message('v',{type:'member-bindings-sync'})).statusCode,200);assert.equal(f.sent.at(-1)[1].type,'member-bindings');const synced=f.sent.length;
 assert.equal((await f.message('v',{type:'member-bindings-sync'})).statusCode,200);assert.equal(f.sent.length,synced,'recovery snapshots are rate limited');
 await f.run({requestContext:{routeKey:'$disconnect',connectionId:'v'}});assert.equal((await f.message('v',{type:'member-bind',key})).statusCode,403);const newcomer=await add('n',r.viewerToken);assert.equal((await f.message('n',{type:'member-bindings-sync'})).statusCode,200);snapshot=f.sent.findLast(([id,m])=>id==='n'&&m.type==='member-bindings')[1];assert.equal(snapshot.records[0].peerId,viewer);assert.notEqual(newcomer,viewer);assert(!JSON.stringify(snapshot).includes('token'));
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
