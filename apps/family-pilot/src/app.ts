import {enableTrace, trace, traceSnapshot} from './pipeline-trace';
import {createPeerEngine} from './peer-engine';
import {startPublisher} from './media-source';
import {createPlayout} from './playout';
import {createSourceIdentity,randomKey,signHead,verifyHead} from './authority';
import type {PeerEngine,PeerInfo,Publisher,Playout,LiveHead,ObjectDescriptor,MediaInput} from './contracts';

const $=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
let player=$<HTMLVideoElement>('player');const preview=$<HTMLVideoElement>('preview');
const wait=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
const limit=<T>(p:Promise<T>,label:string,ms=15000)=>new Promise<T>((resolve,reject)=>{const timer=setTimeout(()=>reject(Error(label+' timed out')),ms);p.then(v=>{clearTimeout(timer);resolve(v)},e=>{clearTimeout(timer);reject(e)})});
async function roomRequest(path:string,init:RequestInit,signal:AbortSignal){
 const request=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined,onAbort:()=>void=()=>{};
 const cancelled=new Promise<never>((_,reject)=>{onAbort=()=>{request.abort();reject(new DOMException('Room request cancelled','AbortError'))};signal.addEventListener('abort',onAbort,{once:true});if(signal.aborted)onAbort();timer=setTimeout(()=>{request.abort();reject(Error('The room request timed out. Please try again.'))},15000)});
 try{return await Promise.race([(async()=>{const response=await fetch(path,{...init,signal:request.signal});const data=await response.json();return {response,data}})(),cancelled])}
 finally{clearTimeout(timer);signal.removeEventListener('abort',onAbort)}
}
type Config={testMode:boolean;signalPath:string;signalUrl?:string;socketAuth?:'ticket';maxPeers:number};
let config:Config;
let role:'host'|'viewer'|null=null,roomId='',selfId='',token='',sourceKey='',lastInvitation='';
let ws:WebSocket|undefined,engine:PeerEngine|undefined,publisher:Publisher|undefined,playout:Playout|undefined;
let capture:MediaStream|undefined,session=0,captureRequest=0,controller=new AbortController(),leaving=false,sourcePrivate:CryptoKey|undefined;
let sourceEpoch='',headSequence=0,sourceObjects:ObjectDescriptor[]=[],latestHead:LiveHead|undefined,acceptedSequence=-1,acceptedEpoch='';
let peers=new Map<string,PeerInfo>(),peerStates=new Map<string,string>(),processing=false,nextSequence:number|undefined,initAppended=false,wantsPlay=false,playing=false;
const pendingSignals=new Map<string,{items:unknown[];bytes:number;timer:ReturnType<typeof setTimeout>}>();
function forgetPending(id?:string){for(const [key,pending] of pendingSignals)if(!id||key===id){clearTimeout(pending.timer);pendingSignals.delete(key)}}
function queueAuthenticatedSignal(id:string,data:unknown){
 if(!/^[A-Za-z0-9_-]{16}$/.test(id))throw Error('Invalid participant reference');
 let pending=pendingSignals.get(id);
 if(!pending){if(pendingSignals.size>=8)throw Error('Pending peer limit reached');pending={items:[],bytes:0,timer:setTimeout(()=>forgetPending(id),5000)};pendingSignals.set(id,pending)}
 const size=JSON.stringify(data).length;if(pending.items.length>=32||pending.bytes+size>128*1024)throw Error('Pending signal limit reached');pending.items.push(data);pending.bytes+=size;
}
let receivedObjects=0,publisherState='idle',playbackState='waiting',lastError='',headChain=Promise.resolve(),publishTimer:ReturnType<typeof setInterval>|undefined,stoppingPublisher:Promise<void>|undefined;
let peerEvents:string[]=[],lastControlError='';
let testAudio:AudioContext|undefined,analyser:AnalyserNode|undefined,audioSignalPeak=0,audioToneDb=-120,syntheticCleanup:(()=>void)|undefined;

