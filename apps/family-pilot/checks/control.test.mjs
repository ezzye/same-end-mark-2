import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {WebSocket} from 'ws';
import {createControlServer,validSignal,validSignalV2} from '../server.mjs';
const sourceKey='A'.repeat(43), key='long-secret-for-test-only';
async function fixture(options={}){const c=createControlServer({testMode:true,iceServers:[],...options});await new Promise(r=>c.server.listen(0,'127.0.0.1',r));const port=c.server.address().port;const base=`http://127.0.0.1:${port}`;const sockets=[];return {c,base,port,sockets,async end(){sockets.forEach(s=>s.terminate());await c.close()}}}
async function create(f){const r=await fetch(f.base+'/api/rooms',{method:'POST',body:JSON.stringify({sourceKey})});return {status:r.status,body:await r.json()}}
async function directory(f,room,action,extra={}){
 const reply=await fetch(f.base+'/api/directory',{method:'POST',body:JSON.stringify({action,roomId:room.roomId,hostToken:room.hostToken,...extra})});
 assert.equal(reply.status,200);
 return reply.json();
}
const newInvite=async(f,r)=>(await directory(f,r,'invite-create')).token;
async function wsOpen(f,headers={}){const ws=new WebSocket(f.base.replace('http:','ws:')+'/signal',{headers});f.sockets.push(ws);await once(ws,'open');return ws}
const receive=ws=>new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('message timeout')),2000);ws.once('message',m=>{clearTimeout(timeout);resolve(JSON.parse(m.toString()))});});
async function join(f,room,token){const ws=await wsOpen(f);const welcome=receive(ws);ws.send(JSON.stringify({type:'auth',roomId:room.roomId,token,sourceKey,forwarding:true}));return [ws,await welcome]}
function request(f,host,origin){return new Promise((resolve,reject)=>{const req=http.request(f.base+'/api/config',{headers:{host,origin}},r=>{r.resume();resolve(r.statusCode)});req.on('error',reject);req.end()})}

test('trusted Host and Origin; test mode limited to loopback; public mode requires secret',async()=>{assert.throws(()=>createControlServer({testMode:false,iceServers:[]}),/SECRET/);const f=await fixture();try{assert.equal(await request(f,'attacker.invalid','http://attacker.invalid'),403);assert.equal(await request(f,`localhost:${f.port}`,`http://localhost:${f.port}`),200);assert.equal(await request(f,`127.0.0.1:${f.port}`,'http://attacker.invalid'),403);}finally{await f.end()}const publicF=await fixture({testMode:false,createSecret:key});try{assert.equal((await create(publicF)).status,403);let r=await fetch(publicF.base+'/api/rooms',{method:'POST',headers:{'x-create-key':key},body:JSON.stringify({sourceKey})});assert.equal(r.status,201)}finally{await publicF.end()}});

test('explicit local test capacity is released at pending expiry',async t=>{
 // Control Date only; HTTP and cleanup timers continue to run normally.
 const now=1700000000000;t.mock.timers.enable({apis:['Date'],now});
 try{
  const f=await fixture({maxRooms:2,pendingTtlMs:40});
  try{
   assert.equal((await create(f)).status,201);
   assert.equal((await create(f)).status,201);
   assert.equal((await create(f)).status,429);
   t.mock.timers.setTime(now+39);
   assert.equal((await create(f)).status,429,'capacity remains reserved before pending expiry');
   t.mock.timers.setTime(now+40);
   assert.equal((await create(f)).status,201,'pending expiry releases capacity at the deadline');
  }finally{await f.end()}

 }finally{t.mock.timers.reset()}
});

test('local hosts can start more than 32 rooms from the same address', async () => {
 const f = await fixture();
 try {
  for (let i = 0; i < 35; i++) assert.equal((await create(f)).status, 201);
 } finally { await f.end(); }
});

