import {generateKeyPairSync,sign,createHash} from 'node:crypto';import canonicalize from 'canonicalize';import {validatePublisherRecord} from '../publisher-contract.mjs';import test from 'node:test';import assert from 'node:assert/strict';import {makeAdapter} from '../infra/aws-control.mjs';
import {membershipRefreshFrames,welcomeFrames} from '../infra/membership-frames.mjs';
const sourceKey='A'.repeat(43),origin='https://example.lambda-url.eu-west-2.on.aws',secret='S'.repeat(43);
function fixture(options={}){let time=options.clock??Date.now(),hook,postHook;const db=new Map(),sent=[],disconnected=[];const store={async *listedRoomKeys(){yield [...db.entries()].filter(([,row])=>row.listedDirectory).map(([key])=>key)},async get(k){return structuredClone(db.get(k)||null)},async transact(ops){if(hook)await hook(ops);if(ops.some(o=>(db.get(o.key)?.version)!==o.expected))return false;for(const o of ops)if(o.check)continue;else if(o.remove)db.delete(o.key);else db.set(o.key,{version:(o.expected??0)+1,data:structuredClone(o.data),listedDirectory:o.listedDirectory});return true}};const run=makeAdapter({store,secret,...options.adapter,signalUrl:'wss://example.execute-api.eu-west-2.amazonaws.com/pilot',post:async(id,data)=>{const value=JSON.parse(data);if(postHook)await postHook(id,value);sent.push([id,value])},disconnect:async id=>disconnected.push(id),readAsset:async()=>'<html></html>',now:()=>time});const http=async(path,body,extra={})=>run({rawPath:path,requestContext:{domainName:new URL(origin).host,http:{method:body?'POST':'GET',...(options.sourceIp?{sourceIp:options.sourceIp}:{})}},headers:{origin,...extra},...(body?{body:JSON.stringify(body)}:{})});const create=async()=>{const r=await http('/api/rooms',{sourceKey},{'x-create-key':secret});return JSON.parse(r.body)};const ticket=async(room,token)=>{const r=await http('/api/socket-ticket',{roomId:room.roomId,token,sourceKey,forwarding:true});return JSON.parse(r.body).ticket};const connect=async(id,t)=>run({requestContext:{routeKey:'$connect',connectionId:id},headers:{origin,'sec-websocket-protocol':`semk2, ${t}`}});const message=async(id,m)=>run({requestContext:{routeKey:'$default',connectionId:id},body:JSON.stringify(m)});const auth=(id,r,t)=>message(id,{type:'auth',roomId:r.roomId,token:t,sourceKey,forwarding:true});return {db,sent,disconnected,run,http,create,ticket,connect,message,auth,setHook:x=>hook=x,setPostHook:x=>postHook=x,advance:ms=>time+=ms,setTime:t=>time=t}}

