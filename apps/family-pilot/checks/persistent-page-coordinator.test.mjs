// These checks predate ADR-127 and exercise listing, links and large memberships with every room unlocked.
// checks/private-rooms.test.mjs covers private rooms and the undertakings as deployed.
import {roomPolicyForChecks} from '../infra/room-directory.mjs';
roomPolicyForChecks({required:false,slots:{private:1000,unlocked:1000}});
import test from 'node:test';
import assert from 'node:assert/strict';
import {createECDH,createHash,generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {build} from 'esbuild';
import WebSocket from 'ws';
import {createControlServer} from '../server.mjs';
import {makeAdapter} from '../infra/aws-control.mjs';
import {makePageRequestMutation} from '../infra/page-directory-requests.mjs';
import {localPageStore} from '../infra/local-page-store.mjs';
import {makeStateStore} from '../infra/state-store.mjs';
import {ROOM_LIFETIME_MS} from '../room-lifetime.mjs';
import {pageRoomId,pageProof,pageContentHash,signPageManifest,verifyPageManifest,pageChallengeBytes,pageDeleteBytes,signPageBytes} from '../page-manifest.mjs';
const compiled=await build({entryPoints:['src/page-coordinator.ts'],bundle:true,format:'esm',platform:'node',write:false});
const client=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].contents).toString('base64'));
const secret='Z'.repeat(43);
const origin='https://example.lambda-url.eu-west-2.on.aws';
async function identity() {
  const keys=await crypto.subtle.generateKey('Ed25519',false,['sign','verify']);
  const sourceKey=Buffer.from(await crypto.subtle.exportKey('raw',keys.publicKey)).toString('base64url');
  const roomId=await pageRoomId(sourceKey);
  const entries=[{id:'first-post',kind:'chat',hash:await pageContentHash({text:'Hello'}),kept:false,sessionId:null}];
  const manifest=await signPageManifest({roomId,revision:1,previousHash:null,entries},keys.privateKey);
  return {roomId,sourceKey,privateKey:keys.privateKey,manifest};
}
function cloud(adapterOptions={}) {
  let time=Date.now();
  const rows=new Map(),store={
    async *listedRoomKeys(){yield [...rows].filter(([,row])=>row.listedDirectory).map(([key])=>key);},
    async get(key){return structuredClone(rows.get(key));},
    async transact(ops){
      if(ops.some(op=>op.expected!==rows.get(op.key)?.version))return false;
      for(const op of ops)if(!op.check) {
        if(op.remove)rows.delete(op.key);
        else rows.set(op.key,{version:(op.expected??0)+1,data:structuredClone(op.data),expiresAtMs:op.expiresAtMs,listedDirectory:op.listedDirectory});
      }
      return true;
    }
  };
  const sent=[];
  const adapter=makeAdapter({store,secret,post:async(id,body)=>{sent.push([id,JSON.parse(body)]);},disconnect:async()=>{},now:()=>time,signalUrl:'wss://example.test',...adapterOptions});
  const http=async(body,path='/api/page',headers={})=>{
    const reply=await adapter({rawPath:path,requestContext:{domainName:new URL(origin).host,http:{method:'POST'}},headers:{origin,...headers},body:JSON.stringify(body)});
    return {status:reply.statusCode,data:JSON.parse(reply.body)};
  };
  const options={createKey:secret,fetch:async(path,init)=>{
    const {status,data}=await http(JSON.parse(init.body),path,Object.fromEntries(new Headers(init.headers)));
    return Response.json(data,{status});
  }};
  const listed=async()=>JSON.parse((await adapter({rawPath:'/api/directory',queryStringParameters:{includeAway:'1'},
    requestContext:{domainName:new URL(origin).host,http:{method:'GET'}},headers:{origin}})).body).rooms;
  const prepareJoin=async(epoch,role,id,viewerSessionKey)=>{
    const auth={roomId:epoch.roomId,sourceKey:epoch.sourceKey,profile:epoch.profile,roomChatVersion:1,membershipPages:1,...(viewerSessionKey?{viewerSessionKey}:{}),token:role==='host'?epoch.hostToken:epoch.viewerToken,forwarding:true};
    const ticket=await http(auth,'/api/socket-ticket');
    assert.equal(ticket.status,200);
    const connect=await adapter({requestContext:{routeKey:'$connect',connectionId:id},headers:{origin,'sec-websocket-protocol':'semk2, '+ticket.data.ticket}});
    assert.equal(connect.statusCode,200);
    const {viewerSessionKey:sessionKey,...frame}=auth;
    return ()=>adapter({requestContext:{routeKey:'$default',connectionId:id},body:JSON.stringify({type:'auth',...frame})});
  };
  const join=async(...args)=>{
    const auth=await prepareJoin(...args),welcome=await auth();
    assert.equal(welcome.statusCode,200);
  };
  return {options,http,rows,listed,join,prepareJoin,sent,
    leave:id=>adapter({requestContext:{routeKey:'$disconnect',connectionId:id}}),
    ping:id=>adapter({requestContext:{routeKey:'$default',connectionId:id},body:JSON.stringify({type:'ping',membershipSync:1})}),advance:ms=>{time+=ms;}};
}
async function openBody(page,challenge) {
  const {sourceKey,roomId,privateKey,manifest}=page,proof=pageProof(manifest);
  return {action:'open',roomId,sourceKey,proof,challenge,signature:await signPageBytes(privateKey,pageChallengeBytes(challenge,proof))};
}
test('page head preserves HTTP status when the response body is not JSON',async()=>{
  const {roomId}=await identity();
  for(const status of [401,403,410,503]){
    const fetch=async()=>new Response('Gateway response',{status});
    await assert.rejects(client.readPageHead(roomId,{fetch}),{status});
  }
  const fetch=async()=>new Response('Not found',{status:404});
  assert.equal(await client.readPageHead(roomId,{fetch}),null);
});
test('manifest seals post order, content, keeps, sessions, metadata, source key and expected room head',async()=>{
  const p=await identity(), {roomId,sourceKey,privateKey}=p;
  assert.equal(await verifyPageManifest(p.manifest,sourceKey),true);
  const second={...p.manifest.entries[0],id:'picture',kind:'photo',createdAtMs:403,sessionId:'night-one',assets:[await pageContentHash(new Uint8Array([3,5]))]};
  const manifest=await signPageManifest({roomId,revision:2,previousHash:p.manifest.hash,entries:[...p.manifest.entries,second]},privateKey);
  assert.ok(await verifyPageManifest(manifest,sourceKey,{revision:2,hash:manifest.hash}));
  assert.equal(await verifyPageManifest(manifest,sourceKey,p.manifest),false);
  for(const mutate of [m=>m.entries.reverse(),m=>m.entries[1].assets.pop(),m=>m.entries.pop(),m=>m.entries[0].kept=true,m=>m.entries[1].sessionId=null,m=>m.entries[1].createdAtMs++,m=>m.revision++,m=>m.entries[1].hash='a'.repeat(64)]){
    const candidate=structuredClone(manifest);mutate(candidate);
    assert.equal(await verifyPageManifest(candidate,sourceKey),false);
  }
  assert.equal(await verifyPageManifest(manifest,(await identity()).sourceKey),false);
  await assert.rejects(signPageManifest({roomId,revision:1,previousHash:null,entries:[second,second]},privateKey));
  assert.equal(await pageContentHash({b:2,a:1}),await pageContentHash({a:1,b:2}));
});
test('signed nonce is room scoped, short-lived and single use; only the owner can register',async()=>{
  const f=cloud(),p=await identity(),q=await identity();
  const ask=()=>f.http({action:'challenge',roomId:p.roomId},undefined,{'x-create-key':secret});
  assert.equal((await f.http({action:'challenge',roomId:p.roomId})).status,403);
  assert.equal(await client.readPageHead(p.roomId,f.options),null);
  const {data:{challenge}}=await ask();
  const body=await openBody(p,challenge), key={'x-create-key':secret};
  assert.equal((await f.http({...body,...await openBody(q,challenge)},undefined,key)).status,403);
  assert.equal((await f.http({...body,signature:(await openBody(q,challenge)).signature},undefined,key)).status,403);
  assert.equal((await f.http(body)).status,403);
  assert.equal((await f.http(body,undefined,key)).status,200);
  assert.equal((await f.http(body,undefined,key)).status,409);
  const next=await ask(),late=await openBody(p,next.data.challenge);
  f.advance(60001);
  assert.equal((await f.http(late,undefined,key)).status,403);
  assert.deepEqual(Object.keys(f.rows.get('PAGE#'+p.roomId).data).sort(),['hash','revision','roomId','sourceKey']);
  assert.equal(f.rows.get('PAGE#'+p.roomId).expiresAtMs,undefined);
  assert.ok(!JSON.stringify([...f.rows]).includes('first-post'));
});
test('concurrent signed writers have one successor; a stale owner cannot reopen or publish; recovery can register the current signed disk head',async()=>{
  const f=cloud(),p=await identity(),root=p.manifest;
  const originalEpoch=await client.openPageEpoch(p.sourceKey,p.privateKey,root,f.options);
  const forks=await Promise.all([[],[{...root.entries[0],kept:true}]].map(entries=>signPageManifest({roomId:p.roomId,revision:2,previousHash:root.hash,entries},p.privateKey)));
  const results=await Promise.allSettled(forks.map(m=>client.publishPageHead(m,f.options)));
  assert.deepEqual(results.map(r=>r.status).sort(),['fulfilled','rejected']);
  const current=forks[results.findIndex(r=>r.status==='fulfilled')];
  const head=await client.readPageHead(p.roomId,f.options);
  assert.ok(await verifyPageManifest(current,p.sourceKey,head));
  assert.equal(await verifyPageManifest(root,p.sourceKey,head),false);
  assert.deepEqual(await client.publishPageHead(current,f.options),head);
  await assert.rejects(client.publishPageHead(root,f.options),{status:409});
  await assert.rejects(client.openPageEpoch(p.sourceKey,p.privateKey,root,f.options),{status:409});
  const gap=await signPageManifest({roomId:p.roomId,revision:4,previousHash:head.hash,entries:[]},p.privateKey);
  await assert.rejects(client.publishPageHead(gap,f.options),{status:409});
  const restored=cloud();
  await assert.rejects(client.openPageEpoch(p.sourceKey,p.privateKey,current,{...restored.options,createKey:undefined,registration:'X'.repeat(43)}),{status:403});
  await client.openPageEpoch(p.sourceKey,p.privateKey,current,{...restored.options,createKey:undefined,registration:originalEpoch.registration});
  assert.deepEqual(await client.readPageHead(p.roomId,restored.options),head);
});
test('an invited peer can renew an expired epoch; public head access discloses no join grant, and old host credentials expire',async()=>{
  const f=cloud(),p=await identity();
  const first=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
  await assert.rejects(client.readPageEpoch(p.roomId,'q'.repeat(43),f.options),{status:403});
  const head=await client.readPageHead(p.roomId,f.options);
  assert.deepEqual(Object.keys(head).sort(),['hash','revision','roomId','sourceKey']);
  f.advance(ROOM_LIFETIME_MS+1);
  const renewed=await client.readPageEpoch(p.roomId,first.viewerToken,f.options);
  assert.equal('hostToken' in renewed,false);assert.equal('registration' in renewed,false);
  assert.ok(renewed.expiresAtMs>first.expiresAtMs);
  const ticket=token=>f.http({roomId:p.roomId,sourceKey:p.sourceKey,profile:renewed.profile,roomChatVersion:1,token,forwarding:true},'/api/socket-ticket');
  assert.equal((await ticket(first.hostToken)).status,403);
  assert.equal((await ticket(renewed.viewerToken)).status,200);
  const host=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,{...f.options,createKey:undefined});
  assert.equal((await ticket(host.hostToken)).status,200);
  assert.notEqual(host.hostToken,first.hostToken);
  assert.equal(host.viewerToken,first.viewerToken);
  assert.deepEqual(await client.readPageHead(p.roomId,f.options),head);
});
test('concurrent page guests can spill into a new membership page before expired DynamoDB rows are deleted',async()=>{
  const f=cloud(),p=await identity();
  const original=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
  const fill=async(epoch,prefix)=>{
    for(let burst=0;burst<3;burst++){
      // Leave space for normal ticket admission throttling while overlapping guest joins.
      const ids=Array.from({length:11},(_,j)=>`${prefix}-${burst*11+j}`);
      for(let i=0;i<ids.length;i+=3)await Promise.all(ids.slice(i,i+3).map(id=>f.join(epoch,'viewer',id)));
      f.advance(10001);
    }
  };
  await fill(original,'old');
  const overflow=`ROOM-PAGE#${p.roomId}#members#`;
  assert.equal(Object.keys(f.rows.get(overflow+original.expiresAtMs+'#0').data).length,1);
  f.advance(ROOM_LIFETIME_MS);
  const [renewed,other]=await Promise.all([client.readPageEpoch(p.roomId,original.viewerToken,f.options),client.readPageEpoch(p.roomId,original.viewerToken,f.options)]);
  assert.equal(other.expiresAtMs,renewed.expiresAtMs);
  await fill(renewed,'new');
  assert.equal(Object.keys(f.rows.get(overflow+original.expiresAtMs+'#0').data).length,1);
  assert.equal(Object.keys(f.rows.get(overflow+renewed.expiresAtMs+'#0').data).length,1);
  assert.equal(f.rows.get('ROOM#'+p.roomId).data.participantCount,33);
});
test('a listed lasting page is marked held while a participant remains after the owner leaves',async()=>{
  const f=cloud(),p=await identity();
  const epoch=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
  await f.join(epoch,'host','owner');
  const listed=await f.http({action:'listing',roomId:p.roomId,hostToken:epoch.hostToken,listed:true,
    title:'Our page',description:'A lasting page',host:'Owner',openDirect:true},'/api/directory');
  assert.equal(listed.status,200);
  const live=(await f.listed())[0];
  assert.equal(live.held,undefined);
  await f.join(await client.readPageEpoch(p.roomId,live.share,f.options),'viewer','holder');
  await f.leave('owner');
  const held=(await f.listed())[0];
  assert.equal(held.held,true);
  assert.equal(held.availability,undefined);
  assert.equal(held.share,live.share);
  assert.equal(held.participants,1);
  await f.leave('holder');
  const away=(await f.listed())[0];
  assert.equal(away.held,undefined);
  assert.equal(away.availability,'host-away');
  assert.equal(away.share,undefined);
});
test('a publicly listed offline page can be reported without reopening its signaling epoch',async()=>{
 const ownerKey='Y'.repeat(43),f=cloud({ownerKey}),p=await identity();
 const epoch=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
 await f.join(epoch,'host','host');
 const directory=body=>f.http({roomId:p.roomId,...body},'/api/directory');
 await directory({action:'listing',listed:true,title:'Our evenings',description:'A family page',host:'Host',hostToken:epoch.hostToken});
 f.advance(ROOM_LIFETIME_MS+1);
 f.rows.delete('ROOM#'+p.roomId);
 assert.equal((await f.listed())[0].availability,'host-away');
 assert.equal((await directory({action:'report',kind:'room',reason:'other'})).status,200);
 const {reports}= (await directory({action:'owner-reports',ownerKey})).data;
 assert.equal(reports.length,1);
 assert.equal(reports[0].title,'Our evenings');
 assert.equal(reports[0].host,'Host');
 assert.equal(f.rows.has('ROOM#'+p.roomId),false);
 const dismissal=await directory({action:'owner-dismiss',ownerKey,id:reports[0].id});
 assert.deepEqual(dismissal.data.reports,[]);
 assert.equal(f.rows.has('NOTE#REPORT#'+reports[0].id),false);
});