test('authenticated membership, signaling and head permissions',async()=>{const f=await fixture();try{const {body:room}=await create(f);const [host,hw]=await join(f,room,room.hostToken);assert.equal(hw.role,'host');const joined=receive(host);const [viewer,vw]=await join(f,room,room.viewerToken);assert.equal(vw.role,'viewer');assert.equal((await joined).peer.id,vw.selfId);const signal=receive(host);const candidate={candidate:'candidate:1 1 udp 2122260223 192.0.2.1 5000 typ host generation 0',sdpMid:'0',sdpMLineIndex:0,usernameFragment:'abcd'};viewer.send(JSON.stringify({type:'signal',to:hw.selfId,data:{candidate}}));assert.deepEqual((await signal).data,{candidate});const now=Date.now(),head={version:'semk2-pilot/1',roomId:room.roomId,epochId:'B'.repeat(43),sequence:1,issuedAtMs:now,expiresAtMs:now+10000,ended:false,objects:[],signature:'C'.repeat(86)};const received=receive(viewer);host.send(JSON.stringify({type:'head',head}));assert.equal((await received).head.sequence,1);const closed=once(viewer,'close');viewer.send(JSON.stringify({type:'head',head}));assert.equal((await closed)[0],1008);const invalid=await wsOpen(f);const denied=once(invalid,'close');invalid.send(JSON.stringify({type:'auth',roomId:room.roomId,token:'bad',sourceKey}));assert.equal((await denied)[0],1008)}finally{await f.end()}});

test('Firefox end-of-candidates is a valid signal within the usual field bounds',()=>{
 const end={candidate:'',sdpMid:'0',sdpMLineIndex:0,usernameFragment:null};
 assert.equal(validSignal({candidate:end}),true);
 for(const invalid of [{candidate:' '},{sdpMLineIndex:256},{sdpMid:'x'.repeat(65)},{usernameFragment:'unexpected blank'},{extra:true}])
  assert.equal(validSignal({candidate:{...end,...invalid}}),false);
});

test('signal parser rejects arbitrary payloads, extra fields and oversized data',async()=>{assert.equal(validSignal({description:{type:'offer',sdp:'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n'}}),true);assert.equal(validSignal({description:{type:'offer',sdp:'v=0\r\nm=video 9 x\r\n'}}),false);assert.equal(validSignal({fake:'x'.repeat(28000)}),false);assert.equal(validSignal({candidate:{candidate:'candidate:1 1 udp 1 192.0.2.1 4 typ host',extra:'data'}}),false);assert.equal(validSignal({description:{type:'offer',sdp:'v=0\r\nm=application '+ 'x'.repeat(25000)}}),false);const f=await fixture();try{const {body:room}=await create(f);const [host,hw]=await join(f,room,room.hostToken);const joined=receive(host);const [viewer]=await join(f,room,room.viewerToken);await joined;const closed=once(viewer,'close');viewer.send(JSON.stringify({type:'signal',to:hw.selfId,data:{fake:'x'.repeat(28000)}}));assert.equal((await closed)[0],1008)}finally{await f.end()}});

test('pre-auth connection caps recover after disconnect',async()=>{const f=await fixture({maxPendingSockets:2,maxPendingPerIp:2});try{const a=await wsOpen(f),b=await wsOpen(f);const third=new WebSocket(f.base.replace('http:','ws:')+'/signal');f.sockets.push(third);const [error]=await once(third,'error');assert.match(error.message,/429/);const close=once(a,'close');a.close();await close;const replacement=await wsOpen(f);assert.equal(replacement.readyState,WebSocket.OPEN);b.close()}finally{await f.end()}});

test('v2 room requires explicit matching profile while v1 remains default',async()=>{const f=await fixture();try{const profile='independent-audio-v2',response=await fetch(f.base+'/api/rooms',{method:'POST',body:JSON.stringify({sourceKey,profile})}),room=await response.json();assert.equal(room.profile,profile);const denied=await wsOpen(f),closed=once(denied,'close');denied.send(JSON.stringify({type:'auth',roomId:room.roomId,token:room.hostToken,sourceKey,forwarding:true}));assert.equal((await closed)[0],1008);const host=await wsOpen(f),welcome=receive(host);host.send(JSON.stringify({type:'auth',roomId:room.roomId,token:room.hostToken,sourceKey,forwarding:true,profile}));assert.equal((await welcome).profile,profile);const old=(await create(f)).body,wrong=await wsOpen(f),wrongClosed=once(wrong,'close');wrong.send(JSON.stringify({type:'auth',roomId:old.roomId,token:old.hostToken,sourceKey,forwarding:true,profile}));assert.equal((await wrongClosed)[0],1008);}finally{await f.end()}});


