// These checks predate ADR-127 and exercise listing, links and large memberships with every room unlocked.
// checks/private-rooms.test.mjs covers private rooms and the undertakings as deployed.
import {roomPolicyForChecks} from '../infra/room-directory.mjs';
roomPolicyForChecks({required:false,slots:{private:1000,unlocked:1000}});
import {roomStorageKey} from '../room-storage-key.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {publisherPayload} from '../publisher-contract.mjs';import {makeAdapter} from '../infra/aws-control.mjs';
const pair=()=>{const {publicKey,privateKey}=generateKeyPairSync('ed25519');return {publicKey:publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('base64url'),privateKey}};
const digest=s=>createHash('sha256').update(s).digest('hex');
function setup({probeConnection}={}){let time=1700000000000,postHook;const db=new Map(),sent=[];const store={async *listedRoomKeys(){yield [...db].filter(([,row])=>row.listedDirectory).map(([key])=>key)},async get(k){return structuredClone(db.get(k)||null)},async transact(ops){if(ops.some(o=>db.get(o.key)?.version!==o.expected))return false;for(const o of ops)if(!o.check){if(o.remove)db.delete(o.key);else db.set(o.key,{version:(o.expected??0)+1,data:structuredClone(o.data),listedDirectory:o.listedDirectory})}return true}};const origin='https://example.test',owner=pair(),secret='s'.repeat(43);const make=()=>makeAdapter({store,secret,probeConnection,signalUrl:'wss://example.test/x',now:()=>time,post:async(id,msg,options)=>{const value=JSON.parse(msg);if(postHook)await postHook(id,value,options);sent.push([id,value])},disconnect:async()=>{},readAsset:async()=>''});let run=make();const http=async(path,body,extra={})=>run({rawPath:path,headers:{origin,...extra},body:JSON.stringify(body),requestContext:{domainName:'example.test',http:{method:'POST'}}});const socket=(id,m)=>run({requestContext:{routeKey:'$default',connectionId:id},body:JSON.stringify(m)});const close=id=>run({requestContext:{routeKey:'$disconnect',connectionId:id}});const last=(id,type)=>sent.filter(([x,m])=>x===id&&m.type===type).at(-1)?.[1];return {db,sent,store,owner,http,socket,close,last,now:()=>time,advance:ms=>time+=ms,restart:()=>run=make(),setPostHook:fn=>postHook=fn,run:(...args)=>run(...args),async create(){return JSON.parse((await http('/api/rooms',{sourceKey:owner.publicKey,profile:'semk2-room/1'},{'x-create-key':secret})).body)},async join(room,id,token,session){const base={roomId:room.roomId,token,sourceKey:owner.publicKey,forwarding:true,profile:room.profile,roomChatVersion:1};const t=JSON.parse((await http('/api/socket-ticket',{...base,...(session?{viewerSessionKey:session}:{})})).body).ticket;assert.ok(t);assert.equal((await run({requestContext:{routeKey:'$connect',connectionId:id},headers:{origin,'sec-websocket-protocol':`semk2, ${t}`}})).statusCode,200);assert.equal((await socket(id,{type:'auth',...base})).statusCode,200);return last(id,'welcome').selfId},record(room,member,sourceKey,generation,action='grant'){const body={version:'semk2-publisher/1',roomId:room.roomId,member:digest(member),sourceKey,generation,action,issuedAtMs:time,expiresAtMs:Math.min(time+120000,room.expiresAtMs)};return {...body,signature:sign(null,publisherPayload(body),owner.privateKey).toString('base64url')}}};}
test('recreated coordinator retires old guest grants and keeps stable links and ordinary holders',async()=>{
 const {publisherPostPayload}=await import('../publisher-post-contract.mjs');
 const f=setup(),room=await f.create(),author='a'.repeat(43),holder='b'.repeat(43),source=pair(),nonce='A'.repeat(43);
 await f.join(room,'host',room.hostToken);
 await f.join(room,'author',room.viewerToken,author);
 const member=digest(author),grant=f.record(room,author,source.publicKey,1);
 const {data}=f.db.get(roomStorageKey(room.roomId));
 const entry={member,sourceKey:source.publicKey,generation:1,clipId:nonce,cardSha256:'1'.repeat(64),
  expiresAtMs:f.now()+120000};
 data.publisherRegistry={revision:1,records:{[member]:grant}};
 data.publisherPostIndex={revision:2,observedAtMs:f.now(),entries:[{...entry,committedAtMs:f.now()}]};
 const {version:versionBefore}=f.db.get(roomStorageKey(room.roomId));
 assert.equal((await f.socket('author',{type:'publisher-request',sourceKey:source.publicKey})).statusCode,200);
 assert.equal(f.last('host','publisher-request'),undefined);
 assert.equal((await f.socket('host',{type:'publisher-authority',record:grant})).statusCode,200);
 assert.deepEqual(f.last('host','publisher-stale').snapshot.records,[]);
 assert.equal(f.db.get(roomStorageKey(room.roomId)).version,versionBefore);

 const link=await f.http('/api/directory',{action:'direct-create',roomId:room.roomId,hostToken:room.hostToken});
 assert.equal(link.statusCode,200);
 const {token}=JSON.parse(link.body);
 const auth={roomId:room.roomId,token,sourceKey:f.owner.publicKey,forwarding:true,profile:room.profile,roomChatVersion:1};
 const pending=await f.http('/api/socket-ticket',auth);
 assert.equal(pending.statusCode,200);
 const {ticket:oldTicket}=JSON.parse(pending.body);
 await f.close('author');
 await f.close('host');
 f.restart();
 f.advance(10001);
 const expired=await f.run({requestContext:{routeKey:'$connect',connectionId:'expired'},
  headers:{origin:'https://example.test','sec-websocket-protocol':`semk2, ${oldTicket}`}});
 assert.equal(expired.statusCode,403);
 const direct=await f.http('/api/directory',{action:'direct-resolve',roomId:room.roomId,token});
 assert.equal(direct.statusCode,200);

 const first=await f.join(room,'holder-return',token,holder);
 for(let i=0;i<3;i++){
  const id='holder-'+i;
  await f.close(i?'holder-'+(i-1):'holder-return');
  f.restart();
  f.advance(1001);
  assert.notEqual(await f.join(room,id,token,holder),first);
  await f.socket(id,{type:'publisher-sync',nonce});
  const retired=f.last(id,'publisher-snapshot');
  assert.equal(retired.syncNonce,nonce);
  assert.equal(retired.revision,2);
  assert.deepEqual(retired.records,[]);
  assert.deepEqual(retired.active,[]);
 }
 await f.join(room,'author-return',token,author);
 const unsigned={version:'semk2-source-post/1',roomId:room.roomId,...entry};
 const proof={...unsigned,signature:sign(null,publisherPostPayload(unsigned),source.privateKey).toString('base64url')};
 await f.socket('author-return',{type:'publisher-post-commit',nonce,proof});
 assert.deepEqual(f.last('author-return','publisher-post-error'),{type:'publisher-post-error',nonce});
 await f.socket('author-return',{type:'publisher-post-sync',nonce,maxPerSource:32,includeCaptions:1});
 const snapshot=f.last('author-return','publisher-post-snapshot');
 assert.equal(snapshot.revision,3);
 assert.deepEqual(snapshot.entries,[]);
 assert.deepEqual(snapshot.captions,[]);
 await f.socket('author-return',{type:'ping'});
 assert.deepEqual(f.last('author-return','pong'),{type:'pong'});

 await f.join(room,'host-return',room.hostToken);
 const returned=f.last('host-return','welcome');
 assert.equal(returned.role,'host');
 assert.equal(returned.sourceKey,f.owner.publicKey);
 assert.deepEqual(returned.peers.map(peer=>[peer.role,peer.forwarding]),[['viewer',true],['viewer',true]]);
});

