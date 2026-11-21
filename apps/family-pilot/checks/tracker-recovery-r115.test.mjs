import {roomStorageKey} from '../room-storage-key.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {publisherPayload} from '../publisher-contract.mjs';import {makeAdapter} from '../infra/aws-control.mjs';
const pair=()=>{const {publicKey,privateKey}=generateKeyPairSync('ed25519');return {publicKey:publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('base64url'),privateKey}};
const digest=s=>createHash('sha256').update(s).digest('hex');
function setup(){let time=1700000000000,postHook;const db=new Map(),sent=[];const store={async get(k){return structuredClone(db.get(k)||null)},async transact(ops){if(ops.some(o=>db.get(o.key)?.version!==o.expected))return false;for(const o of ops)if(!o.check){if(o.remove)db.delete(o.key);else db.set(o.key,{version:(o.expected??0)+1,data:structuredClone(o.data)})}return true}};const origin='https://example.test',owner=pair(),secret='s'.repeat(43);const make=()=>makeAdapter({store,secret,signalUrl:'wss://example.test/x',now:()=>time,post:async(id,msg,options)=>{const value=JSON.parse(msg);if(postHook)await postHook(id,value,options);sent.push([id,value])},disconnect:async()=>{},readAsset:async()=>''});let run=make();const http=async(path,body,extra={})=>run({rawPath:path,headers:{origin,...extra},body:JSON.stringify(body),requestContext:{domainName:'example.test',http:{method:'POST'}}});const socket=(id,m)=>run({requestContext:{routeKey:'$default',connectionId:id},body:JSON.stringify(m)});const close=id=>run({requestContext:{routeKey:'$disconnect',connectionId:id}});const last=(id,type)=>sent.filter(([x,m])=>x===id&&m.type===type).at(-1)?.[1];return {db,sent,store,owner,http,socket,close,last,now:()=>time,advance:ms=>time+=ms,restart:()=>run=make(),setPostHook:fn=>postHook=fn,run:(...args)=>run(...args),async create(){return JSON.parse((await http('/api/rooms',{sourceKey:owner.publicKey,profile:'semk2-room/1'},{'x-create-key':secret})).body)},async join(room,id,token,session){const base={roomId:room.roomId,token,sourceKey:owner.publicKey,forwarding:true,profile:room.profile,roomChatVersion:1};const t=JSON.parse((await http('/api/socket-ticket',{...base,...(session?{viewerSessionKey:session}:{})})).body).ticket;assert.ok(t);assert.equal((await run({requestContext:{routeKey:'$connect',connectionId:id},headers:{origin,'sec-websocket-protocol':`semk2, ${t}`}})).statusCode,200);assert.equal((await socket(id,{type:'auth',...base})).statusCode,200);return last(id,'welcome').selfId},record(room,member,sourceKey,generation,action='grant'){const body={version:'semk2-publisher/1',roomId:room.roomId,member:digest(member),sourceKey,generation,action,issuedAtMs:time,expiresAtMs:Math.min(time+120000,room.expiresAtMs)};return {...body,signature:sign(null,publisherPayload(body),owner.privateKey).toString('base64url')}}};}
test('recreated coordinator reconciles durable metadata and a stable link across ordinary holder churn',async()=>{
 const {publisherPostPayload,publisherCaptionPayload}=await import('../publisher-post-contract.mjs');
 const f=setup(),r=await f.create(),author='a'.repeat(43),holder='b'.repeat(43),source=pair(),nonce='A'.repeat(43);
 await f.join(r,'host',r.hostToken);await f.join(r,'author',r.viewerToken,author);await f.join(r,'holder',r.viewerToken,holder);
 await f.socket('host',{type:'publisher-sync'});await f.socket('host',{type:'publisher-authority',record:f.record(r,author,source.publicKey,1)});
 const link=await f.http('/api/directory',{action:'direct-create',roomId:r.roomId,hostToken:r.hostToken});assert.equal(link.statusCode,200);const token=JSON.parse(link.body).token;
 const u={version:'semk2-source-post/1',roomId:r.roomId,member:digest(author),sourceKey:source.publicKey,generation:1,clipId:'A'.repeat(43),cardSha256:'1'.repeat(64),expiresAtMs:f.now()+120000};
 const post={...u,signature:sign(null,publisherPostPayload(u),source.privateKey).toString('base64url')};
 assert.equal((await f.socket('author',{type:'publisher-post-commit',nonce,proof:post})).statusCode,200);assert.equal(f.last('author','publisher-post-committed').revision,1);
 f.advance(1001);await f.socket('author',{type:'publisher-post-commit',nonce,proof:post});assert.equal(f.last('author','publisher-post-committed').revision,1);
 const {version,...rest}=u,cu={...rest,version:'semk2-source-caption/1',captionSha256:'2'.repeat(64)},caption={...cu,signature:sign(null,publisherCaptionPayload(cu),source.privateKey).toString('base64url')};
 f.advance(1001);await f.socket('author',{type:'publisher-caption-commit',nonce,proof:caption});assert.equal(f.last('author','publisher-post-committed').revision,2);
 const pending=await f.http('/api/socket-ticket',{roomId:r.roomId,token,sourceKey:f.owner.publicKey,forwarding:true,profile:r.profile,roomChatVersion:1});assert.equal(pending.statusCode,200);const oldTicket=JSON.parse(pending.body).ticket;
 await f.close('author');await f.close('host');await f.close('holder');f.restart();f.advance(10001);
 assert.equal((await f.run({requestContext:{routeKey:'$connect',connectionId:'expired'},headers:{origin:'https://example.test','sec-websocket-protocol':`semk2, ${oldTicket}`}})).statusCode,403);
 assert.equal((await f.http('/api/directory',{action:'direct-resolve',roomId:r.roomId,token})).statusCode,200);
 const first=await f.join(r,'holder-return',token,holder);await f.socket('holder-return',{type:'publisher-post-sync',nonce,maxPerSource:32,includeCaptions:1});let snap=f.last('holder-return','publisher-post-snapshot');assert.equal(snap.entries.length,1);assert.equal(snap.entries[0].cardSha256,u.cardSha256);assert.deepEqual(snap.captions,[{clipId:u.clipId,captionSha256:cu.captionSha256}]);
 for(let i=0;i<3;i++){await f.close(i?'holder-'+(i-1):'holder-return');f.restart();f.advance(1001);const id='holder-'+i;const fresh=await f.join(r,id,token,holder);assert.notEqual(fresh,first);await f.socket(id,{type:'publisher-post-sync',nonce,maxPerSource:32,includeCaptions:1});snap=f.last(id,'publisher-post-snapshot');assert.equal(snap.entries.length,1);assert.equal(snap.captions.length,1)}
 await f.join(r,'new-holder',token,'c'.repeat(43));await f.socket('new-holder',{type:'publisher-post-sync',nonce,maxPerSource:32,includeCaptions:1});assert.equal(f.last('new-holder','publisher-post-snapshot').entries.length,1);
 // Tracker stores commitments, not the content they commit to or media bytes.
 const catalogue=f.db.get(roomStorageKey(r.roomId)).data.publisherPostIndex;assert.deepEqual(Object.keys(catalogue.entries[0]).sort(),['cardSha256','clipId','committedAtMs','expiresAtMs','generation','member','sourceKey']);assert.deepEqual(Object.keys(catalogue.captions[0]).sort(),['captionSha256','clipId']);assert(!JSON.stringify([...f.db.values()]).includes(token));
 f.advance(120001);await f.socket('new-holder',{type:'publisher-sync'});const registry=f.last('new-holder','publisher-snapshot');assert(!registry.active.some(x=>x.member===digest(author)));await f.socket('new-holder',{type:'publisher-post-commit',nonce,proof:post});assert(f.last('new-holder','publisher-post-error'));await f.socket('new-holder',{type:'publisher-post-sync',nonce,maxPerSource:32,includeCaptions:1});snap=f.last('new-holder','publisher-post-snapshot');assert.deepEqual(snap.entries,[]);assert.deepEqual(snap.captions,[]);
 assert.equal((await f.http('/api/directory',{action:'direct-resolve',roomId:r.roomId,token})).statusCode,200);
});