test('v2 signalling wrapper is exact, lane-specific and never accepted by v1',()=>{const signal={description:{type:'offer',sdp:'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n'}},candidate={candidate:{candidate:'candidate:1 1 udp 1 192.0.2.1 4 typ host'}};for(const track of ['muxed','audio']){assert.equal(validSignalV2({track,signal}),true);assert.equal(validSignalV2({track,signal:candidate}),true);assert.equal(validSignal({track,signal}),false)}for(const data of [signal,{track:'unknown',signal},{track:'audio',signal,extra:1},{track:'audio'}, {signal}, {track:'audio',signal:{description:{type:'offer',sdp:'bad'}}},{track:'audio',signal:{...signal,track:'muxed'}}])assert.equal(validSignalV2(data),false);});

test('v2 room forwards independent signalling lanes and rejects bare signals',async()=>{const f=await fixture();try{const profile='independent-audio-v2',r=await (await fetch(f.base+'/api/rooms',{method:'POST',body:JSON.stringify({sourceKey,profile})})).json();async function add(token){const ws=await wsOpen(f),welcome=receive(ws);ws.send(JSON.stringify({type:'auth',roomId:r.roomId,token,sourceKey,forwarding:true,profile}));return [ws,await welcome]}const [host]=await add(r.hostToken);const joined=receive(host),[viewer,vw]=await add(r.viewerToken);await joined;const signal={candidate:{candidate:'candidate:1 1 udp 1 192.0.2.1 4 typ host'}};for(const track of ['muxed','audio']){const received=receive(viewer);host.send(JSON.stringify({type:'signal',to:vw.selfId,data:{track,signal}}));assert.deepEqual((await received).data,{track,signal})}const closed=once(host,'close');host.send(JSON.stringify({type:'signal',to:vw.selfId,data:signal}));assert.equal((await closed)[0],1008)}finally{await f.end()}});

function v2Head(roomId,n){const now=Date.now(),map={timescale:48000,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000,editMediaTimeTicks:0,movieTimescale:1000};const track=name=>{const mime=name==='audio'?'audio/mp4; codecs="mp4a.40.2"':'video/mp4; codecs="avc1.42E01E"',init={kind:'init',track:name,sequence:0,mediaStartMs:0,durationMs:0,startTicks:0,durationTicks:0,mime,codecConfigId:name,lengthBytes:1,infoHash:'a'.repeat(40),sha256:'b'.repeat(64)};return {state:'running',error:null,mime,codecConfigId:name,map,init,media:[]}};return {version:'semk2-pilot/2',roomId,sourceKey,epochId:'A'.repeat(43),sequence:n,issuedAtMs:now,expiresAtMs:now+10000,tracks:{muxed:track('muxed'),audio:track('audio')},signature:'A'.repeat(86)};}
test('local v2 ordering ignores older and equal heads but rejects conflicts, epoch changes and malformed heads',async()=>{for(const kind of ['conflict','epoch','malformed']){const f=await fixture();try{const profile='independent-audio-v2',room=await (await fetch(f.base+'/api/rooms',{method:'POST',body:JSON.stringify({sourceKey,profile})})).json();async function add(token){const ws=await wsOpen(f),welcome=receive(ws);ws.send(JSON.stringify({type:'auth',roomId:room.roomId,token,sourceKey,forwarding:true,profile}));await welcome;return ws}const host=await add(room.hostToken),joined=receive(host),viewer=await add(room.viewerToken);await joined;const first=v2Head(room.roomId,2),received=receive(viewer);host.send(JSON.stringify({type:'head',head:first}));assert.equal((await received).head.sequence,2);const observed=[];viewer.on('message',v=>{const m=JSON.parse(v);if(m.type==='head')observed.push(m.head.sequence)});const older=structuredClone(first);older.sequence=1;host.send(JSON.stringify({type:'head',head:older}));host.send(JSON.stringify({type:'head',head:first}));const next=structuredClone(first);next.sequence=3;const receivedNext=receive(viewer);host.send(JSON.stringify({type:'head',head:next}));assert.equal((await receivedNext).head.sequence,3);assert.deepEqual(observed,[3]);const bad=structuredClone(next);if(kind==='conflict')bad.signature='B'.repeat(85)+'A';if(kind==='epoch'){bad.epochId='B'.repeat(42)+'A';bad.sequence=1}if(kind==='malformed'){bad.sequence=1;delete bad.tracks.audio.init}const closed=once(host,'close');host.send(JSON.stringify({type:'head',head:bad}));assert.equal((await closed)[0],1008,kind);}finally{await f.end()}}});

