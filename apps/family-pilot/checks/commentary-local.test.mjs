import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,generateKeyPairSync,sign,createHash} from 'node:crypto';
import canonicalize from 'canonicalize';
import WebSocket from 'ws';
import {createControlServer} from '../server.mjs';
test('an actual connected local host can request AI without serializing its live socket',async()=>{
 let calls=0;const control=createControlServer({testMode:true,iceServers:[],commentaryGenerate:async({transcripts:[t]})=>{calls++;return {text:'The audio describes a saved shot.',evidence:[{id:t.id,revision:t.revision,quote:'saved shot'}],model:'deepseek-flash'}}});let ws;
 try{
  await new Promise((r,j)=>{control.server.once('error',j);control.server.listen(0,'127.0.0.1',r)});const base='http://127.0.0.1:'+control.server.address().port;
  const pair=generateKeyPairSync('ed25519'),sourceKey=pair.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('base64url');
  const room=await (await fetch(base+'/api/rooms',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({sourceKey,profile:'semk2-room/1'})})).json();
  ws=new WebSocket(base.replace('http','ws')+'/signal',{headers:{origin:base}});
  await new Promise((r,j)=>{const timer=setTimeout(()=>j(Error('host did not join')),3000);ws.once('error',j);ws.once('open',()=>ws.send(JSON.stringify({type:'auth',roomId:room.roomId,token:room.hostToken,sourceKey,forwarding:true,profile:'semk2-room/1',roomChatVersion:1})));ws.on('message',raw=>{if(JSON.parse(String(raw)).type==='welcome'){clearTimeout(timer);r()}})});
  const unsigned={type:'automatic-transcript',version:'semk2-transcript/1',roomId:room.roomId,sourceKey,id:randomBytes(32).toString('base64url'),revision:0,text:'The commentator describes a saved shot.',startMs:0,endMs:1000};
  const transcript={...unsigned,signature:sign(null,Buffer.from(canonicalize({domain:'same-end.automatic-transcript.v1',entry:unsigned})),pair.privateKey).toString('base64url')};
  const response=await fetch(base+'/api/commentary',{method:'POST',headers:{Origin:base,Authorization:'Bearer '+room.hostToken,'Content-Type':'application/json'},body:JSON.stringify({roomId:room.roomId,sourceKey,requestId:randomBytes(32).toString('base64url'),transcripts:[transcript]})});
  assert.equal(response.status,200);assert.equal((await response.json()).result.text,'The audio describes a saved shot.');assert.equal(calls,1);
 }finally{if(ws){ws.close();await new Promise(r=>{if(ws.readyState===WebSocket.CLOSED)r();else{ws.once('close',r);setTimeout(r,1000)}})}await control.close()}
});