test('a public opt-in keeps its Home card across expired epochs; its revocable listing grant never becomes the private invitation',async()=>{
  const f=cloud(),p=await identity();
  const first=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
  assert.deepEqual(await f.listed(),[]);
  await f.join(first,'host','host-one');
  const listing=(hostToken,listed)=>f.http({action:'listing',roomId:p.roomId,hostToken,listed,
    ...(listed?{title:'Our evenings',description:'A family page',host:'Host',openDirect:true}:{})},'/api/directory');
  assert.equal((await listing(first.hostToken,true)).status,200);
  const initial=(await f.listed())[0];
  assert.equal(initial.title,'Our evenings');
  assert.equal(initial.pageSource,p.sourceKey);
  assert.notEqual(initial.share,first.viewerToken);
  f.advance(ROOM_LIFETIME_MS+1);
  const offline=(await f.listed())[0];
  assert.equal(offline.availability,'host-away');
  assert.equal(offline.share,undefined);
  assert.equal(offline.expiresAtMs,undefined);
  const viewer=await client.readPageEpoch(p.roomId,initial.share,f.options);
  assert.equal(viewer.viewerToken,initial.share);
  assert.equal(viewer.hostToken,undefined);
  const viewerSessionKey='K'.repeat(43);
  await f.join(viewer,'viewer','replica-one',viewerSessionKey);
  const withVisitor=(await f.listed())[0];
  assert.equal(withVisitor.share,initial.share);
  assert.equal(withVisitor.participants,1);
  const returned=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
  await f.join(returned,'host','host-two');
  assert.equal((await listing(returned.hostToken,false)).status,200);
  assert.deepEqual(await f.listed(),[]);
  await assert.rejects(client.readPageEpoch(p.roomId,initial.share,f.options),{status:403});
  const staleTicket=await f.http({roomId:p.roomId,sourceKey:p.sourceKey,profile:first.profile,roomChatVersion:1,
    token:initial.share,viewerSessionKey,resume:true,forwarding:true},'/api/socket-ticket');
  assert.equal(staleTicket.status,403,'remembered session cannot renew the withdrawn listing token');
  const another=await identity();
  await client.openPageEpoch(another.sourceKey,another.privateKey,another.manifest,f.options);
  await assert.rejects(client.readPageEpoch(another.roomId,initial.share,f.options),{status:403});
  assert.equal((await client.readPageEpoch(p.roomId,first.viewerToken,f.options)).viewerToken,first.viewerToken);
  assert.equal((await listing(returned.hostToken,true)).status,200);
  const replacement=(await f.listed())[0];
  assert.notEqual(replacement.share,initial.share);
  const revoked=await f.http({action:'direct-revoke',roomId:p.roomId,hostToken:returned.hostToken},'/api/directory');
  assert.equal(revoked.status,200);
  await assert.rejects(client.readPageEpoch(p.roomId,replacement.share,f.options),{status:403});
});
test('an approved Home request opens only the current lasting-page epoch using its own grant',async()=>{
  const f=cloud(),p=await identity();
  const owner=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
  await f.join(owner,'host','owner');
  const directory=(action,body)=>f.http({roomId:p.roomId,action,...body},'/api/directory');
  const list={hostToken:owner.hostToken,listed:true,title:'Our page',description:'Public listing',host:'Owner'};
  assert.equal((await directory('listing',list)).status,200);
  assert.equal((await directory('direct-revoke',{hostToken:owner.hostToken})).status,200);
  const {data:{id,token}}=await directory('request',{name:'Friend',message:'May I join?'});
  await assert.rejects(client.readPageEpoch(p.roomId,token,f.options),{status:403});
  assert.equal((await directory('review',{hostToken:owner.hostToken,id,decision:'approved'})).status,200);
  const status=await directory('status',{id,token});
  assert.deepEqual(status.data,{status:'approved',sourceKey:p.sourceKey,profile:owner.profile,persistentPage:true});
  const viewer=await client.readPageEpoch(p.roomId,token,f.options);
  assert.equal(viewer.viewerToken,token);
  assert.notEqual(viewer.viewerToken,owner.viewerToken);
  assert.equal(viewer.hostToken,undefined);
  assert.equal(viewer.expiresAtMs,owner.expiresAtMs);
  await f.join(viewer,'viewer','friend');
  assert.ok(f.sent.some(([id,frame])=>id==='friend'&&frame.type==='welcome'&&frame.role==='viewer'));
  assert.equal((await directory('listing',{hostToken:owner.hostToken,listed:false})).status,200);
  assert.equal((await directory('listing',list)).status,200);
  await assert.rejects(client.readPageEpoch(p.roomId,token,f.options),{status:403});
  const next=await directory('request',{name:'Second friend',message:'May I join?'});
  assert.equal((await directory('review',{hostToken:owner.hostToken,id:next.data.id,decision:'approved'})).status,200);
  f.advance(ROOM_LIFETIME_MS+1);
  await assert.rejects(client.readPageEpoch(p.roomId,next.data.token,f.options),{status:403});
  assert.ok((await client.readPageEpoch(p.roomId,owner.viewerToken,f.options)).expiresAtMs>owner.expiresAtMs);
});
test('followers request an unlisted lasting page through its active epoch, with no public inbox',async()=>{
  const f=cloud(),p=await identity();
  const owner=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
  await f.join(owner,'host','owner');
  const directory=(action,body={})=>f.http({roomId:p.roomId,action,...body},'/api/directory');
  const host={hostToken:owner.hostToken};
  const sign=async words=>Buffer.from(await crypto.subtle.sign('Ed25519',p.privateKey,Buffer.from(words))).toString('base64url');
  const publicListing={...host,listed:true,title:'Our page',description:'Public listing',host:'Owner'};
  assert.equal((await directory('listing',publicListing)).status,200);
  assert.equal((await directory('listing',{...host,listed:false})).status,200);
  assert.deepEqual(await f.listed(),[]);
  assert.deepEqual((await directory('review',host)).data.requests,[]);
  const personSeal=createECDH('prime256v1').generateKeys().toString('base64url');
  const personProof=await sign(`same-end-owner-v2\0${p.roomId}\0${personSeal}`);
  const handle=randomBytes(8).toString('base64url');
  const day=Math.floor((owner.expiresAtMs-ROOM_LIFETIME_MS)/86_400_000);
  assert.equal((await directory('followers',{...host,person:p.sourceKey,personSeal,personProof,host:'Owner',handles:[handle],day})).status,200);
  const requestToken=randomBytes(32).toString('base64url');
  const {status,data:{id,token}}=await directory('request',{handle,name:'Follower',message:'',sealed:'c'.repeat(80),sealKey:personSeal,requestToken});
  assert.equal(status,200);
  assert.equal(f.rows.has('PAGE-ASK#'+p.roomId),false);
  assert.equal(f.rows.get('ROOM#'+p.roomId).data.directoryRequests[0].id,id);
  const [review]=(await directory('review',host)).data.requests;
  const followAcceptance=await sign(JSON.stringify(['same-end-follow-accept-v1',p.roomId,review.tokenHash]));
  assert.equal((await directory('review',{...host,id,decision:'approved',followAcceptance})).status,200);
  assert.equal((await client.readPageEpoch(p.roomId,token,f.options)).viewerToken,token);
  assert.equal((await directory('followers',{...host,handles:[]})).status,200);
  await assert.rejects(client.readPageEpoch(p.roomId,token,f.options),{status:403});
  assert.equal((await directory('status',{id,token})).status,400);
});

