// Private by default, unlocked by the owner's undertaking (ADR-127), on both coordinators as deployed.
import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createHash,randomBytes} from 'node:crypto';
import {WebSocket} from 'ws';
import {makeAdapter} from '../infra/aws-control.mjs';
import {createControlServer} from '../server.mjs';
import {ROOM_SLOTS,UNDERTAKING_NEEDED,approvedRequest,admittedViewerSession,roomPolicyForChecks,roomUnlocked,roomSlots,roomFullForViewer} from '../infra/room-directory.mjs';
import {CHAT_ROOM_PROFILE} from '../room-profile.mjs';

const sourceKey='A'.repeat(43),origin='https://example.lambda-url.eu-west-2.on.aws',secret='S'.repeat(43);
const data=r=>JSON.parse(r.body);
const listing={listed:true,title:'Our own film',description:'Made by us',host:'Host',openDirect:true};
const key=()=>randomBytes(32).toString('base64url');
const hash=token=>createHash('sha256').update(token).digest('hex');

function fixture(){
 let time=Date.now();
 const db=new Map(),sent=[];
 const store={
  async *listedRoomKeys(){yield [...db.entries()].filter(([,row])=>row.listedDirectory).map(([key])=>key)},
  async get(k){return structuredClone(db.get(k)||null)},
  async transact(ops){
   if(ops.some(o=>(db.get(o.key)?.version)!==o.expected))return false;
   for(const o of ops)if(o.check)continue;else if(o.remove)db.delete(o.key);
    else db.set(o.key,{version:(o.expected??0)+1,data:structuredClone(o.data),listedDirectory:o.listedDirectory,expiresAtMs:o.expiresAtMs});
   return true;
  }
 };
 const run=makeAdapter({store,secret,signalUrl:'wss://example.execute-api.eu-west-2.amazonaws.com/pilot',
  post:async(id,body)=>{sent.push([id,JSON.parse(body)])},disconnect:async()=>{},readAsset:async()=>'<html></html>',now:()=>time});
 const http=(path,body,extra={})=>run({rawPath:path,requestContext:{domainName:new URL(origin).host,http:{method:body?'POST':'GET'}},headers:{origin,...extra},...(body?{body:JSON.stringify(body)}:{})});
 const create=async profile=>data(await http('/api/rooms',profile?{sourceKey,profile}:{sourceKey},{'x-create-key':secret}));
 const fields=(room,token,extra={})=>({roomId:room.roomId,token,sourceKey,forwarding:true,...(room.profile?{profile:room.profile,roomChatVersion:1}:{}),...extra});
 const ticket=(room,token,extra)=>http('/api/socket-ticket',fields(room,token,extra));
 const connect=(id,t)=>run({requestContext:{routeKey:'$connect',connectionId:id},headers:{origin,'sec-websocket-protocol':`semk2, ${t}`}});
 const auth=(id,room,token,extra)=>run({requestContext:{routeKey:'$default',connectionId:id},body:JSON.stringify({type:'auth',...fields(room,token,extra)})});
 /** Joins as one device. Returns the refusal when the door stays shut. */
 const join=async(id,room,token,extra)=>{
  const answer=await ticket(room,token,extra);
  if(answer.statusCode!==200)return {status:answer.statusCode,...data(answer)};
  const opened=await connect(id,data(answer).ticket);
  if(opened.statusCode!==200)return {status:opened.statusCode};
  return {status:(await auth(id,room,token)).statusCode};
 };
 const leave=id=>run({requestContext:{routeKey:'$disconnect',connectionId:id}});
 const directory=(room,action,extra={})=>http('/api/directory',{action,roomId:room.roomId,...extra});
 const welcome=id=>sent.findLast(([to,m])=>to===id&&m.type==='welcome')?.[1];
 return {http,create,ticket,connect,join,leave,directory,welcome,sent};
}