test('lost ready sockets survive recreation without blocking fresh viewers',async()=>{
 const f=setup(),r=await f.create();await f.join(r,'host',r.hostToken);const created=await f.http('/api/directory',{action:'direct-create',roomId:r.roomId,hostToken:r.hostToken});assert.equal(created.statusCode,200);const token=JSON.parse(created.body).token;
 for(let i=0;i<7;i++)await f.join(r,'lost-'+i,token,String(i).repeat(43));
 f.restart();f.advance(60000);assert.equal((await f.http('/api/directory',{action:'direct-resolve',roomId:r.roomId,token})).statusCode,200);
 const request={roomId:r.roomId,token,sourceKey:f.owner.publicKey,forwarding:true,profile:r.profile,roomChatVersion:1,viewerSessionKey:'z'.repeat(43)};
 assert.equal((await f.http('/api/socket-ticket',request)).statusCode,200);
 await f.close('lost-0');assert.equal((await f.http('/api/socket-ticket',request)).statusCode,200);
 assert.equal(f.db.get(roomStorageKey(r.roomId)).data.participantCount,7);
});


test('unauthorized callers cannot cause owner probes and timeouts preserve healthy connections',async()=>{
 const f=setup(),r=await f.create();await f.join(r,'host',r.hostToken);let probes=0,aborted=0;
 f.setPostHook(async(_id,m,opt)=>{if(m.type==='pong'){probes++;await new Promise(resolve=>opt.abortSignal.addEventListener('abort',()=>{aborted++;resolve()},{once:true}))}});
 const req={roomId:r.roomId,token:r.hostToken,sourceKey:f.owner.publicKey,forwarding:true,profile:r.profile,roomChatVersion:1};
 assert.equal((await f.http('/api/socket-ticket',{...req,token:'invalid'})).statusCode,403);assert.equal(probes,0);
 assert.equal((await f.http('/api/socket-ticket',req)).statusCode,403);assert.equal(probes,1);assert.equal(aborted,1);assert.equal(f.db.get(roomStorageKey(r.roomId)).data.participantCount,1);
 assert.equal((await f.http('/api/socket-ticket',req)).statusCode,403);assert.equal(probes,1);
});