test('listed pages receive expiring requests with no owner or transport; decisions bind to the returned epoch',async()=>{
  const f=cloud(),p=await identity(),owner=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
  await f.join(owner,'host','departing-owner');
  const dir=(action,body={})=>f.http({roomId:p.roomId,action,...body},'/api/directory');
  const listing={listed:true,title:'Evenings',description:'A page',host:'Owner'};
  await dir('listing',{...listing,hostToken:owner.hostToken});
  const rootKey='ROOM#'+p.roomId, inboxKey='PAGE-ASK#'+p.roomId;
  f.advance(ROOM_LIFETIME_MS-2000);
  const first=(await dir('request',{name:'Before expiry',message:'Contact note'})).data;
  f.advance(3000);f.rows.delete(rootKey);
  const second=(await dir('request',{name:'After expiry',message:''})).data;
  assert.ok(first.token&&second.token);
  assert.equal(f.rows.has(rootKey),false,'asking never starts a transport');
  assert.equal(f.rows.get(inboxKey).data.requests.length,2);
  assert.ok(f.rows.get(inboxKey).expiresAtMs>owner.expiresAtMs);
  assert.ok(!JSON.stringify(f.rows.get('PAGE-DIRECTORY#'+p.roomId)).includes('Contact note'));
  assert.deepEqual((await dir('status',{id:first.id,token:first.token})).data,{status:'pending'});
  assert.equal((await dir('status',{id:first.id,token:second.token})).status,400);
  assert.equal((await dir('review',{hostToken:owner.hostToken,id:first.id,decision:'approved'})).status,400);
  await assert.rejects(client.readPageEpoch(p.roomId,first.token,f.options),{status:403});
  const back=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
  await f.join(back,'host','returning-owner');
  assert.equal((await dir('review',{hostToken:back.hostToken})).data.requests.length,2);
  assert.equal((await dir('review',{hostToken:back.hostToken,id:first.id,decision:'approved'})).status,200);
  assert.equal((await dir('status',{id:first.id,token:first.token})).data.status,'approved');
  await f.join(await client.readPageEpoch(p.roomId,first.token,f.options),'viewer','accepted-friend');
  assert.equal(f.rows.get(inboxKey).data.requests.length,1);
  await dir('listing',{hostToken:back.hostToken,listed:false});
  assert.equal(f.rows.has(inboxKey),false,'withdrawing immediately removes pending contacts');
  assert.equal((await dir('status',{id:second.id,token:second.token})).status,400);
  assert.equal((await dir('request',{name:'Hidden',message:''})).status,400);
  await dir('listing',{...listing,hostToken:back.hostToken});
  assert.equal((await dir('review',{hostToken:back.hostToken,id:second.id,decision:'approved'})).status,400);
  await assert.rejects(client.readPageEpoch(p.roomId,first.token,f.options),{status:403});
  assert.equal((await client.readPageEpoch(p.roomId,back.viewerToken,f.options)).viewerToken,back.viewerToken);
});
test('existing room-only receipts and sealed requests survive an owner-identity upgrade and offline return',async()=>{
 const f=cloud(),p=await identity(),owner=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
 await f.join(owner,'host','departing-owner');
 const dir=(action,body={})=>f.http({roomId:p.roomId,action,...body},'/api/directory');
 const listing={listed:true,title:'Evenings',description:'A page',host:'Owner'};
 const rootKey='ROOM#'+p.roomId,inboxKey='PAGE-ASK#'+p.roomId,directoryKey='PAGE-DIRECTORY#'+p.roomId;
 assert.equal((await dir('listing',{...listing,hostToken:owner.hostToken})).status,200);
 f.advance(ROOM_LIFETIME_MS-2000);
 const legacy=(await dir('request',{name:'Room-only guest',message:''})).data;
 const generation=f.rows.get(directoryKey).data.listingGeneration;
 const {publicKey,privateKey}=generateKeyPairSync('ed25519');
 const person=publicKey.export({format:'der',type:'spki'}).subarray(12).toString('base64url');
 const personSeal=createECDH('prime256v1').generateKeys().toString('base64url');
 const personProof=sign(null,Buffer.from(['same-end-owner-v2',p.roomId,personSeal].join(String.fromCharCode(0))),privateKey).toString('base64url');
 const ownerFields={person,personSeal,personProof};
 assert.equal((await dir('listing',{...listing,...ownerFields,hostToken:owner.hostToken})).status,200);
 assert.equal(f.rows.get(directoryKey).data.listingGeneration,generation);
 assert.deepEqual((await dir('status',legacy)).data,{status:'pending'});
 f.advance(3000);f.rows.delete(rootKey);
 const requestToken=Buffer.alloc(32,9).toString('base64url');
 const sealed='c'.repeat(290),sealKey='E'.repeat(87);
 const tokenHash=createHash('sha256').update(requestToken).digest('hex');
 const response=await dir('request',{name:'Follower',message:'A note',sealed,sealKey,requestToken});
 assert.equal(response.status,200);
 const receipt=response.data;
 assert.equal(receipt.token,requestToken);
 assert.equal((await dir('request',{name:'Follower',message:'A note',sealed,sealKey,requestToken})).status,400);
 const pending=f.rows.get(inboxKey).data.requests;
 assert.equal(pending.length,2);
 assert.deepEqual(pending.find(q=>q.id===receipt.id),{
  id:receipt.id,name:'Follower',message:'A note',status:'pending',tokenHash,sealed,sealKey,
  listingGeneration:generation,expiresAtMs:f.rows.get(inboxKey).expiresAtMs,
 });
 assert.equal(f.rows.has(rootKey),false);
 assert.deepEqual((await dir('status',receipt)).data,{status:'pending'});
 assert.equal((await dir('review',{hostToken:owner.hostToken})).status,400);
 const back=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
 await f.join(back,'host','returning-owner');
 const review=(await dir('review',{hostToken:back.hostToken})).data.requests;
 assert.deepEqual(review,[{id:legacy.id,name:'Room-only guest',message:'',status:'pending'},
  {id:receipt.id,name:'Follower',message:'A note',status:'pending',tokenHash,sealed,sealKey}]);
 const followAcceptance=Buffer.alloc(64,7).toString('base64url');
 const answer=await dir('review',{hostToken:back.hostToken,id:receipt.id,decision:'approved',followAcceptance});
 assert.equal(answer.status,200);
 assert.ok(answer.data.requests.every(q=>!('followAcceptance' in q)));
 assert.deepEqual((await dir('status',receipt)).data,{status:'approved',sourceKey:p.sourceKey,
  profile:back.profile,persistentPage:true,followAcceptance});
 assert.equal((await client.readPageEpoch(p.roomId,receipt.token,f.options)).viewerToken,receipt.token);
});

