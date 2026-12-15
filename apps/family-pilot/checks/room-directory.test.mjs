import {syntheticFollowOwner,signedDirectory} from './follow-request-fixture.mjs';
import {createECDH,generateKeyPairSync,sign,createHash,randomBytes} from 'node:crypto';import canonicalize from 'canonicalize';import {validatePublisherRecord} from '../publisher-contract.mjs';import test from 'node:test';import assert from 'node:assert/strict';import {makeAdapter} from '../infra/aws-control.mjs';
import {membershipRefreshFrames,welcomeFrames} from '../infra/membership-frames.mjs';
import {makeRoomMembershipStore} from '../infra/room-membership-store.mjs';
import {CHAT_ROOM_PROFILE} from '../room-profile.mjs';
const sourceKey='A'.repeat(43),origin='https://example.lambda-url.eu-west-2.on.aws',secret='S'.repeat(43);
function fixture(options={}){const owner=syntheticFollowOwner(),forms=signedDirectory(owner);let time=options.clock??Date.now(),hook,postHook;const db=new Map(),sent=[],disconnected=[];const store={async *listedRoomKeys(){yield [...db.entries()].filter(([,row])=>row.listedDirectory).map(([key])=>key)},async get(k){const row=structuredClone(db.get(k)||null);await options.onGet?.(k);return row},async transact(ops){if(hook)await hook(ops);if(ops.some(o=>(db.get(o.key)?.version)!==o.expected))return false;for(const o of ops)if(o.check)continue;else if(o.remove)db.delete(o.key);else db.set(o.key,{version:(o.expected??0)+1,data:structuredClone(o.data),listedDirectory:o.listedDirectory,expiresAtMs:o.expiresAtMs});return true}};const run=makeAdapter({store,secret,...options.adapter,signalUrl:'wss://example.execute-api.eu-west-2.amazonaws.com/pilot',post:async(id,data)=>{const value=JSON.parse(data);if(postHook)await postHook(id,value);sent.push([id,value])},disconnect:async id=>disconnected.push(id),readAsset:async()=>'<html></html>',now:()=>time});const http=async(path,body,extra={})=>{const result=await run({rawPath:path,requestContext:{domainName:new URL(origin).host,http:{method:body?'POST':'GET',...(options.sourceIp?{sourceIp:options.sourceIp}:{})}},headers:{origin,...extra},...(body?{body:JSON.stringify(path==='/api/directory'&&!options.rawForms?forms.complete(body):body)}:{})});if(path==='/api/directory'&&body)forms.remember(body,JSON.parse(result.body));return result};const create=async()=>{const r=await http('/api/rooms',{sourceKey},{'x-create-key':secret});return JSON.parse(r.body)};const ticket=async(room,token)=>{const r=await http('/api/socket-ticket',{roomId:room.roomId,token,sourceKey,forwarding:true,viewerSessionKey:forms.viewerSessionKey(token)});return JSON.parse(r.body).ticket};const connect=async(id,t)=>run({requestContext:{routeKey:'$connect',connectionId:id},headers:{origin,'sec-websocket-protocol':`semk2, ${t}`}});const message=async(id,m)=>run({requestContext:{routeKey:'$default',connectionId:id},body:JSON.stringify(m)});const auth=(id,r,t)=>message(id,{type:'auth',roomId:r.roomId,token:t,sourceKey,forwarding:true});return {store,db,sent,disconnected,run,http,create,ticket,connect,message,auth,requestSession:forms.viewerSessionKey,setHook:x=>hook=x,setPostHook:x=>postHook=x,advance:ms=>time+=ms,setTime:t=>time=t}}

const data=r=>JSON.parse(r.body);
const hostAction=(f,r,action,fields={})=>f.http('/api/directory',{action,roomId:r.roomId,hostToken:r.hostToken,...fields});
async function unlock(f,r){assert.equal((await hostAction(f,r,'undertakings',{ownContent:true})).statusCode,200);}
async function newInvite(f,r){const result=await hostAction(f,r,'invite-create');assert.equal(result.statusCode,200);return data(result).token;}
// An 8 × 8 synthetic grayscale JPEG with a JFIF application segment.
const jpegCover='/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABIMDRANCxIQDhAUExIVGywdGxgYGzYnKSAsQDlEQz85Pj1HUGZXR0thTT0+WXlaYWltcnNyRVV9hnxvhWZwcm7/wAALCAAIAAgBAREA/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/9oACAEBAAA/ANCv/9k=';
const sanitizedCover=Buffer.concat([Buffer.from(jpegCover,'base64').subarray(0,2),Buffer.from(jpegCover,'base64').subarray(20)]);
const listingFields={listed:true,title:'Public programme',description:'A programme test',host:'Host',openDirect:true};

async function coverFixture({profile,...options}={}){
 const f=fixture({adapter:{additionalFrontendOrigins:['https://sameend.com']},...options});
 const r=profile?data(await f.http('/api/rooms',{sourceKey,profile},{'x-create-key':secret})):await f.create();
 const connectMember=async (id,token)=>{
  const fields={roomId:r.roomId,sourceKey,forwarding:true,token,...(profile?{profile,roomChatVersion:1}:{})};
  const {ticket}=data(await f.http('/api/socket-ticket',{...fields,viewerSessionKey:f.requestSession(token)}));
  assert.equal((await f.connect(id,ticket)).statusCode,200);
  assert.equal((await f.message(id,{type:'auth',...fields})).statusCode,200);
 };
 await connectMember('host',r.hostToken);
 await unlock(f,r);
 const coverKey=`DIRECTORY-COVER#${r.roomId}`;
 const action=(action,fields={})=>f.http('/api/directory',{action,roomId:r.roomId,hostToken:r.hostToken,...fields});
 const publish=({generation,coverRevision},fields={})=>f.http('/api/directory-cover',{action:'cover-publish',roomId:r.roomId,
  hostToken:r.hostToken,generation,previousRevision:coverRevision??null,jpegBase64:jpegCover,...fields});
 const coverRequest=(revision,headers={})=>f.run({rawPath:'/api/directory-cover',queryStringParameters:{roomId:r.roomId,revision},
  headers,requestContext:{domainName:new URL(origin).host,http:{method:'GET'}}});
 const rooms=async()=>data(await f.http('/api/directory')).rooms;
 return {f,r,coverKey,action,publish,coverRequest,rooms,connectMember};
}

test('closing a room blocks directory entry and all stages of new socket admission',async()=>{
 const ownerKey='W'.repeat(43);
 const {f,r,action,publish,coverRequest,rooms}=await coverFixture({adapter:{ownerKey}});
 const {cover}=data(await action('listing',{...listingFields,coverEnabled:true}));
 const {coverRevision}=data(await publish(cover));
 assert.equal((await rooms())[0].share,undefined);
 const invitation=await newInvite(f,r);
 assert.equal((await coverRequest(coverRevision)).statusCode,200);
 const olderTicket=await f.ticket(r,invitation),pendingTicket=await f.ticket(r,invitation);
 assert(olderTicket&&pendingTicket);
 assert.equal((await f.connect('pending-viewer',pendingTicket)).statusCode,200);
 const change=closed=>action('owner-room',{ownerKey,off:closed,closed});
 const ticket=()=>f.http('/api/socket-ticket',{roomId:r.roomId,sourceKey,token:r.viewerToken,forwarding:true});
 f.setHook(async ops=>{
  if(!ops.some(op=>op.key.startsWith('TICKET#')&&!op.remove))return;
  f.setHook(null);
  assert.equal((await change(true)).statusCode,200);
 });
 const denied=await ticket();
 assert.equal(denied.statusCode,403,'a closure racing the ticket transaction prevents issuance');
 assert.match(data(denied).error,/closed by the site owner/);
 assert.equal((await f.connect('old-ticket-viewer',olderTicket)).statusCode,403);
 assert.equal((await f.auth('pending-viewer',r,invitation)).statusCode,403);
 assert.equal(f.sent.some(([id,m])=>id==='pending-viewer'&&m.type==='welcome'),false);
 assert.equal((await f.message('host',{type:'ping'})).statusCode,200,'already admitted sockets continue');
 assert.equal((await coverRequest(coverRevision)).statusCode,404);
 for(const step of ['direct-resolve','cover-status','request']){
  const result=await action(step,{token:invitation,name:'Guest',message:''});
  assert.equal(result.statusCode,403);
  assert.match(data(result).error,/closed by the site owner/);
 }
 assert.deepEqual(await rooms(),[]);
 assert.equal((await change(false)).statusCode,200);
 assert.equal((await ticket()).statusCode,200);
 assert.equal((await coverRequest(coverRevision)).statusCode,200);
});