test('host admission probes an existing host without evicting a healthy idle connection',async()=>{
 const f=setup(),r=await f.create();await f.join(r,'host',r.hostToken);const req={roomId:r.roomId,token:r.hostToken,sourceKey:f.owner.publicKey,forwarding:true,profile:r.profile,roomChatVersion:1};let gone=false,probes=0;
 f.setPostHook(async(id,m)=>{if(id==='host'&&m.type==='pong'){probes++;if(gone){const e=Error();e.name='GoneException';throw e}}});assert.equal((await f.http('/api/socket-ticket',req)).statusCode,403);assert(f.db.has('CONN#host'));f.advance(10001);gone=true;const replacement=await f.http('/api/socket-ticket',req);assert.equal(replacement.statusCode,200);assert(!f.db.has('CONN#host'));assert.equal(probes,2);const ticket=JSON.parse(replacement.body).ticket;assert.equal((await f.run({requestContext:{routeKey:'$connect',connectionId:'host-new'},headers:{origin:'https://example.test','sec-websocket-protocol':`semk2, ${ticket}`}})).statusCode,200);assert.equal((await f.socket('host-new',{type:'auth',...req})).statusCode,200);assert.equal(f.last('host-new','welcome').role,'host');
});

test('missing or mismatched same-session connection fails before issuing a ticket',async()=>{
 for(const kind of ['missing','mismatched']){const f=setup(),r=await f.create(),session='a'.repeat(43);await f.join(r,'holder',r.viewerToken,session);if(kind==='missing')f.db.delete('CONN#holder');else f.db.get('CONN#holder').data.memberId='different';const before=[...f.db.keys()].filter(x=>x.startsWith('TICKET#')).length;const resp=await f.http('/api/socket-ticket',{roomId:r.roomId,token:r.viewerToken,sourceKey:f.owner.publicKey,forwarding:true,profile:r.profile,roomChatVersion:1,viewerSessionKey:session});assert.equal(resp.statusCode,403);assert.equal([...f.db.keys()].filter(x=>x.startsWith('TICKET#')).length,before)}
});

