import {syntheticFollowOwner,signedDirectory} from './follow-request-fixture.mjs';
// Entry by approval (ADR-128), on both coordinators as deployed: the sharer's invitation lets one browser in, any sharer
// can list a room, and every other way in needs the sharer to accept the person.
import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createHash,randomBytes} from 'node:crypto';
import {WebSocket} from 'ws';
import {makeAdapter} from '../infra/aws-control.mjs';
import {createControlServer} from '../server.mjs';
import {linkedCard,makeRoomDirectory,approvedRequest,viewerAdmission} from '../infra/room-directory.mjs';
import {createInvitation,INVITE_LIMITS,invitationAccess,useInvitation} from '../infra/room-invitations.mjs';
import {makePageCoordinator} from '../infra/page-coordinator.mjs';

const sourceKey='A'.repeat(43),origin='https://example.lambda-url.eu-west-2.on.aws',secret='S'.repeat(43);
const data=r=>JSON.parse(r.body);
const listing={listed:true,title:'Match night',description:'Watching together',host:'Sam'};
const key=()=>randomBytes(32).toString('base64url');
const session=()=>({viewerSessionKey:key()});

const require_hash=value=>createHash('sha256').update(value).digest('hex');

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
 const ticket=(room,token,extra)=>http('/api/socket-ticket',fields(room,token,{viewerSessionKey:forms.viewerSessionKey(token),...extra}));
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
 const owner=syntheticFollowOwner(),forms=signedDirectory(owner);
 const directory=async(room,action,extra={})=>{
  const body={action,roomId:room.roomId,...extra};
  const reply=await http('/api/directory',forms.complete(body));
  forms.remember(body,data(reply));return reply;
 };
 const welcome=id=>sent.findLast(([to,m])=>to===id&&m.type==='welcome')?.[1];
 // Each of the sharer's invitations lets one browser in (ADR-128), so every guest here gets their own.
 const invite=async room=>data(await directory(room,'invite-create',{hostToken:room.hostToken})).token;
 return {http,owner,forms,create,ticket,connect,join,leave,directory,welcome,sent,invite,auth};
}


test('an invitation lets one browser in, lets that browser back, and nobody else',async()=>{
 const f=fixture(),r=await f.create();
 await f.join('host',r,r.hostToken);
 const anna=session(),ben=session();
 // The link made with the room is the first invitation.
 assert.equal((await f.join('anna',r,r.viewerToken,anna)).status,200);
 const second=await f.join('ben',r,r.viewerToken,ben);
 assert.equal(second.status,403);assert.notEqual(second.code,'room-full');
 assert.equal((await f.join('nobody',r,r.viewerToken)).status,403);
 // Reloading, or closing the tab and opening the link again, is the same browser.
 await f.leave('anna');
 assert.equal((await f.join('anna-2',r,r.viewerToken,anna)).status,200);
 assert.equal((await f.join('anna-3',r,r.viewerToken,anna)).status,200);
 // Each further link is made by the sharer and works the same way.
 assert.equal((await f.directory(r,'invite-create',{token:r.viewerToken})).statusCode,400);
 assert.equal((await f.directory(r,'invite-create',{hostToken:r.hostToken,count:5})).statusCode,400);
 const link=await f.invite(r);
 assert.match(link,/^[\w-]{43}$/);assert.notEqual(link,r.viewerToken);
 assert.equal((await f.join('ben',r,link,ben)).status,200);
 assert.equal((await f.join('carl',r,link,session())).status,403);
 assert.equal((await f.join('ben-2',r,link,ben)).status,200);
 // A browser that gives no session spends the link and cannot come back on it.
 const bare=await f.invite(r);
 assert.equal((await f.join('old-page',r,bare)).status,200);
 await f.leave('old-page');
 assert.equal((await f.join('old-page-2',r,bare)).status,403);
});

test('two browsers racing on one invitation admit one',async()=>{
 const f=fixture(),r=await f.create();
 await f.join('host',r,r.hostToken);
 const link=await f.invite(r),a=session(),b=session();
 const first=data(await f.ticket(r,link,a)).ticket,second=data(await f.ticket(r,link,b)).ticket;
 assert.ok(first&&second);
 assert.equal((await f.connect('a',first)).statusCode,200);assert.equal((await f.connect('b',second)).statusCode,200);
 const results=(await Promise.all([f.auth('a',r,link),f.auth('b',r,link)])).map(answer=>answer.statusCode);
 assert.deepEqual(results.filter(status=>status===200).length,1);
 assert.equal(f.sent.filter(([,m])=>m.type==='welcome'&&m.role==='viewer').length,1);
});