test('ticketless viewer resume reclaims its own place at full capacity',async()=>{
 const f=await fixture();try{
  const room=(await create(f)).body,sessionKey='Z'.repeat(43);await join(f,room,room.hostToken);
  await directory(f,room,'undertakings',{ownContent:true});
  const add=async(sessionKey,token=room.viewerToken)=>{const ws=await wsOpen(f),welcome=receive(ws);ws.send(JSON.stringify({type:'auth',roomId:room.roomId,token,sourceKey,forwarding:false,...(sessionKey?{viewerSessionKey:sessionKey}:{})}));return [ws,await welcome]};
  const [old,first]=await add(sessionKey);for(let i=0;i<6;i++)await add(undefined,await newInvite(f,room));
  const [next,welcome]=await add(sessionKey);assert.notEqual(first.selfId,welcome.selfId);assert.equal(f.c.rooms.get(room.roomId).members.size,8);assert.equal(f.c.rooms.get(room.roomId).members.has(first.selfId),false);assert.equal(f.c.rooms.get(room.roomId).members.has(welcome.selfId),true);
  await new Promise(r=>setTimeout(r,10));assert.equal(f.c.rooms.get(room.roomId).members.size,8);assert.equal(next.readyState,WebSocket.OPEN);assert.equal(old.readyState,WebSocket.CLOSED);
 }finally{await f.end()}
});

test('local optional chat capability is advertised and v2 joins have exact fields',async()=>{
 const f=await fixture();try{
  const cfg=await (await fetch(f.base+'/api/config')).json();assert.equal(cfg.roomChatVersion,1);
  const room=(await create(f)).body,host=await wsOpen(f),hw=receive(host);host.send(JSON.stringify({type:'auth',roomId:room.roomId,token:room.hostToken,sourceKey,forwarding:true,roomChatVersion:1}));await hw;
  const event=receive(host),[old,w]=await join(f,room,room.viewerToken);assert.equal(w.peers[0].roomChatVersion,1);assert.equal((await event).peer.roomChatVersion,undefined);
  const profile='independent-audio-v2',v2=await (await fetch(f.base+'/api/rooms',{method:'POST',body:JSON.stringify({sourceKey,profile})})).json();
  for(const bad of [{type:'auth',roomId:v2.roomId,token:v2.hostToken,sourceKey,profile,roomChatVersion:1},{type:'auth',roomId:v2.roomId,token:v2.hostToken,sourceKey,profile,forwarding:true,roomChatVersion:1,extra:1},{type:'auth',roomId:v2.roomId,token:v2.hostToken,sourceKey,profile,forwarding:true,roomChatVersion:2}]){const socket=await wsOpen(f),closed=once(socket,'close');socket.send(JSON.stringify(bad));assert.equal((await closed)[0],1008)}
  old.close();
 }finally{await f.end()}
});

