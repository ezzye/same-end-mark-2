import test from 'node:test';import assert from 'node:assert/strict';import {makeAdapter} from '../infra/aws-control.mjs';
const sourceKey='A'.repeat(43),origin='https://example.lambda-url.eu-west-2.on.aws',secret='S'.repeat(43);
function fixture(options={}){let time=options.clock??Date.now(),hook,postHook;const db=new Map(),sent=[],disconnected=[];const store={async get(k){return structuredClone(db.get(k)||null)},async transact(ops){if(hook)await hook(ops);if(ops.some(o=>(db.get(o.key)?.version)!==o.expected))return false;for(const o of ops)if(o.check)continue;else if(o.remove)db.delete(o.key);else db.set(o.key,{version:(o.expected??0)+1,data:structuredClone(o.data)});return true}};const run=makeAdapter({store,secret,...options.adapter,signalUrl:'wss://example.execute-api.eu-west-2.amazonaws.com/pilot',post:async(id,data)=>{const value=JSON.parse(data);if(postHook)await postHook(id,value);sent.push([id,value])},disconnect:async id=>disconnected.push(id),readAsset:async()=>'<html></html>',now:()=>time});const http=async(path,body,extra={})=>run({rawPath:path,requestContext:{domainName:new URL(origin).host,http:{method:body?'POST':'GET',...(options.sourceIp?{sourceIp:options.sourceIp}:{})}},headers:{origin,...extra},...(body?{body:JSON.stringify(body)}:{})});const create=async()=>{const r=await http('/api/rooms',{sourceKey},{'x-create-key':secret});return JSON.parse(r.body)};const ticket=async(room,token)=>{const r=await http('/api/socket-ticket',{roomId:room.roomId,token,sourceKey,forwarding:true});return JSON.parse(r.body).ticket};const connect=async(id,t)=>run({requestContext:{routeKey:'$connect',connectionId:id},headers:{origin,'sec-websocket-protocol':`semk2, ${t}`}});const message=async(id,m)=>run({requestContext:{routeKey:'$default',connectionId:id},body:JSON.stringify(m)});const auth=(id,r,t)=>message(id,{type:'auth',roomId:r.roomId,token:t,sourceKey,forwarding:true});return {db,sent,disconnected,run,http,create,ticket,connect,message,auth,setHook:x=>hook=x,setPostHook:x=>postHook=x,advance:ms=>time+=ms,setTime:t=>time=t}}