test('idle page requests expire with no active epoch, freeing pending capacity and blocking stale approvals',async()=>{
  const f=cloud(),p=await identity(),owner=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
  await f.join(owner,'host','owner');
  const dir=(action,body={})=>f.http({roomId:p.roomId,action,...body},'/api/directory');
  await dir('listing',{hostToken:owner.hostToken,listed:true,title:'Directory',description:'Our page',host:'Owner'});
  f.advance(ROOM_LIFETIME_MS+10);
  const old=(await dir('request',{name:'First',message:'Expires'})).data;
  for(let i=1;i<24;i++)assert.equal((await dir('request',{name:'Friend '+i,message:''})).status,200);
  assert.equal((await dir('request',{name:'Waiting',message:''})).status,400);
  f.advance(24*60*60*1000+1);
  assert.equal((await dir('status',{id:old.id,token:old.token})).status,400);
  assert.equal((await dir('request',{name:'New friend',message:''})).status,200);
  const back=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
  await f.join(back,'host','owner-return');
  assert.equal((await dir('review',{hostToken:back.hostToken,id:old.id,decision:'approved'})).status,400);
  assert.deepEqual((await dir('review',{hostToken:back.hostToken})).data.requests.map(q=>q.name),['New friend']);
});
test('an epoch expiring during an approval preserves the undecided request for the returning owner',async()=>{
  const p=await identity(),roomId=p.roomId,listing={listed:true},listingGeneration=2;
  const record={roomId,sourceKey:p.sourceKey,listing,listingGeneration};
  const pending={id:'waiting',listingGeneration,status:'pending',expiresAtMs:300};
  const inbox={version:1,data:{requests:[pending]}};
  const rows=new Map([['PAGE-DIRECTORY#'+roomId,{version:3,data:record}],['PAGE-ASK#'+roomId,inbox]]);
  let at=100,writes=0;
  const mutate=makePageRequestMutation({store:{get:key=>rows.get(key)},now:()=>at,
    readEpoch:()=>({data:{...record,pageEpoch:true,expiresAtMs:150,members:{}}}),commit:()=>{writes++;return true}});
  await assert.rejects(mutate(roomId,{action:'review',id:'waiting'},room=>{
    if(room.pageOffline)throw Error('Host is absent');
    room.directoryRequests[0].status='approved';at=151;
  }),/Host is absent/);
  assert.equal(pending.status,'pending');
  assert.equal(writes,0);
});
test('withdrawal while a page guest is awaiting TURN issues no welcome or peer membership',{timeout:5000},async t=>{
  const started=Promise.withResolvers(),held=Promise.withResolvers();
  let hold=false;
  const f=cloud({turnProvider:()=>{if(!hold)return null;started.resolve();return held.promise;}}),p=await identity();
  t.after(()=>held.resolve(null));
  const owner=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
  await f.join(owner,'host','owner');
  const directory=body=>f.http({roomId:p.roomId,hostToken:owner.hostToken,action:'listing',...body},'/api/directory');
  assert.equal((await directory({listed:true,title:'Our page',description:'Public listing',host:'Owner',openDirect:true})).status,200);
  const token=(await f.listed())[0].share,viewer=await client.readPageEpoch(p.roomId,token,f.options);
  const auth=await f.prepareJoin(viewer,'viewer','waiting-friend');
  hold=true;
  const result=auth();
  await started.promise;
  const guest=f.rows.get('ROOM#'+p.roomId).data.members['waiting-friend'];
  assert.equal(guest.ready,false);
  assert.equal((await directory({listed:false})).status,200);
  held.resolve(null);
  assert.equal((await result).statusCode,403);
  assert.ok(!f.sent.some(([id,frame])=>(id==='waiting-friend'&&frame.type==='welcome')||(frame.type==='peer-joined'&&frame.peer.id===guest.id)));
  assert.equal(f.rows.get('ROOM#'+p.roomId).data.members['waiting-friend'],undefined);
});
test('DynamoDB durable head command omits TTL while transport records retain TTL',async()=>{
  let sent;class Command{constructor(input){this.input=input;}}
  const s=makeStateStore({db:{send:async command=>{sent=command.input;}},table:'test',TransactWriteItemsCommand:Command});
  await s.transact([{key:'PAGE#x',data:{},durable:true},{key:'ROOM#x',data:{},expiresAtMs:10000}]);
  assert.equal('ttl' in sent.TransactItems[0].Put.Item,false);
  assert.equal(sent.TransactItems[1].Put.Item.ttl.N,'10');
});
test('local HTTP owner and peer survive an actual coordinator restart from authenticated snapshots',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'same-end-page-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  let service;
  const stateFile=join(dir,'control.json');
  async function start(){
    service=createControlServer({stateFile,testMode:true,createSecret:secret});
    await new Promise((resolve,reject)=>service.server.once('error',reject).listen(0,'127.0.0.1',resolve));
    const base='http://127.0.0.1:'+service.server.address().port;
    return {fetch:(path,init)=>fetch(base+path,init)};
  }
  t.after(async()=>{if(service?.server.listening)await service.close();});
  const p=await identity(),options=await start();
  const epoch=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,options);
  const revised=await signPageManifest({roomId:p.roomId,revision:2,previousHash:p.manifest.hash,entries:[]},p.privateKey);
  const latest=await client.publishPageHead(revised,options);
  await service.close();
  const reopened=await start();
  assert.deepEqual(await client.readPageHead(p.roomId,reopened),latest);
  await assert.rejects(client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,reopened),{status:409});
  assert.equal((await client.readPageEpoch(p.roomId,epoch.viewerToken,reopened)).expiresAtMs,epoch.expiresAtMs);
  const ws=new WebSocket('ws://127.0.0.1:'+service.server.address().port+'/signal');
  const welcome=await new Promise((resolve,reject)=>{
    ws.once('error',reject);
    ws.once('open',()=>ws.send(JSON.stringify({type:'auth',roomId:p.roomId,token:epoch.viewerToken,sourceKey:p.sourceKey,
      profile:epoch.profile,forwarding:true,roomChatVersion:1})));
    ws.once('message',data=>resolve(JSON.parse(data)));
  });
  assert.equal(welcome.type,'welcome');
  assert.equal(welcome.role,'viewer');
  assert.equal(welcome.peers.length,0);
  ws.close();
  const host=new WebSocket('ws://127.0.0.1:'+service.server.address().port+'/signal');
  const authenticated=await new Promise((resolve,reject)=>{
    host.once('error',reject);host.once('open',()=>host.send(JSON.stringify({type:'auth',roomId:p.roomId,
      token:epoch.hostToken,sourceKey:p.sourceKey,profile:epoch.profile,forwarding:true,roomChatVersion:1})));
    host.once('message',data=>resolve(JSON.parse(data)));
  });
  assert.equal(authenticated.role,'host');
  const publishListing={action:'listing',roomId:p.roomId,hostToken:epoch.hostToken,listed:true,title:'Our page',description:'Public listing',host:'Owner',openDirect:true};
  const listed=await reopened.fetch('/api/directory',{method:'POST',body:JSON.stringify(publishListing)});
  assert.equal(listed.status,200);
  const directory=async body=>{
    const response=await reopened.fetch('/api/directory',{method:'POST',body:JSON.stringify({roomId:p.roomId,...body})});
    assert.equal(response.status,200);
    return response.json();
  };
  const request=await directory({action:'request',name:'Friend',message:'May I join?'});
  await directory({action:'review',id:request.id,decision:'approved',hostToken:epoch.hostToken});
  const status=await directory({action:'status',id:request.id,token:request.token});
  assert.equal(status.persistentPage,true);
  assert.equal((await client.readPageEpoch(p.roomId,request.token,reopened)).viewerToken,request.token);
  const live=(await (await reopened.fetch('/api/directory?includeAway=1')).json()).rooms[0];
  assert.ok(live.share);
  await service.close();
  // Model a process exit after writing the decision journal but before the
  // signaling snapshot flush. The next startup must apply that decision.
  const disk=localPageStore(stateFile,secret), journalKey='PAGE-DECISION#'+p.roomId;
  const simulated={...service.rooms.get(p.roomId).directoryRequests[0],id:'recovered',status:'declined'};
  assert.equal(disk.transact([{key:journalKey,data:{epoch:epoch.expiresAtMs,changed:[simulated]},expiresAtMs:epoch.expiresAtMs}]),true);
  const noPeers=await start();
  assert.equal(service.rooms.get(p.roomId).directoryRequests.find(q=>q.id==='recovered')?.status,'declined');
  assert.equal(localPageStore(stateFile,secret).get(journalKey),undefined);
  const offline=(await (await noPeers.fetch('/api/directory?includeAway=1')).json()).rooms[0];
  assert.equal(offline.availability,'host-away');assert.equal(offline.participants,0);assert.equal(offline.share,undefined);
  // Expire this disposable test lease so only the independent directory and head snapshots survive.
  service.rooms.get(p.roomId).expiresAtMs=Date.now()-1;
  await noPeers.fetch('/api/directory?includeAway=1');await service.close();
  const cold=await start();
  const saved=(await (await cold.fetch('/api/directory?includeAway=1')).json()).rooms[0];
  assert.equal(saved.title,'Our page');assert.equal(saved.share,undefined);
  const admitted=await client.readPageEpoch(p.roomId,live.share,cold);
  assert.ok(admitted.expiresAtMs>epoch.expiresAtMs);
  assert.equal(admitted.viewerToken,live.share);
  assert.notEqual(admitted.viewerToken,epoch.viewerToken);
  assert.ok(!(await readFile(stateFile+'.pages','utf8')).includes('first-post'));
  const preDeleteSnapshot=await readFile(stateFile);
  await client.deletePage(p.roomId,p.sourceKey,p.privateKey,cold);
  await service.close();
  // The durable revocation wins even if a crash leaves the old signaling snapshot on disk.
  await writeFile(stateFile,preDeleteSnapshot);
  const restarted=await start();
  assert.equal(service.rooms.has(p.roomId),false);
  assert.deepEqual((await (await restarted.fetch('/api/directory?includeAway=1')).json()).rooms,[]);
  await assert.rejects(client.readPageEpoch(p.roomId,epoch.viewerToken,restarted),{status:410});
  await assert.rejects(client.openPageEpoch(p.sourceKey,p.privateKey,revised,{...restarted,registration:epoch.registration}),{status:410});
});
test('only the page key deletes the room, stops its invitations, closes its epoch and leaves siblings available',async()=>{
  const f=cloud(),p=await identity(),q=await identity(),key={'x-create-key':secret};
  const opened=await f.http(await openBody(p,(await f.http({action:'challenge',roomId:p.roomId},undefined,key)).data.challenge),undefined,key);
  assert.equal(opened.status,200);
  const sibling=await client.openPageEpoch(q.sourceKey,q.privateKey,q.manifest,f.options);
  await f.join(opened.data,'host','owner');
  await f.join(opened.data,'viewer','reader');
  await f.join(sibling,'host','sibling-owner');
  const {pageDirectoryKey,pageInboxKey}=await import('../infra/page-directory-state.mjs');
  const list=(p,e,title)=>f.http({action:'listing',roomId:p.roomId,hostToken:e.hostToken,listed:true,title,description:'A synthetic room',host:'Host',openDirect:true},'/api/directory');
  assert.equal((await list(p,opened.data,'Delete fixture')).status,200);
  assert.equal((await list(q,sibling,'Keep fixture')).status,200);
  f.rows.set(pageInboxKey(p.roomId),{version:1,data:{requests:[]}});
  f.rows.set('DIRECTORY-COVER#'+p.roomId,{version:1,data:{revision:1}});
  assert.equal((await f.listed()).length,2);
  const challenge=async()=>(await f.http({action:'challenge',roomId:p.roomId})).data.challenge;
  const first=await challenge();
  const remove={action:'delete',roomId:p.roomId,sourceKey:p.sourceKey,challenge:first};
  const wrongKey=await signPageBytes(q.privateKey,pageDeleteBytes(first,p.roomId));
  assert.equal((await f.http({...remove,signature:wrongKey})).status,403,'another page’s key');
  const openSignature=(await openBody(p,first)).signature;
  assert.equal((await f.http({...remove,signature:openSignature})).status,403,'a signature made for opening');
  const otherRoom=await signPageBytes(p.privateKey,pageDeleteBytes(first,q.roomId));
  assert.equal((await f.http({...remove,signature:otherRoom})).status,403,'a signature for another room');
  const stale=await openBody(p,await challenge());
  const ticket=token=>f.http({roomId:p.roomId,sourceKey:p.sourceKey,profile:opened.data.profile,roomChatVersion:1,token,forwarding:true},'/api/socket-ticket');
  assert.equal((await ticket(opened.data.viewerToken)).status,200);
  const urlOptions={...f.options,registration:opened.data.registration};
  await Promise.all([client.deletePage(p.roomId,p.sourceKey,p.privateKey,urlOptions),client.deletePage(p.roomId,p.sourceKey,p.privateKey,urlOptions)]);
  assert.deepEqual(f.rows.get('PAGE#'+p.roomId).data,{deleted:true});
  assert.equal(f.rows.has('ROOM#'+p.roomId),false);
  assert.equal(f.rows.has('DIRECTORY-COVER#'+p.roomId),false);
  assert.equal(f.rows.has(pageDirectoryKey(p.roomId)),false,'the Home listing went with it');
  assert.equal(f.rows.has(pageInboxKey(p.roomId)),false);
  assert.deepEqual((await f.listed()).map(room=>room.title),['Keep fixture']);
  assert.deepEqual(f.sent.filter(([,msg])=>msg.type==='page-deleted').map(([id])=>id).sort(),['owner','reader']);
  const revoked={status:410,code:'page-deleted'};
  await assert.rejects(client.readPageHead(p.roomId,f.options),revoked);
  await assert.rejects(client.readPageEpoch(p.roomId,opened.data.viewerToken,f.options),revoked);
  assert.notEqual((await ticket(opened.data.viewerToken)).status,200);
  assert.notEqual((await ticket(opened.data.hostToken)).status,200);
  assert.equal((await f.http({...stale,registration:opened.data.registration},undefined,key)).status,410);
  await assert.rejects(client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,urlOptions),revoked);
  assert.equal((await client.readPageHead(q.roomId,f.options)).hash,q.manifest.hash);
  await client.deletePage(p.roomId,p.sourceKey,p.privateKey,urlOptions);
});