test('minting at the outstanding limit keeps all issued invitations usable out of order',async()=>{
 const f=fixture(),r=await f.create();
 await f.join('host',r,r.hostToken);
 const links=[r.viewerToken];
 for(let n=1;n<INVITE_LIMITS.unused;n++)links.push(await f.invite(r));
 assert.equal(new Set(links).size,INVITE_LIMITS.unused);
 const limit=await f.directory(r,'invite-create',{hostToken:r.hostToken});
 assert.equal(limit.statusCode,409);assert.equal(data(limit).code,'invitation-limit');
 assert.equal((await f.join('last',r,links.at(-1),session())).status,200);
 assert.ok(await f.invite(r),'using one frees exactly one outstanding place');
 assert.equal((await f.directory(r,'invite-create',{hostToken:r.hostToken})).statusCode,409);
 assert.equal((await f.join('earliest',r,links[0],session())).status,200);
 assert.equal((await f.join('middle',r,links[32],session())).status,200);
});

test('bound invitations are preserved at the lifetime cap',()=>{
 const original=key(),room={viewerHash:require_hash(original)},first=require_hash(key());
 assert.equal(useInvitation(room,original,first),true);
 for(let i=1;i<INVITE_LIMITS.kept;i++){
  const invitation=createInvitation(room);
  assert.equal(useInvitation(room,invitation,require_hash(key())),true);
 }
 assert.throws(()=>createInvitation(room),{code:'invitation-limit'});
 assert.equal(invitationAccess(room,original,first),'returning');
});

test('a listed room never opens without the sharer accepting',async()=>{
 const f=fixture(),r=await f.create();
 await f.join('host',r,r.hostToken);
 // Listing needs the undertaking (ADR-127). Asking for an open door is ignored.
 assert.equal((await f.directory(r,'listing',{hostToken:r.hostToken,...listing})).statusCode,400);
 await f.directory(r,'undertakings',{hostToken:r.hostToken,ownContent:true});
 const saved=data(await f.directory(r,'listing',{hostToken:r.hostToken,...listing,openDirect:true}));
 assert.equal(saved.saved,true);assert.equal(saved.direct,false);
 const [card]=data(await f.http('/api/directory')).rooms;
 assert.equal(card.title,'Match night');assert.equal('share' in card,false);
 assert.deepEqual(data(await f.directory(r,'direct-status',{hostToken:r.hostToken})).openDirect,false);
 // A visitor asks. Nothing they hold lets them in until the sharer accepts.
 const ask=data(await f.directory(r,'request',{name:'Visitor',message:'May I?'}));
 assert.equal(ask.status,'pending');
 assert.equal((await f.join('visitor',r,ask.token,session())).status,403);
 const declined=data(await f.directory(r,'request',{name:'Other',message:''}));
 await f.directory(r,'review',{hostToken:r.hostToken,id:declined.id,decision:'declined'});
 assert.equal((await f.join('other',r,declined.token,session())).status,403);
 await f.directory(r,'review',{hostToken:r.hostToken,id:ask.id,decision:'approved'});
 assert.equal(data(await f.directory(r,'status',{id:ask.id,token:ask.token})).status,'approved');
 assert.equal((await f.join('wrong-browser',r,ask.token,session())).status,403);
 assert.equal((await f.join('visitor',r,ask.token)).status,200);
});