test('refusing the proven owner suppresses public and follower publication and planned rooms',async()=>{
 const ownerKey='W'.repeat(43),day=20_000,dayMs=86_400_000;
 const {f,r,action,rooms}=await coverFixture({profile:CHAT_ROOM_PROFILE,clock:day*dayMs,adapter:{ownerKey}});
 const {person,personSeal,proof,privateKey}=ownerPerson();
 const identity={person,personSeal,personProof:proof(r.roomId)};
 const handle=randomBytes(8).toString('base64url');
 const publication={...identity,host:'Host',day,handles:[handle]};
 const followed=async()=>data(await f.http('/api/directory',{action:'followed',handles:[handle]})).rooms;
 const plan={id:'p'.repeat(16),person,host:'Host',title:'Film night',atMs:day*dayMs+3_600_000};
 plan.proof=sign(null,Buffer.from(JSON.stringify(['same-end-plan-v1',plan.id,person,plan.host,plan.title,plan.atMs])),privateKey).toString('base64url');
 const sendPlan=()=>f.http('/api/directory',{action:'plan',plan});
 assert.equal((await sendPlan()).statusCode,200);
 assert.equal((await action('followers',publication)).statusCode,200);
 assert.equal((await followed()).length,1);
 assert.equal((await action('listing',{...listingFields,...identity})).statusCode,200);
 const refuse=refused=>action('owner-key',{ownerKey,person,refused});
 assert.equal((await refuse(true)).statusCode,200);
 assert.deepEqual(await rooms(),[]);
 assert.deepEqual(data(await f.http('/api/directory')).plans,[]);
 assert.equal((await sendPlan()).statusCode,400);
 assert.equal((await action('followers',publication)).statusCode,400);
 assert.equal((await action('listing',listingFields)).statusCode,400,'omitting a proven owner does not evade the switch');
 assert.equal((await action('listing',{listed:false})).statusCode,200,'the host can withdraw a listing');
 assert.deepEqual(await followed(),[],'a refused key cannot be discovered from a saved follower handle');
 assert.equal((await action('listing',listingFields)).statusCode,400,'unlisting does not forget the refused key');
 assert.equal((await action('followers',{handles:[]})).statusCode,200,'the host can withdraw a follower publication');
 assert.equal((await refuse(false)).statusCode,200);
 assert.equal((await action('listing',{...listingFields,...identity})).statusCode,200);
 assert.equal((await rooms()).length,1);
 assert.deepEqual(data(await f.http('/api/directory')).plans,[plan]);
});

test('a listed room stays text-only until the host permits a bounded directory cover',async()=>{
 const reads=[];
 const {f,r,coverKey,action,publish,coverRequest,rooms}=await coverFixture({onGet:key=>reads.push(key)});
 const config=data(await f.http('/api/config'));
 assert.equal(config.directoryCover,1);
 assert.equal(config.report,1);
 assert.equal(config.ownerPage,undefined);
 assert.equal((await action('cover-settings',{enabled:true})).statusCode,400,'unlisted rooms cannot opt in');
 await action('listing',listingFields);
 const disabled=data(await action('cover-status'));
 assert.deepEqual(disabled,{enabled:false,generation:0});
 assert.equal((await publish(disabled)).statusCode,400);
 assert.equal((await rooms())[0].coverRevision,undefined);
 assert.equal((await action('cover-status',{hostToken:r.viewerToken})).statusCode,400);

 const enabled=data(await action('listing',{...listingFields,coverEnabled:true})).cover;
 assert.equal(enabled.enabled,true);
 assert.equal((await publish(enabled,{hostToken:r.viewerToken})).statusCode,400);
 const oversized=Buffer.from(jpegCover,'base64');
 oversized.writeUInt16BE(321,oversized.indexOf(Buffer.from([0xff,0xc0]))+7);
 for(const invalid of ['https://external.example/cover.jpg',jpegCover+'=',oversized.toString('base64'),
  Buffer.concat([sanitizedCover,Buffer.from('trailing text')]).toString('base64'),'A'.repeat(43700)]){
  assert.equal((await publish(enabled,{jpegBase64:invalid})).statusCode,400);
 }
 assert.equal((await publish(enabled,{jpegBase64:'A'.repeat(50000)})).statusCode,413);
 assert.equal((await f.http('/api/directory',{action:'request',roomId:r.roomId,message:'A'.repeat(3000)})).statusCode,413);
 assert.equal(f.db.has(coverKey),false);

 const published=data(await publish(enabled));
 assert.match(published.coverRevision,/^[A-Za-z0-9_-]{22}$/);
 const stored=f.db.get(coverKey);
 assert.equal(stored.expiresAtMs,r.expiresAtMs);
 assert.deepEqual(Buffer.from(stored.data.jpegBase64,'base64'),sanitizedCover);
 reads.length=0;
 const [publicRoom]=await rooms();
 assert.equal(publicRoom.coverRevision,published.coverRevision);
 assert.equal('directoryCover' in publicRoom,false);
 assert.equal('jpegBase64' in publicRoom,false);
 assert.equal(reads.includes(coverKey),false,'directory list must never read bytes');
 const image=await coverRequest(published.coverRevision,{origin:'https://sameend.com'});
 assert.equal(image.statusCode,200);
 assert.equal(image.headers['Content-Type'],'image/jpeg');
 assert.equal(image.headers['Cache-Control'],'no-store');
 assert.equal(image.headers['Access-Control-Allow-Origin'],'https://sameend.com');
 assert.equal(image.isBase64Encoded,true);
 assert.deepEqual(Buffer.from(image.body,'base64'),sanitizedCover);
 assert.equal((await coverRequest(published.coverRevision)).statusCode,200,'public fetch without an Origin');
 assert.equal((await coverRequest(published.coverRevision,{origin:'https://evil.example'})).statusCode,403);
 const preflight=await f.run({rawPath:'/api/directory-cover',requestContext:{domainName:new URL(origin).host,http:{method:'OPTIONS'}},
  headers:{origin:'https://sameend.com','access-control-request-method':'POST','access-control-request-headers':'content-type'}});
 assert.equal(preflight.statusCode,204);
});

test('an ask-first listing retains a separately enabled public cover',async()=>{
 const {action,publish,coverRequest,rooms}=await coverFixture();
 const listed=data(await action('listing',{...listingFields,openDirect:false,coverEnabled:true}));
 assert.equal(listed.direct,false);
 assert.equal(listed.cover.enabled,true);
 const photo=data(await publish(listed.cover));
 const [card]=await rooms();
 assert.equal(card.share,undefined);
 assert.equal(card.coverRevision,photo.coverRevision);
 assert.equal((await coverRequest(card.coverRevision)).statusCode,200);
});

test('directory cover replacement rejects a delayed write and expires the previous URL',async()=>{
 const {f,coverKey,action,publish,coverRequest,rooms}=await coverFixture();
 const enabled=data(await action('listing',{...listingFields,coverEnabled:true})).cover;
 const initial=data(await publish(enabled));
 let release,seen;
 const block=new Promise(resolve=>release=resolve),arrived=new Promise(resolve=>seen=resolve);
 let paused=false;
 f.setHook(async writes=>{
  if(paused||!writes.some(write=>write.key===coverKey))return;
  paused=true;seen();await block;
 });
 const older=publish(initial);
 await arrived;
 let newer;
 try{newer=data(await publish(initial));}finally{release();}
 assert.equal((await older).statusCode,400);
 assert.equal((await rooms())[0].coverRevision,newer.coverRevision);
 assert.equal((await coverRequest(initial.coverRevision)).statusCode,404);
 assert.equal((await coverRequest(newer.coverRevision)).statusCode,200);
 assert.equal(f.db.get(coverKey).version,2);
});

test('unlisting and opting out revoke bytes while shared-link and expiry checks gate every fetch',async()=>{
 let releaseRead,sawRead,readBarrier;
 const {f,r,coverKey,action,publish,coverRequest,rooms}=await coverFixture({onGet:async key=>{
  if(!readBarrier||key!==coverKey)return;
  sawRead();await readBarrier;
 }});
 const authorised=data(await action('listing',{...listingFields,coverEnabled:true})).cover;
 const first=data(await publish(authorised));
 const arrived=new Promise(resolve=>sawRead=resolve);
 readBarrier=new Promise(resolve=>releaseRead=resolve);
 const pendingRead=coverRequest(first.coverRevision);
 await arrived;
 try{assert.equal((await action('cover-settings',{enabled:false})).statusCode,200);}finally{releaseRead();}
 assert.equal((await pendingRead).statusCode,404);
 assert.equal(f.db.has(coverKey),false);
 assert.equal((await rooms())[0].coverRevision,undefined);

 const restored=data(await action('cover-settings',{enabled:true}));
 assert.notEqual(restored.generation,authorised.generation);
 assert.equal((await publish(authorised)).statusCode,400);
 const second=data(await publish(restored));
 await action('direct-revoke');
 assert.equal((await coverRequest(second.coverRevision)).statusCode,404);
 assert.equal(f.db.has(coverKey),false);
 await action('direct-enable');
 assert.equal(data(await action('cover-status')).enabled,false);
 assert.equal((await publish(restored)).statusCode,400);

 const third=data(await publish(data(await action('cover-settings',{enabled:true}))));
 await action('listing',{listed:false});
 assert.deepEqual(await rooms(),[]);
 assert.equal(f.db.has(coverKey),false);
 assert.equal((await coverRequest(third.coverRevision)).statusCode,404);
 await action('listing',listingFields);
 assert.equal(data(await action('cover-status')).enabled,false);

 const final=data(await publish(data(await action('cover-settings',{enabled:true}))));
 f.setTime(r.expiresAtMs);
 assert.equal((await coverRequest(final.coverRevision)).statusCode,404);
 assert.deepEqual(await rooms(),[]);
 assert.equal(f.db.get(coverKey).expiresAtMs,r.expiresAtMs,'the store TTL is the room expiry');
});