test('chat rooms bind profile and chat capability and reject heads',async()=>{const f=await fixture();try{
 const profile='semk2-room/1',cfg=await (await fetch(f.base+'/api/config')).json();assert.equal(cfg.chatRoomProfile,profile);
 const createRoom=body=>fetch(f.base+'/api/rooms',{method:'POST',body:JSON.stringify(body)});
 for(const body of [{sourceKey,profile:'unknown'},{sourceKey,profile,extra:1},{sourceKey:'B'.repeat(43),profile}])assert.equal((await createRoom(body)).status,400);
 const room=await (await createRoom({sourceKey,profile})).json();
 for(const body of [{type:'auth',roomId:room.roomId,token:room.hostToken,sourceKey,forwarding:true,profile},{type:'auth',roomId:room.roomId,token:room.hostToken,sourceKey,forwarding:true,profile,roomChatVersion:1,extra:1},{type:'auth',roomId:room.roomId,token:room.hostToken,sourceKey,forwarding:true,roomChatVersion:1}]){const ws=await wsOpen(f),closed=once(ws,'close');ws.send(JSON.stringify(body));assert.equal((await closed)[0],1008)}
 const host=await wsOpen(f),welcome=receive(host);host.send(JSON.stringify({type:'auth',roomId:room.roomId,token:room.hostToken,sourceKey,forwarding:true,profile,roomChatVersion:1}));const w=await welcome;assert.equal(w.profile,profile);assert.equal(w.head,null);const closed=once(host,'close');host.send(JSON.stringify({type:'head',head:{}}));assert.equal((await closed)[0],1008);
 }finally{await f.end()}});

test('local config exposes a validated startup policy and falls back on invalid settings',async()=>{
 const configured={version:1,videoTargetSeconds:90,audioTargetSeconds:150,imageTargetSeconds:45,imageProbeMs:30000,audioProbeMs:60000,videoProbeMs:120000};
 for(const [input,expected] of [[configured,configured],[{...configured,version:2},null],[undefined,null]]){
  const f=await fixture({deliveryPolicy:input});try{const response=await fetch(f.base+'/api/config');assert.equal(response.status,200);const c=await response.json();assert.equal(c.deliveryPolicy.version,1);assert.equal(c.deliveryPolicy.videoTargetSeconds,expected?.videoTargetSeconds??180);assert.equal((await create(f)).status,201)}finally{await f.end()}
 }
});


test('local control consumes operator policy JSON at startup',async()=>{
 const prior=process.env.PILOT_DELIVERY_POLICY_JSON,settings={version:1,videoTargetSeconds:90,audioTargetSeconds:150,imageTargetSeconds:45,imageProbeMs:30000,audioProbeMs:60000,videoProbeMs:120000};
 try{process.env.PILOT_DELIVERY_POLICY_JSON=JSON.stringify(settings);const f=await fixture();try{process.env.PILOT_DELIVERY_POLICY_JSON='{';assert.deepEqual((await (await fetch(f.base+'/api/config')).json()).deliveryPolicy,settings)}finally{await f.end()}}
 finally{if(prior===undefined)delete process.env.PILOT_DELIVERY_POLICY_JSON;else process.env.PILOT_DELIVERY_POLICY_JSON=prior}
});


test('local coordinator shares the validated audio ladder startup snapshot',async()=>{
 const {DEFAULT_AUDIO_DELIVERY_POLICY:defaults}=await import('../audio-delivery-policy.mjs');const input={...defaults,enabled:false};const f=await fixture({audioDeliveryPolicy:input});try{input.enabled=true;const c=await (await fetch(f.base+'/api/config')).json();assert.equal(c.audioDeliveryPolicy.enabled,false);assert.equal(c.audioDeliveryPolicy.version,1);assert.equal((await create(f)).status,201);}finally{await f.end()}
});