test('a registered owner deletes a missing head without leaving its prior room eligible for recovery',async()=>{
  const f=cloud(),p=await identity();
  const epoch=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
  f.rows.delete('PAGE#'+p.roomId);
  assert.equal(await client.readPageHead(p.roomId,f.options),null);
  const options={...f.options,createKey:undefined,registration:epoch.registration};
  await client.deletePage(p.roomId,p.sourceKey,p.privateKey,options);
  assert.equal(f.rows.has('ROOM#'+p.roomId),false);
  await assert.rejects(client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,options),{status:410});
});


test('an owner can name a private page, and the same invitation shows its changed name across epochs',async()=>{
 const f=cloud(),p=await identity(),owner=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
 await f.join(owner,'host','owner');
 const rename=(title,hostToken=owner.hostToken,extra={})=>f.http({action:'room-title',roomId:p.roomId,hostToken,title,...extra},'/api/directory');
 assert.equal((await rename('Should stay private',owner.viewerToken)).status,400);
 assert.equal((await rename('Quiet film night',owner.hostToken,{listed:true})).status,400);
 assert.deepEqual((await rename('Quiet film night')).data,{saved:true,title:'Quiet film night'});
 assert.deepEqual(await f.listed(),[]);
 const viewer=await client.readPageEpoch(p.roomId,owner.viewerToken,f.options);
 await f.join(viewer,'viewer','friend');
 const observed=(id,type)=>f.sent.filter(([to,frame])=>to===id&&frame.type===type).at(-1)?.[1].roomTitle;
 assert.deepEqual(observed('friend','welcome'),{name:'Quiet film night',revision:1});
 await rename('Thursday film night');
 await rename('Quiet film night',owner.hostToken,{onlyIfMissing:true});
 assert.equal((await f.ping('friend')).statusCode,200);
 assert.deepEqual(observed('friend','membership-refresh'),{name:'Thursday film night',revision:2});
 f.advance(ROOM_LIFETIME_MS+1);
 const next=await client.readPageEpoch(p.roomId,owner.viewerToken,f.options);
 await f.join(next,'viewer','later friend');
 assert.deepEqual(observed('later friend','welcome'),{name:'Thursday film night',revision:2});
 assert.deepEqual(await f.listed(),[]);
});