test('an in-flight first cover cannot reappear when the host unlists and relists',async()=>{
 const {f,coverKey,action,publish,rooms}=await coverFixture();
 const enabled=data(await action('listing',{...listingFields,coverEnabled:true})).cover;
 let release,seen;
 const block=new Promise(resolve=>release=resolve),arrived=new Promise(resolve=>seen=resolve);
 f.setHook(async writes=>{if(writes.some(write=>write.key===coverKey)){seen();await block;}});
 const old=publish(enabled);
 await arrived;
 let relisted;
 try {
  assert.equal((await action('listing',{listed:false})).statusCode,200);
  relisted=data(await action('listing',{...listingFields,coverEnabled:true})).cover;
 } finally {release();}
 assert.equal((await old).statusCode,400);
 assert.notEqual(relisted.generation,enabled.generation);
 assert.equal(f.db.has(coverKey),false);
 assert.equal((await rooms())[0].coverRevision,undefined);
});

test('the cover sees the inline host in a paged room and remains available when the host is away',async()=>{
 const {f,r,coverKey,action,publish,coverRequest,rooms,connectMember}=await coverFixture({profile:CHAT_ROOM_PROFILE});
 const key=`ROOM#${r.roomId}`,membership=makeRoomMembershipStore(f.store),room=await membership.get(key,r.roomId);
 const members={...room.data.members,...Object.fromEntries(Array.from({length:35},(_,i)=>[`guest-${i}`,{id:`guest-${i}`,role:'viewer',ready:true}]))};
 const {root,writes}=membership.split(room,{...room.data,members});
 assert.equal(await f.store.transact([{key,expected:room.version,data:root,expiresAtMs:root.expiresAtMs},...writes]),true);
 const storedRoom=f.db.get(`ROOM#${r.roomId}`).data;
 assert.equal(storedRoom.membershipStorage.members,1);
 assert.equal(storedRoom.members.host.role,'host');
 assert.equal(storedRoom.members.host.ready,true);
 const sharing=async (state,sequence)=>assert.equal((await f.message('host',{type:'room-sharing',state,sequence})).statusCode,200);
 await sharing('active',1);
 const enabled=data(await action('listing',{...listingFields,coverEnabled:true})).cover;
 const {coverRevision}=data(await publish(enabled));
 assert.equal((await coverRequest(coverRevision)).statusCode,200);
 await sharing('stopped',2);
 assert.equal((await coverRequest(coverRevision)).statusCode,200);
 assert.equal((await rooms())[0].coverRevision,coverRevision);
 await f.run({requestContext:{routeKey:'$disconnect',connectionId:'host'}});
 assert.equal((await coverRequest(coverRevision)).statusCode,200);
 const {rooms:[away]}=data(await f.run({rawPath:'/api/directory',queryStringParameters:{includeAway:'1'},
  requestContext:{domainName:new URL(origin).host,http:{method:'GET'}}}));
 assert.equal(away.availability,'host-away');
 assert.equal(away.coverRevision,coverRevision);
 assert.equal((await action('listing',{listed:false})).statusCode,200);
 assert.equal(f.db.has(coverKey),false);
 assert.equal((await coverRequest(coverRevision)).statusCode,404);
});

test('directory private listing and approved invitation end-to-end',async()=>{
 const f=fixture(),r=await f.create();await f.connect('host',await f.ticket(r,r.hostToken));await f.auth('host',r,r.hostToken);await unlock(f,r);
 const action=(a,extra={})=>f.http('/api/directory',{action:a,roomId:r.roomId,...extra});
 assert.deepEqual(data(await f.http('/api/directory')).rooms,[]);
 const listing={listed:true,title:'Friends',description:'An evening together',host:'Ez',openDirect:true};
 assert.equal((await action('listing',{...listing,hostToken:r.viewerToken})).statusCode,400);
 assert.equal((await action('listing',{...listing,hostToken:r.hostToken})).statusCode,200);
 const publicRoom=data(await f.http('/api/directory')).rooms[0];assert.deepEqual(Object.keys(publicRoom).sort(),['capacity','description','expiresAtMs','host','participants','person','personProof','personSeal','roomId','title'].sort());
 const q=data(await action('request',{name:'Guest',message:'Hello'}));assert.equal(q.status,'pending');assert.equal(await f.ticket(r,q.token),undefined);
 assert.equal((await action('status',{id:q.id,token:'Z'.repeat(43)})).statusCode,400);
 assert.deepEqual(data(await action('status',{id:q.id,token:q.token})),{status:'pending'});
 assert.equal((await action('review',{id:q.id,decision:'approved',hostToken:r.viewerToken})).statusCode,400);
 const reviewed=data(await action('review',{id:q.id,decision:'approved',hostToken:r.hostToken}));assert.equal('tokenHash' in reviewed.requests[0],true);
 const result=data(await action('status',{id:q.id,token:q.token}));assert.equal(result.status,'approved');assert.equal(result.sourceKey,sourceKey);
 const ticket=await f.ticket(r,q.token);assert.ok(ticket);await f.connect('guest',ticket);assert.equal((await f.auth('guest',r,q.token)).statusCode,200);assert.equal(f.sent.find(([id,m])=>id==='guest'&&m.type==='welcome')[1].role,'viewer');
 await action('listing',{listed:false,hostToken:r.hostToken});assert.deepEqual(data(await f.http('/api/directory')).rooms,[]);assert.equal((await action('request',{name:'Hidden',message:''})).statusCode,400);
 f.advance(4*3600000+1);assert.equal((await action('status',{id:q.id,token:q.token})).statusCode,400);
});
test('declines, bounded requests, host departure and directory CORS',async()=>{
 const f=fixture(),r=await f.create();await f.connect('host',await f.ticket(r,r.hostToken));await f.auth('host',r,r.hostToken);await unlock(f,r);
 const action=(a,extra={})=>f.http('/api/directory',{action:a,roomId:r.roomId,...extra});
 await action('listing',{listed:true,title:'Room',description:'Description',host:'Host',hostToken:r.hostToken});
 const q=data(await action('request',{name:'Guest',message:''}));await action('review',{id:q.id,decision:'declined',hostToken:r.hostToken});assert.equal(await f.ticket(r,q.token),undefined);
 for(let i=0;i<24;i++)assert.equal((await action('request',{name:'Guest',message:''})).statusCode,200);assert.equal((await action('request',{name:'Guest',message:''})).statusCode,400);
 await f.run({requestContext:{routeKey:'$disconnect',connectionId:'host'}});assert.deepEqual(data(await f.http('/api/directory')).rooms,[]);
 const g=fixture({adapter:{additionalFrontendOrigins:['https://sameend.com']}}),event={rawPath:'/api/directory',requestContext:{domainName:new URL(origin).host,http:{method:'OPTIONS'}},headers:{origin:'https://sameend.com','access-control-request-method':'POST','access-control-request-headers':'content-type'}};
 assert.equal((await g.run(event)).statusCode,204);assert.equal((await g.run({...event,headers:{...event.headers,origin:'https://unknown.invalid'}})).statusCode,403);
});
test('revoking member links withdraws a listed room’s link-based requests and leaves live members connected',async()=>{
 const {f,r,action}=await coverFixture();
 await action('listing',listingFields);
 const token=data(await action('direct-create')).token;
 const request=(extra={})=>action('request',{name:'Guest',message:'',...extra});
 const ordinary=data(await request()),linked=data(await request({link:token}));
 const waiting=data(await request({name:'Waiting',link:token}));
 for(const receipt of [ordinary,linked])await action('review',{id:receipt.id,decision:'approved'});
 const live=await f.ticket(r,linked.token);
 assert.equal((await f.connect('viewer',live)).statusCode,200);
 assert.equal((await f.auth('viewer',r,linked.token)).statusCode,200);
 await action('direct-revoke');
 assert.equal((await action('status',{id:linked.id,token:linked.token})).statusCode,400);
 assert.equal((await action('status',{id:waiting.id,token:waiting.token})).statusCode,400);
 assert.equal(await f.ticket(r,linked.token),undefined);
 assert.ok(await f.ticket(r,ordinary.token));
 assert.equal((await action('request',{name:'New',message:'',link:token})).statusCode,400);
 assert.equal((await f.message('viewer',{type:'ping'})).statusCode,200);
});