const data=r=>JSON.parse(r.body);
test('directory private listing and approved invitation end-to-end',async()=>{
 const f=fixture(),r=await f.create();await f.connect('host',await f.ticket(r,r.hostToken));await f.auth('host',r,r.hostToken);
 const action=(a,extra={})=>f.http('/api/directory',{action:a,roomId:r.roomId,...extra});
 assert.deepEqual(data(await f.http('/api/directory')).rooms,[]);
 const listing={listed:true,title:'Friends',description:'An evening together',host:'Ez'};
 assert.equal((await action('listing',{...listing,hostToken:r.viewerToken})).statusCode,400);
 assert.equal((await action('listing',{...listing,hostToken:r.hostToken})).statusCode,200);
 const publicRoom=data(await f.http('/api/directory')).rooms[0];assert.deepEqual(Object.keys(publicRoom).sort(),['capacity','description','expiresAtMs','host','participants','roomId','title'].sort());
 const q=data(await action('request',{name:'Guest',message:'Hello'}));assert.equal(q.status,'pending');assert.equal(await f.ticket(r,q.token),undefined);
 assert.equal((await action('status',{id:q.id,token:'Z'.repeat(43)})).statusCode,400);
 assert.deepEqual(data(await action('status',{id:q.id,token:q.token})),{status:'pending'});
 assert.equal((await action('review',{id:q.id,decision:'approved',hostToken:r.viewerToken})).statusCode,400);
 const reviewed=data(await action('review',{id:q.id,decision:'approved',hostToken:r.hostToken}));assert.equal('tokenHash' in reviewed.requests[0],false);
 const result=data(await action('status',{id:q.id,token:q.token}));assert.equal(result.status,'approved');assert.equal(result.sourceKey,sourceKey);
 const ticket=await f.ticket(r,q.token);assert.ok(ticket);await f.connect('guest',ticket);assert.equal((await f.auth('guest',r,q.token)).statusCode,200);assert.equal(f.sent.find(([id,m])=>id==='guest'&&m.type==='welcome')[1].role,'viewer');
 await action('listing',{listed:false,hostToken:r.hostToken});assert.deepEqual(data(await f.http('/api/directory')).rooms,[]);assert.equal((await action('request',{name:'Hidden',message:''})).statusCode,400);
 f.advance(4*3600000+1);assert.equal((await action('status',{id:q.id,token:q.token})).statusCode,400);
});
test('declines, bounded requests, host departure and directory CORS',async()=>{
 const f=fixture(),r=await f.create();await f.connect('host',await f.ticket(r,r.hostToken));await f.auth('host',r,r.hostToken);
 const action=(a,extra={})=>f.http('/api/directory',{action:a,roomId:r.roomId,...extra});
 await action('listing',{listed:true,title:'Room',description:'Description',host:'Host',hostToken:r.hostToken});
 const q=data(await action('request',{name:'Guest',message:''}));await action('review',{id:q.id,decision:'declined',hostToken:r.hostToken});assert.equal(await f.ticket(r,q.token),undefined);
 for(let i=1;i<24;i++)assert.equal((await action('request',{name:'Guest',message:''})).statusCode,200);assert.equal((await action('request',{name:'Guest',message:''})).statusCode,400);
 await f.run({requestContext:{routeKey:'$disconnect',connectionId:'host'}});assert.deepEqual(data(await f.http('/api/directory')).rooms,[]);
 const g=fixture({adapter:{additionalFrontendOrigins:['https://sameend.com']}}),event={rawPath:'/api/directory',requestContext:{domainName:new URL(origin).host,http:{method:'OPTIONS'}},headers:{origin:'https://sameend.com','access-control-request-method':'POST','access-control-request-headers':'content-type'}};
 assert.equal((await g.run(event)).statusCode,204);assert.equal((await g.run({...event,headers:{...event.headers,origin:'https://unknown.invalid'}})).statusCode,403);
});
test('unlisted direct links join as viewers, revoke new joins, and leave existing members alone',async()=>{
 const f=fixture(),r=await f.create();await f.connect('host',await f.ticket(r,r.hostToken));await f.auth('host',r,r.hostToken);
 const action=(action,extra={})=>f.http('/api/directory',{action,roomId:r.roomId,...extra});
 assert.deepEqual(data(await f.http('/api/directory')).rooms,[]);
 assert.equal((await action('direct-create',{token:'X'.repeat(43)})).statusCode,400);
 const cap=data(await action('direct-create',{hostToken:r.hostToken})).token;assert.match(cap,/^[\w-]{43}$/);assert.notEqual(cap,r.viewerToken);assert.notEqual(cap,r.hostToken);
 assert.equal((await action('direct-resolve',{token:'X'.repeat(43)})).statusCode,400);
 assert.equal(data(await action('direct-resolve',{token:cap})).sourceKey,sourceKey);
 const t=await f.ticket(r,cap);assert.ok(t);await f.connect('viewer',t);assert.equal((await f.auth('viewer',r,cap)).statusCode,200);assert.equal(f.sent.find(([id,m])=>id==='viewer'&&m.type==='welcome')[1].role,'viewer');
 assert.equal((await action('direct-revoke',{hostToken:cap})).statusCode,400);
 assert.equal((await action('direct-revoke',{hostToken:r.hostToken})).statusCode,200);
 assert.equal((await action('direct-resolve',{token:cap})).statusCode,400);assert.equal(await f.ticket(r,cap),undefined);assert.ok(f.db.has('CONN#viewer'));assert.equal(f.disconnected.includes('viewer'),false);
 assert.ok(await f.ticket(r,r.viewerToken));f.advance(4*3600000+1);assert.equal((await action('direct-resolve',{token:cap})).statusCode,400);
});
test('one link is stable across repeated and concurrent preparation; revocation rotates it',async()=>{
 const f=fixture(),r=await f.create();await f.connect('host',await f.ticket(r,r.hostToken));await f.auth('host',r,r.hostToken);
 const action=(action,extra={})=>f.http('/api/directory',{action,roomId:r.roomId,...extra});
 const first=data(await action('direct-create',{hostToken:r.hostToken})).token;
 const results=await Promise.all(Array.from({length:150},()=>action('direct-create',{hostToken:r.hostToken})));
 // Optimistic contention may return retry errors, but it cannot consume link slots.
 for(const result of results.filter(x=>x.statusCode===200))assert.equal(data(result).token,first);
 assert.equal(data(await action('direct-create',{token:first})).token,first);
 assert.equal((await action('direct-revoke',{hostToken:r.hostToken})).statusCode,200);
 assert.equal((await action('direct-resolve',{token:first})).statusCode,400);
 assert.equal((await action('direct-create',{hostToken:r.hostToken})).statusCode,400);
 assert.equal((await action('direct-enable',{hostToken:r.hostToken})).statusCode,200);
 const second=data(await action('direct-create',{hostToken:r.hostToken})).token;assert.notEqual(second,first);
 assert.equal((await action('direct-create',{token:first})).statusCode,400);
});
test('resolve leaves full and stale membership decisions to authoritative join',async()=>{
 const f=fixture(),r=await f.create();await f.connect('host',await f.ticket(r,r.hostToken));await f.auth('host',r,r.hostToken);
 const action=(action,extra={})=>f.http('/api/directory',{action,roomId:r.roomId,...extra});const cap=data(await action('direct-create',{hostToken:r.hostToken})).token;
 const viewerSessionKey='J'.repeat(43),body={roomId:r.roomId,token:cap,sourceKey,forwarding:true,viewerSessionKey};
 let t=data(await f.http('/api/socket-ticket',body)).ticket;await f.connect('same',t);await f.auth('same',r,cap);
 for(let i=0;i<6;i++){t=await f.ticket(r,cap);await f.connect('v'+i,t);await f.auth('v'+i,r,cap)}
 assert.equal((await action('direct-resolve',{token:cap})).statusCode,200);
 assert.equal((await f.http('/api/socket-ticket',{roomId:r.roomId,token:cap,sourceKey,forwarding:true})).statusCode,403);
 t=data(await f.http('/api/socket-ticket',body)).ticket;assert.ok(t,'same session can replace its previous membership in a full room');
 assert.equal((await f.connect('replacement',t)).statusCode,200);assert.equal((await f.auth('replacement',r,cap)).statusCode,200);
});
test('revocation blocks new visitors while an admitted viewer can resume using their own bounded session',async()=>{
 const f=fixture(),r=await f.create();await f.connect('host',await f.ticket(r,r.hostToken));await f.auth('host',r,r.hostToken);
 const action=(action,extra={})=>f.http('/api/directory',{action,roomId:r.roomId,...extra}),cap=data(await action('direct-create',{hostToken:r.hostToken})).token,key='Y'.repeat(43),body={roomId:r.roomId,token:cap,sourceKey,forwarding:true,viewerSessionKey:key};
 const t=data(await f.http('/api/socket-ticket',body)).ticket;await f.connect('guest',t);await f.auth('guest',r,cap);await action('direct-revoke',{hostToken:r.hostToken});
 assert.equal((await action('direct-resolve',{token:cap})).statusCode,400);assert.equal((await action('direct-resolve',{token:cap,viewerSessionKey:'Z'.repeat(43)})).statusCode,400);
 assert.equal((await action('direct-resolve',{token:cap,viewerSessionKey:key})).statusCode,200);const resume=data(await f.http('/api/socket-ticket',body)).ticket;assert.ok(resume);assert.equal((await f.connect('resume',resume)).statusCode,200);assert.equal((await f.auth('resume',r,cap)).statusCode,200);
});
test('owner disables direct creation for every credential until explicitly re-enabled',async()=>{
 const f=fixture(),r=await f.create();await f.connect('host',await f.ticket(r,r.hostToken));await f.auth('host',r,r.hostToken);
 const act=(action,extra={})=>f.http('/api/directory',{action,roomId:r.roomId,...extra});const cap=data(await act('direct-create',{hostToken:r.hostToken})).token,key='Z'.repeat(43),body={roomId:r.roomId,token:cap,sourceKey,forwarding:true,viewerSessionKey:key};
 let t=data(await f.http('/api/socket-ticket',body)).ticket;await f.connect('guest',t);await f.auth('guest',r,cap);
 assert.equal((await act('direct-revoke',{hostToken:r.hostToken})).statusCode,200);assert.equal(data(await act('direct-status',{hostToken:r.hostToken})).enabled,false);
 for(const credentials of [{token:cap,viewerSessionKey:key},{token:r.viewerToken},{hostToken:r.hostToken}])assert.equal((await act('direct-create',credentials)).statusCode,400);
 assert.equal((await act('direct-enable',{hostToken:r.viewerToken})).statusCode,400);assert.equal((await act('direct-enable',{hostToken:cap})).statusCode,400);assert.equal((await act('direct-status',{hostToken:cap})).statusCode,400);
 assert.equal((await act('direct-resolve',{token:cap,viewerSessionKey:key})).statusCode,200);assert.equal((await act('direct-resolve',{token:cap})).statusCode,400);
 assert.equal((await act('direct-enable',{hostToken:r.hostToken})).statusCode,200);const next=data(await act('direct-create',{token:r.viewerToken})).token;assert.notEqual(next,cap);assert.equal((await act('direct-resolve',{token:cap})).statusCode,400);assert.equal((await act('direct-resolve',{token:next})).statusCode,200);
});
test('delayed create loses a race with owner disabling',async()=>{
 const f=fixture(),r=await f.create();await f.connect('host',await f.ticket(r,r.hostToken));await f.auth('host',r,r.hostToken);
 const act=(action,extra={})=>f.http('/api/directory',{action,roomId:r.roomId,...extra});let release,started,delayed=false;const hold=new Promise(r=>release=r),seen=new Promise(r=>started=r);
 f.setHook(async ops=>{if(!delayed&&ops.some(op=>op.data?.directJoinHash)){delayed=true;started();await hold}});
 const pending=act('direct-create',{hostToken:r.hostToken});await seen;assert.equal((await act('direct-revoke',{hostToken:r.hostToken})).statusCode,200);release();assert.equal((await pending).statusCode,400);assert.equal(data(await act('direct-status',{hostToken:r.hostToken})).enabled,false);
});