test('membership revisions remain ordered through viewer replacement and stale socket close',async()=>{
 const f=await fixture();
 const collect=(ws,count)=>new Promise((resolve,reject)=>{
  const items=[],timer=setTimeout(()=>{ws.off('message',read);reject(Error('membership event timeout'))},2000);
  function read(raw){items.push(JSON.parse(raw));if(items.length===count){clearTimeout(timer);ws.off('message',read);resolve(items)}}
  ws.on('message',read);
 });
 try{
  const room=(await create(f)).body,[host,hw]=await join(f,room,room.hostToken);
  assert.equal(hw.revision,1);assert.equal(hw.expiresAtMs,room.expiresAtMs);
  const keeperJoined=receive(host),[keeper,kw]=await join(f,room,room.viewerToken);
  assert.equal(kw.revision,2);assert.equal((await keeperJoined).revision,2);
  const reconnectInvite=await newInvite(f,room);
  async function resumable(){const ws=await wsOpen(f),welcome=receive(ws);ws.send(JSON.stringify({type:'auth',roomId:room.roomId,token:reconnectInvite,sourceKey,forwarding:false,viewerSessionKey:'Z'.repeat(43)}));return [ws,await welcome]}
  const added=collect(keeper,1),[old,first]=await resumable();assert.equal(first.revision,3);assert.equal((await added)[0].revision,3);
  const changes=collect(keeper,2),oldClosed=once(old,'close'),[next,replacement]=await resumable();
  const events=await changes;assert.deepEqual(events.map(e=>[e.type,e.revision]),[['peer-left',4],['peer-joined',5]]);
  assert.equal(events[0].id,first.selfId);assert.equal(events[1].peer.id,replacement.selfId);
  assert.equal(replacement.revision,5);assert.notEqual(replacement.selfId,first.selfId);await oldClosed;
  const hostGone=receive(keeper);host.close();assert.equal((await hostGone).revision,6);
  const viewerGone=receive(keeper);next.close();assert.equal((await viewerGone).revision,7);
  assert.equal(f.c.rooms.has(room.roomId),true,'the authenticated keeper keeps this started room alive');
  assert.equal(f.c.rooms.get(room.roomId).membershipRevision,7,'the replaced socket close must not emit another leave');
  const serverFinished=once(f.c.rooms.get(room.roomId).members.get(kw.selfId).ws,'close');
  const finished=once(keeper,'close');keeper.close();await finished;await serverFinished;
  assert.equal(f.c.rooms.has(room.roomId),false,'a started room ends only after its final member leaves');
 }finally{await f.end()}
});

test('social room keeps its original authority across an empty room and expires at its original deadline',async t=>{const now=1700000000000;t.mock.timers.enable({apis:['Date'],now});const f=await fixture({maxRooms:1});try{const response=await fetch(f.base+'/api/rooms',{method:'POST',body:JSON.stringify({sourceKey,profile:'semk2-room/1'})}),room=await response.json();assert.equal(response.status,201);const auth=async token=>{const ws=await wsOpen(f),welcome=receive(ws);ws.send(JSON.stringify({type:'auth',roomId:room.roomId,token,sourceKey,forwarding:true,profile:'semk2-room/1',roomChatVersion:1}));return [ws,await welcome]};const [host]=await auth(room.hostToken),closed=once(host,'close');host.close();await closed;const [viewer,welcome]=await auth(room.viewerToken);assert.equal(welcome.role,'viewer');assert.deepEqual(welcome.peers,[]);assert.equal(welcome.expiresAtMs,room.expiresAtMs);const viewerClosed=once(viewer,'close');viewer.close();await viewerClosed;const denied=await wsOpen(f),deniedClose=once(denied,'close');denied.send(JSON.stringify({type:'auth',roomId:room.roomId,token:'invalid',sourceKey,forwarding:true,profile:'semk2-room/1',roomChatVersion:1}));assert.equal((await deniedClose)[0],1008);assert.equal((await create(f)).status,429,'the existing maximum room count remains enforced');t.mock.timers.setTime(room.expiresAtMs);const expired=await wsOpen(f),expiredClose=once(expired,'close');expired.send(JSON.stringify({type:'auth',roomId:room.roomId,token:room.viewerToken,sourceKey,forwarding:true,profile:'semk2-room/1',roomChatVersion:1}));assert.equal((await expiredClose)[0],1008);assert.equal((await create(f)).status,201,'expiry releases the room slot')}finally{await f.end();t.mock.timers.reset()}});