test('the level of a room follows its undertaking, and one slot is always the owner’s',()=>{
 const viewers=n=>Object.fromEntries(Array.from({length:n},(_,i)=>['v'+i,{role:'viewer'}]));
 const room={members:{h:{role:'host'},...viewers(2)}};
 assert.deepEqual(ROOM_SLOTS,{private:4,unlocked:8});
 assert.equal(roomUnlocked(room),false);assert.equal(roomSlots(room),4);assert.equal(roomFullForViewer(room),false);
 room.members.v2={role:'viewer'};
 assert.equal(roomFullForViewer(room),true);
 // A returning device takes its own place, and the owner being away frees nothing.
 assert.equal(roomFullForViewer(room,1),false);
 delete room.members.h;assert.equal(roomFullForViewer(room),true);
 room.undertakings={ownContent:true,atMs:1};
 assert.equal(roomUnlocked(room),true);assert.equal(roomSlots(room),8);assert.equal(roomFullForViewer(room),false);
 Object.assign(room.members,viewers(7));assert.equal(roomFullForViewer(room),true);
 // Only the exact statement unlocks. A connection that never finished joining stops counting after ten seconds.
 assert.equal(roomUnlocked({undertakings:{ownContent:'yes'}}),false);assert.equal(roomUnlocked({undertakings:true}),false);
 const stale={members:{a:{role:'viewer'},b:{role:'viewer'},c:{role:'viewer',ready:false,joinedAt:1000}}};
 assert.equal(roomFullForViewer(stale,0,5000),true);assert.equal(roomFullForViewer(stale,0,11001),false);
});

test('a new room is private: host and three devices, no listing, no member or post links',async()=>{
 const f=fixture(),r=await f.create();
 assert.equal(data(await f.http('/api/config')).roomUndertakings,1);
 assert.equal((await f.join('host',r,r.hostToken)).status,200);
 for(const id of ['a','b','c'])assert.equal((await f.join(id,r,r.viewerToken)).status,200);
 const full=await f.join('d',r,r.viewerToken);
 assert.equal(full.status,403);assert.equal(full.code,'room-full');assert.match(full.error,/full/);
 // Someone leaving frees their slot. The owner's own slot is not for followers.
 await f.leave('c');assert.equal((await f.join('d',r,r.viewerToken)).status,200);
 await f.leave('host');assert.equal((await f.join('e',r,r.viewerToken)).code,'room-full');
 assert.equal((await f.join('host2',r,r.hostToken)).status,200);

 const listed=await f.directory(r,'listing',{hostToken:r.hostToken,...listing});
 assert.equal(listed.statusCode,400);assert.equal(data(listed).error,UNDERTAKING_NEEDED);
 assert.deepEqual(data(await f.http('/api/directory')).rooms,[]);
 assert.equal(data(await f.directory(r,'direct-create',{hostToken:r.hostToken})).error,'Shared room links are disabled by the host');
 assert.equal(data(await f.directory(r,'direct-create',{token:r.viewerToken})).error,'Shared room links are disabled by the host');
 assert.equal(data(await f.directory(r,'direct-enable',{hostToken:r.hostToken})).error,UNDERTAKING_NEEDED);
 assert.deepEqual(data(await f.directory(r,'direct-status',{hostToken:r.hostToken})),{enabled:false,unlocked:false,slots:4});
 // Hiding a listing is always allowed.
 assert.equal(data(await f.directory(r,'listing',{hostToken:r.hostToken,listed:false})).saved,true);
});

test('only the owner’s exact undertaking unlocks eight devices, listing and links',async()=>{
 const f=fixture(),r=await f.create();
 await f.join('host',r,r.hostToken);
 const undertake=extra=>f.directory(r,'undertakings',extra);
 for(const wrong of [{token:r.viewerToken,ownContent:true},{hostToken:r.viewerToken,ownContent:true},{hostToken:r.hostToken},
  {hostToken:r.hostToken,ownContent:false},{hostToken:r.hostToken,ownContent:'true'},{hostToken:r.hostToken,ownContent:true,slots:99}]){
  assert.equal((await undertake(wrong)).statusCode,400);
 }
 assert.equal(data(await f.directory(r,'direct-status',{hostToken:r.hostToken})).unlocked,false);
 assert.deepEqual(data(await undertake({hostToken:r.hostToken,ownContent:true})),{saved:true,unlocked:true,slots:8});
 // Giving it again changes nothing.
 assert.deepEqual(data(await undertake({hostToken:r.hostToken,ownContent:true})),{saved:true,unlocked:true,slots:8});
 assert.deepEqual(data(await f.directory(r,'direct-status',{hostToken:r.hostToken})),{enabled:true,unlocked:true,slots:8});

 for(let n=0;n<7;n++)assert.equal((await f.join('v'+n,r,r.viewerToken)).status,200,'follower '+n);
 assert.equal((await f.join('v7',r,r.viewerToken)).code,'room-full');

 assert.equal(data(await f.directory(r,'listing',{hostToken:r.hostToken,...listing})).saved,true);
 const rooms=data(await f.http('/api/directory')).rooms;
 assert.equal(rooms.length,1);assert.equal(rooms[0].title,'Our own film');assert.equal(rooms[0].capacity,8);
 const link=data(await f.directory(r,'direct-create',{token:r.viewerToken})).token;
 assert.match(link,/^[\w-]{43}$/);
 assert.equal(data(await f.directory(r,'direct-resolve',{token:link})).sourceKey,sourceKey);
 // A link is a way in, not an extra slot.
 assert.equal((await f.join('linked',r,link)).code,'room-full');
 await f.leave('v6');assert.equal((await f.join('linked',r,link)).status,200);
});