function message(text:string,error=false){const e=$('message');e.textContent=text;e.classList.toggle('hidden',!text);e.classList.toggle('error',error)}
function failure(error:unknown){lastError=error instanceof Error?error.message:'The operation failed';message(lastError,true)}
function send(value:unknown){if(ws?.readyState!==WebSocket.OPEN)throw Error('The room coordinator is unavailable');ws.send(JSON.stringify(value))}
function display(){
 const connected=[...peerStates.values()].filter(s=>s==='connected').length;
 $('connection-state').textContent=connected?`${connected} peer connection${connected===1?'':'s'}`:'Finding a usable peer path';
 const stats=playout?.stats();$('buffer-state').textContent=stats?`${Number(stats.bufferedSeconds||0).toFixed(1)} seconds`:'Waiting for video';
 $('members-state').textContent=`${peers.size+1} participant${peers.size?'s':''}`;
 $('room-status').textContent=role?(role==='host'?'Hosting a private room':'Joined a private room'):'No room joined';
 $('diagnostics').textContent=JSON.stringify(snapshot(),null,2);
}
function showSession(){
 $('welcome').classList.add('hidden');$('session-panel').classList.remove('hidden');
 $('host-panel').classList.toggle('hidden',role!=='host');$('viewer-panel').classList.toggle('hidden',role!=='viewer');display();
}
async function linkPeer(peer:PeerInfo){
 if(!engine||peer.id===selfId)return;
 peers.set(peer.id,peer);peerStates.set(peer.id,'connecting');
 if(selfId<peer.id)await engine.connect(peer.id,true);
 const pending=pendingSignals.get(peer.id);forgetPending(peer.id);
 if(pending)for(const data of pending.items)await engine.handleSignal(peer.id,data);
 display();
}
async function connectRoom(info:{roomId:string;token:string;sourceKey:string},newRole:'host'|'viewer',forwarding=true){
 const generation=session;role=newRole;roomId=info.roomId;token=info.token;sourceKey=info.sourceKey;
 const url=config.signalUrl||new URL(config.signalPath,location.href).href.replace(/^http/,'ws');
 let ticket:string|undefined,socket:WebSocket|undefined;
 try{
 if(config.socketAuth==='ticket'){
  const {response,data}=await roomRequest('/api/socket-ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({roomId,token,sourceKey,forwarding})},controller.signal);
  if(!response.ok)throw Error(data.error||'The room invitation is unavailable');ticket=data.ticket;
  if(generation!==session)throw new DOMException('Join cancelled','AbortError');
 }
 const activeSocket=socket=ws=new WebSocket(url,ticket?['semk2',ticket]:undefined);
 await limit(new Promise<void>((resolve,reject)=>{
  activeSocket.onopen=()=>activeSocket.send(JSON.stringify({type:'auth',roomId,token,sourceKey,forwarding}));
  activeSocket.onerror=()=>reject(Error('Cannot reach the private room coordinator'));
  activeSocket.onclose=()=>{if(generation!==session||leaving){reject(new DOMException('Join cancelled','AbortError'));return}message('The room connection was interrupted. Existing verified playback may continue; use Rejoin live if it stops.',true);reject(Error('The room connection closed'))};
  activeSocket.onmessage=event=>{void(async()=>{
   if(generation!==session)return;
   const m=JSON.parse(event.data);if(m.type==='error'){lastControlError=m.message==='Control request rejected'?'Control request rejected':'other';throw Error(m.message||'Room request rejected')}
   if(m.type==='welcome'){
    if(m.sourceKey!==sourceKey||m.roomId!==roomId||m.role!==newRole)throw Error('The invitation does not match this source');
    selfId=m.selfId;engine=createPeerEngine({selfId,roomId,iceServers:m.iceServers,canServe:()=>newRole==='host'||forwarding,sendSignal:(to,data)=>{if(generation===session)send({type:'signal',to,data})},onState:(id,state,detail)=>{if(generation!==session)return;peerStates.set(id,state);const states=['new','connecting','connected','disconnected','failed','closed'],reasons=['closed','duplicate control','control closed','control error','failed','offer failed','signalling failed','transfer failed','slot unavailable','unexpected ack','unexpected generation','bad frame','slot closed','object unavailable','peer timeout'];peerEvents.push((states.includes(state)?state:'other')+(detail?':'+(reasons.includes(detail)?detail:'other'):''));if(peerEvents.length>32)peerEvents.shift();display();if(state==='connected')void processMedia().catch(failure)},onStats:()=>display(),maxObjectBytes:8*1024*1024,maxCacheBytes:64*1024*1024});
    if(newRole==='viewer')playout=createPlayout({element:player,onState:(state,detail)=>{if(generation!==session)return;playbackState=state;$('playback-state').textContent=detail||state;if(state==='error')message(detail||'Playback failed. Use Rejoin live.',true);display()},onStats:()=>display()});
    peers=new Map((m.peers||[]).map((p:PeerInfo)=>[p.id,p]));for(const p of peers.values())void linkPeer(p).catch(failure);
    showSession();resolve();if(m.head)await acceptHead(m.head);return;
   }
   if(m.type==='peer-joined'){await linkPeer(m.peer);return}
   if(m.type==='peer-left'){peers.delete(m.id);peerStates.delete(m.id);forgetPending(m.id);engine?.closePeer(m.id);display();return}
   if(m.type==='signal'){
    // Cloud control invocations may deliver authenticated signal before peer-joined.
    // Wait for its room membership hint rather than creating an unbound peer.
    if(!peers.has(m.from)){queueAuthenticatedSignal(m.from,m.data);return}
    await engine?.handleSignal(m.from,m.data);return;
   }
   if(m.type==='head')await acceptHead(m.head);
  })().catch(error=>{failure(error);reject(error)})};
 }), 'Room join');}catch(error){
  if(socket){socket.onmessage=null;socket.onclose=null;socket.onerror=null;socket.close()}
  if(generation===session)await leave();
  throw error;
 }
}
function suppliers(){return [...peers.values()].sort((a,b)=>(a.role==='host'?1:0)-(b.role==='host'?1:0)||a.id.localeCompare(b.id)).filter(p=>p.role==='host'||p.forwarding).map(p=>p.id)}
async function acceptHead(head:LiveHead){
 const generation=session;if(role!=='viewer')return;
 await verifyHead(head,roomId,sourceKey);if(generation!==session)return;
 if(head.sequence<=acceptedSequence)return;
 if(acceptedEpoch&&head.epochId!==acceptedEpoch)throw Error('The source session changed. Rejoin with a new invitation.');
 acceptedSequence=head.sequence;acceptedEpoch=head.epochId;latestHead=head;
 trace('head-accept',{head:head.sequence,seq:Math.max(0,...head.objects.filter(o=>o.kind==='media').map(o=>o.sequence))});
 void processMedia().catch(failure);
}
async function maybePlay(){
 if(!wantsPlay||!playout||playing||!player.paused||Number(playout.stats().bufferedSeconds)<1)return;
 playing=true;try{await limit(playout.play(),'Playback start',8000)}catch(error){message('Press Enable sound and play to start playback. '+(error instanceof Error?error.message:''),true)}finally{playing=false}
}
async function processMedia(){
 if(processing||role!=='viewer'||!latestHead||!engine||!playout)return;
 processing=true;const generation=session;
 try{
  while(generation===session&&latestHead&&engine&&playout){
   if(latestHead.expiresAtMs<Date.now())throw Error('Live source metadata expired. Waiting for a fresh source.');
   const head=latestHead,init=head.objects.find(o=>o.kind==='init'),media=head.objects.filter(o=>o.kind==='media').sort((a,b)=>a.sequence-b.sequence);
   if(!init||!media.length)return;
   let descriptor:ObjectDescriptor|undefined;
   if(!initAppended)descriptor=init;
   else {if(nextSequence===undefined)nextSequence=media[Math.max(0,media.length-3)].sequence;descriptor=media.find(o=>o.sequence===nextSequence);if(!descriptor){if(nextSequence<media[0].sequence)throw Error('The retained video has moved past your position. Use Rejoin live.');if(head.ended){playout.end();$('playback-state').textContent='The source stopped; finishing the remaining buffer.'}return}}
   const available=suppliers();if(!available.length)return;
   let bytes:Uint8Array|undefined,last:unknown;
   for(let attempt=0;attempt<3&&generation===session;attempt++){try{bytes=await engine.fetch(descriptor,available,controller.signal);break}catch(error){last=error;if(controller.signal.aborted)throw error;await wait(500)}}
   if(!bytes)throw last||Error('No peer currently has the required video. Rejoin live if the source is running.');
   if(generation!==session)return;
   await playout.append(descriptor,bytes);receivedObjects++;
   if(descriptor.kind==='init')initAppended=true;else nextSequence=descriptor.sequence+1;
   await maybePlay();display();
  }
 }finally{if(generation===session)processing=false}
}
async function publishHead(ended=false){
 if(role!=='host'||!sourcePrivate)return;
 const generation=session;
 const work=headChain.catch(()=>{}).then(async()=>{
  if(generation!==session||!sourcePrivate)return;
  const now=Date.now();const head=await signHead({version:'semk2-pilot/1',roomId,epochId:sourceEpoch,sequence:headSequence++,issuedAtMs:now,expiresAtMs:now+45000,ended,objects:[...sourceObjects]},sourcePrivate);
  if(generation===session){trace('head-send',{head:head.sequence,seq:Math.max(0,...head.objects.filter(o=>o.kind==='media').map(o=>o.sequence))});send({type:'head',head});}
 });
 headChain=work.catch(()=>{});await work;
}
async function publishObject(object:MediaInput){
 const generation=session;if(!engine)throw Error('The peer engine is unavailable');
 const descriptor=await engine.put(object);if(generation!==session)return;
 sourceObjects.push(descriptor);
 const newest=descriptor.mediaStartMs;sourceObjects=sourceObjects.filter(o=>o.kind==='init'||newest-o.mediaStartMs<100000).slice(-128);
 await publishHead();
}
async function beginPublishing(stream:MediaStream){
 const generation=session;
 const current=()=>{if(generation!==session)throw new DOMException('Share cancelled','AbortError')};
 try{
 if(!stream.getVideoTracks().some(t=>t.readyState==='live')||!stream.getAudioTracks().some(t=>t.readyState==='live'))throw Error('No shared audio or video track was returned. Choose a browser tab and enable Share tab audio.');
 capture=stream;preview.srcObject=stream;
 const identity=await createSourceIdentity();current();sourcePrivate=identity.privateKey;sourceKey=identity.publicKey;sourceEpoch=randomKey();
 const hostAccess=new URLSearchParams(location.hash.slice(1)).get('host')||'';
 const {response,data:created}=await roomRequest('/api/rooms',{method:'POST',headers:{'Content-Type':'application/json',...(hostAccess?{'X-Create-Key':hostAccess}:{})},body:JSON.stringify({sourceKey})},controller.signal);
 current();if(!response.ok)throw Error(created.error||'Cannot create a room. Open your private hosting link.');
 await connectRoom({roomId:created.roomId,token:created.hostToken,sourceKey},'host');current();
 const invite=new URL(location.origin+'/');invite.hash=new URLSearchParams({room:created.roomId,join:created.viewerToken,source:sourceKey}).toString();lastInvitation=invite.href;$<HTMLInputElement>('invite-output').value=lastInvitation;
 const started=await startPublisher(stream,{signal:controller.signal,onObject:publishObject,onState:(state,detail)=>{if(generation!==session)return;publisherState=state;$('publisher-state').textContent=detail||state;if(state==='error'){failure(Error(detail||'The source stopped producing video'));void stopPublishing().catch(failure)}display()},width:1280,height:720,frameRate:30,videoBitrate:1800000,audioBitrate:96000,fragmentSeconds:2});
 if(generation!==session){await started.stop().catch(()=>{});current()}publisher=started;
 for(const track of stream.getTracks())track.addEventListener('ended',()=>{if(role==='host')void stopPublishing().catch(failure)});
 publishTimer=setInterval(()=>{void publishHead().catch(failure)},10000);
 return {inviteUrl:lastInvitation};
 }catch(error){stream.getTracks().forEach(t=>t.stop());if(generation===session)await leave();throw error}
}
function stopPublishing():Promise<void>{
 if(stoppingPublisher)return stoppingPublisher;
 // End capture immediately; encoder finalization must not prolong sharing consent.
 capture?.getTracks().forEach(t=>t.stop());capture=undefined;preview.srcObject=null;syntheticCleanup?.();syntheticCleanup=undefined;
 stoppingPublisher=(async()=>{
 if(publishTimer){clearInterval(publishTimer);publishTimer=undefined}
 let error:unknown;
 try{if(publisher){const current=publisher;publisher=undefined;await current.stop()}}catch(e){error=e}
 finally{
  try{if(role==='host')await publishHead(true)}catch(e){error=error||e}
  publisherState='stopped';$('publisher-state').textContent='Cast stopped';
 }
 if(error)throw error;
 })();
 return stoppingPublisher;
}
async function leave(){
 leaving=true;session++;captureRequest++;forgetPending();controller.abort();if(publishTimer)clearInterval(publishTimer);publishTimer=undefined;
 capture?.getTracks().forEach(t=>t.stop());capture=undefined;syntheticCleanup?.();syntheticCleanup=undefined;
 const current=publisher;publisher=undefined;await current?.stop().catch(()=>{});
 ws?.close();ws=undefined;engine?.close();engine=undefined;await playout?.close();playout=undefined;
 await testAudio?.close().catch(()=>{});testAudio=undefined;analyser=undefined;audioSignalPeak=0;audioToneDb=-120;
 const oldPlayer=player;player=oldPlayer.cloneNode(false) as HTMLVideoElement;oldPlayer.replaceWith(player);bindPlayerIntent();
 role=null;sourcePrivate=undefined;sourceObjects=[];sourceEpoch='';headSequence=0;headChain=Promise.resolve();stoppingPublisher=undefined;latestHead=undefined;acceptedSequence=-1;acceptedEpoch='';peers.clear();peerStates.clear();peerEvents=[];lastControlError='';processing=false;nextSequence=undefined;initAppended=false;wantsPlay=false;playing=false;receivedObjects=0;lastError='';controller=new AbortController();preview.srcObject=null;
 $('welcome').classList.remove('hidden');for(const id of ['host-panel','viewer-panel','session-panel'])$(id).classList.add('hidden');leaving=false;display();
}
async function joinInvitation(invitation:string,forwarding=true){
 const url=new URL(invitation);if(url.origin!==location.origin)throw Error('Open this invitation in its original website.');
 const p=new URLSearchParams(url.hash.slice(1)),id=p.get('room'),join=p.get('join'),key=p.get('source');
 if(!id||!join||!key||!/^[A-Za-z0-9_-]{43}$/.test(join)||!/^[A-Za-z0-9_-]{43}$/.test(key))throw Error('The private invitation is incomplete');
 await leave();lastInvitation=invitation;wantsPlay=true;
 await connectRoom({roomId:id,token:join,sourceKey:key},'viewer',forwarding);
 if(config.testMode)enableAudioMeasurement();
}
function enableAudioMeasurement(){
 if(testAudio)return;testAudio=new AudioContext();analyser=testAudio.createAnalyser();const source=testAudio.createMediaElementSource(player);source.connect(analyser);analyser.connect(testAudio.destination);void testAudio.resume();
}
function snapshot(){
 if(analyser){const data=new Float32Array(analyser.fftSize);analyser.getFloatTimeDomainData(data);for(const x of data)audioSignalPeak=Math.max(audioSignalPeak,Math.abs(x));const bins=new Float32Array(analyser.frequencyBinCount);analyser.getFloatFrequencyData(bins);audioToneDb=Math.max(audioToneDb,bins[Math.round(440*analyser.fftSize/testAudio!.sampleRate)]||-120)}
 const media=playout?.stats()||{},stats=engine?.stats()||{};
 return {joined:!!role,role,publisherState,playbackState,presentedFrames:Number(media.presentedFrames||0),playhead:Number(media.currentTime||0),bufferedSeconds:Number(media.bufferedSeconds||0),paused:player.paused,audioSignalPeak:Number(audioSignalPeak.toFixed(4)),audioToneDb:Number(audioToneDb.toFixed(1)),routes:stats.route&&stats.route!=='unknown'?[String(stats.route)]:[],peers:peers.size,peerEvents:[...peerEvents],lastControlError,receivedObjects,peerStats:stats,errors:lastError?[lastError]:[]};
}
async function synthetic(){
 const canvas=document.createElement('canvas');canvas.width=640;canvas.height=360;const ctx=canvas.getContext('2d')!;let frame=0;
 const draw=setInterval(()=>{ctx.fillStyle='#12372c';ctx.fillRect(0,0,640,360);ctx.fillStyle='#f2bc42';ctx.fillRect((frame*7)%580,100,60,60);ctx.fillStyle='white';ctx.font='32px sans-serif';ctx.fillText('Same End '+frame,25,290);frame++},50);
 const audio=new AudioContext({sampleRate:48000}),osc=audio.createOscillator(),gain=audio.createGain(),dest=audio.createMediaStreamDestination();osc.frequency.value=440;gain.gain.value=.2;osc.connect(gain);gain.connect(dest);osc.start();await audio.resume();
 const stream=canvas.captureStream(20);stream.addTrack(dest.stream.getAudioTracks()[0]);syntheticCleanup=()=>{clearInterval(draw);osc.stop();void audio.close()};return stream;
}
let uiBusy=false;
async function ui(action:()=>Promise<unknown>){if(uiBusy)return;uiBusy=true;message('');$('cancel-action').classList.remove('hidden');for(const id of ['start','join'])$<HTMLButtonElement>(id).disabled=true;try{await action()}catch(error){if(!(error instanceof DOMException&&error.name==='AbortError'))failure(error)}finally{uiBusy=false;$('cancel-action').classList.add('hidden');for(const id of ['start','join'])$<HTMLButtonElement>(id).disabled=false}}
$('start').onclick=()=>void ui(async()=>{const request=++captureRequest;const generation=session;const stream=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:30},audio:true});if(request!==captureRequest||generation!==session){stream.getTracks().forEach(t=>t.stop());return}try{await leave();await beginPublishing(stream)}catch(error){stream.getTracks().forEach(t=>t.stop());throw error}});
$('join').onclick=()=>void ui(()=>joinInvitation($<HTMLInputElement>('invite-input').value,$<HTMLInputElement>('forwarding').checked));
$('copy').onclick=()=>void ui(async()=>{await navigator.clipboard.writeText(lastInvitation);message('Invitation copied. Send it privately to your family.')});
$('stop').onclick=()=>void ui(stopPublishing);
$('leave').onclick=()=>void ui(leave);
$('cancel-action').onclick=()=>{void leave().catch(failure);message('Cancelling the pending action. Close the browser sharing picker if it is still open.')};
$('play').onclick=()=>{wantsPlay=true;if(testAudio)void testAudio.resume();void maybePlay()};
$('pause').onclick=()=>{wantsPlay=false;playout?.pause()};
$('rejoin').onclick=()=>void ui(()=>joinInvitation(lastInvitation,$<HTMLInputElement>('forwarding').checked));
function bindPlayerIntent(){
 player.addEventListener('pause',()=>{if(!player.ended)wantsPlay=false});
 player.addEventListener('play',()=>{if(!player.paused&&!player.ended)wantsPlay=true});
}
bindPlayerIntent();
window.addEventListener('pagehide',()=>{captureRequest++;session++;capture?.getTracks().forEach(t=>t.stop());controller.abort();engine?.close();ws?.close();syntheticCleanup?.()});
setInterval(()=>{if(role){display();if(wantsPlay)void maybePlay();if(latestHead&&!processing)void processMedia().catch(failure)}},1000);
void(async()=>{const {response,data}=await roomRequest('/api/config',{},controller.signal);if(!response.ok)throw Error('The room service is unavailable. Please reload.');config=data;for(const id of ['start','join'])$<HTMLButtonElement>(id).disabled=false;const params=new URLSearchParams(location.hash.slice(1));if(params.has('join')){$<HTMLInputElement>('invite-input').value=location.href;message('Your private invitation is ready. Press Join private room.')}if(config.testMode){(window as any).sameEndPilotTest={enableTrace,traceSnapshot,createAndPublish:async()=>{await leave();return beginPublishing(await synthetic())},join:(invite:string,options:{forwarding?:boolean}={})=>joinInvitation(invite,options.forwarding!==false),snapshot,leave,pause:()=>{wantsPlay=false;playout?.pause()},play:async()=>{wantsPlay=true;await maybePlay()},stopPublisher:stopPublishing};}})().catch(failure);