test('a member or post link shows the room and lets its holder ask; it admits nobody',async()=>{
 const f=fixture(),r=await f.create();
 await f.join('host',r,r.hostToken);
 await f.directory(r,'undertakings',{hostToken:r.hostToken,ownContent:true});
 await f.directory(r,'followers',{hostToken:r.hostToken,...f.owner.identity(r.roomId),host:'Host',day:Math.floor(Date.now()/86_400_000),handles:[]});
 const member=session();
 await f.join('member',r,r.viewerToken,member);
 const link=data(await f.directory(r,'direct-create',{token:r.viewerToken,...member})).token;
 const shown=await f.directory(r,'direct-resolve',{token:link,...session()});
 assert.equal(shown.statusCode,403);
 assert.equal(data(shown).code,'approval-needed');
 assert.deepEqual(Object.keys(data(shown).room).sort(),['host','participants','person','personProof','personSeal','roomId','title']);
 assert.equal(data(shown).room.participants,2);
 assert.equal(JSON.stringify(data(shown)).includes(sourceKey),false,'the card gives nothing that opens the room');
 assert.equal((await f.join('stranger',r,link,session())).status,403);
 // The room is not listed, so only the link lets someone ask.
 assert.equal(data(await f.directory(r,'request',{name:'Stranger',message:''})).error,'This room is not accepting requests');
 assert.equal(data(await f.directory(r,'request',{name:'Stranger',message:'',link:key()})).error,'This room link is unavailable');
 const ask=data(await f.directory(r,'request',{name:'Stranger',message:'Saw your post',link}));
 assert.equal(ask.status,'pending');
 assert.equal((await f.join('stranger',r,ask.token,session())).status,403);
 const waiting=data(await f.directory(r,'review',{hostToken:r.hostToken})).requests;
 assert.equal(waiting.length,1);assert.equal(waiting[0].name,'Stranger');
 await f.directory(r,'review',{hostToken:r.hostToken,id:ask.id,decision:'approved'});
 assert.equal((await f.join('stranger',r,ask.token)).status,200);
 // Turning links off withdraws what was asked or granted on the strength of a link.
 const second=data(await f.directory(r,'request',{name:'Later',message:'',link}));
 await f.directory(r,'review',{hostToken:r.hostToken,id:second.id,decision:'approved'});
 await f.directory(r,'direct-revoke',{hostToken:r.hostToken});
 assert.equal((await f.join('later',r,second.token,session())).status,403);
 assert.equal((await f.directory(r,'direct-resolve',{token:link})).statusCode,400);
});

test('the card for a link carries the owner’s identity when the room has published it',()=>{
 const at=Date.now(),owner={person:'P',personSeal:'S',personProof:'F'};
 const listed={roomId:'r',members:{h:{role:'host'}},roomTitle:{name:'Named'},listing:{listed:true,title:'Listed',host:'Sam',...owner}};
 assert.deepEqual(linkedCard(listed,at),{roomId:'r',title:'Named',host:'Sam',participants:1,...owner});
 const followers={roomId:'r',members:{},followers:{...owner,host:'Sam',handles:['h'],expiresAtMs:at+1000}};
 assert.deepEqual(linkedCard(followers,at),{roomId:'r',title:'Room',host:'Sam',participants:0,...owner,availability:'host-away'});
 assert.deepEqual(linkedCard({roomId:'r',followers:{...owner,host:'Sam',handles:[],expiresAtMs:at-1}},at),{roomId:'r',title:'Room',host:'Sam',participants:0,...owner,availability:'host-away'});
});

test('invitation state reads the same from either coordinator’s record',()=>{
 const token=key(),other=key(),a='a'.repeat(64),b='b'.repeat(64);
 const digest=require_hash;
 for(const viewerHash of [digest(token),Buffer.from(digest(token),'hex')]){
  const room={viewerHash,invites:[{hash:digest(other)}]};
  assert.equal(invitationAccess(room,token,a),'unused');
  assert.equal(invitationAccess(room,key()),undefined);assert.equal(invitationAccess(room,undefined),undefined);
  assert.equal(useInvitation(room,token,a),true);assert.equal(useInvitation(room,token,b),false);
  assert.equal(room.viewerInviteSession,a);
  assert.equal(invitationAccess(room,token,a),'returning');assert.equal(invitationAccess(room,token,b),'used');assert.equal(invitationAccess(room,token),'used');
  assert.equal(useInvitation(room,other),true);assert.equal(room.invites[0].session,'spent');
  assert.equal(invitationAccess(room,other,a),'used');assert.equal(invitationAccess(room,other),'used');
 }
});

test('a lasting page opens for one of its owner’s invitations and shows a card for a member link',async()=>{
 const rows=new Map(),store={get:async k=>structuredClone(rows.get(k)??null),transact:async()=>true,put:async()=>true};
 const invite=key(),link=key(),roomId='R'.repeat(21)+'A',digest=require_hash;
 rows.set('PAGE-DIRECTORY#'+roomId,{version:1,data:{roomId,sourceKey,invites:[{hash:digest(invite)}],directJoinHash:digest(link),undertakings:{ownContent:true,atMs:1},roomTitle:{name:'Film night',revision:1}}});
 const pages=makePageCoordinator({store,secret,epoch:async()=>Date.now()+60000});
 rows.set('PAGE#'+roomId,{version:1,data:{roomId,sourceKey}});
 const viewer=token=>pages({action:'viewer',roomId,viewerToken:token});
 const opened=await viewer(invite);
 assert.equal(opened.status,200);assert.equal(opened.data.viewerToken,invite);assert.equal(opened.data.ownerInvite,true);
 const shown=await viewer(link);
 assert.equal(shown.status,403);assert.equal(shown.data.code,'approval-needed');assert.equal(shown.data.room.title,'Film night');
 assert.equal((await viewer(key())).status,403);assert.equal((await viewer(key())).data.code,undefined);
});

