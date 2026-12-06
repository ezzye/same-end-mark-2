// Two Chrome contexts, only synthetic shared-tab audio and a fake OpenAI upstream.
// The actual programme transcription handler owns validation, room authority and metering.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {createControlServer} from '../server.mjs';
import {makeProgrammeTranscriptionHandler} from '../infra/programme-transcription.mjs';
import {ASR_MODEL,ASR_RUNTIME} from '../asr-assets.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';
import {openRoomSettings} from './room-settings-browser-controls.mjs';

const executablePath=process.env.PILOT_BROWSER;
const version=process.env.PILOT_VERSION;
const output=process.env.PILOT_REPORT;
assert(executablePath&&version&&output);
const title='Same End generated speech and picture';
const transcript='The keeper parries the shot.';
const digest=buffer=>createHash('sha256').update(buffer).digest('hex');
const rawControl=createControlServer({testMode:true,iceServers:[],maxPeers:4});
const {server,rooms}=rawControl;
const handlers=server.listeners('request');
const records=new Map(), requests=[], calls=[], failures=[];
let base, owned, host, peer, closeAudit, releaseModel, failureState, modelHeld=false, stage='starting';
const modelGate=new Promise(resolve=>{releaseModel=resolve});

function item(key){
 if(!key.startsWith('ROOM#'))return records.get(key)??null;
 const room=rooms.get(key.slice(5));
 if(!room)return null;
 const data={
  roomId:room.roomId, sourceKey:room.sourceKey, profile:room.profile,
  hostHash:room.hostHash.toString('hex'),expiresAtMs:room.expiresAtMs,started:!room.pendingUntil,
  members:Object.fromEntries([...room.members].map(([id,m])=>[id,{role:m.role,ready:m.ws.readyState===1}])),
 };
 return {version:parseInt(digest(JSON.stringify(data)).slice(0,12),16),data};
}
const store={
 async get(key){return item(key)},
 async transact(ops){
  if(ops.some(op=>item(op.key)?.version!==op.expected))return false;
  for(const op of ops)if(!op.check)records.set(op.key,{version:(op.expected??0)+1,data:op.data});
  return true;
 },
};
let upstream;
server.removeAllListeners('request');
server.on('request',(req,res)=>{
 const url=new URL(req.url,base);
 if(req.method==='GET'&&url.pathname==='/api/config'){
  const end=res.end.bind(res);
  res.end=body=>end(JSON.stringify({...JSON.parse(body),transcription:{
   available:true,url:new URL('/api/transcription',base).href,maxDurationMs:15000,
  }}));
 }else if(url.pathname==='/api/transcription'){
  void (async()=>{
   const chunks=[];
   for await(const part of req)chunks.push(part);
   const waveform=Buffer.concat(chunks);
   const result=await upstream({rawPath:url.pathname,headers:req.headers,requestContext:{http:{method:req.method}},
    queryStringParameters:Object.fromEntries(url.searchParams),isBase64Encoded:true,body:waveform.toString('base64')});
   if(req.method==='POST')requests.push({status:result.statusCode,code:JSON.parse(result.body).code,pcmSha256:digest(waveform.subarray(44))});
   res.writeHead(result.statusCode,result.headers).end(result.body);
  })().catch(()=>{failures.push('fixture request');res.writeHead(500).end()});
  return;
 }
 for(const handler of handlers)handler.call(server,req,res);
});

