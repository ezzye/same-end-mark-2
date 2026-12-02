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
 // Each of the sharer's invitations lets one browser in (ADR-128), so every guest here gets their own.
 const invite=async room=>data(await directory(room,'invite-create',{hostToken:room.hostToken})).token;
 return {http,create,ticket,connect,join,leave,directory,welcome,sent,invite};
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
 for(const id of ['a','b','c'])assert.equal((await f.join(id,r,await f.invite(r))).status,200);
 const spare=await f.invite(r),later=await f.invite(r);
 const full=await f.join('d',r,spare);
 assert.equal(full.status,403);assert.equal(full.code,'room-full');assert.match(full.error,/full/);
 // Someone leaving frees their slot. The owner's own slot is not for followers.
 await f.leave('c');assert.equal((await f.join('d',r,spare)).status,200);
 await f.leave('host');assert.equal((await f.join('e',r,later)).code,'room-full');
 assert.equal((await f.join('host2',r,r.hostToken)).status,200);

 assert.equal(data(await f.directory(r,'direct-create',{hostToken:r.hostToken})).error,'Shared room links are disabled by the host');
 assert.equal(data(await f.directory(r,'direct-create',{token:r.viewerToken})).error,'Shared room links are disabled by the host');
 assert.equal(data(await f.directory(r,'direct-enable',{hostToken:r.hostToken})).error,UNDERTAKING_NEEDED);
 assert.deepEqual(data(await f.directory(r,'direct-status',{hostToken:r.hostToken})),{enabled:false,unlocked:false,slots:4});
 // A listing needs the undertaking. Hiding one is always allowed.
 const listed=await f.directory(r,'listing',{hostToken:r.hostToken,...listing});
 assert.equal(listed.statusCode,400);assert.equal(data(listed).error,UNDERTAKING_NEEDED);
 assert.deepEqual(data(await f.http('/api/directory')).rooms,[]);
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
 assert.deepEqual(data(await undertake({hostToken:r.hostToken,ownContent:true})),{saved:true,unlocked:true,slots:8});
 assert.deepEqual(data(await f.directory(r,'direct-status',{hostToken:r.hostToken})),{enabled:true,unlocked:true,slots:8});

 for(let n=0;n<7;n++)assert.equal((await f.join('v'+n,r,await f.invite(r))).status,200,'follower '+n);
 assert.equal((await f.join('v7',r,await f.invite(r))).code,'room-full');
 assert.equal(data(await f.directory(r,'listing',{hostToken:r.hostToken,...listing})).saved,true);
 const [card]=data(await f.http('/api/directory')).rooms;
 assert.equal(card.capacity,8);assert.equal('share' in card,false);
 // A member can make a link in an unlocked room. It shows the room; it does not let anyone in.
 const link=data(await f.directory(r,'direct-create',{token:r.viewerToken})).token;
 assert.match(link,/^[\w-]{43}$/);
 const shown=await f.directory(r,'direct-resolve',{token:link});
 assert.equal(shown.statusCode,403);assert.equal(data(shown).code,'approval-needed');
 await f.leave('v6');assert.notEqual((await f.join('linked',r,link)).status,200);
});

test('two tickets for one free slot admit one device',async()=>{
 const f=fixture(),r=await f.create();
 await f.join('host',r,r.hostToken);await f.join('a',r,await f.invite(r));await f.join('b',r,await f.invite(r));
 const first=data(await f.ticket(r,await f.invite(r))).ticket,second=data(await f.ticket(r,await f.invite(r))).ticket;
 assert.ok(first&&second);
 assert.equal((await f.connect('c',first)).statusCode,200);
 assert.equal((await f.connect('d',second)).statusCode,403);
});

test('a listing and links made before the undertakings stay shut until the owner gives them',async()=>{
 const f=fixture(),r=await f.create(CHAT_ROOM_PROFILE);
 await f.join('host',r,r.hostToken);
 let link;
 roomPolicyForChecks({required:false,openEntry:false});
 try{
  link=data(await f.directory(r,'direct-create',{hostToken:r.hostToken})).token;
  assert.equal(data(await f.directory(r,'listing',{hostToken:r.hostToken,...listing})).saved,true);
  assert.equal(data(await f.http('/api/directory')).rooms.length,1);
 }finally{roomPolicyForChecks();}
 assert.deepEqual(data(await f.http('/api/directory')).rooms,[]);
 assert.equal(data(await f.directory(r,'request',{name:'Visitor',message:'May I?'})).error,'This room is not accepting requests');
 assert.equal((await f.directory(r,'direct-resolve',{token:link})).statusCode,400);
 assert.equal(data(await f.directory(r,'request',{name:'Visitor',message:'May I?',link})).error,'This room link is unavailable');
 assert.notEqual((await f.join('stranger',r,link)).status,200);
 // The owner's invitation is untouched.
 assert.equal((await f.join('friend',r,r.viewerToken)).status,200);
 await f.directory(r,'undertakings',{hostToken:r.hostToken,ownContent:true});
 assert.equal(data(await f.http('/api/directory')).rooms.length,1);
 assert.equal(data(await f.directory(r,'direct-resolve',{token:link})).code,'approval-needed');
 assert.notEqual((await f.join('stranger',r,link)).status,200);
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
 const session=n=>({viewerSessionKey:String(n).repeat(43)}),links=[];
 for(const n of [1,2,3]){links[n]=await f.invite(r);assert.equal((await f.join('v'+n,r,links[n],session(n))).status,200);}
 assert.deepEqual(f.welcome('v3').roomAccess,{unlocked:false,slots:4});
 links[4]=await f.invite(r);
 assert.equal((await f.join('v4',r,links[4],session(4))).code,'room-full');
 // The same browser session coming back on its own link replaces itself.
 assert.equal((await f.join('v1-again',r,links[1],session(1))).status,200);
 await f.directory(r,'undertakings',{hostToken:r.hostToken,ownContent:true});
 assert.equal((await f.join('v4',r,links[4],session(4))).status,200);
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
  const invite=async()=>(await directory('invite-create')).body.token;
  const guests=[];
  for(let n=0;n<3;n++){const [ws,m]=await join(r,await invite());assert.equal(m.type,'welcome');guests.push(ws)}
  const [,refused]=await join(r,await invite());
  assert.equal(refused.type,'error');assert.equal(refused.code,'room-full');
  assert.equal((await directory('direct-create')).body.error,'Shared room links are disabled by the host');
  assert.deepEqual((await directory('undertakings',{ownContent:true})).body,{saved:true,unlocked:true,slots:8});
  for(let n=3;n<7;n++)assert.equal((await join(r,await invite()))[1].type,'welcome','follower '+n);
  assert.equal((await join(r,await invite()))[1].code,'room-full');
  assert.equal((await directory('listing',listing)).body.saved,true);
  assert.match((await directory('direct-create')).body.token,/^[\w-]{43}$/);
  // A device leaving frees its slot.
  const closed=once(guests[0],'close');guests[0].close();await closed;
  await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal((await join(r,await invite()))[1].type,'welcome');
 }finally{sockets.forEach(ws=>ws.terminate());await control.close();}
});