test('an authenticated viewer can make a direct link after the room owner disconnects',async()=>{
 const f=fixture(),r=data(await f.http('/api/rooms',{sourceKey,profile:'semk2-room/1'},{'x-create-key':secret})),base={roomId:r.roomId,sourceKey,forwarding:true,profile:'semk2-room/1',roomChatVersion:1},session='Y'.repeat(43);
 for(const [id,token,viewerSessionKey] of [['host',r.hostToken,undefined],['viewer',r.viewerToken,session]]){const ticket=data(await f.http('/api/socket-ticket',{...base,token,...(viewerSessionKey?{viewerSessionKey}:{})})).ticket;assert(ticket);assert.equal((await f.connect(id,ticket)).statusCode,200);assert.equal((await f.message(id,{type:'auth',...base,token})).statusCode,200)}
 await f.run({requestContext:{routeKey:'$disconnect',connectionId:'host'}});
 const create=await f.http('/api/directory',{action:'direct-create',roomId:r.roomId,token:r.viewerToken,viewerSessionKey:session});assert.equal(create.statusCode,200);const cap=data(create).token;assert.equal((await f.http('/api/directory',{action:'direct-resolve',roomId:r.roomId,token:cap})).statusCode,200);
 await f.run({requestContext:{routeKey:'$disconnect',connectionId:'viewer'}});assert.equal((await f.http('/api/directory',{action:'direct-create',roomId:r.roomId,token:'invalid',viewerSessionKey:session})).statusCode,400);
});