test('local capacity is explained only after a valid join capability',async()=>{
 const f=await fixture({maxPeers:2});try{
  const room=(await create(f)).body;await join(f,room,room.hostToken);await join(f,room,room.viewerToken);
  const [,invalid]=await join(f,room,'invalid');assert.equal(invalid.message,'Control request rejected');assert.equal(invalid.code,undefined);
  const [,full]=await join(f,room,await newInvite(f,room));assert.equal(full.code,'room-full');assert.equal(full.message,'This room is full. Try again when someone leaves.');
 }finally{await f.end()}
});

test('local member bindings use authenticated peer identity and remain after departure',async()=>{
 const f=await fixture();try{const profile='semk2-room/1',r=await (await fetch(f.base+'/api/rooms',{method:'POST',body:JSON.stringify({sourceKey,profile})})).json();
 async function add(token){const ws=await wsOpen(f),welcome=receive(ws);ws.send(JSON.stringify({type:'auth',roomId:r.roomId,token,sourceKey,forwarding:true,roomChatVersion:1,profile}));return [ws,await welcome]}
 const [host]=await add(r.hostToken),joined=receive(host),[author,w]=await add(r.viewerToken);await joined;
 const hostSync=receive(host);host.send(JSON.stringify({type:'member-bindings-sync'}));await hostSync;
 const hostBind=receive(host),response=receive(author),key=Buffer.alloc(32,8).toString('base64url');author.send(JSON.stringify({type:'member-bind',key}));const snap=await response;await hostBind;assert.equal(snap.records[0].peerId,w.selfId);assert.equal(snap.records[0].role,'viewer');
 const unsolicited=[];host.on('message',wire=>{const m=JSON.parse(wire.toString());if(m.type==='member-bindings')unsolicited.push(m)});
 for(let i=0;i<20;i++)author.send(JSON.stringify({type:'member-bind',key}));const recovery=receive(author);author.send(JSON.stringify({type:'member-bindings-sync'}));assert.equal((await recovery).type,'member-bindings');assert.deepEqual(unsolicited,[],'duplicate binds are not broadcast');
 const left=receive(host);author.close();await left;const [newcomer]=await add(await newInvite(f,r));const observed=receive(newcomer);newcomer.send(JSON.stringify({type:'member-bindings-sync'}));assert.equal((await observed).records[0].peerId,w.selfId);
 }finally{await f.end()}
});

test('local TURN credentials require admission and refresh falls back without closing the room',async()=>{
 let calls=0;const turn={iceServers:[{urls:['turn:relay.example'],username:'u',credential:'p'}],expiresAtMs:Date.now()+300000};const f=await fixture({turnProvider:async()=>{calls++;return calls===1?turn:null}});try{
  const room=(await create(f)).body;const bad=await wsOpen(f),closed=once(bad,'close');bad.send(JSON.stringify({type:'ice-config-request'}));await closed;assert.equal(calls,0);
  const [host,w]=await join(f,room,room.hostToken);assert.equal(w.iceRefresh,true);assert.equal(w.iceStaticCount,w.iceServers.length-1);assert.equal(w.iceExpiresAtMs,turn.expiresAtMs);assert.deepEqual(w.iceServers.at(-1),turn.iceServers[0]);
  const got=receive(host);host.send(JSON.stringify({type:'ice-config-request'}));assert.deepEqual(await got,{type:'ice-config',iceServers:[]});assert.equal(host.readyState,WebSocket.OPEN);assert.equal(calls,2);
 }finally{await f.end()}
});

test('local cached screenshot requests are rejected without invoking a provider',async()=>{
 let calls=0;const f=await fixture({screenVisionReader:async()=>{calls++;throw Error('must not call')}});
 try{const r=await fetch(f.base+'/api/screen-reading',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({image:'cached'})});assert.equal(r.status,404);assert.equal(calls,0);const config=await (await fetch(f.base+'/api/config')).json();assert.equal(config.screenVisionAvailable,false)}finally{await f.end()}
});