test('local gateway authenticates the active additional publisher after the room owner leaves',async()=>{
 let calls=0;const control=createControlServer({testMode:true,iceServers:[],commentaryGenerate:async({transcripts:[t]})=>{calls++;return {text:'The audio describes a saved shot.',evidence:[{id:t.id,revision:0,quote:'saved shot'}],model:'deepseek-flash'}}}),sockets=[];
 const rand=()=>randomBytes(32).toString('base64url'),digest=s=>createHash('sha256').update(s).digest('hex');
 const next=(ws,type)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>{ws.off('message',on);reject(Error('Missing '+type))},3000),on=raw=>{const m=JSON.parse(String(raw));if(m.type===type){clearTimeout(timer);ws.off('message',on);resolve(m)}};ws.on('message',on)});
 try{
  await new Promise((r,j)=>{control.server.once('error',j);control.server.listen(0,'127.0.0.1',r)});const base='http://127.0.0.1:'+control.server.address().port;
  const owner=generateKeyPairSync('ed25519'),pub=generateKeyPairSync('ed25519'),ownerKey=owner.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('base64url'),pubKey=pub.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('base64url'),session=rand();
  const room=await (await fetch(base+'/api/rooms',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({sourceKey:ownerKey,profile:'semk2-room/1'})})).json();
  const join=async(token,viewerSessionKey)=>{const ws=new WebSocket(base.replace('http','ws')+'/signal',{headers:{origin:base}});sockets.push(ws);const welcome=next(ws,'welcome');await new Promise((r,j)=>{ws.once('error',j);ws.once('open',r)});ws.send(JSON.stringify({type:'auth',roomId:room.roomId,token,sourceKey:ownerKey,forwarding:true,profile:'semk2-room/1',roomChatVersion:1,...(viewerSessionKey?{viewerSessionKey}:{})}));return {ws,welcome:await welcome}};
  const host=await join(room.hostToken),publisher=await join(room.viewerToken,session);const snapshot=next(publisher.ws,'publisher-snapshot');publisher.ws.send(JSON.stringify({type:'publisher-sync'}));await snapshot;
  const issuedAtMs=Date.now(),grant={version:'semk2-publisher/1',roomId:room.roomId,member:digest(session),sourceKey:pubKey,generation:1,action:'grant',issuedAtMs,expiresAtMs:Math.min(issuedAtMs+60000,room.expiresAtMs)},record={...grant,signature:sign(null,Buffer.from(canonicalize({domain:'same-end.publisher-authority.v1',record:grant})),owner.privateKey).toString('base64url')};
  const updated=next(publisher.ws,'publisher-snapshot');host.ws.send(JSON.stringify({type:'publisher-authority',record}));await updated;
  host.ws.close();await new Promise(r=>host.ws.once('close',r));
  const sample={type:'clip-audio-transcript',version:'semk2-clip-audio/1',roomId:room.roomId,sourceKey:pubKey,clipId:rand(),manifestSha256:'a'.repeat(64),durationMs:20000,sampleStartMs:0,sampleEndMs:10000,id:rand(),revision:0,text:'The commentator describes a saved shot.'},proof={...sample,signature:sign(null,Buffer.from(canonicalize({domain:'same-end.clip-audio-transcript.v1',entry:sample})),pub.privateKey).toString('base64url')};
  const response=await fetch(base+'/api/commentary',{method:'POST',headers:{Origin:base,Authorization:'Bearer '+session,'Content-Type':'application/json'},body:JSON.stringify({roomId:room.roomId,sourceKey:pubKey,requestId:rand(),purpose:'clip-caption',transcripts:[proof],publisher:{generation:1,peerId:publisher.welcome.selfId}})});assert.equal(response.status,200);assert.equal(calls,1);
 }finally{for(const ws of sockets)if(ws.readyState!==WebSocket.CLOSED)ws.terminate();await control.close()}
});

test('local picture policy allows only the four Wikimedia image store paths',async()=>{
 const control=createControlServer({testMode:true,iceServers:[]});
 try {
  await new Promise((resolve,reject)=>{control.server.once('error',reject);control.server.listen(0,'127.0.0.1',resolve)});
  const response=await fetch('http://127.0.0.1:'+control.server.address().port+'/api/config');
  assert.equal(response.status,200);
  const allowed=[
   'https://thumb.wikimedia.org/wikipedia/commons/thumb/',
   'https://thumb.wikimedia.org/wikipedia/en/thumb/',
   'https://upload.wikimedia.org/wikipedia/commons/',
   'https://upload.wikimedia.org/wikipedia/en/',
  ];
  const directives=Object.fromEntries(response.headers.get('content-security-policy').split(';').map(value=>value.trim().split(/ +/u)).map(([name,...values])=>[name,values]));
  assert.deepEqual(directives['connect-src'].filter(value=>value.includes('wikimedia.org')),allowed);
  assert.deepEqual(directives['img-src'].filter(value=>value.includes('wikimedia.org')),allowed);
  assert.equal(response.headers.get('referrer-policy'),'no-referrer');
 } finally { await control.close(); }
});