test('lost ready sockets survive recreation and still reserve capacity until disconnect is observed',async()=>{
 const f=setup(),r=await f.create();await f.join(r,'host',r.hostToken);const created=await f.http('/api/directory',{action:'direct-create',roomId:r.roomId,hostToken:r.hostToken});assert.equal(created.statusCode,200);const token=JSON.parse(created.body).token;
 for(let i=0;i<7;i++)await f.join(r,'lost-'+i,token,String(i).repeat(43));
 f.restart();f.advance(60000);assert.equal((await f.http('/api/directory',{action:'direct-resolve',roomId:r.roomId,token})).statusCode,200);
 const request={roomId:r.roomId,token,sourceKey:f.owner.publicKey,forwarding:true,profile:r.profile,roomChatVersion:1,viewerSessionKey:'z'.repeat(43)};
 assert.equal((await f.http('/api/socket-ticket',request)).statusCode,403,'lost ready sockets retain all room slots');
 await f.close('lost-0');assert.equal((await f.http('/api/socket-ticket',request)).statusCode,200,'an observed departure releases a slot');
});


test('full-room probe removes only confirmed gone sockets and bounds concurrent callers',async()=>{
 const f=setup(),r=await f.create();await f.join(r,'host',r.hostToken);for(let i=0;i<7;i++)await f.join(r,'v'+i,r.viewerToken,String(i).repeat(43));
 let probes=0,release,started;const gate=new Promise(resolve=>release=resolve),seen=new Promise(resolve=>started=resolve);
 f.setPostHook(async(id,m)=>{if(m.type!=='pong')return;probes++;if(id==='v0'){started();await gate;const e=Error('gone');e.name='GoneException';throw e}if(id==='v1')throw Error('transient')});
 const req={roomId:r.roomId,token:r.viewerToken,sourceKey:f.owner.publicKey,forwarding:true,profile:r.profile,roomChatVersion:1,viewerSessionKey:'z'.repeat(43)};
 const first=f.http('/api/socket-ticket',req);await seen;const others=await Promise.all(Array.from({length:5},()=>f.http('/api/socket-ticket',req)));assert(others.every(x=>x.statusCode===403));release();assert.equal((await first).statusCode,200);assert.equal(probes,8);const members=f.db.get(roomStorageKey(r.roomId)).data.members;assert(!members.v0);assert(members.v1&&members.host&&members.v2);
});