test('one link is stable across repeated and concurrent preparation; revocation rotates it',async()=>{
 const f=fixture(),r=await f.create();await f.connect('host',await f.ticket(r,r.hostToken));await f.auth('host',r,r.hostToken);await unlock(f,r);
 const action=(action,extra={})=>f.http('/api/directory',{action,roomId:r.roomId,...extra});
 const first=data(await action('direct-create',{hostToken:r.hostToken})).token;
 const results=await Promise.all(Array.from({length:150},()=>action('direct-create',{hostToken:r.hostToken})));
 // Optimistic contention may return retry errors, but it cannot consume link slots.
 for(const result of results.filter(x=>x.statusCode===200))assert.equal(data(result).token,first);
 assert.equal((await action('direct-create',{token:first})).statusCode,400);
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
 assert.equal((await f.auth('host',r,r.hostToken)).statusCode,200);await unlock(f,r);
 const action=(action,fields={})=>f.http('/api/directory',{action,roomId:r.roomId,...fields});
 const {token}=data(await action('direct-create',{hostToken:r.hostToken}));

 f.setTime(r.expiresAtMs-1);
 assert.equal(data(await action('direct-resolve',{token})).code,'approval-needed');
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
test('a legacy member-link session can resume, with its own key, after the owner disables links',async()=>{
 const {f,r,action}=await coverFixture();
 const token=data(await action('direct-create')).token,viewerSessionKey='Y'.repeat(43);
 const digest=value=>createHash('sha256').update(value).digest('hex');
 f.db.get('ROOM#'+r.roomId).data.admittedViewerSessions=[{sessionHash:digest(viewerSessionKey),tokenHash:digest(token)}];
 assert.equal(data(await action('direct-resolve',{token})).code,'approval-needed');
 assert.equal((await action('direct-resolve',{token,viewerSessionKey})).statusCode,200);
 await action('direct-revoke');
 assert.equal((await action('direct-resolve',{token})).statusCode,400);
 assert.equal((await action('direct-resolve',{token,viewerSessionKey:'Z'.repeat(43)})).statusCode,400);
 assert.equal((await action('direct-resolve',{token,viewerSessionKey})).statusCode,200);
 const ticket=data(await f.http('/api/socket-ticket',{roomId:r.roomId,token,sourceKey,forwarding:true,viewerSessionKey})).ticket;
 assert.ok(ticket);assert.equal((await f.connect('resume',ticket)).statusCode,200);assert.equal((await f.auth('resume',r,token)).statusCode,200);
 assert.equal((await action('direct-create')).statusCode,400);
 await action('direct-enable');
 const next=data(await action('direct-create')).token;
 assert.notEqual(next,token);
 assert.equal(data(await action('direct-resolve',{token:next})).code,'approval-needed');
});
test('delayed create loses a race with owner disabling',async()=>{
 const f=fixture(),r=await f.create();await f.connect('host',await f.ticket(r,r.hostToken));await f.auth('host',r,r.hostToken);await unlock(f,r);
 const act=(action,extra={})=>f.http('/api/directory',{action,roomId:r.roomId,...extra});let release,started,delayed=false;const hold=new Promise(r=>release=r),seen=new Promise(r=>started=r);
 f.setHook(async ops=>{if(!delayed&&ops.some(op=>op.data?.directJoinHash)){delayed=true;started();await hold}});
 const pending=act('direct-create',{hostToken:r.hostToken});await seen;assert.equal((await act('direct-revoke',{hostToken:r.hostToken})).statusCode,200);release();assert.equal((await pending).statusCode,400);assert.equal(data(await act('direct-status',{hostToken:r.hostToken})).enabled,false);
});

test('an authenticated viewer can make a direct link after the room owner disconnects',async()=>{
 const f=fixture(),r=data(await f.http('/api/rooms',{sourceKey,profile:'semk2-room/1'},{'x-create-key':secret})),base={roomId:r.roomId,sourceKey,forwarding:true,profile:'semk2-room/1',roomChatVersion:1},session='Y'.repeat(43);
 for(const [id,token,viewerSessionKey] of [['host',r.hostToken,undefined],['viewer',r.viewerToken,session]]){const ticket=data(await f.http('/api/socket-ticket',{...base,token,...(viewerSessionKey?{viewerSessionKey}:{})})).ticket;assert(ticket);assert.equal((await f.connect(id,ticket)).statusCode,200);assert.equal((await f.message(id,{type:'auth',...base,token})).statusCode,200)}
 await unlock(f,r);
 assert.equal((await f.message('host',{type:'room-sharing',state:'active',sequence:1})).statusCode,200);
 await f.run({requestContext:{routeKey:'$disconnect',connectionId:'host'}});
 const create=await f.http('/api/directory',{action:'direct-create',roomId:r.roomId,token:r.viewerToken,viewerSessionKey:session});assert.equal(create.statusCode,200);const cap=data(create).token;
 const card=await f.http('/api/directory',{action:'direct-resolve',roomId:r.roomId,token:cap});
 assert.equal(card.statusCode,403);assert.equal(data(card).code,'approval-needed');
 await f.run({requestContext:{routeKey:'$disconnect',connectionId:'viewer'}});assert.equal((await f.http('/api/directory',{action:'direct-create',roomId:r.roomId,token:'invalid',viewerSessionKey:session})).statusCode,400);
});


test('legacy listing consent and grants cannot disclose or authorize room entry',async()=>{
 const {f,r,action,rooms}=await coverFixture();
 const prior='L'.repeat(43),row=f.db.get('ROOM#'+r.roomId).data;
 row.listedJoinHash=createHash('sha256').update(prior).digest('hex');
 row.listing={...listingFields,directConsent:true};
 f.db.get('ROOM#'+r.roomId).listedDirectory=true;
 assert.equal((await rooms())[0].share,undefined);
 assert.equal((await action('direct-resolve',{token:prior})).statusCode,400);
 assert.equal(await f.ticket(r,prior),undefined);
 assert.deepEqual(data(await action('listing',listingFields)),{saved:true,direct:false});
 const saved=f.db.get('ROOM#'+r.roomId).data;
 assert.equal(saved.listing.directConsent,undefined);assert.equal(saved.listedJoinHash,undefined);
});

test('a viewer cannot install a valid owner-signed publisher grant',async()=>{
 const owner=generateKeyPairSync('ed25519'),key=owner.publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('base64url');
 const f=fixture(),r=data(await f.http('/api/rooms',{sourceKey:key,profile:'semk2-room/1'},{'x-create-key':secret})),session='Y'.repeat(43);
 const base={roomId:r.roomId,sourceKey:key,forwarding:true,profile:'semk2-room/1',roomChatVersion:1,token:r.viewerToken};
 const ticket=data(await f.http('/api/socket-ticket',{...base,viewerSessionKey:session})).ticket;
 assert.equal((await f.connect('viewer',ticket)).statusCode,200);
 assert.equal((await f.message('viewer',{type:'auth',...base})).statusCode,200);
 const next=generateKeyPairSync('ed25519').publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('base64url');
 const issuedAtMs=Date.now(),grant={version:'semk2-publisher/1',roomId:r.roomId,member:createHash('sha256').update(session).digest('hex'),sourceKey:next,generation:1,action:'grant',issuedAtMs,expiresAtMs:issuedAtMs+60000};
 const signed={...grant,signature:sign(null,Buffer.from(canonicalize({domain:'same-end.publisher-authority.v1',record:grant})),owner.privateKey).toString('base64url')};
 validatePublisherRecord(signed,r.roomId,key,r.expiresAtMs);
 assert.notEqual((await f.message('viewer',{type:'publisher-authority',record:signed})).statusCode,200);
 assert(![...f.db.values()].some(x=>x.data?.publisherRegistry?.records?.[grant.member]));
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
 await f.auth('host',room,room.hostToken);await unlock(f,room);
 await action('listing',{listed:true,title:'Fixture',description:'Ready connections',host:'Host',hostToken:room.hostToken});
 for(let i=0;i<6;i++){
  const id=`viewer${i}`,invitation=await newInvite(f,room);
  await f.connect(id,await f.ticket(room,invitation));
  assert.equal((await f.auth(id,room,invitation)).statusCode,200);
 }
 await f.connect('reserved',await f.ticket(room,await newInvite(f,room)));
 assert.equal((await listed())[0].participants,7);
 assert.equal(probes.includes('reserved'),false);
 assert.equal((await listed())[0].participants,7);
 assert.equal(probes.length,7,'directory traffic shares the probe cooldown');
 gone.add('viewer0');
 f.advance(10001);
 assert.equal((await listed())[0].participants,6);
 assert.equal(f.db.has('CONN#viewer0'),false);
 assert.equal(f.db.has('CONN#viewer1'),true);
 assert(f.sent.some(([id,m])=>id==='host'&&m.type==='peer-left'));
 await close('viewer0');
 assert.equal((await listed())[0].participants,6,'a delayed disconnect does not double count');
 await close('viewer2');
 assert.equal((await listed())[0].participants,5);
 gone.add('host');
 f.advance(10001);
 assert.deepEqual(await listed(),[]);
});

test('approved requests release pending capacity and invitations survive across persisted pages',async()=>{
 const f=fixture(),room=await f.create();
 const action=(action,extra={})=>f.http('/api/directory',{action,roomId:room.roomId,...extra});
 await f.connect('host',await f.ticket(room,room.hostToken));
 await f.auth('host',room,room.hostToken);await unlock(f,room);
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
 await unlock(f,room);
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
  const id=`guest-${i}`,welcome=await join(id,await newInvite(f,room));
  assert.equal(welcome.participants,Math.min(i+2,8));
  const key=Buffer.alloc(32,i+2).toString('base64url');
  assert.equal((await f.message(id,{type:'member-bind',key})).statusCode,200);
  if(i===134){
   assert.equal((await f.message(id,{type:'ping',membershipSync:1})).statusCode,200);
   const refresh=last(id,'membership-refresh');
   assert.equal(refresh.selfId,welcome.selfId);
   assert.equal(refresh.revision,welcome.revision);
   assert.equal(refresh.participants,8);
   assert.equal(refresh.peers.length,7);
  }
  if(i>=6)await close(id); // Retain these keys while releasing the sockets.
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
 assert.equal(listing.participants,7);
 assert.equal(listing.capacity,8);
 assert(listing.participants<listing.capacity,'cached clients still allow entry');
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

test('a listed room can receive a request while the host is away, then admit it on return',async()=>{
 const {f,r,action,connectMember}=await coverFixture({profile:CHAT_ROOM_PROFILE});
 await action('listing',{...listingFields,openDirect:false});
 await f.run({requestContext:{routeKey:'$disconnect',connectionId:'host'}});
 const visitor=(kind,fields)=>f.http('/api/directory',{action:kind,roomId:r.roomId,...fields});
 const request=data(await visitor('request',{name:'Away guest',message:'Please send the link.'}));
 assert.equal(request.status,'pending');
 assert.equal(data(await visitor('status',{id:request.id,token:request.token})).status,'pending');
 assert.equal(data(await f.http('/api/socket-ticket',{roomId:r.roomId,sourceKey,profile:CHAT_ROOM_PROFILE,roomChatVersion:1,forwarding:true,token:request.token})).ticket,undefined);
 await connectMember('returned-host',r.hostToken);
 assert.equal(data(await action('review')).requests[0].name,'Away guest');
 await action('review',{id:request.id,decision:'approved'});
 await connectMember('approved-guest',request.token);
 await action('listing',{listed:false});
 assert.equal((await visitor('request',{name:'Guest',message:''})).statusCode,400);
 f.setTime(r.expiresAtMs);
 assert.equal((await visitor('status',{id:request.id,token:request.token})).statusCode,400);
});

test('a listing carries the owner identity only when the complete listing proof verifies',async()=>{
 const {r,action,rooms}=await coverFixture({rawForms:true});
 const {person,personSeal,proof}=ownerPerson(),personProof=proof(r.roomId);
 const ownerIdentity={person,personSeal,personProof};
 const ask={...listingFields,openDirect:false};
 for(const bad of [{person},{personProof},{person,personProof},{person,personSeal},{...ownerIdentity,person:'short'},{...ownerIdentity,personSeal:'short'},{...ownerIdentity,personProof:'short'},{...ownerIdentity,person:1},{...ownerIdentity,personProof:proof('other-room')}])
  assert.equal((await action('listing',{...ask,...bad})).statusCode,400);
 assert.equal((await action('listing',{listed:false,...ownerIdentity})).statusCode,400,'an unlisted room publishes no owner');
 assert.equal((await action('listing',{...ask,...ownerIdentity})).statusCode,200);
 const [listed]=await rooms();
 assert.deepEqual([listed.person,listed.personSeal,listed.personProof],[person,personSeal,personProof]);
 assert.equal((await action('listing',{...ask,...ownerIdentity,title:'Renamed programme'})).statusCode,200);
 assert.equal((await rooms())[0].person,person,'a renamed room keeps its owner');
 assert.equal((await action('listing',ask)).statusCode,200);
 assert.equal((await rooms())[0].person,undefined,'saving without a key withdraws it');
});

test('sealed requests commit to a unique receipt and expose approval proof only to that receipt',async()=>{
 const {f,r,action,rooms}=await coverFixture({rawForms:true});
 const owner=ownerPerson();
 await action('listing',{...listingFields,openDirect:false,person:owner.person,personSeal:owner.personSeal,personProof:owner.proof(r.roomId)});
 const requestToken=Buffer.alloc(32,5).toString('base64url');
 const viewerSessionKey=randomBytes(32).toString('base64url');
 const sessionHash=createHash('sha256').update(viewerSessionKey).digest('hex');
 const follow={sealed:'c'.repeat(290),sealKey:'E'.repeat(87),requestToken,viewerSessionKey};
 const tokenHash=createHash('sha256').update(requestToken).digest('hex');
 const followAcceptance=sign(null,Buffer.from(JSON.stringify(['same-end-follow-accept-v1',r.roomId,tokenHash])),owner.privateKey).toString('base64url');
 const visitor=(act,fields={})=>f.http('/api/directory',{action:act,roomId:r.roomId,...fields});
 const ask=fields=>visitor('request',{name:'Kit9',message:'From the match',...fields});
 for(const bad of [
  {sealed:follow.sealed},{sealKey:follow.sealKey},{requestToken},{...follow,requestToken:undefined},
  {...follow,requestToken:requestToken+'='},{...follow,requestToken:requestToken.slice(0,-1)+'B'},
  {...follow,sealed:'short'},{...follow,sealKey:'short'},{...follow,sealed:'c'.repeat(801)},{...follow,sealed:1},
  {...follow,person:'Q'.repeat(43)},{...follow,nonce:'n'.repeat(22)},{...follow,proof:'t'.repeat(86)},
 ])
  assert.equal((await ask(bad)).statusCode,400);
 const acceptedRequest=await ask(follow);
 assert.equal(acceptedRequest.statusCode,200);
 const receipt=data(acceptedRequest);
 assert.equal(receipt.token,requestToken);
 assert.equal(receipt.status,'pending');
 assert.deepEqual(data(await ask(follow)),receipt,'an exact retry returns the original receipt');
 assert.equal((await ask({...follow,sealed:'f'.repeat(290)})).statusCode,400);
 assert.equal((await visitor('request',{name:'Old page',message:''})).statusCode,400);
 const stored=f.db.get('ROOM#'+r.roomId).data.directoryRequests;
 assert.deepEqual(stored,[{id:receipt.id,tokenHash,sessionHash,name:'Kit9',message:'From the match',status:'pending',sealed:follow.sealed,sealKey:follow.sealKey,followOwner:owner.person}]);
 assert.equal((await visitor('review')).statusCode,400);
 assert.ok(!(await rooms()).some(room=>room.tokenHash||room.sealed||room.followAcceptance));
 assert.deepEqual(data(await visitor('status',receipt)),{status:'pending'});
 assert.deepEqual(data(await action('review')).requests,[
  {id:receipt.id,name:'Kit9',message:'From the match',status:'pending',sealed:follow.sealed,sealKey:follow.sealKey,tokenHash},
 ]);
 const accept=(fields={})=>action('review',{id:receipt.id,decision:'approved',followAcceptance,...fields});
 assert.equal((await accept({followAcceptance:'short'})).statusCode,400);
 assert.equal((await accept({followAcceptance:followAcceptance.slice(0,-1)+'B'})).statusCode,400);
 assert.equal((await accept({decision:'declined'})).statusCode,400);
 assert.equal((await accept({followAcceptance:undefined})).statusCode,400);
 assert.equal((await accept({followAcceptance:Buffer.alloc(64,7).toString('base64url')})).statusCode,400);
 assert.equal((await action('review',{followAcceptance})).statusCode,400);
 const approved=await accept();
 assert.equal(approved.statusCode,200);
 assert.ok(data(approved).requests.every(request=>!('followAcceptance' in request)));
 assert.equal((await visitor('status',{id:receipt.id,token:randomBytes(32).toString('base64url')})).statusCode,400);
 assert.deepEqual(data(await visitor('status',receipt)),{status:'approved',sourceKey,followAcceptance});
 assert.deepEqual(data(await ask(follow)),{...receipt,status:'approved'});
});

function ownerPerson(){
 const {publicKey,privateKey}=generateKeyPairSync('ed25519');
 const person=publicKey.export({format:'der',type:'spki'}).subarray(12).toString('base64url');
 const personSeal=createECDH('prime256v1').generateKeys().toString('base64url');
 return {person,personSeal,proof:roomId=>sign(null,Buffer.from(`same-end-owner-v2\0${roomId}\0${personSeal}`),privateKey).toString('base64url'),privateKey};
}
test('a room kept off Home is shown only to someone holding one of its followers\' handles',async()=>{
 const day=20_000,DAY=86_400_000;
 const {f,r,action,rooms}=await coverFixture({rawForms:true,profile:CHAT_ROOM_PROFILE,clock:day*DAY,adapter:{pushRelay:{publicKey:'K',extraOrigins:[],send:async()=>({sent:true,gone:false})}}});
 const ada=ownerPerson(),handle=randomBytes(8).toString('base64url'),other=randomBytes(8).toString('base64url'),stranger=randomBytes(8).toString('base64url');
 const publication={person:ada.person,personSeal:ada.personSeal,personProof:ada.proof(r.roomId),host:'Ada',day,handles:[handle,other]};
 const followed=handles=>f.http('/api/directory',{action:'followed',handles});
 assert.equal(data(await f.http('/api/directory')).followers,1,'the coordinator says it keeps rooms for followers');
 assert.deepEqual(data(await followed([handle])).rooms,[]);
 for(const bad of [{personProof:ownerPerson().proof(r.roomId)},{personProof:ada.proof('another-room')},{handles:['short']},{handles:Array(101).fill(handle)},{host:''},{person:'P'.repeat(43)},{day:day-2},{day:day+1}])
  assert.equal((await action('followers',{...publication,...bad})).statusCode,400,JSON.stringify(Object.keys(bad)));
 assert.equal((await f.http('/api/directory',{action:'followers',roomId:r.roomId,hostToken:'wrong',...publication})).statusCode,400,'only the host publishes');
 assert.equal((await action('followers',publication)).statusCode,200);
 assert.deepEqual(await rooms(),[],'the room stays off Home');
 const note={sealed:'a'.repeat(400),sealKey:ownerPerson().personSeal};
 const tell=handle=>f.http('/api/directory',{action:'tell',roomId:r.roomId,...note,...(handle?{handle}:{})});
 assert.equal((await tell()).statusCode,400);
 assert.equal((await tell(stranger)).statusCode,400);
 assert.equal((await tell(handle)).statusCode,200,'the matching private handle may leave a sealed note');
 assert.equal(data(await action('tells')).tells.length,1);
 const [found]=data(await followed([stranger,handle])).rooms;
 assert.deepEqual([found.roomId,found.host,found.person,found.personSeal,found.personProof,found.handle,found.participants],
  [r.roomId,'Ada',ada.person,ada.personSeal,publication.personProof,handle,1]);
 assert.equal(Object.hasOwn(found,'share'),false,'no way in comes with the card');
 assert.equal(Object.hasOwn(found,'handles'),false,'nobody is shown the other handles');
 assert.deepEqual(data(await followed([stranger])).rooms,[],'a stranger sees nothing');
 assert.equal((await f.http('/api/directory',{action:'followed',owners:[{person:ada.person,handles:[handle]}]})).statusCode,400,'lookups accept opaque handles only');
 assert.equal((await followed(Array(33).fill(handle))).statusCode,400);
 assert.equal((await followed(['invalid'])).statusCode,400);
 const ask=fields=>f.http('/api/directory',{action:'request',roomId:r.roomId,name:'Bo',message:'',...fields});
 assert.equal((await ask({})).statusCode,400,'without a handle the room takes no requests');
 assert.equal((await ask({handle:stranger})).statusCode,400);
 assert.equal((await ask({handle})).statusCode,400,'discovery does not replace a sealed identity');
 const viewerSessionKey=randomBytes(32).toString('base64url');
 const sealedForm={sealed:'c'.repeat(80),sealKey:ownerPerson().personSeal,viewerSessionKey};
 const newRequest=(handle)=>ask({...sealedForm,handle,requestToken:randomBytes(32).toString('base64url')});
 const asked=await newRequest(handle);
 assert.equal(asked.statusCode,200);
 const {id,token}=data(asked);
 const status=(id,token)=>f.http('/api/directory',{action:'status',roomId:r.roomId,id,token});
 const ticket=()=>f.http('/api/socket-ticket',{roomId:r.roomId,token,sourceKey,forwarding:true,profile:CHAT_ROOM_PROFILE,roomChatVersion:1,viewerSessionKey});
 const [review]=data(await action('review')).requests;
 assert.equal(review.name,'Bo');
 assert.equal(review.forFollowers,true);
 assert.equal(Object.hasOwn(review,'handle'),false);
 assert.equal((await action('review',{id,decision:'approved'})).statusCode,400);
 const acceptWords=Buffer.from(JSON.stringify(['same-end-follow-accept-v1',r.roomId,review.tokenHash]));
 const followAcceptance=sign(null,acceptWords,ada.privateKey).toString('base64url');
 assert.equal((await action('review',{id,decision:'approved',followAcceptance})).statusCode,200);
 assert.equal(data(await status(id,token)).status,'approved');
 assert.equal((await ticket()).statusCode,200);
 // Removing a follower drops their unused grants and pending requests.
 const pending=data(await newRequest(handle));
 assert.ok(pending.id);
 assert.equal((await action('followers',{...publication,handles:[other]})).statusCode,200);
 assert.deepEqual(data(await followed([handle])).rooms,[]);
 assert.equal((await newRequest(handle)).statusCode,400);
 assert.equal((await status(pending.id,pending.token)).statusCode,400);
 assert.equal((await status(id,token)).statusCode,400);
 assert.equal((await ticket()).statusCode,403);
 assert.equal(data(await followed([other])).rooms.length,1);
 assert.equal((await action('followers',publication)).statusCode,200);
 assert.equal((await status(id,token)).statusCode,400,'republishing a handle does not revive its withdrawn grants');
 assert.equal((await action('followers',{handles:[]})).statusCode,200);
 assert.deepEqual(data(await followed([other])).rooms,[],'removing the last follower clears the room');
 assert.equal((await action('followers',publication)).statusCode,200);
 // Once listed, the room is on Home for everyone and is not repeated for followers.
 assert.equal((await action('listing',{...listingFields,openDirect:false})).statusCode,200);
 assert.deepEqual(data(await followed([other])).rooms,[]);
 const pointers=()=>[...f.db.keys()].filter(key=>key.startsWith('NOTE#FOLLOW#')).length;
 const before=pointers();
 assert.equal((await action('followers',{...publication,handles:[stranger]})).statusCode,200);
 assert.equal(pointers(),before,'public rooms do not displace private pointers');
 assert.equal((await action('listing',{listed:false})).statusCode,200);
 assert.equal(data(await followed([stranger])).rooms[0].roomId,r.roomId,'unlisting indexes its current follower handles');
 assert.equal([...f.db.keys()].some(key=>key.includes(handle)||key.includes(other)),false,'handles are never keys');
});

test('an unlisted publication expires at the end of the following UTC day even while the room is still open',async()=>{
 const DAY=86_400_000,day=20_000;
 const {f,r,action}=await coverFixture({profile:CHAT_ROOM_PROFILE,clock:(day+1)*DAY-30_000});
 const room=f.db.get('ROOM#'+r.roomId);
 room.data.expiresAtMs=(day+3)*DAY;
 const ada=ownerPerson(),handle=randomBytes(8).toString('base64url');
 const publication={person:ada.person,personSeal:ada.personSeal,personProof:ada.proof(r.roomId),host:'Ada',day,handles:[handle]};
 const find=()=>f.http('/api/directory',{action:'followed',handles:[handle]});
 const ask=()=>f.http('/api/directory',{action:'request',roomId:r.roomId,handle,name:'Bo',message:'',
  sealed:'c'.repeat(80),sealKey:ada.personSeal,requestToken:randomBytes(32).toString('base64url'),viewerSessionKey:randomBytes(32).toString('base64url')});
 assert.equal((await action('followers',publication)).statusCode,200);
 const {id,token}=data(await ask());
 assert.ok(id);
 const status=()=>f.http('/api/directory',{action:'status',roomId:r.roomId,id,token});
 f.setTime((day+2)*DAY-1);
 assert.equal(data(await find()).rooms.length,1);
 assert.equal(data(await status()).status,'pending');
 f.setTime((day+2)*DAY);
 assert.deepEqual(data(await find()).rooms,[]);
 assert.equal((await ask()).statusCode,400);
 assert.equal((await status()).statusCode,400);
 assert.deepEqual(data(await action('review')).requests,[]);
});

test('the deployed coordinator keeps planned rooms beside the rooms',async()=>{
 const f=fixture({adapter:{additionalFrontendOrigins:['https://sameend.com']}}),ada=ownerPerson();
 const plan={id:'p'.repeat(16),person:ada.person,host:'Ada',title:'Film night',atMs:Date.now()+3_600_000};
 plan.proof=sign(null,Buffer.from(JSON.stringify(['same-end-plan-v1',plan.id,plan.person,plan.host,plan.title,plan.atMs])),ada.privateKey).toString('base64url');
 assert.deepEqual(data(await f.http('/api/directory')).plans,[]);
 assert.equal((await f.http('/api/directory',{action:'plan',plan})).statusCode,200);
 assert.deepEqual(data(await f.http('/api/directory')).plans,[plan]);
 assert.equal((await f.http('/api/directory',{action:'plan',plan:{...plan,title:'Changed'}})).statusCode,400);
 const markerKey='NOTE#PLAN-WITHDRAWN#'+createHash('sha256').update(plan.person+'\0'+plan.id).digest('hex');
 const proof=sign(null,Buffer.from(JSON.stringify(['same-end-unplan-v1',plan.id,plan.person])),ada.privateKey).toString('base64url');
 const cancel={action:'unplan',id:plan.id,person:plan.person,proof};
 f.setHook(ops=>{
  assert.deepEqual(ops.map(op=>op.key),['NOTE#PLANS',markerKey]);
  assert.equal(ops[1].expiresAtMs, plan.atMs+86_400_000);
 });
 assert.equal((await f.http('/api/directory',cancel)).statusCode,200);
 f.setHook(null);
 assert.equal(f.db.get(markerKey).data.untilMs,plan.atMs+86_400_000);
 assert.equal((await f.http('/api/directory',{action:'plan',plan})).statusCode,400);
 assert.deepEqual(data(await f.http('/api/directory')).plans,[]);
 assert(f.db.has('NOTE#PLANS'));
});

test('a sealed notification address waits on the room only until the owner collects it, and a notification is passed on without being kept',async()=>{
 const pushed=[];let answer={sent:true,gone:false};
 const pushRelay={publicKey:'K'.repeat(87),extraOrigins:[],send:async(endpoint,message)=>{pushed.push({endpoint,message});return answer}};
 const {f,r,action}=await coverFixture({profile:CHAT_ROOM_PROFILE,adapter:{additionalFrontendOrigins:['https://sameend.com'],pushRelay}});
 assert.equal(data(await f.http('/api/config')).pushKey,'K'.repeat(87),'browsers learn the key to subscribe with');
 const note=letter=>({sealed:letter.repeat(400),sealKey:createECDH('prime256v1').generateKeys().toString('base64url')});
 const tell=fields=>f.http('/api/directory',{action:'tell',roomId:r.roomId,...fields});
 const first=note('a');
 assert.equal((await tell(first)).statusCode,400,'a room off Home takes a note only with a follower\'s handle');
 assert.equal((await action('listing',{...listingFields,openDirect:false})).statusCode,200);
 for(const bad of [{sealed:'short'},{sealed:'!'.repeat(100)},{sealed:'a'.repeat(1501)},{sealKey:'nope'}])
  assert.equal((await tell({...first,...bad})).statusCode,400,JSON.stringify(Object.keys(bad)));
 assert.equal((await tell(first)).statusCode,200);
 assert.equal((await tell(first)).statusCode,200);
 assert.equal((await tell(note('b'))).statusCode,200);
 assert.equal(data(await action('review')).tells,2,'the owner is told how many wait, and a repeat is not counted twice');
 assert.equal((await f.http('/api/directory',{action:'tells',roomId:r.roomId,hostToken:'wrong'})).statusCode,400,'only the host collects');
 assert.deepEqual(data(await action('tells')).tells.map(({sealed})=>sealed[0]),['a','b']);
 assert.deepEqual(data(await action('tells')).tells,[],'collecting removes them');
 assert.equal(Object.hasOwn(data(await action('review')),'tells'),false);
 assert.equal([...f.db.values()].some(row=>JSON.stringify(row).includes('a'.repeat(400))),false,'nothing of a collected note is left in storage');
 for(let filled=0;filled<24;filled++)assert.equal((await tell(note('c'))).statusCode,200);
 assert.match(data(await tell(note('d'))).error,/Try again/,'only a few may wait at once');
 await action('tells');
 // Passing a notification on.
 const endpoint='https://fcm.googleapis.com/fcm/send/abc',message='M'.repeat(400);
 const notify=fields=>action('notify',{endpoint,message,...fields});
 assert.deepEqual(data(await notify()),{sent:true,gone:false});
 assert.deepEqual(pushed,[{endpoint,message}]);
 answer={sent:false,gone:true};
 assert.deepEqual(data(await notify()),{sent:false,gone:true},'the owner learns when an address is finished');
 for(const bad of [{endpoint:'https://evil.test/x'},{endpoint:'http://fcm.googleapis.com/fcm/send/abc'},{message:'not base64!'},{message:'M'.repeat(1201)},{message:''}])
  assert.equal((await notify(bad)).statusCode,400,JSON.stringify(bad).slice(0,40));
 assert.equal((await f.http('/api/directory',{action:'notify',roomId:r.roomId,hostToken:'wrong',endpoint,message})).statusCode,400,'only the host sends');
 assert.equal(pushed.length,2,'a refused request reaches no push service');
 const stored=JSON.stringify([...f.db.entries()]);
 assert.equal(stored.includes('fcm.googleapis.com')||stored.includes(message),false,'neither the address nor the message is stored');
 for(let more=2;more<150;more++)await notify();
 assert.match(data(await notify()).error,/sent all its notifications/,'one room can send only so many');
 assert.equal(pushed.length,150);
});
test('without the signing secret the coordinator passes on no notifications',async()=>{
 const {f,r,action}=await coverFixture({profile:CHAT_ROOM_PROFILE});
 assert.equal(Object.hasOwn(data(await f.http('/api/config')),'pushKey'),false);
 assert.equal((await action('listing',{...listingFields,openDirect:false})).statusCode,200);
 assert.match(data(await f.http('/api/directory',{action:'tell',roomId:r.roomId,sealed:'a'.repeat(100),sealKey:createECDH('prime256v1').generateKeys().toString('base64url')})).error,/not taking notification/);
 assert.match(data(await action('notify',{endpoint:'https://fcm.googleapis.com/fcm/send/abc',message:'M'})).error,/not available/);
});


test('sealed tells expire separately when an owner goes away, and are never stored in the room',async()=>{
 const pushRelay={publicKey:'K'.repeat(87),extraOrigins:[],send:async()=>({sent:true,gone:false})};
 const {f,r,action,connectMember}=await coverFixture({profile:CHAT_ROOM_PROFILE,clock:1800000000000,adapter:{pushRelay}});
 const note={sealed:'q'.repeat(400),sealKey:createECDH('prime256v1').generateKeys().toString('base64url')};
 const tell=()=>f.http('/api/directory',{action:'tell',roomId:r.roomId,...note});
 await action('listing',listingFields);
 assert.equal((await tell()).statusCode,200);
 const key='TELL#'+r.roomId, row=f.db.get(key);
 assert.equal(row.expiresAtMs,1800000300000);
 assert.equal(JSON.stringify(f.db.get('ROOM#'+r.roomId)).includes(note.sealed),false);
 assert.equal(JSON.stringify(row).includes('fcm.googleapis.com'),false);
 await f.run({requestContext:{routeKey:'$disconnect',connectionId:'host'}});
 assert.equal((await tell()).statusCode,400);
 f.advance(300001);
 assert(f.db.has(key),'TTL deletion is asynchronous; the fixture deliberately retains the expired row');
 await connectMember('host-return',r.hostToken);
 assert.deepEqual(data(await action('tells')).tells,[],'expired notes cannot be picked up');
 assert.equal(f.db.has(key),false,'a later collection removes the expired record');
 assert.equal((await tell()).statusCode,200,'the visitor can retry after expiry');
 assert.equal(data(await action('tells')).tells.length,1);
});
test('a sharer\'s question is shown with the room, must be answered to ask to follow, and comes back with the answer',async()=>{
 const f=fixture(),r=await f.create();await f.connect('host',await f.ticket(r,r.hostToken));await f.auth('host',r,r.hostToken);await unlock(f,r);
 const action=(a,extra={})=>f.http('/api/directory',{action:a,roomId:r.roomId,...extra});
 assert.equal((await action('listing',{listed:true,title:'Friends',description:'An evening together',host:'Ez',openDirect:true,hostToken:r.hostToken})).statusCode,200);
 const question='Follow me at https://instagram.com/ez then tell me your Instagram name.';
 // Only the host sets it, and only as one bounded line.
 assert.equal((await action('follow-question',{question,hostToken:r.viewerToken})).statusCode,400);
 assert.equal((await action('follow-question',{question:'x'.repeat(201),hostToken:r.hostToken})).statusCode,400);
 assert.equal((await action('follow-question',{question:'two\nlines',hostToken:r.hostToken})).statusCode,400);
 assert.equal((await action('follow-question',{question,extra:1,hostToken:r.hostToken})).statusCode,400);
 assert.equal('followQuestion' in data(await f.http('/api/directory')).rooms[0],false);
 assert.deepEqual(data(await action('follow-question',{question:`  ${question} `,hostToken:r.hostToken})),{saved:true,question});
 assert.equal(data(await f.http('/api/directory')).rooms[0].followQuestion,question);
 // No answer, no request.
 const empty=await action('request',{name:'Guest',message:'   '});
 assert.equal(empty.statusCode,400);assert.match(data(empty).error,/Answer the sharer/);
 const answerTo=createHash('sha256').update(question).digest('hex');
 assert.equal((await action('request',{name:'Guest',message:'Answered another question',answerTo:'0'.repeat(64)})).statusCode,400);
 const q=data(await action('request',{name:'Guest',message:'I am @guest_on_insta',answerTo}));assert.equal(q.status,'pending');
 const seen=data(await action('review',{hostToken:r.hostToken})).requests.find(row=>row.id===q.id);
 assert.equal(seen.question,question);assert.equal(seen.message,'I am @guest_on_insta');
 // The sharer still decides.
 assert.equal(data(await action('review',{id:q.id,decision:'declined',hostToken:r.hostToken})).requests.find(row=>row.id===q.id).status,'declined');
 // A later change of question does not rewrite what an earlier person was asked; clearing it restores the plain request.
 assert.deepEqual(data(await action('follow-question',{question:'',hostToken:r.hostToken})),{saved:true,question:''});
 assert.equal('followQuestion' in data(await f.http('/api/directory')).rooms[0],false);
 const plain=data(await action('request',{name:'Other',message:''}));assert.equal(plain.status,'pending');
 const rows=data(await action('review',{hostToken:r.hostToken})).requests;
 assert.equal('question' in rows.find(row=>row.id===plain.id),false);
});
test('the browser that came in on an invitation can ask to follow without answering the question, and is marked invited',async()=>{
 const f=fixture(),r=await f.create();await f.connect('host',await f.ticket(r,r.hostToken));await f.auth('host',r,r.hostToken);await unlock(f,r);
 const action=(a,extra={})=>f.http('/api/directory',{action:a,roomId:r.roomId,...extra});
 // The sharer has said who they are, and set a question for strangers.
 assert.equal((await action('listing',{listed:true,title:'Friends',description:'An evening together',host:'Ez',openDirect:true,hostToken:r.hostToken})).statusCode,200);
 const shown=data(await f.http('/api/directory')).rooms[0];
 assert.equal((await action('follow-question',{question:'How do we know each other?',hostToken:r.hostToken})).statusCode,200);
 const invitation=await newInvite(f,r),sessionKey=randomBytes(32).toString('base64url'),otherKey=randomBytes(32).toString('base64url');
 const enter=key=>f.http('/api/socket-ticket',{roomId:r.roomId,token:invitation,sourceKey,forwarding:true,viewerSessionKey:key});
 // Before it is used, the invitation says nothing about who the sharer is.
 assert.equal((await action('follow-owner',{invitation,viewerSessionKey:sessionKey})).statusCode,400);
 const ticket=data(await enter(sessionKey)).ticket;assert.ok(ticket);
 await f.connect('guest',ticket);assert.equal((await f.auth('guest',r,invitation)).statusCode,200);
 // Only the browser that used it is told, and only that.
 assert.equal((await action('follow-owner',{invitation,viewerSessionKey:otherKey})).statusCode,400);
 assert.equal((await action('follow-owner',{invitation:r.hostToken,viewerSessionKey:sessionKey})).statusCode,400);
 assert.equal((await action('follow-owner',{invitation,viewerSessionKey:sessionKey,extra:1})).statusCode,400);
 const owner=data(await action('follow-owner',{invitation,viewerSessionKey:sessionKey}));
 assert.deepEqual(owner,{person:shown.person,personSeal:shown.personSeal,personProof:shown.personProof,host:'Ez'});
 // A stranger still has to answer, and another browser cannot borrow the invitation.
 const envelope=()=>({sealed:'c'.repeat(100),sealKey:createECDH('prime256v1').generateKeys().toString('base64url'),requestToken:randomBytes(32).toString('base64url')});
 assert.equal((await action('request',{name:'Stranger',message:'',...envelope(),viewerSessionKey:otherKey})).statusCode,400);
 assert.equal((await action('request',{name:'Borrower',message:'',...envelope(),invitation,viewerSessionKey:otherKey})).statusCode,400);
 const mine=envelope();
 const asked=await action('request',{name:'Aunt May',message:'',...mine,invitation,viewerSessionKey:sessionKey});
 assert.equal(asked.statusCode,200,asked.body);
 const receipt=data(asked);assert.equal(receipt.status,'pending');assert.equal(receipt.token,mine.requestToken);
 const row=data(await action('review',{hostToken:r.hostToken})).requests.find(q=>q.id===receipt.id);
 assert.equal(row.invitationHash,createHash('sha256').update(invitation).digest('hex'));
 assert.equal(data(await action('request',{name:'Aunt May',message:'',...mine,invitation,viewerSessionKey:sessionKey})).id,receipt.id);
 assert.equal((await action('request',{name:'Someone else',message:'',...envelope(),invitation,viewerSessionKey:sessionKey})).statusCode,400);
 assert.equal(row.invited,true);assert.equal('question' in row,false);assert.equal(row.name,'Aunt May');
 // The sharer's browser accepts it with the same signed acceptance as any follow.
 const approved=await action('review',{id:receipt.id,decision:'approved',hostToken:r.hostToken});
 assert.equal(approved.statusCode,200,approved.body);
 const status=data(await action('status',{id:receipt.id,token:mine.requestToken}));
 assert.equal(status.status,'approved');assert.equal(typeof status.followAcceptance,'string');
 // A follow receipt does not create another room credential.
 assert.notEqual((await f.http('/api/socket-ticket',{roomId:r.roomId,token:mine.requestToken,sourceKey,forwarding:true,viewerSessionKey:sessionKey})).statusCode,200);
 assert.equal((await action('request',{name:'New identity',message:'',...envelope(),invitation,viewerSessionKey:sessionKey})).statusCode,400);
 // A request made the ordinary way is never marked invited.
 const plain=data(await action('request',{name:'Stranger',message:'We met at the match'}));
 assert.equal('invited' in data(await action('review',{hostToken:r.hostToken})).requests.find(q=>q.id===plain.id),false);
});
test('an invited browser can ask to follow in a private room that is not on Home, once the sharer has said who they are',async()=>{
 const f=fixture(),r=await f.create();await f.connect('host',await f.ticket(r,r.hostToken));await f.auth('host',r,r.hostToken);
 const action=(a,extra={})=>f.http('/api/directory',{action:a,roomId:r.roomId,...extra});
 const invitation=await newInvite(f,r),sessionKey=randomBytes(32).toString('base64url');
 const ticket=data(await f.http('/api/socket-ticket',{roomId:r.roomId,token:invitation,sourceKey,forwarding:true,viewerSessionKey:sessionKey})).ticket;
 await f.connect('guest',ticket);assert.equal((await f.auth('guest',r,invitation)).statusCode,200);
 // Nothing to follow yet.
 const early=await action('follow-owner',{invitation,viewerSessionKey:sessionKey});
 assert.equal(early.statusCode,403);assert.equal(data(early).code,'follow-unavailable');
 const owner=ownerPerson();
 assert.equal((await action('followers',{hostToken:r.hostToken,person:owner.person,personSeal:owner.personSeal,personProof:owner.proof(r.roomId),host:'Ez',handles:[],day:Math.floor(Date.now()/86_400_000)})).statusCode,200);
 assert.deepEqual(data(await action('follow-owner',{invitation,viewerSessionKey:sessionKey})),{person:owner.person,personSeal:owner.personSeal,personProof:owner.proof(r.roomId),host:'Ez'});
 const envelope={sealed:'c'.repeat(100),sealKey:createECDH('prime256v1').generateKeys().toString('base64url'),requestToken:randomBytes(32).toString('base64url')};
 assert.equal((await action('request',{name:'Stranger',message:'hello',...envelope,viewerSessionKey:randomBytes(32).toString('base64url')})).statusCode,400);
 const asked=await action('request',{name:'Aunt May',message:'',...envelope,invitation,viewerSessionKey:sessionKey});
 assert.equal(asked.statusCode,200,asked.body);
 assert.equal(data(await action('review',{hostToken:r.hostToken})).requests.find(q=>q.id===data(asked).id).invited,true);
 assert.deepEqual(data(await action('status',{id:data(asked).id,token:envelope.requestToken})),{status:'pending'});
});

test('a host post invitation stays entry-only and an existing follower can return to a listed room with a question',async()=>{
 const {f,r,action}=await coverFixture({profile:CHAT_ROOM_PROFILE,rawForms:true});
 const identity=ownerPerson(),handle=randomBytes(8).toString('base64url');
 const proof={person:identity.person,personSeal:identity.personSeal,personProof:identity.proof(r.roomId)};
 assert.equal((await action('listing',{...listingFields,...proof})).statusCode,200);
 assert.equal((await action('followers',{...proof,host:'Host',day:Math.floor(Date.now()/86_400_000),handles:[handle]})).statusCode,200);
 assert.equal((await action('follow-question',{question:'How do we know each other?'})).statusCode,200);
 const post=data(await action('invite-create',{post:true})).token,viewerSessionKey=randomBytes(32).toString('base64url');
 const auth={roomId:r.roomId,token:post,sourceKey,forwarding:true,profile:CHAT_ROOM_PROFILE,roomChatVersion:1};
 const {ticket}=data(await f.http('/api/socket-ticket',{...auth,viewerSessionKey}));
 assert.ok(ticket);await f.connect('reader',ticket);
 assert.equal((await f.message('reader',{type:'auth',...auth})).statusCode,200);
 const send=(a,fields)=>f.http('/api/directory',{action:a,roomId:r.roomId,...fields});
 assert.equal((await send('follow-owner',{invitation:post,viewerSessionKey})).statusCode,400);
 const payload={...syntheticFollowOwner().request(),name:'Reader',message:'',viewerSessionKey};
 assert.equal((await send('request',{...payload,invitation:post})).statusCode,400);
 assert.equal((await send('request',{...payload,invited:true})).statusCode,400);
 assert.equal((await send('request',{...payload,followerHandles:[handle]})).statusCode,200);
 const [row]=data(await action('review')).requests;
 assert.equal(row.status,'pending');assert.equal(row.invited,undefined);
});