test('local day room opts in, keeps its invitation after the owner leaves, and rejects an owner at capacity without evicting viewers',async t=>{
 const now=1700000000000,hour=3600000,profile='semk2-room/1';
 t.mock.timers.enable({apis:['Date'],now});
 const f=await fixture({maxPeers:2});
 try{
  const config=await (await fetch(f.base+'/api/config')).json();
  assert.equal(config.roomLifetimeHours,24);
  const createRoom=async fields=>fetch(f.base+'/api/rooms',{method:'POST',body:JSON.stringify({sourceKey,profile,...fields})});
  const legacy=await (await createRoom({})).json();
  assert.equal(legacy.expiresAtMs,now+4*hour);
  assert.equal((await createRoom({roomLifetimeHours:25})).status,400);
  const room=await (await createRoom({roomLifetimeHours:24})).json();
  assert.equal(room.expiresAtMs,now+24*hour);
  const auth=async token=>{
   const ws=await wsOpen(f),welcome=receive(ws);
   ws.send(JSON.stringify({type:'auth',roomId:room.roomId,token,sourceKey,forwarding:true,profile,roomChatVersion:1}));
   return [ws,await welcome];
  };
  const [host]=await auth(room.hostToken);
  const anotherInvitation=await newInvite(f,room);
  const [,conflict]=await auth(room.hostToken);
  assert.equal(conflict.code,'owner-active');
  const closed=once(host,'close');host.close();await closed;
  t.mock.timers.setTime(now+4*hour+1);
  const [viewer,view]=await auth(room.viewerToken);
  assert.equal(view.role,'viewer');
  const joining=receive(viewer);
  const [second]=await auth(anotherInvitation);
  assert.equal((await joining).type,'peer-joined');
  const [,full]=await auth(room.hostToken);
  assert.equal(full.code,'room-full');
  assert.equal(viewer.readyState,WebSocket.OPEN);
  const departure=receive(viewer);second.close();assert.equal((await departure).type,'peer-left');
  const [,returned]=await auth(room.hostToken);
  assert.equal(returned.role,'host');
  assert.equal(returned.expiresAtMs,room.expiresAtMs);
  assert.equal(returned.peers.length,1);
  t.mock.timers.setTime(room.expiresAtMs);
  const [,expired]=await auth(room.hostToken);
  assert.equal(expired.code,'room-unavailable');
 }finally{await f.end();t.mock.timers.reset()}
});

test('local room welcomes eight and reports ready membership after a disconnect',async()=>{
 const f=await fixture();
 try{
  const {body:room}=await create(f);
  const host=await wsOpen(f),connected=receive(host);
  host.send(JSON.stringify({type:'auth',roomId:room.roomId,token:room.hostToken,sourceKey,forwarding:true,membershipPages:1}));
  const welcome=await connected;
  assert.equal(welcome.participants,1);
  const action=(action,rest)=>fetch(f.base+'/api/directory',{method:'POST',body:JSON.stringify({
   action,roomId:room.roomId,...rest
  })});
  await directory(f,room,'undertakings',{ownContent:true});
  const listing=await action('listing',{listed:true,title:'Fixture',description:'Local ready members',
   host:'Host',hostToken:room.hostToken});
  assert.equal(listing.status,200);
  const guests=[];
  for(let i=0;i<7;i++){
   const [socket,member]=await join(f,room,await newInvite(f,room));
   assert.equal(member.participants,i+2);
   assert.equal(member.peers.length,i+1);
   guests.push(socket);
  }
  const count=async()=>((await (await fetch(f.base+'/api/directory')).json()).rooms[0]).participants;
  assert.equal(await count(),8);
  const left=receive(host);
  guests.at(-1).close();
  assert.equal((await left).type,'peer-left');
  assert.equal(await count(),7);
  const reconciled=receive(host);
  host.send(JSON.stringify({type:'ping',membershipSync:1}));
  const snapshot=await reconciled;
  assert.equal(snapshot.type,'membership-refresh');
  assert.equal(snapshot.participants,7);
  assert.equal(snapshot.peers.length,6);
  assert.equal(snapshot.selfId,welcome.selfId);
 }finally{await f.end()}
});