const ready=page=>page.waitForFunction(()=>document.querySelector('#chat-status')?.textContent.startsWith('1 chat connection'),undefined,{timeout:20000});
try{
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 base=new URL('http://127.0.0.1:'+server.address().port);
 upstream=makeProgrammeTranscriptionHandler({store,mode:'free-only',apiKey:'fixture-key',origin:base.origin,
  grant:{id:'fixture-grant',startMs:Date.now()-60_000,endMs:Date.now()+600_000,budgetMicroUsd:1_000_000},
  fetchImpl:async(url,options)=>{
   assert.equal(url,'https://api.openai.com/v1/audio/transcriptions');
   assert.equal(options.body.get('model'),'gpt-transcribe');
   const wave=Buffer.from(await options.body.get('file').arrayBuffer());
   calls.push(digest(wave.subarray(44)));
   return calls.length===1?Response.json({text:transcript}):new Response('',{status:503});
  }});
 owned=await launchOwnedBrowser({executablePath,version,label:'programme-transcription',args:[`--auto-select-tab-capture-source-by-title=${title}`]});
 const hostContext=await owned.browser.newContext(),peerContext=await owned.browser.newContext();
 // Raw transcript cards are hidden in the normal moment-focused feed.
 await peerContext.addInitScript(()=>{
  localStorage.setItem('same-end-transcript-posts','1');
  window.peerTranscripts=[];
  const track=channel=>channel.addEventListener('message',event=>{
   try{const row=typeof event.data==='string'&&JSON.parse(event.data);if(row?.type==='automatic-transcript')peerTranscripts.push(row.text)}catch{}
  });
  const Native=RTCPeerConnection;
  window.RTCPeerConnection=new Proxy(Native,{construct(target,args,newTarget){
   const connection=Reflect.construct(target,args,newTarget), open=connection.createDataChannel.bind(connection);
   connection.createDataChannel=(...values)=>{const channel=open(...values);track(channel);return channel};
   connection.addEventListener('datachannel',event=>track(event.channel));
   return connection;
  }});
 });
 await hostContext.addInitScript(workerPath=>{
  localStorage.setItem('same-end-transcript-posts','1');
  window.programmeProbe={microphone:0,tab:false,localSamples:[],sent:[]};
  const originalSend=RTCDataChannel.prototype.send;
  RTCDataChannel.prototype.send=function(message){
   try{const row=typeof message==='string'&&JSON.parse(message);if(row?.type==='automatic-transcript')programmeProbe.sent.push(row.text)}catch{}
   return Reflect.apply(originalSend,this,[message]);
  };
  const display=navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getDisplayMedia=async options=>{
   const stream=await display(options);
   programmeProbe.tab=stream.getVideoTracks()[0]?.getSettings().displaySurface==='browser'&&stream.getAudioTracks().length===1;
   return stream;
  };
  navigator.mediaDevices.getUserMedia=async()=>{programmeProbe.microphone++;throw Error('Microphone forbidden in fixture')};
  const Native=Worker;
  window.Worker=new Proxy(Native,{construct(target,args,newTarget){
   const worker=Reflect.construct(target,args,newTarget);
   if(new URL(String(args[0]),location.href).pathname!==workerPath)return worker;
   const send=worker.postMessage.bind(worker);
   worker.postMessage=(message,...rest)=>{
    if(message?.type==='chunk'){
     const pcm=new Float32Array(message.pcm), bytes=new ArrayBuffer(pcm.length*2), view=new DataView(bytes);
     for(let i=0;i<pcm.length;i++)view.setInt16(i*2,Math.round(pcm[i]*(pcm[i]<0?32768:32767)),true);
     void crypto.subtle.digest('SHA-256',bytes).then(hash=>programmeProbe.localSamples.push(
      Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')));
    }
    return send(message,...rest);
   };
   return worker;
  }});
 },ASR_RUNTIME.worker);
 host=await hostContext.newPage();peer=await peerContext.newPage();
 await host.route('**'+ASR_MODEL.parts[0].path,async route=>{
  modelHeld=true;
  await modelGate;
  await route.continue().catch(()=>{});
 });
 let peerUploads=0;
 peer.on('request',request=>{if(new URL(request.url()).pathname==='/api/transcription')peerUploads++});
 await Promise.all([host.goto(base.href),peer.goto(base.href)]);
 await host.waitForFunction(()=>document.querySelector('#entry-hosted-transcription-option')?.hidden===false);
 assert.equal(await host.locator('#entry-hosted-transcription').isChecked(),true);
 assert.equal(await host.locator('#entry-score').isChecked(),true);
 stage='joining';
 await host.click('#start-chat');
 await host.waitForFunction(()=>!!document.querySelector('#invite-output')?.value);
 await peer.fill('#invite-input',await host.locator('#invite-output').inputValue());
 await peer.click('#join');
 await Promise.all([ready(host),ready(peer)]);
 stage='default host recognition settings';
 await openRoomSettings(host,'#clip-ai-options');
 assert.equal(await host.locator('#hosted-transcription').isChecked(),true);
 assert.equal(await host.locator('#screen-reading-opt-in').isChecked(),true);
 await host.uncheck('#commentary-opt-in');
 await host.uncheck('#clip-caption-opt-in');
 await host.uncheck('#screen-reading-opt-in');
 assert.equal(requests.length,0);
 const fixture=await hostContext.newPage();
 const audio=(await readFile('checks/fixtures/shared-audio-english.wav')).toString('base64');
 await fixture.setContent(`<title>${title}</title><canvas width="640" height="360"></canvas>
 <audio loop autoplay src="data:audio/wav;base64,${audio}"></audio>
 <script>const c=document.querySelector('canvas').getContext('2d');let x=0;
 setInterval(()=>{c.fillStyle='#124b44';c.fillRect(0,0,640,360);c.fillStyle='#e6a857';c.fillRect((x+=9)%560,100,80,80)},50)</script>`);
 await fixture.waitForFunction(()=>document.querySelector('audio').currentTime>0);
 stage='accepting the shared tab';
 await host.bringToFront();await host.click('#moments-start');
 await host.waitForFunction(()=>programmeProbe.tab,undefined,{timeout:25000});
 stage='hosted transcript at the peer';
 await peer.waitForFunction(text=>peerTranscripts.includes(text),transcript,{timeout:35000});
 assert.equal(modelHeld,true);
 assert.equal(await host.evaluate(()=>programmeProbe.localSamples.length),0);
 releaseModel();
 stage='same-audio local fallback at the peer';
 await peer.waitForFunction(text=>peerTranscripts.some(value=>value!==text&&/second goal|family test/i.test(value)),transcript,{timeout:45000});
 assert.equal(requests[0]?.status,200);
 assert.equal(requests[1]?.status,503);
 const {microphone,localSamples}=await host.evaluate(()=>programmeProbe);
 assert(localSamples.includes(requests[1].pcmSha256),'Local decoder must receive the same PCM as the failed upload');
 assert.equal(await peer.evaluate(text=>peerTranscripts.filter(value=>value===text).length,transcript),1);
 assert.equal(microphone,0);assert.equal(peerUploads,0);
 assert.deepEqual(calls.slice(0,2),requests.slice(0,2).map(r=>r.pcmSha256));
 stage='switching to local only';
 await host.uncheck('#hosted-transcription');
 const before=requests.length;
 await host.waitForFunction(()=>document.querySelector('#transcript-status').textContent.includes('Transcribing shared audio locally'),undefined,{timeout:25000});
 await host.waitForFunction(n=>programmeProbe.localSamples.length>n,localSamples.length,{timeout:20000});
 assert.equal(requests.length,before);
 stage='checking explicit opt-outs after host refresh';
 await host.reload();
 await host.waitForFunction(()=>document.querySelector('#entry-hosted-transcription-option')?.hidden===false);
 assert.equal(await host.locator('#entry-hosted-transcription').isChecked(),false);
 assert.equal(await host.locator('#entry-score').isChecked(),false);
 assert.equal(requests.length,before);
 assert.deepEqual(failures,[]);
 stage='passed';
}catch(error){
 failures.push(String(error.message).split('\n',1)[0]);
 if(host&&peer)failureState={
  host:await host.evaluate(()=>({status:document.querySelector('#transcript-status')?.textContent,
   sent:programmeProbe.sent,local:programmeProbe.localSamples.length})).catch(()=>null),
  peer:await peer.evaluate(()=>({received:peerTranscripts,visible:document.querySelectorAll('#room-timeline [data-transcript-id]').length})).catch(()=>null),
 };
 process.exitCode=1;
}finally{
 releaseModel();
 if(owned)closeAudit=await owned.close();
 await rawControl.close();
 const evidence={passed:stage==='passed'&&!!closeAudit?.passed,stage,failures,failureState,modelHeld,
  statuses:requests.map(({status,code})=>({status,code})),providerAttempts:calls.length,cleanBrowser:!!closeAudit?.passed};
 await writeFile(output,JSON.stringify(evidence,null,2)+'\n',{mode:0o600});
 console.log(JSON.stringify(evidence));
 if(!evidence.passed)process.exitCode=1;
}