test('a lasting room name change preserves public entry and pending and approved requests',async()=>{
 const f=cloud(),p=await identity(),owner=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
 await f.join(owner,'host','owner');
 const directory=(action,body)=>f.http({action,roomId:p.roomId,...body},'/api/directory');
 const controls={hostToken:owner.hostToken,listed:true,title:'Room · Nov 26, 14:37',description:'Same description',host:'Owner',openDirect:true,coverEnabled:true};
 await directory('listing',controls);
 const [prior]=await f.listed();
 const pending=(await directory('request',{name:'Waiting friend',message:''})).data;
 const accepted=(await directory('request',{name:'Known friend',message:''})).data;
 await directory('review',{hostToken:owner.hostToken,id:accepted.id,decision:'approved'});
 const key='PAGE-DIRECTORY#'+p.roomId;
 const generation=f.rows.get(key).data.listingGeneration;
 const cover=(await directory('cover-status',{hostToken:owner.hostToken})).data;
 for(const [action,title] of [['room-title','Wednesday football'],['listing','Thursday football'],['listing','Thursday football']]){
  const change=await directory(action,action==='room-title'?{title,hostToken:owner.hostToken}:{...controls,title});
  assert.equal(change.status,200);
  const [current]=await f.listed();
  assert.equal(current.title,title);
  assert.equal(current.share,prior.share);
  assert.equal(f.rows.get(key).data.listingGeneration,generation);
  assert.deepEqual((await directory('cover-status',{hostToken:owner.hostToken})).data,cover);
  assert.equal((await directory('status',pending)).data.status,'pending');
  assert.equal((await client.readPageEpoch(p.roomId,accepted.token,f.options)).viewerToken,accepted.token);
  assert.equal((await client.readPageEpoch(p.roomId,prior.share,f.options)).viewerToken,prior.share);
 }
});