test('probe aborts timed out posts and bounds failing or hung departure notifications',async()=>{
 const f=setup(),r=await f.create();await f.join(r,'host',r.hostToken);for(let i=0;i<7;i++)await f.join(r,'v'+i,r.viewerToken,String(i).repeat(43));let aborted=0;
 f.setPostHook(async(id,m,opt)=>{if(m.type==='pong'&&id==='host'){const e=Error();e.name='GoneException';throw e}if(m.type==='peer-left'&&id==='v1')throw Error('transient');if(m.type==='peer-left'&&id==='v2')await new Promise(resolve=>opt.abortSignal.addEventListener('abort',()=>{aborted++;resolve()},{once:true}))});
 const resp=await f.http('/api/socket-ticket',{roomId:r.roomId,token:r.hostToken,sourceKey:f.owner.publicKey,forwarding:true,profile:r.profile,roomChatVersion:1});assert.equal(resp.statusCode,200);assert(!f.db.has('CONN#host'));assert(f.db.has('CONN#v1'));assert(f.db.has('CONN#v2'));assert.equal(aborted,1);
});


test('legacy host conflict does not probe and last-member departure still expires the room',async()=>{
 const f=setup(),create=await f.http('/api/rooms',{sourceKey:f.owner.publicKey},{'x-create-key':'s'.repeat(43)});assert.equal(create.statusCode,201);const r=JSON.parse(create.body);await f.join(r,'host',r.hostToken);let probes=0;f.setPostHook(async(_id,m)=>{if(m.type==='pong')probes++});
 const req={roomId:r.roomId,token:r.hostToken,sourceKey:f.owner.publicKey,forwarding:true,roomChatVersion:1};assert.equal((await f.http('/api/socket-ticket',req)).statusCode,403);assert.equal(probes,0);await f.close('host');assert.equal((await f.http('/api/socket-ticket',req)).statusCode,403);
});

test('AWS day room opts in, keeps its link and owner through hour four, and refuses admission at hour twenty-four',async()=>{
 const f=setup(),first=f.now(),hour=3600000,profile='semk2-room/1';
 assert.equal(JSON.parse((await f.run({rawPath:'/api/config',requestContext:{domainName:'example.test',http:{method:'GET'}}})).body).roomLifetimeHours,24);
 const r=JSON.parse((await f.http('/api/rooms',{sourceKey:f.owner.publicKey,profile,roomLifetimeHours:24},{'x-create-key':'s'.repeat(43)})).body);
 assert.equal(r.expiresAtMs,first+24*hour);
 const short=await f.create();
 assert.equal(short.expiresAtMs,first+4*hour);
 await f.join(r,'host',r.hostToken);
 const {token}=JSON.parse((await f.http('/api/directory',{action:'direct-create',roomId:r.roomId,hostToken:r.hostToken})).body);
 await f.close('host');
 f.restart();f.advance(4*hour+1);
 const resolve=()=>f.http('/api/directory',{action:'direct-resolve',roomId:r.roomId,token});
 assert.equal((await resolve()).statusCode,200);
 for(let i=0;i<8;i++)await f.join(r,'viewer'+i,token,String(i).repeat(43));
 const request={roomId:r.roomId,token:r.hostToken,sourceKey:f.owner.publicKey,forwarding:true,profile,roomChatVersion:1};
 await f.join(r,'owner-returned',r.hostToken);
 const welcome=f.last('owner-returned','welcome');
 assert.equal(welcome.role,'host');
 assert.equal(welcome.expiresAtMs,r.expiresAtMs);
 assert.equal(welcome.peers.length,8);
 assert.equal(welcome.participants,9);
 f.advance(r.expiresAtMs-f.now());
 const expired=await resolve();
 assert.equal(expired.statusCode,410);
 assert.deepEqual(JSON.parse(expired.body),{code:'room-expired',error:'This room has ended.'});
 const unauthorized=await f.http('/api/directory',{action:'direct-resolve',roomId:r.roomId,token:'x'.repeat(43)});
 assert.equal(unauthorized.statusCode,400);
 assert.equal(JSON.parse(unauthorized.body).code,undefined);
 assert.equal((await f.http('/api/socket-ticket',request)).statusCode,403);
 assert.equal((await f.socket('owner-returned',{type:'ping'})).statusCode,403);
});