const data=r=>JSON.parse(r.body);
test('directory private listing and approved invitation end-to-end',async()=>{
 const f=fixture(),r=await f.create();await f.connect('host',await f.ticket(r,r.hostToken));await f.auth('host',r,r.hostToken);
 const action=(a,extra={})=>f.http('/api/directory',{action:a,roomId:r.roomId,...extra});
 assert.deepEqual(data(await f.http('/api/directory')).rooms,[]);
 const listing={listed:true,title:'Friends',description:'An evening together',host:'Ez',openDirect:true};
 assert.equal((await action('listing',{...listing,hostToken:r.viewerToken})).statusCode,400);
 assert.equal((await action('listing',{...listing,hostToken:r.hostToken})).statusCode,200);
 const publicRoom=data(await f.http('/api/directory')).rooms[0];assert.deepEqual(Object.keys(publicRoom).sort(),['capacity','description','expiresAtMs','host','participants','roomId','share','title'].sort());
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
 for(let i=0;i<24;i++)assert.equal((await action('request',{name:'Guest',message:''})).statusCode,200);assert.equal((await action('request',{name:'Guest',message:''})).statusCode,400);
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
test('a matching direct link confirms expiry while missing or invalid links stay unconfirmed', async () => {
 const f=fixture(),r=await f.create();
 await f.connect('host',await f.ticket(r,r.hostToken));
 assert.equal((await f.auth('host',r,r.hostToken)).statusCode,200);
 const action=(action,fields={})=>f.http('/api/directory',{action,roomId:r.roomId,...fields});
 const {token}=data(await action('direct-create',{hostToken:r.hostToken}));

 f.setTime(r.expiresAtMs-1);
 assert.equal((await action('direct-resolve',{token})).statusCode,200);
 f.setTime(r.expiresAtMs);
 const expired=await action('direct-resolve',{token});
 assert.equal(expired.statusCode,410);
 assert.deepEqual(data(expired),{code:'room-expired',error:'This room has ended.'});
 assert.equal((await action('direct-resolve',{token:'Z'.repeat(43)})).statusCode,400);
 assert.equal((await action('direct-create',{hostToken:r.hostToken})).statusCode,400);
 assert.deepEqual(data(await f.http('/api/directory')).rooms,[]);

 f.db.delete('ROOM#'+r.roomId);
 const missing=await action('direct-resolve',{token});
 assert.equal(missing.statusCode,400);
 assert.equal(data(missing).code,undefined);
});
test('direct resolution supports new and resumed viewers beyond eight',async()=>{
 const f=fixture(),r=await f.create();await f.connect('host',await f.ticket(r,r.hostToken));await f.auth('host',r,r.hostToken);
 const action=(action,extra={})=>f.http('/api/directory',{action,roomId:r.roomId,...extra});const cap=data(await action('direct-create',{hostToken:r.hostToken})).token;
 const viewerSessionKey='J'.repeat(43),body={roomId:r.roomId,token:cap,sourceKey,forwarding:true,viewerSessionKey};
 let t=data(await f.http('/api/socket-ticket',body)).ticket;await f.connect('same',t);await f.auth('same',r,cap);
 for(let i=0;i<6;i++){t=await f.ticket(r,cap);await f.connect('v'+i,t);await f.auth('v'+i,r,cap)}
 assert.equal((await action('direct-resolve',{token:cap})).statusCode,200);
 assert.equal((await f.http('/api/socket-ticket',{roomId:r.roomId,token:cap,sourceKey,forwarding:true})).statusCode,200);
 t=data(await f.http('/api/socket-ticket',body)).ticket;assert.ok(t,'same session can replace its previous membership');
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


test('a listed room carries its shared link, which admits a visitor directly; hiding, revoking and disabling withdraw it',async()=>{
 const f=fixture(),r=await f.create();await f.connect('host',await f.ticket(r,r.hostToken));await f.auth('host',r,r.hostToken);
 const action=(a,extra={})=>f.http('/api/directory',{action:a,roomId:r.roomId,...extra}),rooms=async()=>data(await f.http('/api/directory')).rooms;
 const listing={listed:true,title:'Friends',description:'An evening together',host:'Ez',openDirect:true};
 assert.deepEqual(data(await action('listing',{...listing,hostToken:r.hostToken})),{saved:true,direct:true});
 const [room]=await rooms();assert.match(room.share,/^[A-Za-z0-9_-]{43}$/);
 // The listed capability is the room's ordinary shared link: it resolves and is admitted without any request or approval.
 const resolved=data(await action('direct-resolve',{token:room.share}));assert.equal(resolved.sourceKey,sourceKey);
 assert.ok(await f.ticket(r,room.share),'the visitor receives a socket ticket with no host action');
 assert.equal((await action('direct-create',{token:room.share})).statusCode,400,'public listing token alone cannot issue a durable private link');
 const privateLink=data(await action('direct-create',{hostToken:r.hostToken})).token;assert.notEqual(privateLink,room.share,'private and listed admission are distinct');
 const ticket=await f.ticket(r,room.share);await f.connect('listed',ticket);assert.equal((await f.auth('listed',r,room.share)).statusCode,200);assert.equal(f.sent.find(([id,m])=>id==='listed'&&m.type==='welcome')[1].role,'viewer');
 assert.equal(data(await action('review',{hostToken:r.hostToken})).requests.length,0,'no invitation request was created');
 // Hiding the room removes it from the list; the link already given out keeps working, as any shared link does.
 await action('listing',{listed:false,hostToken:r.hostToken});assert.deepEqual(await rooms(),[]);
 assert.equal((await action('direct-resolve',{token:room.share})).statusCode,400);assert.equal(await f.ticket(r,room.share),undefined);assert.equal((await action('direct-resolve',{token:privateLink})).statusCode,200);assert.ok(f.db.has('CONN#listed'));assert.notEqual((await f.message('listed',{type:'publisher-authority',record:{}})).statusCode,200,'viewer cannot grant publisher authority');
 // Turning shared links off rotates the capability: the old one stops admitting, and a listed room then offers none.
 await action('listing',{...listing,hostToken:r.hostToken});await action('direct-revoke',{hostToken:r.hostToken});
 const [closed]=await rooms();assert.equal(closed.share,undefined);assert.equal((await action('direct-resolve',{token:room.share})).statusCode,400);
 assert.deepEqual(data(await action('listing',{...listing,hostToken:r.hostToken})),{saved:true,direct:false},'listing while links are off does not publish one');
 assert.equal((await rooms())[0].share,undefined);
 // Turning them back on publishes the new capability for the listed room.
 await action('direct-enable',{hostToken:r.hostToken});const [reopened]=await rooms();assert.match(reopened.share,/^[A-Za-z0-9_-]{43}$/);assert.notEqual(reopened.share,room.share);
 assert.equal((await action('direct-resolve',{token:reopened.share})).statusCode,200);
});

test('an unlisted room never appears and a room listed before this change offers no link until its listing is saved again',async()=>{
 const f=fixture(),created=await f.create(),key='ROOM#0',r={...created,roomId:'0-'+'J'.repeat(22)};
 const original=f.db.get('ROOM#'+created.roomId);f.db.delete('ROOM#'+created.roomId);f.db.set(key,{...original,data:{...original.data,roomId:r.roomId}});
 await f.connect('host',await f.ticket(r,r.hostToken));await f.auth('host',r,r.hostToken);
 assert.deepEqual(data(await f.http('/api/directory')).rooms,[]);
 const cap=data(await f.http('/api/directory',{action:'direct-create',roomId:r.roomId,hostToken:r.hostToken})).token;assert.ok(cap);
 const item=f.db.get(key);item.data.listing={listed:true,title:'Old',description:'Listed earlier',host:'Ez'};item.version++;
 const [old]=data(await f.http('/api/directory')).rooms;assert.equal(old.title,'Old');assert.equal(old.share,undefined);
 await f.http('/api/directory',{action:'listing',roomId:r.roomId,hostToken:r.hostToken,listed:true,title:'Edited',description:'Old client',host:'Ez'});assert.equal(data(await f.http('/api/directory')).rooms[0].share,undefined);
 await f.http('/api/directory',{action:'listing',roomId:r.roomId,hostToken:r.hostToken,listed:true,title:'New',description:'Consented',host:'Ez',openDirect:true});assert.notEqual(data(await f.http('/api/directory')).rooms[0].share,cap);
});

test('listing ticket and remembered session respect hide without exposing private links',async()=>{
 const owner=generateKeyPairSync('ed25519'),key=owner.publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('base64url');
 const f=fixture(),r=data(await f.http('/api/rooms',{sourceKey:key,profile:'semk2-room/1'},{'x-create-key':secret})),base={roomId:r.roomId,sourceKey:key,forwarding:true,profile:'semk2-room/1',roomChatVersion:1},act=(action,extra={})=>f.http('/api/directory',{action,roomId:r.roomId,...extra});
 let t=data(await f.http('/api/socket-ticket',{...base,token:r.hostToken})).ticket;await f.connect('host',t);await f.message('host',{type:'auth',...base,token:r.hostToken});await act('listing',{hostToken:r.hostToken,listed:true,openDirect:true,title:'Room',description:'Public',host:'Host'});const share=data(await f.http('/api/directory')).rooms[0].share,session='Y'.repeat(43);
 const late=data(await f.http('/api/socket-ticket',{...base,token:share,viewerSessionKey:'Z'.repeat(43)})).ticket;assert(late);t=data(await f.http('/api/socket-ticket',{...base,token:share,viewerSessionKey:session})).ticket;await f.connect('viewer',t);assert.equal((await f.message('viewer',{type:'auth',...base,token:share})).statusCode,200);assert.equal(f.sent.find(([id,m])=>id==='viewer'&&m.type==='welcome')[1].role,'viewer');
 assert.equal((await act('direct-create',{token:share,viewerSessionKey:session})).statusCode,200,'active member may deliberately share');await act('listing',{hostToken:r.hostToken,listed:false});assert.equal((await f.connect('late',late)).statusCode,200);assert.notEqual((await f.message('late',{type:'auth',...base,token:share})).statusCode,200);assert.equal((await act('direct-resolve',{token:share})).statusCode,400);assert.equal((await act('direct-resolve',{token:share,viewerSessionKey:session})).statusCode,200);
 await f.run({requestContext:{routeKey:'$disconnect',connectionId:'viewer'}});const resumed=data(await f.http('/api/socket-ticket',{...base,token:share,viewerSessionKey:session})).ticket;assert(resumed,'admitted session can resume');await f.connect('again',resumed);assert.equal((await f.message('again',{type:'auth',...base,token:share})).statusCode,200);
 const next=generateKeyPairSync('ed25519').publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('base64url'),issuedAtMs=Date.now(),grant={version:'semk2-publisher/1',roomId:r.roomId,member:createHash('sha256').update(session).digest('hex'),sourceKey:next,generation:1,action:'grant',issuedAtMs,expiresAtMs:issuedAtMs+60000};const signed={...grant,signature:sign(null,Buffer.from(canonicalize({domain:'same-end.publisher-authority.v1',record:grant})),owner.privateKey).toString('base64url')};validatePublisherRecord(signed,r.roomId,key,r.expiresAtMs);assert.notEqual((await f.message('again',{type:'publisher-authority',record:signed})).statusCode,200);assert(![...f.db.values()].some(x=>x.data?.publisherRegistry?.records?.[grant.member]),'viewer cannot install a valid owner-signed grant');
});

test('a listing capability cannot admit a new guest after the host disconnects',async()=>{
 const f=fixture(),r=await f.create();await f.connect('host',await f.ticket(r,r.hostToken));await f.auth('host',r,r.hostToken);await f.http('/api/directory',{action:'listing',roomId:r.roomId,hostToken:r.hostToken,listed:true,openDirect:true,title:'Room',description:'Public',host:'Host'});const cap=data(await f.http('/api/directory')).rooms[0].share;await f.run({requestContext:{routeKey:'$disconnect',connectionId:'host'}});assert.deepEqual(data(await f.http('/api/directory')).rooms,[]);assert.equal(await f.ticket(r,cap),undefined);
});

test('listed participant counts exclude reservations and remove only confirmed departed sockets',async()=>{
 const probes=[],gone=new Set(),transient=new Set(['viewer1']);
 const f=fixture({adapter:{probeConnection:async id=>{
  probes.push(id);
  if(gone.has(id))throw Object.assign(Error('gone'),{name:'GoneException'});
  if(transient.has(id))throw Error('temporary management error');
 }}});
 const room=await f.create();
 const action=(action,extra={})=>f.http('/api/directory',{action,roomId:room.roomId,...extra});
 const listed=async()=>data(await f.http('/api/directory')).rooms;
 const close=id=>f.run({requestContext:{routeKey:'$disconnect',connectionId:id}});
 await f.connect('host',await f.ticket(room,room.hostToken));
 await f.auth('host',room,room.hostToken);
 await action('listing',{listed:true,title:'Fixture',description:'Ready connections',host:'Host',hostToken:room.hostToken});
 for(let i=0;i<10;i++){
  const id=`viewer${i}`;
  await f.connect(id,await f.ticket(room,room.viewerToken));
  assert.equal((await f.auth(id,room,room.viewerToken)).statusCode,200);
 }
 await f.connect('reserved',await f.ticket(room,room.viewerToken));
 assert.equal((await listed())[0].participants,11);
 assert.equal(probes.includes('reserved'),false);
 assert.equal((await listed())[0].participants,11);
 assert.equal(probes.length,11,'directory traffic shares the probe cooldown');
 gone.add('viewer0');
 f.advance(10001);
 assert.equal((await listed())[0].participants,10);
 assert.equal(f.db.has('CONN#viewer0'),false);
 assert.equal(f.db.has('CONN#viewer1'),true);
 assert(f.sent.some(([id,m])=>id==='host'&&m.type==='peer-left'));
 await close('viewer0');
 assert.equal((await listed())[0].participants,10,'a delayed disconnect does not double count');
 await close('viewer2');
 assert.equal((await listed())[0].participants,9);
 gone.add('host');
 f.advance(10001);
 assert.deepEqual(await listed(),[]);
});

test('approved requests release pending capacity and invitations survive across persisted pages',async()=>{
 const f=fixture(),room=await f.create();
 const action=(action,extra={})=>f.http('/api/directory',{action,roomId:room.roomId,...extra});
 await f.connect('host',await f.ticket(room,room.hostToken));
 await f.auth('host',room,room.hostToken);
 await action('listing',{listed:true,title:'Fixture',description:'Approval route',host:'Host',hostToken:room.hostToken});
 const requests=[];
 for(let i=0;i<38;i++){
  const response=await action('request',{name:`Guest ${i}`,message:''});
  assert.equal(response.statusCode,200);
  const request=data(response);
  requests.push(request);
  assert.equal((await action('review',{id:request.id,decision:'approved',hostToken:room.hostToken})).statusCode,200);
 }
 assert([...f.db.keys()].some(key=>key.startsWith(`ROOM-PAGE#${room.roomId}#requests#`)));
 for(const [i,request] of [requests[0],requests.at(-1)].entries()){
  const id=`approved-${i}`;
  assert.equal(data(await action('status',{id:request.id,token:request.token})).status,'approved');
  const ticket=await f.ticket(room,request.token);
  assert.equal((await f.connect(id,ticket)).statusCode,200);
  assert.equal((await f.auth(id,room,request.token)).statusCode,200);
 }
});

test('existing room spills membership and signing history across pages through 136 distinct participants',async()=>{
 const f=fixture(),profile='semk2-room/1';
 const room=data(await f.http('/api/rooms',{sourceKey,profile},{'x-create-key':secret}));
 const base={roomId:room.roomId,sourceKey,profile,forwarding:true,roomChatVersion:1};
 const listed=async()=>data(await f.http('/api/directory')).rooms[0];
 const last=(id,type)=>f.sent.findLast(([peer,message])=>id===peer&&message.type===type)?.[1];
 const close=id=>f.run({requestContext:{routeKey:'$disconnect',connectionId:id}});
 let writes=0;
 f.setHook(ops=>{
  writes++;
  assert(ops.length<100);
  for(const op of ops)if(op.data)assert(Buffer.byteLength(JSON.stringify(op.data))<390*1024);
 });
 async function join(id,token,{legacy=false}={}){
  const body={...base,token,...(legacy?{}:{membershipPages:1})};
  const ticket=await f.http('/api/socket-ticket',body);
  assert.equal(ticket.statusCode,200);
  assert.equal((await f.connect(id,data(ticket).ticket)).statusCode,200);
  assert.equal((await f.message(id,{type:'auth',...body})).statusCode,200);
  return last(id,'welcome');
 }
 const host=await join('host',room.hostToken,{legacy:true});
 // Represent a room existing before presence counts or membership pages.
 const root=`ROOM#${room.roomId}`;
 delete f.db.get(root).data.participantCount;
 await f.http('/api/directory',{action:'listing',roomId:room.roomId,listed:true,title:'Fixture',
  description:'Existing invite',host:'Host',hostToken:room.hostToken});
 assert.equal((await listed()).participants,1);
 const hostKey=Buffer.alloc(32,1).toString('base64url');
 await f.message('host',{type:'member-bind',key:hostKey});
 for(let i=0;i<135;i++){
  if(i%12===0)f.advance(10001);
  const id=`guest-${i}`,welcome=await join(id,room.viewerToken);
  assert.equal(welcome.participants,Math.min(i+2,42));
  const key=Buffer.alloc(32,i+2).toString('base64url');
  assert.equal((await f.message(id,{type:'member-bind',key})).statusCode,200);
  if(i===134){
   assert.equal((await f.message(id,{type:'ping',membershipSync:1})).statusCode,200);
   const refresh=last(id,'membership-refresh');
   assert.equal(refresh.selfId,welcome.selfId);
   assert.equal(refresh.revision,welcome.revision);
   assert.equal(refresh.participants,42);
   assert.equal(refresh.peers.length,41);
  }
  if(i>=40)await close(id); // Retain these keys while releasing the sockets.
  if(i===64||i===134){
   const revision=i+2;
   const pages=f.sent.filter(([peer,m])=>peer===id&&m.type==='member-bindings-page'&&m.revision===revision).map(([,m])=>m);
   const records=pages.flatMap(page=>page.records);
   assert.equal(records.length,revision);
   assert(records.some(record=>record.peerId===welcome.selfId&&record.key===key));
   assert(records.some(record=>record.peerId===host.selfId&&record.key===hostKey));
  }
  // Avoid retaining all test delivery evidence as the roster grows.
  f.sent.length=0;
 }
 assert(writes>300);
 const listing=await listed();
 assert.equal(listing.participants,41);
 assert.equal(listing.capacity,'Infinity');
 assert(listing.participants<listing.capacity,'cached clients still allow entry');
 assert([...f.db.keys()].some(key=>key.startsWith(`ROOM-PAGE#${room.roomId}#members#`)));
 assert([...f.db.keys()].some(key=>key.startsWith(`ROOM-PAGE#${room.roomId}#bindings#`)));
});

test('large roster welcomes and corrections fit bounded frames without dropping members',()=>{
 const peers=Array.from({length:410},(_,i)=>({
  id:i.toString(16).padStart(16,'0'),role:i===0?'host':'viewer',forwarding:true,roomChatVersion:1
 }));
 const selfId='S'.repeat(16),revision=419;
 const welcome={type:'welcome',selfId,revision,peers,roomId:'R'.repeat(22),role:'viewer',
  sourceKey,expiresAtMs:90000,iceServers:[],head:null};
 const initial=welcomeFrames(welcome,{iceServers:[],paged:true});
 const repair=membershipRefreshFrames(selfId,revision,peers);
 for(const [frames,kind] of [[initial,'membership-page'],[repair,'membership-refresh-page']]){
  assert.equal(frames[0].participants,peers.length+1);
  assert.equal(frames[0].membershipPages,2);
  assert.deepEqual(frames.slice(1).map(frame=>[frame.type,frame.page,frame.revision]),[[kind,1,revision],[kind,2,revision]]);
  assert.deepEqual(frames.flatMap(frame=>frame.peers),peers);
  assert(frames.every(frame=>Buffer.byteLength(JSON.stringify(frame))<=30*1024));
 }
 const [legacy,...deltas]=welcomeFrames(welcome,{iceServers:[],paged:false});
 assert.deepEqual(legacy.peers,[peers[0]]);
 assert.equal(legacy.participants,2);
 assert.deepEqual(deltas.map(delta=>delta.peer),peers.slice(1));
 assert(deltas.every(delta=>delta.type==='peer-joined'&&delta.revision===revision));
});