test('delayed Gone cannot delete a newer same-session replacement',async()=>{
 const f=setup(),r=await f.create();await f.join(r,'host',r.hostToken);for(let i=0;i<7;i++)await f.join(r,'v'+i,r.viewerToken,String(i).repeat(43));
 let release,started;const gate=new Promise(resolve=>release=resolve),seen=new Promise(resolve=>started=resolve);f.setPostHook(async(id,m)=>{if(id==='v0'&&m.type==='pong'){started();await gate;const e=Error('gone');e.name='GoneException';throw e}});
 const req={roomId:r.roomId,token:r.viewerToken,sourceKey:f.owner.publicKey,forwarding:true,profile:r.profile,roomChatVersion:1,viewerSessionKey:'z'.repeat(43)};
 const pending=f.http('/api/socket-ticket',req);await seen;await f.join(r,'new-v0',r.viewerToken,'0'.repeat(43));release();assert.equal((await pending).statusCode,403);assert(f.db.get(roomStorageKey(r.roomId)).data.members['new-v0']);assert(f.db.has('CONN#new-v0'));
});

test('unauthorized callers cannot cause probes; timeouts keep live capacity and cooldown is enforced',async()=>{
 const f=setup(),r=await f.create();await f.join(r,'host',r.hostToken);for(let i=0;i<7;i++)await f.join(r,'v'+i,r.viewerToken,String(i).repeat(43));let probes=0,aborted=0;
 f.setPostHook(async(_id,m,opt)=>{if(m.type==='pong'){probes++;await new Promise(resolve=>opt.abortSignal.addEventListener('abort',()=>{aborted++;resolve()},{once:true}))}});
 const req={roomId:r.roomId,token:r.viewerToken,sourceKey:f.owner.publicKey,forwarding:true,profile:r.profile,roomChatVersion:1,viewerSessionKey:'z'.repeat(43)};
 assert.equal((await f.http('/api/socket-ticket',{...req,token:'invalid'})).statusCode,403);assert.equal(probes,0);
 assert.equal((await f.http('/api/socket-ticket',req)).statusCode,403);assert.equal(probes,8);assert.equal(aborted,8);assert.equal(Object.keys(f.db.get(roomStorageKey(r.roomId)).data.members).length,8);
 assert.equal((await f.http('/api/socket-ticket',req)).statusCode,403);assert.equal(probes,8);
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
 f.setPostHook(async(id,m,opt)=>{if(m.type==='pong'&&id==='v0'){const e=Error();e.name='GoneException';throw e}if(m.type==='peer-left'&&id==='v1')throw Error('transient');if(m.type==='peer-left'&&id==='v2')await new Promise(resolve=>opt.abortSignal.addEventListener('abort',()=>{aborted++;resolve()},{once:true}))});
 const resp=await f.http('/api/socket-ticket',{roomId:r.roomId,token:r.viewerToken,sourceKey:f.owner.publicKey,forwarding:true,profile:r.profile,roomChatVersion:1,viewerSessionKey:'z'.repeat(43)});assert.equal(resp.statusCode,200);assert(!f.db.has('CONN#v0'));assert(f.db.has('CONN#v1'));assert(f.db.has('CONN#v2'));assert.equal(aborted,1);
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
 const limited=await f.http('/api/socket-ticket',request);
 assert.equal(JSON.parse(limited.body).code,'room-full');
 assert.equal(Object.keys(f.db.get(roomStorageKey(r.roomId)).data.members).length,8);
 await f.close('viewer0');
 await f.join(r,'owner-returned',r.hostToken);
 const welcome=f.last('owner-returned','welcome');
 assert.equal(welcome.role,'host');
 assert.equal(welcome.expiresAtMs,r.expiresAtMs);
 assert.equal(welcome.peers.length,7);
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