test('fresh links admit viewers while the host is present without a tab',async()=>{
 const f=setup(),room=await f.create(),session='g'.repeat(43);
 const action=(action,extra)=>f.http('/api/directory',{action,roomId:room.roomId,...extra});
 const rooms=async(includeAway=true)=>JSON.parse((await f.run({
  rawPath:'/api/directory',requestContext:{domainName:'example.test',http:{method:'GET'}},
  ...(includeAway?{queryStringParameters:{includeAway:'1'}}:{})
 })).body).rooms;
 const auth=token=>({roomId:room.roomId,token,sourceKey:room.sourceKey,forwarding:true,
  profile:room.profile,roomChatVersion:1});
 const request=(token,extra)=>f.http('/api/socket-ticket',{...auth(token),...extra});
 const report=(id,state,sequence)=>f.socket(id,{type:'room-sharing',state,sequence});
 const reserve=async(id,token)=>{
  const {ticket}=JSON.parse((await request(token,{resume:false})).body);
  assert.ok(ticket);
  assert.equal((await f.run({requestContext:{routeKey:'$connect',connectionId:id},
   headers:{origin:'https://example.test','sec-websocket-protocol':`semk2, ${ticket}`}})).statusCode,200);
 };
 const finish=(id,token)=>f.socket(id,{type:'auth',...auth(token)});
 const host=await f.join(room,'host',room.hostToken);
 await f.join(room,'guest',room.viewerToken,session);
 const direct=JSON.parse((await action('direct-create',{hostToken:room.hostToken})).body).token;
 assert.equal((await action('listing',{hostToken:room.hostToken,listed:true,title:'Fixture',description:'Live now',
  host:'Host',openDirect:true})).statusCode,200);
 const listed=(await rooms())[0].share;
 assert.ok(listed);
 for(const [label,token] of [['post',direct],['listing',listed]]){
  assert.equal((await action('direct-resolve',{token,resume:false})).statusCode,200,'never shared');
  await f.join(room,label,token);
  await f.close(label);
 }
 assert.equal((await report('host','active',1)).statusCode,200);
 await reserve('pending-stop',room.viewerToken);

 assert.equal((await report('host','stopped',2)).statusCode,200);
 assert.equal((await report('host','active',1)).statusCode,200);
 assert.deepEqual(f.last('host','room-sharing'),{type:'room-sharing',state:'stopped',sequence:2});
 assert.equal((await rooms())[0].share,listed);
 assert.equal((await finish('pending-stop',room.viewerToken)).statusCode,200,'capture stopped after ticket issuance');
 await f.close('pending-stop');
 for(const [label,token] of [['post-stopped',direct],['listing-stopped',listed]]){
  assert.equal((await action('direct-resolve',{token,resume:false})).statusCode,200,'capture stopped');
  await f.join(room,label,token);
  await f.close(label);
 }
 assert.equal((await request('x'.repeat(43),{resume:false})).statusCode,403);
 assert.equal((await action('direct-resolve',{token:'x'.repeat(43),resume:false})).statusCode,400);
 assert.equal((await f.socket('guest',{type:'ping'})).statusCode,200,'existing guest kept their socket');

 await reserve('pending-away',room.viewerToken);
 await f.close('host');
 const declined=await finish('pending-away',room.viewerToken);
 assert.equal(declined.statusCode,503,'host left after ticket issuance');
 assert.equal(f.last('pending-away','error').code,'room-host-away');
 for(const token of [direct,listed]){
  const away=await action('direct-resolve',{token,resume:false});
  assert.equal(away.statusCode,503);
  assert.equal(JSON.parse(away.body).code,'room-host-away');
  assert.equal((await request(token,{resume:true,viewerSessionKey:session})).statusCode,503,'resume must match the original token');
 }
 assert.equal((await request(room.viewerToken,{viewerSessionKey:session,resume:false})).statusCode,503);
 const [awayRow]=await rooms();
 assert.equal(awayRow.roomId,room.roomId);
 assert.equal(awayRow.expiresAtMs,room.expiresAtMs);
 assert.equal(awayRow.participants,1);
 assert.equal(awayRow.availability,'host-away');
 assert.equal(awayRow.share,undefined);
 assert.deepEqual(await rooms(false),[]);
 await f.join(room,'guest-reconnected',room.viewerToken,session);

 const returned=await f.join(room,'return-host',room.hostToken);
 assert.notEqual(returned,host);
 assert.equal((await rooms())[0].availability,undefined);
 assert.equal((await rooms())[0].share,listed);
 for(const [label,token] of [['post-returned',direct],['listing-returned',listed]]){
  assert.equal((await action('direct-resolve',{token,resume:false})).statusCode,200,'host returned without sharing');
  await f.join(room,label,token);
  await f.close(label);
 }
 assert.equal((await action('request',{name:'New guest',message:''})).statusCode,200);
 assert.equal((await report('guest-reconnected','stopped',99)).statusCode,403);
 assert.equal((await action('direct-revoke',{hostToken:room.hostToken})).statusCode,200);
 assert.equal((await rooms())[0].share,undefined);
 for(const token of [direct,listed]){
  assert.equal((await action('direct-resolve',{token,resume:false})).statusCode,400,'link revoked');
  assert.equal((await request(token,{resume:false})).statusCode,403);
 }
 await f.join(room,'host-invited',room.viewerToken);
});