test('lasting page reviews show transient tells for public and follower-only discovery',async()=>{
 const pushRelay={publicKey:'K',extraOrigins:[],send:async()=>({sent:true,gone:false})};
 const f=cloud({pushRelay}),p=await identity(),owner=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
 await f.join(owner,'host','owner');
 const dir=(action,body={})=>f.http({roomId:p.roomId,action,...body},'/api/directory');
 const note={sealed:'a'.repeat(400),sealKey:createECDH('prime256v1').generateKeys().toString('base64url')};
 const review=()=>dir('review',{hostToken:owner.hostToken});
 const collect=()=>dir('tells',{hostToken:owner.hostToken});
 assert.equal((await dir('listing',{hostToken:owner.hostToken,listed:true,title:'Evenings',description:'A page',host:'Owner'})).status,200);
 assert.equal((await dir('tell',note)).status,200);
 assert.equal((await review()).data.tells,1);
 assert.equal((await collect()).data.tells.length,1);
 assert.equal((await review()).data.tells,undefined);
 assert.equal((await dir('listing',{hostToken:owner.hostToken,listed:false})).status,200);
 const personSeal=createECDH('prime256v1').generateKeys().toString('base64url');
 const personProof=await signPageBytes(p.privateKey,new TextEncoder().encode(`same-end-owner-v2\0${p.roomId}\0${personSeal}`));
 const handle=randomBytes(8).toString('base64url');
 assert.equal((await dir('followers',{hostToken:owner.hostToken,person:p.sourceKey,personSeal,personProof,host:'Owner',day:Math.floor(Date.now()/86400000),handles:[handle]})).status,200);
 assert.equal((await dir('tell',{...note,handle})).status,200);
 assert.equal((await review()).data.tells,1);
 assert.equal((await collect()).data.tells.length,1);
 assert.equal((await review()).data.tells,undefined);
});