test('two tickets for one free slot admit one device',async()=>{
 const f=fixture(),r=await f.create();
 await f.join('host',r,r.hostToken);await f.join('a',r,r.viewerToken);await f.join('b',r,r.viewerToken);
 const first=data(await f.ticket(r,r.viewerToken)).ticket,second=data(await f.ticket(r,r.viewerToken)).ticket;
 assert.ok(first&&second);
 assert.equal((await f.connect('c',first)).statusCode,200);
 assert.equal((await f.connect('d',second)).statusCode,403);
});

test('migrated public listing, approvals and links stay shut until the owner gives the undertaking in AWS',async()=>{
 const f=fixture(),r=await f.create(CHAT_ROOM_PROFILE);
 await f.join('host',r,r.hostToken);
 const session={viewerSessionKey:key()};
 let link,request;
 roomPolicyForChecks({required:false});
 try{
  assert.equal(data(await f.directory(r,'listing',{hostToken:r.hostToken,...listing})).saved,true);
  link=data(await f.directory(r,'direct-create',{hostToken:r.hostToken})).token;
  request=data(await f.directory(r,'request',{name:'Visitor',message:'May I?'}));
  assert.equal((await f.directory(r,'review',{hostToken:r.hostToken,id:request.id,decision:'approved'})).statusCode,200);
  assert.equal((await f.join('prior-member',r,link,session)).status,200);
  await f.leave('prior-member');
  assert.equal(data(await f.http('/api/directory')).rooms.length,1);
 }finally{roomPolicyForChecks();}
 assert.deepEqual(data(await f.http('/api/directory')).rooms,[]);
 assert.equal((await f.directory(r,'direct-resolve',{token:link,...session})).statusCode,400);
 assert.equal((await f.join('returning-member',r,link,session)).status,403);
 assert.equal((await f.directory(r,'status',{id:request.id,token:request.token})).statusCode,400);
 assert.equal((await f.join('prior-request',r,request.token)).status,403);
 assert.equal(data(await f.directory(r,'request',{name:'Visitor',message:'May I?'})).error,'This room is not accepting requests');
 // The owner's invitation is untouched.
 assert.equal((await f.join('friend',r,r.viewerToken)).status,200);
 await f.directory(r,'undertakings',{hostToken:r.hostToken,ownContent:true});
 assert.equal(data(await f.http('/api/directory')).rooms.length,1);
 assert.equal(data(await f.directory(r,'direct-resolve',{token:link})).sourceKey,sourceKey);
 assert.equal((await f.join('stranger',r,link)).status,200);
});

test('private migration preserves the owner invitation and current follower grants',()=>{
 const now=Date.now(),invitation=key(),request=key(),sessionHash=hash(key());
 const recipient='signed-follower',handle='follower-handle';
 for(const viewerHash of [hash(invitation),Buffer.from(hash(invitation),'hex')]){
  const room={viewerHash,admittedViewerSessions:[{sessionHash,tokenHash:hash(invitation)}],
   followers:{person:recipient,handles:[handle],expiresAtMs:now+60000},
   directoryRequests:[{tokenHash:hash(request),status:'approved',followerHandle:handle,followerOwner:recipient}]};
  assert.equal(admittedViewerSession(room,sessionHash,invitation,true),true);
  assert.equal(approvedRequest(room,request,now),true);
 }
});