test('an empty listed live room remains public through owner return, deliberate withdrawal and original expiry',async()=>{
 const f=setup(),room=await f.create();
 const rooms=async(includeAway=true)=>JSON.parse((await f.run({
  rawPath:'/api/directory',requestContext:{domainName:'example.test',http:{method:'GET'}},
  ...(includeAway?{queryStringParameters:{includeAway:'1'}}:{})
 })).body).rooms;
 const listing={listed:true,title:'Friends',description:'Room description',host:'Host',openDirect:true};
 const save=(params,hostToken=room.hostToken)=>f.http('/api/directory',{action:'listing',roomId:room.roomId,hostToken,...params});
 const originalHost=await f.join(room,'host',room.hostToken);
 assert.equal((await save(listing)).statusCode,200);
 const [live]=await rooms();
 await f.close('host');
 f.restart();
 const {share,...withoutShare}=live;
 assert.deepEqual(await rooms(),[{...withoutShare,participants:0,availability:'host-away'}]);
 assert.deepEqual(await rooms(false),[],'cached clients only see active rooms');
 assert.equal((await save({listed:false,leavingHostId:originalHost},room.viewerToken)).statusCode,400);
 const returned=await f.join(room,'returned',room.hostToken);
 assert.deepEqual(await rooms(),[live],'a chat-only room accepts guests when its owner returns');
 assert.equal((await save({listed:false,leavingHostId:originalHost})).statusCode,400);
 await f.close('returned');
 assert.equal((await save({listed:false,leavingHostId:originalHost})).statusCode,400);
 assert.equal((await save({listed:false,leavingHostId:returned})).statusCode,200);
 assert.deepEqual(await rooms(),[]);
 await f.join(room,'listed-again',room.hostToken);
 assert.equal((await save(listing)).statusCode,200);
 assert.notEqual((await rooms())[0].share,share);
 await f.close('listed-again');
 f.advance(room.expiresAtMs-f.now()-1);
 assert.equal((await rooms())[0].expiresAtMs,room.expiresAtMs);
 f.advance(1);
 assert.deepEqual(await rooms(),[]);
});

