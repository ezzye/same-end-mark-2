import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,generateKeyPairSync,sign} from 'node:crypto';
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