test('the local coordinator spends an invitation on one browser too',async()=>{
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
  const r=(await post('/api/rooms',{sourceKey})).body,anna=session();
  await join(r,r.hostToken);
  const directory=(action,extra={})=>post('/api/directory',{action,roomId:r.roomId,hostToken:r.hostToken,...extra});
  const [socket,welcome]=await join(r,r.viewerToken,anna);
  assert.equal(welcome.type,'welcome');
  assert.equal((await join(r,r.viewerToken,session()))[1].type,'error');
  const closed=once(socket,'close');socket.close();await closed;
  assert.equal((await join(r,r.viewerToken,anna))[1].type,'welcome');
  const link=(await directory('invite-create')).body.token;
  assert.equal((await join(r,link,session()))[1].type,'welcome');
  assert.equal((await join(r,link,session()))[1].type,'error');
  await directory('undertakings',{ownContent:true});
  const saved=(await directory('listing',{...listing,openDirect:true})).body;
  assert.equal(saved.saved,true);assert.equal(saved.direct,false);
  const rooms=(await (await fetch(base+'/api/directory')).json()).rooms;
  assert.equal(rooms.length,1);assert.equal('share' in rooms[0],false);
 }finally{sockets.forEach(ws=>ws.terminate());await control.close();}
});

test('someone holding a spent invitation is told so; a stranger is told nothing',async()=>{
 const f=fixture(),r=await f.create();
 await f.join('host',r,r.hostToken);
 await f.join('first',r,r.viewerToken,session());
 const late=await f.join('late',r,r.viewerToken,session());
 assert.equal(late.status,403);assert.equal(late.code,'invitation-used');assert.match(late.error,/has been used/);
 const stranger=await f.join('stranger',r,key(),session());
 assert.equal(stranger.status,403);assert.equal(stranger.code,undefined);
 assert.equal(data(await f.http('/api/config')).approvalEntry,1);
});

test('a link the sharer makes to a post is a one-use invitation that opens the room',async()=>{
 const f=fixture(),r=await f.create();
 await f.join('host',r,r.hostToken);
 const link=await f.invite(r),anna=session(),ben=session();
 // A post link is resolved before joining. It opens for the first browser, and for that browser again.
 assert.equal(data(await f.directory(r,'direct-resolve',{token:link,...anna})).sourceKey,sourceKey);
 assert.equal(data(await f.directory(r,'direct-resolve',{token:link,...ben})).sourceKey,sourceKey,'looking spends nothing');
 assert.equal((await f.join('anna',r,link,anna)).status,200);
 const late=await f.directory(r,'direct-resolve',{token:link,...ben});
 assert.equal(late.statusCode,403);assert.equal(data(late).code,'invitation-used');
 assert.equal((await f.join('ben',r,link,ben)).code,'invitation-used');
 assert.equal(data(await f.directory(r,'direct-resolve',{token:link,...anna})).sourceKey,sourceKey);
 assert.equal((await f.directory(r,'direct-resolve',{token:key(),...ben})).statusCode,400);
});

function page({listed=false,holders={keeper:{role:'viewer',ready:true}}}={}){
 const at=1_800_000_000_000,handle=randomBytes(8).toString('base64url'),earlier=randomBytes(8).toString('base64url');
 const room={roomId:'P'.repeat(21)+'A',sourceKey,profile:'semk2-room/1',pageEpoch:true,started:true,expiresAtMs:at+3_600_000,members:holders,
  undertakings:{ownContent:true,atMs:1},listingGeneration:3,
  ...(listed?{listing:{listed:true,title:'Film night',description:'',host:'Ada',person:'owner-key'}}:{}),
  followers:{person:'owner-key',personSeal:'seal',personProof:'proof',host:'Ada',handles:[handle],expiresAtMs:at+86_400_000}};
 const directory=makeRoomDirectory({list:async()=>[room],read:async()=>room,mutate:async(id,apply)=>apply(room),
  hostAuthorised:(r,token)=>token==='host',directSecret:'s'.repeat(32),now:()=>at});
 const browserKey=key();
 const ask=extra=>directory('POST',{action:'request',roomId:room.roomId,name:'Follower',message:'',
  sealed:'x'.repeat(80),sealKey:'k'.repeat(87),requestToken:key(),viewerSessionKey:browserKey,...extra});
 return {at,room,handle,earlier,directory,ask,sessionHash:require_hash(browserKey)};
}

