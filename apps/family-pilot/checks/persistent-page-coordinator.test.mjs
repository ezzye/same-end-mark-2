import {syntheticFollowOwner,signedDirectory} from './follow-request-fixture.mjs';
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
import {pageDirectoryKey,pageFollowersKey} from '../infra/page-directory-state.mjs';
import {makePageRequestMutation} from '../infra/page-directory-requests.mjs';
import {localPageStore} from '../infra/local-page-store.mjs';
import {makeRoomMembershipStore} from '../infra/room-membership-store.mjs';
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
function cloud({rawForms=false,clock=Date.now(),...adapterOptions}={}) {
  const owner=syntheticFollowOwner(),forms=signedDirectory(owner);
  let time=clock;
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
    const reply=await adapter({rawPath:path,requestContext:{domainName:new URL(origin).host,http:{method:'POST'}},headers:{origin,...headers},body:JSON.stringify(path==='/api/directory'&&!rawForms?forms.complete(body):body)});
    const data=JSON.parse(reply.body);
    if(path==='/api/directory')forms.remember(body,data);
    return {status:reply.statusCode,data};
  };
  const options={createKey:secret,fetch:async(path,init)=>{
    const body=JSON.parse(init.body);
    const session=body.action==='viewer'&&forms.viewerSessionKey(body.viewerToken);
    if(session&&!body.viewerSessionKey)body.viewerSessionKey=session;
    const {status,data}=await http(body,path,Object.fromEntries(new Headers(init.headers)));
    return Response.json(data,{status});
  }};
  const listed=async()=>JSON.parse((await adapter({rawPath:'/api/directory',queryStringParameters:{includeAway:'1'},
    requestContext:{domainName:new URL(origin).host,http:{method:'GET'}},headers:{origin}})).body).rooms;
  const prepareJoin=async(epoch,role,id,viewerSessionKey=forms.viewerSessionKey(epoch.viewerToken))=>{
    const auth={roomId:epoch.roomId,sourceKey:epoch.sourceKey,profile:epoch.profile,roomChatVersion:1,membershipPages:1,...(viewerSessionKey?{viewerSessionKey}:{}),token:role==='host'?epoch.hostToken:epoch.viewerToken,forwarding:true};
    const ticket=await http(auth,'/api/socket-ticket');
    assert.equal(ticket.status,200);
    const connect=await adapter({requestContext:{routeKey:'$connect',connectionId:id},headers:{origin,'sec-websocket-protocol':'semk2, '+ticket.data.ticket}});
    assert.equal(connect.statusCode,200);
    const {viewerSessionKey:sessionKey,...frame}=auth;
    return ()=>adapter({requestContext:{routeKey:'$default',connectionId:id},body:JSON.stringify({type:'auth',...frame})});
  };
  const join=async(...args)=>{
    const [epoch,role]=args,auth=await prepareJoin(...args),welcome=await auth();
    assert.equal(welcome.statusCode,200);
    if(role==='host')assert.equal((await http({action:'undertakings',roomId:epoch.roomId,hostToken:epoch.hostToken,ownContent:true},'/api/directory')).status,200);
  };
  return {store,options,http,rows,listed,join,prepareJoin,sent,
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
test('new page epochs use new overflow keys even before the old membership rows expire',async()=>{
  const f=cloud(),p=await identity(),membership=makeRoomMembershipStore(f.store);
  const original=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
  const rootKey='ROOM#'+p.roomId,overflow=`ROOM-PAGE#${p.roomId}#members#`;
  // Persist oversized historical room records without admitting more than the current live capacity.
  async function seedEpoch(epoch,prefix){
    const item=await membership.get(rootKey,p.roomId);
    const members=Object.fromEntries(Array.from({length:33},(_,i)=>[`${prefix}-${i}`,{id:`${prefix}-${i}`,role:'viewer',ready:true}]));
    const {root,writes}=membership.split(item,{...item.data,members});
    assert.equal(await f.store.transact([{key:rootKey,expected:item.version,data:root,expiresAtMs:epoch.expiresAtMs},...writes]),true);
  }
  await seedEpoch(original,'old');
  f.advance(ROOM_LIFETIME_MS);
  const [renewed,other]=await Promise.all([client.readPageEpoch(p.roomId,original.viewerToken,f.options),client.readPageEpoch(p.roomId,original.viewerToken,f.options)]);
  assert.equal(other.expiresAtMs,renewed.expiresAtMs);
  await seedEpoch(renewed,'new');
  assert.deepEqual(Object.keys(f.rows.get(overflow+original.expiresAtMs+'#0').data),['old-32']);
  assert.deepEqual(Object.keys(f.rows.get(overflow+renewed.expiresAtMs+'#0').data),['new-32']);
  assert.equal(Object.keys((await membership.get(rootKey,p.roomId)).data.members).length,33);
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
  assert.equal(live.share,undefined);
  await f.join(await client.readPageEpoch(p.roomId,epoch.viewerToken,f.options),'viewer','holder');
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

test('a listed page keeps its card through expired epochs without publishing an invitation',async()=>{
  const f=cloud(),p=await identity();
  const first=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
  await f.join(first,'host','host-one');
  const listing=(hostToken,listed)=>f.http({action:'listing',roomId:p.roomId,hostToken,listed,
    ...(listed?{title:'Our evenings',description:'A family page',host:'Host',openDirect:true}:{})},'/api/directory');
  assert.equal((await listing(first.hostToken,true)).status,200);
  const initial=(await f.listed())[0];
  assert.equal(initial.title,'Our evenings');
  assert.equal(initial.pageSource,p.sourceKey);
  assert.equal(initial.share,undefined);
  f.advance(ROOM_LIFETIME_MS+1);
  const offline=(await f.listed())[0];
  assert.equal(offline.availability,'host-away');
  assert.equal(offline.share,undefined);
  assert.equal(offline.expiresAtMs,undefined);
  const session=randomBytes(32).toString('base64url'),viewerOptions=f.options;
  const viewer=await client.readPageEpoch(p.roomId,first.viewerToken,viewerOptions,session);
  assert.equal(viewer.ownerInvite,true);
  assert.equal(viewer.hostToken,undefined);
  await f.join(viewer,'viewer','replica-one',session);
  const withVisitor=(await f.listed())[0];
  assert.equal(withVisitor.share,undefined);
  assert.equal(withVisitor.participants,1);
  const returned=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
  await f.join(returned,'host','host-two');
  assert.equal((await listing(returned.hostToken,false)).status,200);
  assert.deepEqual(await f.listed(),[]);
  await assert.rejects(client.readPageEpoch(p.roomId,first.viewerToken,f.options),{status:403,code:'invitation-used'});
  assert.equal((await client.readPageEpoch(p.roomId,first.viewerToken,viewerOptions,session)).viewerToken,first.viewerToken);
  assert.equal((await listing(returned.hostToken,true)).status,200);
  assert.equal((await f.listed())[0].share,undefined);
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
  assert.match(status.data.followAcceptance,/^[\w-]{86}$/);
  assert.deepEqual({...status.data,followAcceptance:undefined},{status:'approved',sourceKey:p.sourceKey,profile:owner.profile,persistentPage:true,followAcceptance:undefined});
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
  const requestToken=randomBytes(32).toString('base64url'),viewerSessionKey=randomBytes(32).toString('base64url');
  const {status,data:{id,token}}=await directory('request',{handle,name:'Follower',message:'',sealed:'c'.repeat(80),sealKey:personSeal,requestToken,viewerSessionKey});
  assert.equal(status,200);
  assert.equal(f.rows.has('PAGE-ASK#'+p.roomId),false);
  assert.equal(f.rows.get('ROOM#'+p.roomId).data.directoryRequests[0].id,id);
  const [review]=(await directory('review',host)).data.requests;
  const followAcceptance=await sign(JSON.stringify(['same-end-follow-accept-v1',p.roomId,review.tokenHash]));
  assert.equal((await directory('review',{...host,id,decision:'approved',followAcceptance})).status,200);
  assert.equal((await client.readPageEpoch(p.roomId,token,f.options,viewerSessionKey)).viewerToken,token);
  assert.equal((await directory('followers',{...host,handles:[]})).status,200);
  await assert.rejects(client.readPageEpoch(p.roomId,token,f.options,viewerSessionKey),{status:403});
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
test('a lasting page requires a signed owner identity for new requests and preserves old receipts for review',async()=>{
 const f=cloud({rawForms:true}),p=await identity(),owner=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
 await f.join(owner,'host','departing-owner');
 const dir=(action,body={})=>f.http({roomId:p.roomId,action,...body},'/api/directory');
 const listing={listed:true,title:'Evenings',description:'A page',host:'Owner'};
 const rootKey='ROOM#'+p.roomId,inboxKey='PAGE-ASK#'+p.roomId,directoryKey='PAGE-DIRECTORY#'+p.roomId;
 assert.equal((await dir('listing',{...listing,hostToken:owner.hostToken})).status,200);
 f.advance(ROOM_LIFETIME_MS-2000);
 const blocked=await dir('request',{name:'Room-only guest',message:''});
 assert.equal(blocked.status,403);assert.equal(blocked.data.code,'follow-unavailable');
 const generation=f.rows.get(directoryKey).data.listingGeneration;
 const legacy={id:'legacy',token:randomBytes(32).toString('base64url')};
 const expiresAtMs=owner.expiresAtMs+86_398_000;
 const saved={id:legacy.id,tokenHash:createHash('sha256').update(legacy.token).digest('hex'),status:'pending',
  name:'Room-only guest',message:'',listingGeneration:generation,expiresAtMs};
 f.rows.set(inboxKey,{version:1,data:{requests:[saved]},expiresAtMs});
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
 const sealed='c'.repeat(290),sealKey='E'.repeat(87),viewerSessionKey=randomBytes(32).toString('base64url');
 const sessionHash=createHash('sha256').update(viewerSessionKey).digest('hex');
 const tokenHash=createHash('sha256').update(requestToken).digest('hex');
 const response=await dir('request',{name:'Follower',message:'A note',sealed,sealKey,requestToken,viewerSessionKey});
 assert.equal(response.status,200);
 const receipt=response.data;
 assert.equal(receipt.token,requestToken);
 assert.deepEqual((await dir('request',{name:'Follower',message:'A note',sealed,sealKey,requestToken,viewerSessionKey})).data,receipt);
 const pending=f.rows.get(inboxKey).data.requests;
 assert.equal(pending.length,2);
 assert.deepEqual(pending.find(q=>q.id===receipt.id),{
  id:receipt.id,name:'Follower',message:'A note',status:'pending',tokenHash,sessionHash,sealed,sealKey,
  listingGeneration:generation,followOwner:person,expiresAtMs:f.rows.get(inboxKey).expiresAtMs,
 });
 assert.equal(f.rows.has(rootKey),false);
 assert.deepEqual((await dir('status',receipt)).data,{status:'pending'});
 assert.equal((await dir('review',{hostToken:owner.hostToken})).status,400);
 const back=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
 await f.join(back,'host','returning-owner');
 const review=(await dir('review',{hostToken:back.hostToken})).data.requests;
 assert.deepEqual(review,[{id:legacy.id,name:'Room-only guest',message:'',status:'pending'},
  {id:receipt.id,name:'Follower',message:'A note',status:'pending',tokenHash,sealed,sealKey}]);
 assert.equal((await dir('review',{hostToken:back.hostToken,id:legacy.id,decision:'approved'})).status,400);
 const followAcceptance=sign(null,Buffer.from(JSON.stringify(['same-end-follow-accept-v1',p.roomId,tokenHash])),privateKey).toString('base64url');
 const answer=await dir('review',{hostToken:back.hostToken,id:receipt.id,decision:'approved',followAcceptance});
 assert.equal(answer.status,200);
 assert.ok(answer.data.requests.every(q=>!('followAcceptance' in q)));
 assert.deepEqual((await dir('status',receipt)).data,{status:'approved',sourceKey:p.sourceKey,
  profile:back.profile,persistentPage:true,followAcceptance});
 assert.equal((await client.readPageEpoch(p.roomId,receipt.token,f.options,viewerSessionKey)).viewerToken,receipt.token);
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
  const {data:receipt}=await directory({action:'request',name:'Viewer',message:''});
  assert.equal((await directory({action:'review',id:receipt.id,decision:'approved'})).status,200);
  const viewer=await client.readPageEpoch(p.roomId,receipt.token,f.options);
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
  assert.equal((await reopened.fetch('/api/directory',{method:'POST',body:JSON.stringify({action:'undertakings',roomId:p.roomId,hostToken:epoch.hostToken,ownContent:true})})).status,200);
  const forms=signedDirectory(syntheticFollowOwner());
  const publishListing={action:'listing',roomId:p.roomId,hostToken:epoch.hostToken,listed:true,title:'Our page',description:'Public listing',host:'Owner',openDirect:true};
  const listed=await reopened.fetch('/api/directory',{method:'POST',body:JSON.stringify(forms.complete(publishListing))});
  assert.equal(listed.status,200);
  const directory=async body=>{
    const fields={roomId:p.roomId,...body};
    const response=await reopened.fetch('/api/directory',{method:'POST',body:JSON.stringify(forms.complete(fields))});
    assert.equal(response.status,200);
    const result=await response.json();
    forms.remember(fields,result);
    return result;
  };
  const request=await directory({action:'request',name:'Friend',message:'May I join?'});
  await directory({action:'review',id:request.id,decision:'approved',hostToken:epoch.hostToken});
  const status=await directory({action:'status',id:request.id,token:request.token});
  assert.equal(status.persistentPage,true);
  assert.equal((await client.readPageEpoch(p.roomId,request.token,reopened,forms.viewerSessionKey(request.token))).viewerToken,request.token);
  const live=(await (await reopened.fetch('/api/directory?includeAway=1')).json()).rooms[0];
  assert.equal(live.share,undefined);
  const {token:invitation}=await directory({action:'invite-create',hostToken:epoch.hostToken});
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
  const admitted=await client.readPageEpoch(p.roomId,invitation,cold);
  assert.ok(admitted.expiresAtMs>epoch.expiresAtMs);
  assert.equal(admitted.viewerToken,invitation);
  await assert.rejects(client.readPageEpoch(p.roomId,epoch.viewerToken,cold),{status:403,code:'invitation-used'});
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
  const viewerSessionKey='K'.repeat(43);
  await f.join(opened.data,'viewer','reader',viewerSessionKey);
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
  const ticket=token=>f.http({roomId:p.roomId,sourceKey:p.sourceKey,profile:opened.data.profile,roomChatVersion:1,token,forwarding:true,...(token===opened.data.viewerToken?{viewerSessionKey}:{})},'/api/socket-ticket');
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
 const viewerSessionKey='M'.repeat(43);
 const viewer=await client.readPageEpoch(p.roomId,owner.viewerToken,f.options,viewerSessionKey);
 await f.join(viewer,'viewer','friend',viewerSessionKey);
 const observed=(id,type)=>f.sent.filter(([to,frame])=>to===id&&frame.type===type).at(-1)?.[1].roomTitle;
 assert.deepEqual(observed('friend','welcome'),{name:'Quiet film night',revision:1});
 await rename('Thursday film night');
 await rename('Quiet film night',owner.hostToken,{onlyIfMissing:true});
 assert.equal((await f.ping('friend')).statusCode,200);
 assert.deepEqual(observed('friend','membership-refresh'),{name:'Thursday film night',revision:2});
 f.advance(ROOM_LIFETIME_MS+1);
 const next=await client.readPageEpoch(p.roomId,owner.viewerToken,f.options,viewerSessionKey);
 await f.join(next,'viewer','later friend',viewerSessionKey);
 assert.deepEqual(observed('later friend','welcome'),{name:'Thursday film night',revision:2});
 assert.deepEqual(await f.listed(),[]);
});

test('a lasting room name change preserves an owner invitation and pending and approved requests',async()=>{
 const f=cloud(),p=await identity(),owner=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
 await f.join(owner,'host','owner');
 const directory=(action,body)=>f.http({action,roomId:p.roomId,...body},'/api/directory');
 const controls={hostToken:owner.hostToken,listed:true,title:'Room · Nov 26, 14:37',description:'Same description',host:'Owner',openDirect:true,coverEnabled:true};
 await directory('listing',controls);
 const {data:{token:invitation}}=await directory('invite-create',{hostToken:owner.hostToken});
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
  assert.equal(current.share,undefined);
  assert.equal(f.rows.get(key).data.listingGeneration,generation);
  assert.deepEqual((await directory('cover-status',{hostToken:owner.hostToken})).data,cover);
  assert.equal((await directory('status',pending)).data.status,'pending');
  assert.equal((await client.readPageEpoch(p.roomId,accepted.token,f.options)).viewerToken,accepted.token);
  assert.equal((await client.readPageEpoch(p.roomId,invitation,f.options)).viewerToken,invitation);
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

test('a lasting page spends one invitation under concurrent authentication and accepts a sessionless first guest',async()=>{
 const f=cloud(),p=await identity();
 const owner=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
 await f.join(owner,'host','owner');
 const dir=(action,fields={})=>f.http({action,roomId:p.roomId,hostToken:owner.hostToken,...fields},'/api/directory');
 const {data:{token}}=await dir('invite-create');
 const browserKeys=[randomBytes(32).toString('base64url'),randomBytes(32).toString('base64url')];
 const viewers=await Promise.all(browserKeys.map(session=>client.readPageEpoch(p.roomId,token,f.options,session)));
 const auth=await Promise.all(viewers.map((viewer,index)=>f.prepareJoin(viewer,'viewer','racer-'+index,browserKeys[index])));
 const results=await Promise.all(auth.map(ready=>ready()));
 assert.deepEqual(results.map(result=>result.statusCode).sort(),[200,403]);
 const winner=results.findIndex(result=>result.statusCode===200),loser=1-winner;
 assert.equal((await client.readPageEpoch(p.roomId,token,f.options,browserKeys[winner])).ownerInvite,true);
 await assert.rejects(client.readPageEpoch(p.roomId,token,f.options,browserKeys[loser]),{status:403,code:'invitation-used'});
 const plain=(await dir('invite-create')).data.token;
 const oldViewer=await client.readPageEpoch(p.roomId,plain,f.options);
 await f.join(oldViewer,'viewer','old-browser');
 assert.ok(f.sent.some(([id,frame])=>id==='old-browser'&&frame.type==='welcome'));
 await assert.rejects(client.readPageEpoch(p.roomId,plain,f.options),{status:403,code:'invitation-used'});
});

for(const listed of [false,true])test(`an accepted follower enters a held ${listed?'listed':'unlisted'} page and loses that grant after removal`,async()=>{
 const f=cloud({rawForms:true}),p=await identity(),identityOwner=syntheticFollowOwner();
 const owner=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
 await f.join(owner,'host','owner');
 const dir=(action,fields={})=>f.http({action,roomId:p.roomId,...fields},'/api/directory');
 const credentials={hostToken:owner.hostToken};
 const roomIdentity=identityOwner.identity(p.roomId),handle=randomBytes(8).toString('base64url');
 const publication={...credentials,...roomIdentity,host:'Owner',day:Math.floor(Date.now()/86_400_000)};
 assert.equal((await dir('followers',{...publication,handles:[handle]})).status,200);
 if(listed){
  assert.equal((await dir('listing',{...credentials,...roomIdentity,listed,title:'A page',description:'Kept for friends',host:'Owner'})).status,200);
 }
 const keeperSession=randomBytes(32).toString('base64url');
 await f.join(owner,'viewer','keeper',keeperSession);
 await f.leave('owner');
 const post=(fields={})=>dir('request',{name:'Friend',message:'',...identityOwner.request(),...fields});
 if(listed){
  assert.equal((await f.listed())[0].held,true);
  for(let i=0;i<24;i++)assert.equal((await post()).data.status,'pending');
  assert.equal((await post()).status,400);
 }else{
  assert.equal((await post()).status,400);
 }
 const known=listed?{followerHandles:[handle]}:{handle};
 const form=identityOwner.request();
 const {data:receipt}=await post({...known,...form});
 assert.equal(receipt.status,'approved');
 assert.deepEqual((await post({...known,...form})).data,receipt);
 const status=await dir('status',receipt);
 assert.equal(status.data.followerGrant,true);
 const visitorSession=form.viewerSessionKey,otherSession=randomBytes(32).toString('base64url');
 await assert.rejects(client.readPageEpoch(p.roomId,receipt.token,f.options,otherSession),{status:403});
 const wrongTicket=await f.http({roomId:p.roomId,sourceKey:p.sourceKey,profile:owner.profile,roomChatVersion:1,token:receipt.token,
  forwarding:true,viewerSessionKey:otherSession},'/api/socket-ticket');
 assert.equal(wrongTicket.status,403);
 const access=await client.readPageEpoch(p.roomId,receipt.token,f.options,visitorSession);
 await f.join(access,'viewer','accepted-follower',visitorSession);
 await f.join(owner,'host','owner-returned');
 assert.equal((await dir('followers',{...publication,handles:[]})).status,200);
 await assert.rejects(client.readPageEpoch(p.roomId,receipt.token,f.options,visitorSession),{status:403});
 assert.equal((await dir('followers',{...publication,handles:[handle]})).status,200);
 await assert.rejects(client.readPageEpoch(p.roomId,receipt.token,f.options,visitorSession),{status:403});
});

for(const legacy of [false,true])test(`lasting page renews a ${legacy?'legacy inline':'stored'} follower publication only until its deadline`,async()=>{
 const clock=Date.UTC(2026,11,2,12),day=Math.floor(clock/86_400_000),f=cloud({rawForms:true,clock});
 const p=await identity(),person=syntheticFollowOwner(),handle=randomBytes(8).toString('base64url');
 const page=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
 await f.join(page,'host','owner');
 const directory=(action,fields={})=>f.http({action,roomId:p.roomId,...fields},'/api/directory');
 const publication={...person.identity(p.roomId),host:'Ada',day,handles:[handle],hostToken:page.hostToken};
 assert.equal((await directory('followers',publication)).status,200);
 const durable=f.rows.get(pageDirectoryKey(p.roomId)).data;
 assert.equal(durable.directoryIdentity.person,publication.person);
 assert.equal(JSON.stringify(durable).includes(handle),false);
 const followersKey=pageFollowersKey(p.roomId),deadline=(day+2)*86_400_000;
 assert.equal(f.rows.get(followersKey).expiresAtMs,deadline);
 const session=randomBytes(32).toString('base64url');
 await f.join(page,'viewer','keeper-original',session);
 if(legacy){
  // Previously the publication appeared only on the live transport item.
  f.rows.delete(followersKey);
  const current=f.rows.get(pageDirectoryKey(p.roomId)).data;
  delete current.directoryIdentity;
  delete current.followersStored;
  const pointer=f.rows.get('NOTE#FOLLOW#'+createHash('sha256').update(handle).digest('hex'));
  pointer.data.rooms[0].untilMs=page.expiresAtMs;
 }
 f.advance(ROOM_LIFETIME_MS+1);
 const renewed=await client.readPageEpoch(p.roomId,page.viewerToken,f.options,session);
 await f.join(renewed,'viewer','keeper-renewed',session);
 assert.equal(f.rows.get(followersKey).expiresAtMs,deadline);
 const followed=await f.http({action:'followed',handles:[handle]},'/api/directory');
 assert.equal(followed.data.rooms[0].held,true);
 assert.equal((await directory('request',{name:'Follower',message:'',handle,...person.request()})).data.status,'approved');
 f.advance(deadline-clock-ROOM_LIFETIME_MS-1);
 assert.equal(f.rows.has(followersKey),true,'model delayed DynamoDB TTL cleanup');
 assert.deepEqual((await f.http({action:'followed',handles:[handle]},'/api/directory')).data.rooms,[]);
 assert.equal((await directory('request',{name:'Follower',message:'',handle,...person.request()})).status,400);
});

test('local following lookup and a held page recover after restart from the expiring publication record',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'same-end-followers-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const stateFile=join(dir,'control.json'),p=await identity(),person=syntheticFollowOwner(),handle=randomBytes(8).toString('base64url');
 const session=randomBytes(32).toString('base64url');
 let service,base;
 const options={fetch:(path,init)=>fetch(base+path,init)};
 async function start(){
  service=createControlServer({stateFile,testMode:true,createSecret:secret,iceServers:[]});
  await new Promise((resolve,reject)=>service.server.once('error',reject).listen(0,'127.0.0.1',resolve));
  base='http://127.0.0.1:'+service.server.address().port;
 }
 t.after(async()=>{if(service?.server.listening)await service.close();});
 const act=async(action,fields={})=>{
  const response=await options.fetch('/api/directory',{method:'POST',body:JSON.stringify({action,...(action==='followed'?{}:{roomId:p.roomId}),...fields})});
  return {status:response.status,data:await response.json()};
 };
 const connect=(page,token,sessionKey)=>new Promise((resolve,reject)=>{
  const ws=new WebSocket(base.replace('http:','ws:')+'/signal');
  ws.once('error',reject);
  ws.once('open',()=>ws.send(JSON.stringify({type:'auth',roomId:p.roomId,sourceKey:p.sourceKey,token,profile:page.profile,
   forwarding:true,roomChatVersion:1,...(sessionKey?{viewerSessionKey:sessionKey}:{})})));
  ws.once('message',raw=>resolve(JSON.parse(raw)));
 });
 await start();
 const page=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,options);
 assert.equal((await connect(page,page.hostToken)).role,'host');
 const publication={...person.identity(p.roomId),host:'Ada',day:Math.floor(Date.now()/86_400_000),handles:[handle],hostToken:page.hostToken};
 assert.equal((await act('followers',publication)).status,200);
 assert.equal((await connect(page,page.viewerToken,session)).role,'viewer');
 const persisted=localPageStore(stateFile,secret);
 assert.equal(JSON.stringify(persisted.get(pageDirectoryKey(p.roomId)).data).includes(handle),false);
 assert.deepEqual(persisted.get(pageFollowersKey(p.roomId)).data.handles,[handle]);
 await service.close();
 await start();
 // Recovery uses the ordinary page lookup and socket protocol.
 const reentry=await client.readPageEpoch(p.roomId,page.viewerToken,options,session);
 assert.equal((await connect(reentry,page.viewerToken,session)).role,'viewer');
 const cards=(await act('followed',{handles:[handle]})).data.rooms;
 assert.equal(cards.length,1);assert.equal(cards[0].held,true);
 const form=person.request(),request=await act('request',{name:'Follower',message:'',handle,...form});
 assert.equal(request.data.status,'approved');
 const token=request.data.token,wrongSession=randomBytes(32).toString('base64url');
 await assert.rejects(client.readPageEpoch(p.roomId,token,options,wrongSession),{status:403});
 assert.equal((await connect(page,token,wrongSession)).type,'error');
 assert.equal((await connect(page,token,form.viewerSessionKey)).role,'viewer');
 assert.equal((await connect(page,page.hostToken)).role,'host');
 assert.equal((await act('followers',{...publication,handles:[]})).status,200);
 assert.equal(localPageStore(stateFile,secret).get(pageFollowersKey(p.roomId)),undefined);
 await service.close();
 await start();
 assert.deepEqual((await act('followed',{handles:[handle]})).data.rooms,[]);
});

test('pairing is owner-only, private, short-lived, separate from invitations and bound at socket admission',async()=>{
 const disconnected=[],f=cloud({rawForms:true,disconnect:async id=>disconnected.push(id)}),p=await identity();
 const owner=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
 await f.join(owner,'host','host');
 const dir=(action,fields={})=>f.http({action,roomId:p.roomId,hostToken:owner.hostToken,...fields},'/api/directory');
 const open=(token,session)=>client.readPageEpoch(p.roomId,token,f.options,session);
 const sessions=[randomBytes(32).toString('base64url'),randomBytes(32).toString('base64url')];
 const denied={status:403,code:'link-unavailable'};
 for(const action of ['pair-create','pair-list','pair-revoke']){
  assert.equal((await dir(action,{hostToken:owner.viewerToken})).status,400);
  assert.equal((await dir(action,{extra:true})).status,400);
 }
 const expired=(await dir('pair-create')).data;
 f.advance(600000);
 await assert.rejects(open(expired.token,sessions[0]),denied);
 assert.deepEqual((await dir('pair-list')).data,{devices:[]});
 const obsolete=(await dir('pair-create')).data;
 const {token,deviceId,untilMs}=(await dir('pair-create')).data;
 assert.match(deviceId,/^[0-9a-f]{24}$/);
 await assert.rejects(open(obsolete.token,sessions[0]),denied);
 await assert.rejects(open(token),{status:403});
 assert.deepEqual((await dir('pair-list')).data,{devices:[{deviceId,untilMs}]});
 assert.deepEqual(await f.listed(),[]);
 const viewers=await Promise.all(sessions.map(session=>open(token,session)));
 for(const viewer of viewers){
  assert.equal(viewer.deviceId,deviceId);
  assert.equal(viewer.hostToken,undefined);
  assert.equal(viewer.ownerInvite,undefined);
  assert.equal(viewer.registration,undefined);
 }
 const auth=await Promise.all(viewers.map((viewer,i)=>f.prepareJoin(viewer,'viewer','device-'+i,sessions[i])));
 const results=await Promise.all(auth.map(ready=>ready()));
 assert.deepEqual(results.map(x=>x.statusCode).sort(),[200,403]);
 const win=results.findIndex(x=>x.statusCode===200),connection='device-'+win,session=sessions[win];
 const peerId=f.sent.find(([id,frame])=>id===connection&&frame.type==='welcome')[1].selfId;
 assert.deepEqual((await dir('pair-list')).data,{devices:[{deviceId,peerId}]});
 assert.equal((await dir('pair-revoke',{deviceId,pendingOnly:true})).data.removed,false);
 await assert.rejects(open(token,sessions[1-win]),denied);
 for(const action of ['direct-create','pair-list','pair-create','invite-create','follow-owner','pair-revoke']){
  const data=action==='follow-owner'?{invitation:token}:{token};
  assert.equal((await dir(action,{hostToken:undefined,...data,viewerSessionKey:session})).status,400);
 }
 const state=f.rows.get(pageDirectoryKey(p.roomId)).data;
 assert.ok(!JSON.stringify(state).includes(token));
 assert.ok(!JSON.stringify(state).includes(session));
 assert.equal(state.invites,undefined);
 const guest=(await dir('invite-create')).data.token;
 await f.join(await open(guest,sessions[1-win]),'viewer','guest',sessions[1-win]);
 assert.equal((await dir('direct-enable')).status,200);
 assert.equal((await dir('direct-create',{hostToken:undefined,token,viewerSessionKey:session})).status,400);
 assert.equal((await dir('direct-create',{hostToken:undefined,token:guest,viewerSessionKey:sessions[1-win]})).status,200);
 assert.deepEqual(await f.listed(),[]);
 f.advance(610000);
 assert.equal((await open(token,session)).deviceId,deviceId);
 assert.equal((await dir('pair-revoke',{deviceId})).data.removed,true);
 assert.ok(f.sent.some(([id,frame])=>id==='guest'&&frame.type==='peer-left'&&frame.id===peerId));
 assert.ok(f.sent.some(([id,frame])=>id===connection&&frame.type==='device-removed'));
 assert.equal(disconnected.at(-1),connection);
 await assert.rejects(open(token,session),denied);
 assert.equal((await f.ping(connection)).statusCode,403);
 assert.equal((await f.ping('guest')).statusCode,200);
 assert.equal((await open(guest,sessions[1-win])).ownerInvite,true);
 assert.deepEqual((await dir('pair-list')).data,{devices:[]});
});

test('a paired device can renew after a whole transport epoch and forget itself with the owner away',async()=>{
 const f=cloud({rawForms:true}),p=await identity();
 const owner=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
 await f.join(owner,'host','owner');
 const dir=(action,fields)=>f.http({action,roomId:p.roomId,...fields},'/api/directory');
 const {token,deviceId}=(await dir('pair-create',{hostToken:owner.hostToken})).data;
 const viewerSessionKey=randomBytes(32).toString('base64url');
 const open=()=>client.readPageEpoch(p.roomId,token,f.options,viewerSessionKey);
 await f.join(await open(),'viewer','edge',viewerSessionKey);
 await f.leave('owner');await f.leave('edge');
 f.advance(ROOM_LIFETIME_MS+1000);
 assert.deepEqual(await f.listed(),[]);
 const fresh=await open();
 assert.ok(fresh.expiresAtMs>owner.expiresAtMs);
 assert.deepEqual(await f.listed(),[]);
 assert.equal(fresh.deviceId,deviceId);
 await f.join(fresh,'viewer','return',viewerSessionKey);
 assert.equal((await dir('pair-stop',{token,viewerSessionKey:'z'.repeat(43)})).status,403);
 assert.equal((await dir('pair-stop',{token,viewerSessionKey})).status,200);
 await assert.rejects(open(),{status:403,code:'link-unavailable'});
});

test('closing the code can race host departure and only cancels an unused link',async()=>{
 for(const bound of [false,true]){
  const f=cloud({rawForms:true}),p=await identity();
  const owner=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
  await f.join(owner,'host','owner');
  const dir=(action,fields)=>f.http({action,roomId:p.roomId,hostToken:owner.hostToken,...fields},'/api/directory');
  const {token,deviceId}=(await dir('pair-create')).data;
  const session=randomBytes(32).toString('base64url');
  const open=()=>client.readPageEpoch(p.roomId,token,f.options,session);
  const pending=await f.prepareJoin(await open(),'viewer','edge',session);
  if(bound)assert.equal((await pending()).statusCode,200);
  await f.leave('owner');
  assert.equal((await dir('pair-create')).status,400);
  assert.equal((await dir('pair-revoke',{deviceId,hostToken:token})).status,400);
  assert.equal((await dir('pair-revoke',{deviceId,pendingOnly:true})).data.removed,!bound);
  if(bound)assert.equal((await open()).deviceId,deviceId);
  else{
   assert.equal((await pending()).statusCode,403);
   await assert.rejects(open(),{code:'link-unavailable'});
  }
  assert.deepEqual(await f.listed(),[]);
 }
});

test('Unpair at Home works after the whole room connection expires without a prior Resume',async()=>{
 const f=cloud({rawForms:true}),p=await identity();
 const owner=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
 await f.join(owner,'host','owner');
 const dir=(action,fields)=>f.http({action,roomId:p.roomId,...fields},'/api/directory');
 const {token}=(await dir('pair-create',{hostToken:owner.hostToken})).data;
 const viewerSessionKey=randomBytes(32).toString('base64url');
 const open=()=>client.readPageEpoch(p.roomId,token,f.options,viewerSessionKey);
 await f.join(await open(),'viewer','edge',viewerSessionKey);
 await f.leave('edge');await f.leave('owner');
 f.advance(ROOM_LIFETIME_MS+1000);
 assert.equal((await dir('pair-stop',{token:owner.viewerToken,viewerSessionKey})).status,403);
 assert.equal((await dir('pair-stop',{token,viewerSessionKey:randomBytes(32).toString('base64url')})).status,403);
 assert.equal((await dir('pair-stop',{token,viewerSessionKey})).data.removed,true);
 await assert.rejects(open(),{code:'link-unavailable'});
 assert.deepEqual(await f.listed(),[]);
});

test('a listed page publishes no pairing credentials and removing its listing hides it while the device stays',async()=>{
 const f=cloud(),p=await identity();
 const owner=await client.openPageEpoch(p.sourceKey,p.privateKey,p.manifest,f.options);
 await f.join(owner,'host','owner');
 const dir=(action,fields={})=>f.http({action,roomId:p.roomId,hostToken:owner.hostToken,...fields},'/api/directory');
 assert.equal((await dir('listing',{listed:true,title:'Public room',description:'Films',host:'Owner',openDirect:true})).status,200);
 const {token,deviceId}=(await dir('pair-create')).data;
 const session=randomBytes(32).toString('base64url');
 const check=async()=>{
  const rows=await f.listed();assert.equal(rows.length,1);assert.equal(rows[0].title,'Public room');
  const text=JSON.stringify(rows);
  for(const secret of [token,deviceId,session,owner.hostToken,'viewerToken','deviceId','devices','sessionHash','untilMs'])
   assert.equal(text.includes(secret),false);
 };
 await check();
 const open=()=>client.readPageEpoch(p.roomId,token,f.options,session);
 await f.join(await open(),'viewer','paired',session);
 await check();await f.leave('owner');await check();
 assert.equal((await f.listed())[0].held,true);
 await f.join(owner,'host','owner-returns');
 assert.equal((await dir('listing',{listed:false})).status,200);
 await f.leave('owner-returns');
 assert.equal((await f.ping('paired')).statusCode,200);
 assert.deepEqual(await f.listed(),[]);
 assert.equal((await open()).deviceId,deviceId);
});