test('members are told the room’s level when they join, and a returning device keeps its place',async()=>{
 const f=fixture(),r=await f.create(CHAT_ROOM_PROFILE);
 await f.join('host',r,r.hostToken);
 assert.deepEqual(f.welcome('host').roomAccess,{unlocked:false,slots:4});
 const session=n=>({viewerSessionKey:String(n).repeat(43)});
 for(const n of [1,2,3])assert.equal((await f.join('v'+n,r,r.viewerToken,session(n))).status,200);
 assert.deepEqual(f.welcome('v3').roomAccess,{unlocked:false,slots:4});
 assert.equal((await f.join('v4',r,r.viewerToken,session(4))).code,'room-full');
 // The same browser session coming back replaces itself.
 assert.equal((await f.join('v1-again',r,r.viewerToken,session(1))).status,200);
 await f.directory(r,'undertakings',{hostToken:r.hostToken,ownContent:true});
 assert.equal((await f.join('v4',r,r.viewerToken,session(4))).status,200);
 assert.deepEqual(f.welcome('v4').roomAccess,{unlocked:true,slots:8});
});

test('the local coordinator keeps the same slots and rules',async()=>{
 const control=createControlServer({testMode:true,iceServers:[]});
 await new Promise(resolve=>control.server.listen(0,'127.0.0.1',resolve));
 const base=`http://127.0.0.1:${control.server.address().port}`,sockets=[];
 const post=async(path,body)=>{const r=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:r.status,body:await r.json()}};
 const join=async(room,token,extra={})=>{
  const ws=new WebSocket(base.replace('http:','ws:')+'/signal');sockets.push(ws);await once(ws,'open');
  const first=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('message timeout')),2000);ws.once('message',m=>{clearTimeout(timer);resolve(JSON.parse(m.toString()))})});
  ws.send(JSON.stringify({type:'auth',roomId:room.roomId,token,sourceKey,forwarding:true,...extra}));
  return [ws,await first];
 };
 try{
  assert.equal((await (await fetch(base+'/api/config')).json()).roomUndertakings,1);
  const r=(await post('/api/rooms',{sourceKey})).body;
  assert.equal((await join(r,r.hostToken))[1].type,'welcome');
  const directory=(action,extra={})=>post('/api/directory',{action,roomId:r.roomId,hostToken:r.hostToken,...extra});
  const session={viewerSessionKey:key()};
  let link,request;
  roomPolicyForChecks({required:false});
  try{
   assert.equal((await directory('listing',listing)).body.saved,true);
   link=(await directory('direct-create')).body.token;
   request=(await directory('request',{name:'Visitor',message:'May I?'})).body;
   assert.equal((await directory('review',{id:request.id,decision:'approved'})).status,200);
   const [olderMember,admitted]=await join(r,link,session);
   assert.equal(admitted.type,'welcome');
   const closed=once(olderMember,'close');olderMember.close();await closed;
  }finally{roomPolicyForChecks();}
  assert.deepEqual((await (await fetch(base+'/api/directory')).json()).rooms,[]);
  assert.equal((await directory('direct-resolve',{token:link,...session})).status,400);
  assert.equal((await join(r,link,session))[1].type,'error');
  assert.equal((await directory('status',{id:request.id,token:request.token})).status,400);
  assert.equal((await join(r,request.token))[1].type,'error');
  const guests=[];
  for(let n=0;n<3;n++){const [ws,m]=await join(r,r.viewerToken);assert.equal(m.type,'welcome');guests.push(ws)}
  const [,refused]=await join(r,r.viewerToken);
  assert.equal(refused.type,'error');assert.equal(refused.code,'room-full');
  assert.equal((await directory('listing',listing)).body.error,UNDERTAKING_NEEDED);
  assert.equal((await directory('direct-create')).body.error,'Shared room links are disabled by the host');
  assert.deepEqual((await directory('undertakings',{ownContent:true})).body,{saved:true,unlocked:true,slots:8});
  for(let n=3;n<7;n++)assert.equal((await join(r,r.viewerToken))[1].type,'welcome','follower '+n);
  assert.equal((await join(r,r.viewerToken))[1].code,'room-full');
  assert.equal((await directory('listing',listing)).body.saved,true);
  assert.match((await directory('direct-create')).body.token,/^[\w-]{43}$/);
  // A device leaving frees its slot.
  const closed=once(guests[0],'close');guests[0].close();await closed;
  await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal((await join(r,r.viewerToken))[1].type,'welcome');
 }finally{sockets.forEach(ws=>ws.terminate());await control.close();}
});
