import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {generateKeyPairSync,sign,createHash,randomBytes} from 'node:crypto';
import {WebSocket} from 'ws';
import {createControlServer} from '../server.mjs';
import {publisherPayload} from '../publisher-contract.mjs';

const pair=()=>{const {publicKey,privateKey}=generateKeyPairSync('ed25519');return {key:publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('base64url'),privateKey}};
const key=()=>randomBytes(32).toString('base64url');

test('old share requests cannot leave the local coordinator while room membership stays usable',async()=>{
 const server=createControlServer({testMode:true,iceServers:[]}),sockets=[];
 await new Promise(r=>server.server.listen(0,'127.0.0.1',r));
 const base=`http://127.0.0.1:${server.server.address().port}`,owner=pair(),guest=pair(),session=key();
 try{
  const room=await (await fetch(base+'/api/rooms',{
   method:'POST',body:JSON.stringify({sourceKey:owner.key,profile:'semk2-room/1'})
  })).json();
  async function join(token,session){const ws=new WebSocket(base.replace('http:','ws:')+'/signal');sockets.push(ws);const messages=[];const waiters=[];ws.on('message',raw=>{const m=JSON.parse(raw);const i=waiters.findIndex(x=>x.type===m.type);if(i>=0){const w=waiters.splice(i,1)[0];clearTimeout(w.timer);w.resolve(m)}else messages.push(m)});await once(ws,'open');const take=type=>{const i=messages.findIndex(x=>x.type===type);if(i>=0)return Promise.resolve(messages.splice(i,1)[0]);return new Promise((resolve,reject)=>{const w={type,resolve,timer:setTimeout(()=>reject(Error('timeout '+type)),2000)};waiters.push(w)})};const send=value=>ws.send(JSON.stringify(value));send({type:'auth',roomId:room.roomId,token,sourceKey:owner.key,forwarding:true,profile:room.profile,roomChatVersion:1,...(session?{viewerSessionKey:session}:{})});const welcome=await take('welcome');return {ws,send,take,welcome,messages}}
  const host=await join(room.hostToken),viewer=await join(room.viewerToken,session);
  assert.equal((await (await fetch(base+'/api/config')).json()).publisherAuthority,undefined);
  const nonce=key(),now=Date.now(),member=createHash('sha256').update(session).digest('hex');
  const grant={version:'semk2-publisher/1',roomId:room.roomId,member,sourceKey:guest.key,generation:1,
   action:'grant',issuedAtMs:now,expiresAtMs:now+60000};
  const record={...grant,signature:sign(null,publisherPayload(grant),owner.privateKey).toString('base64url')};
  host.send({type:'publisher-sync',nonce});
  assert.equal((await host.take('publisher-snapshot')).syncNonce,nonce);
  viewer.send({type:'publisher-request',sourceKey:guest.key});
  viewer.send({type:'ping'});
  await viewer.take('pong');
  assert.equal(host.messages.some(message=>message.type==='publisher-request'),false);

  host.send({type:'publisher-authority',record});
  const stale=await host.take('publisher-stale');
  assert.deepEqual(stale.snapshot.records,[]);
  assert.deepEqual(stale.snapshot.active,[]);
  assert.equal(server.rooms.get(room.roomId).publisherRegistry,undefined);

  viewer.send({type:'member-bind',key:key()});
  const bindings=await viewer.take('member-bindings');
  assert.equal(bindings.records.length,1);
  assert.equal(viewer.welcome.role,'viewer');
  assert.equal(viewer.welcome.peers[0].role,'host');
  assert.equal(viewer.welcome.peers[0].forwarding,true);

  const closed=once(host.ws,'close');
  host.ws.close();
  await closed;
  await viewer.take('peer-left');
  const returned=await join(room.hostToken);
  assert.equal(returned.welcome.role,'host');
  assert.equal(returned.welcome.sourceKey,owner.key);
  assert.deepEqual(returned.welcome.peers.map(peer=>[peer.id,peer.role,peer.forwarding]),[
   [viewer.welcome.selfId,'viewer',true]
  ]);
 }finally{for(const ws of sockets)ws.terminate();await server.close()}
});