test('directory presence confirms a lost host socket and still permits the same owner to return',async()=>{
 let disappeared=false;
 let reads=0;
 const f=setup({probeConnection:async id=>{
  assert.equal(id,'host');
  reads++;
  if(disappeared)throw Object.assign(Error('Connection gone'),{name:'GoneException'});
 }});
 const room=await f.create();
 const before=await f.join(room,'host',room.hostToken);
 const listing=await f.http('/api/directory',{
  action:'listing',roomId:room.roomId,hostToken:room.hostToken,listed:true,title:'Friends',
  description:'An evening together',host:'Host'
 });
 assert.equal(listing.statusCode,200);
 const rooms=async()=>JSON.parse((await f.run({
  rawPath:'/api/directory',requestContext:{domainName:'example.test',http:{method:'GET'}},
  queryStringParameters:{includeAway:'1'}
 })).body).rooms;
 const [active]=await rooms();
 assert.equal(active.participants,1);
 assert.equal(active.availability,undefined);
 disappeared=true;
 f.advance(10001);
 const [away]=await rooms();
 assert.deepEqual(away,{...active,participants:0,availability:'host-away'});
 assert.equal(f.db.has('CONN#host'),false);
 assert.equal((await rooms())[0].availability,'host-away');
 assert.equal(reads,2,'an empty listing does not probe disconnected sockets');
 const after=await f.join(room,'returning',room.hostToken);
 assert.notEqual(before,after);
 assert.deepEqual(await rooms(),[active]);
});

test('an expired full invitation is confirmed only with its matching viewer credential and retained room',async()=>{
 const f=setup(),room=await f.create();
 await f.join(room,'host',room.hostToken);
 const invitation={roomId:room.roomId,token:room.viewerToken,sourceKey:room.sourceKey,forwarding:true,
  profile:room.profile,roomChatVersion:1,resume:false};
 const request=extra=>f.http('/api/socket-ticket',{...invitation,...extra});
 const unseen=await f.create();
 f.advance(room.expiresAtMs-f.now()-1500);
 const ticket=JSON.parse((await request({})).body).ticket;
 assert.ok(ticket);
 const reserved=await f.run({requestContext:{routeKey:'$connect',connectionId:'pending-expiry'},
  headers:{origin:'https://example.test','sec-websocket-protocol':`semk2, ${ticket}`}});
 assert.equal(reserved.statusCode,200);

 f.advance(1500);
 const expired=await request({});
 assert.equal(expired.statusCode,410);
 assert.deepEqual(JSON.parse(expired.body),{code:'room-expired',error:'This room has ended.'});
 const {resume,...auth}=invitation;
 assert.equal((await f.socket('pending-expiry',{type:'auth',...auth})).statusCode,410);
 assert.equal(f.last('pending-expiry','error').code,'room-expired');
 assert.equal((await request({token:'x'.repeat(43)})).statusCode,403);
 assert.equal((await request({sourceKey:'x'.repeat(43)})).statusCode,403);
 assert.equal((await request({profile:undefined})).statusCode,403);
 assert.equal((await request({roomId:unseen.roomId,token:unseen.viewerToken})).statusCode,403);
 f.db.delete(roomStorageKey(room.roomId));
 assert.equal((await request({})).statusCode,403);
});