test('an accepted follower enters a lasting page that someone is keeping while its owner is away',async()=>{
 const p=page(),answer=await p.ask({handle:p.handle});
 assert.equal(answer.status,200);assert.equal(answer.data.status,'approved');
 assert.equal(approvedRequest(p.room,answer.data.token,p.at,p.sessionHash),true);
 const status=(await p.directory('POST',{action:'status',roomId:p.room.roomId,id:answer.data.id,token:answer.data.token})).data;
 assert.equal(status.status,'approved');assert.equal(status.followerGrant,true);assert.equal(status.sourceKey,sourceKey);
 // The owner dropping that follower's handle ends it.
 p.room.followers.handles=[];
 assert.equal(approvedRequest(p.room,answer.data.token,p.at,p.sessionHash),false);
});

test('only someone the owner accepted gets that, and only while the owner is away from a kept page',async()=>{
 const stranger=page();
 assert.equal((await stranger.ask({handle:stranger.earlier})).data.error,'This room is not accepting requests');
 assert.equal((await stranger.ask({})).data.error,'This room is not accepting requests');
 const empty=page({holders:{}});
 assert.equal((await empty.ask({handle:empty.handle})).data.error,'This room is not accepting requests','nobody is keeping the page open');
 const unready=page({holders:{keeper:{role:'viewer',ready:false}}});
 assert.equal((await unready.ask({handle:unready.handle})).data.error,'This room is not accepting requests');
 // With the owner there, the owner's browser decides, as before.
 const present=page({holders:{owner:{role:'host',ready:true}}}),waiting=await present.ask({handle:present.handle});
 assert.equal(waiting.data.status,'pending');
 assert.equal(approvedRequest(present.room,waiting.data.token,present.at,present.sessionHash),false);
 // A room that is not a lasting page keeps waiting for its owner.
 const day=page();delete day.room.pageEpoch;
 assert.equal((await day.ask({handle:day.handle})).data.error,'This room is not accepting requests');
 // An expired set of handles lets nobody in.
 const stale=page();stale.room.followers.expiresAtMs=stale.at-1;
 assert.equal((await stale.ask({handle:stale.handle})).data.error,'This room is not accepting requests');
});

test('on a listed page a follower is let in while the owner is away, and a stranger waits',async()=>{
 const p=page({listed:true});
 const follower=await p.ask({followerHandles:[p.earlier,p.handle]});
 assert.equal(follower.data.status,'approved');
 assert.equal(approvedRequest(p.room,follower.data.token,p.at,p.sessionHash),true);
 const stranger=await p.ask({followerHandles:[p.earlier]});
 assert.equal(stranger.data.status,'pending');
 assert.equal(approvedRequest(p.room,stranger.data.token,p.at,p.sessionHash),false);
 const plain=await p.ask({});
 assert.equal(plain.data.status,'pending');
 // More than two guesses at a handle are not read.
 const guesses=await p.ask({followerHandles:[p.earlier,p.earlier,p.handle]});
 assert.equal(guesses.data.status,'pending');
});

test('day room keeps one-use binding authoritative over pre-rollout admission receipts',()=>{
 const token=key(),allowed=require_hash(key()),other=require_hash(key());
 const room={viewerHash:require_hash(token),viewerInviteSession:allowed,admittedViewerSessions:[{sessionHash:other,tokenHash:require_hash(token)}]};
 assert.equal(invitationAccess(room,token,allowed),'returning');
 assert.throws(()=>viewerAdmission(room,token,other),{code:'invitation-used'});
});

test('automatic away approvals have bounded retention and never evict an existing active grant',async()=>{
 const p=page({listed:true});
 const receipts=[];
 for(let i=0;i<200;i++){
  const reply=await p.ask({followerHandles:[p.handle]});
  assert.equal(reply.data.status,'approved');
  receipts.push(reply.data);
 }
 const full=await p.ask({followerHandles:[p.handle]});
 assert.equal(full.status,400);
 assert.match(full.data.error,/send an invitation/);
 assert.equal(p.room.directoryRequests.length,200);
 assert.equal(approvedRequest(p.room,receipts[0].token,p.at,p.sessionHash),true);
});
