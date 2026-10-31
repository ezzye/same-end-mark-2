import Wire from 'bittorrent-protocol'
import bencode from 'bencode'
import {Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioBufferSource} from 'mediabunny'

const pieceSize=16384, cap=65536, timeout=8000
const hex=x=>Array.from(x,b=>b.toString(16).padStart(2,'0')).join('')
const digest=async (alg,bytes)=>new Uint8Array(await crypto.subtle.digest(alg,bytes))
const delay=ms=>new Promise(r=>setTimeout(r,ms))
function deadline(promise,label,ms=5000){
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error(label+' timeout')),ms)
  Promise.resolve(promise).then(value=>{clearTimeout(timer);resolve(value)},error=>{clearTimeout(timer);reject(error)})
 })
}
function mediaEvent(target,event,action,label,ms=5000){
 return new Promise((resolve,reject)=>{
  let timer
  const cleanup=()=>{clearTimeout(timer);target.removeEventListener(event,success);target.removeEventListener('error',failure);target.removeEventListener('abort',failure)}
  const success=()=>{cleanup();resolve()}
  const failure=()=>{cleanup();reject(Error(label+' failed'))}
  target.addEventListener(event,success,{once:true});target.addEventListener('error',failure,{once:true});target.addEventListener('abort',failure,{once:true})
  timer=setTimeout(()=>{cleanup();reject(Error(label+' timeout'))},ms)
  try{action?.()}catch(error){cleanup();reject(error)}
 })
}
async function wait(fn,label) {const end=Date.now()+timeout; while(!fn()){if(Date.now()>end)throw Error('timeout: '+label); await delay(5)}}
async function object(seed,size=40001) {
  const bytes=Uint8Array.from({length:size},(_,i)=>(i*31+seed*17+(i>>8))&255)
  return describe(bytes,'synthetic-'+seed)
}
async function describe(bytes,name){
  const size=bytes.length; const hashes=[]; for(let i=0;i<size;i+=pieceSize)hashes.push(await digest('SHA-1',bytes.slice(i,i+pieceSize)))
  const pieces=new Uint8Array(hashes.length*20); hashes.forEach((x,i)=>pieces.set(x,i*20))
  const info=bencode.encode({length:size,name,'piece length':pieceSize,pieces})
  return {bytes,size,hashes,infoHash:hex(await digest('SHA-1',info)),sha256:hex(await digest('SHA-256',bytes))}
}
async function verify(meta,bytes){if(bytes.length!==meta.size)return false; for(let i=0;i<meta.hashes.length;i++)if(hex(await digest('SHA-1',bytes.slice(i*pieceSize,(i+1)*pieceSize)))!==hex(meta.hashes[i]))return false; return hex(await digest('SHA-256',bytes))===meta.sha256}
const counter={peerConnections:0,offers:0,channels:0,objectsVerified:0,requests:0,pieces:0,staleFramesIgnored:0,integrityRejected:0,maxBuffered:0,handshakes:0,malformedRetired:0}
function frame(g,t,data=new Uint8Array()){const b=new Uint8Array(5+data.length);new DataView(b.buffer).setUint32(0,g);b[4]=t;b.set(data,5);return b}
async function makeLink(){
  let a,b
  try {
  a=new RTCPeerConnection({iceServers:[]});counter.peerConnections++
  b=new RTCPeerConnection({iceServers:[]});counter.peerConnections++
  const ctl=a.createDataChannel('control'), slot=a.createDataChannel('slot-0');counter.channels+=2
  const incoming={}; b.ondatachannel=e=>{incoming[e.channel.label]=e.channel}
  const offer=await a.createOffer();counter.offers++;await a.setLocalDescription(offer);await wait(()=>a.iceGatheringState==='complete','ICE A'); await b.setRemoteDescription(a.localDescription);await b.setLocalDescription(await b.createAnswer());await wait(()=>b.iceGatheringState==='complete','ICE B');await a.setRemoteDescription(b.localDescription)
  await wait(()=>ctl.readyState==='open'&&slot.readyState==='open'&&incoming.control?.readyState==='open'&&incoming['slot-0']?.readyState==='open','channels')
  const ends=[{ctl,slot,pc:a,g:0},{ctl:incoming.control,slot:incoming['slot-0'],pc:b,g:0}];
  for(const e of ends){e.slot.binaryType='arraybuffer';e.ctl.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.op==='OPEN'){if(e.g && m.generation!==e.g+1)throw Error('bad generation'); e.g=m.generation;e.infoHash=m.infoHash;e.ctl.send(JSON.stringify({op:'OPEN_ACK',slot:0,generation:e.g,infoHash:e.infoHash}))}else if(m.op==='OPEN_ACK'){if(m.generation===e.g&&m.infoHash===e.infoHash)e.openAck=true}else if(m.op==='CLOSE_ACK'){if(m.generation===e.g)e.closeAck=true}};e.slot.onmessage=ev=>{const x=new Uint8Array(ev.data);if(x.length<5){counter.malformedRetired++;e.retired=true;a.close();b.close();return}const g=new DataView(x.buffer,x.byteOffset,x.byteLength).getUint32(0);if(g<e.g){counter.staleFramesIgnored++;return} if(g!==e.g||x.length<5)throw Error('invalid frame');if(x[4]===0){if(!e.wire)throw Error('data before open');e.wire.write(x.subarray(5))}else if(x[4]===1&&x.length===5){e.remoteFin=true;e.ctl.send(JSON.stringify({op:'CLOSE_ACK',slot:0,generation:g}))}else throw Error('invalid type')}}
  return {ends,close(){a.close();b.close()}}
  } catch (error) {
    a?.close();b?.close()
    throw error
  }
}
function attach(e,meta,serving,mode){
 const w=e.wire=new Wire('webrtc');e.remoteFin=false;e.closeAck=false;e.pending=Promise.resolve();let queued=0
 w.on('error',err=>{e.error=err.message});w.on('data',chunk=>{queued+=chunk.length;if(queued>cap)throw Error('producer queue exceeded');e.pending=e.pending.then(async()=>{for(let i=0;i<chunk.length;i+=16379){await wait(()=>e.slot.bufferedAmount<=cap,'backpressure');const max=Math.min(16384,e.pc.sctp?.maxMessageSize||16384)-5;if(max<=0)throw Error('SCTP limit');for(let j=i;j<Math.min(i+16379,chunk.length);j+=max){const out=frame(e.g,0,chunk.subarray(j,Math.min(j+max,i+16379)));e.slot.send(out);counter.maxBuffered=Math.max(counter.maxBuffered,e.slot.bufferedAmount)}}queued-=chunk.length})})
 w.on('handshake',hash=>{if(hash!==meta.infoHash){e.error='wrong infohash';return} counter.handshakes++;if(serving)w.unchoke()})
 if(serving)w.on('request',(index,offset,length,cb)=>{counter.requests++;const start=index*pieceSize+offset;let out=serving.slice(start,start+length);if(mode==='corrupt'&&index===0){out=out.slice();out[0]^=1}if(mode==='truncate'&&index===0)out=out.slice(0,-1);counter.pieces++;cb(null,out)})
 w.handshake(meta.infoHash,crypto.getRandomValues(new Uint8Array(20)))
 return w
}
async function transfer(link,meta,cache,mode='normal',injectStale=false){
 const [src,dst]=link.ends; src.g++;if(src.g===0xffffffff)throw Error('generation exhaustion');src.infoHash=meta.infoHash;src.openAck=false;src.error=dst.error=null
 src.ctl.send(JSON.stringify({op:'OPEN',slot:0,generation:src.g,infoHash:meta.infoHash}));await wait(()=>src.openAck&&dst.g===src.g,'OPEN_ACK')
 // Both endpoints are ready before either wire emits bytes; ACK alone does not order different channels.
 const send=attach(src,meta,cache,mode),recv=attach(dst,meta,null,mode)
 if(injectStale)src.slot.send(frame(src.g-1,0,new Uint8Array([99,98,97])))
 await wait(()=>counter.handshakes>=transfer.expected+2||src.error||dst.error,'handshakes');transfer.expected+=2;if(src.error||dst.error)throw Error(src.error||dst.error)
 recv.interested();await wait(()=>!recv.peerChoking,'unchoke')
 let chunks=[];for(let i=0;i<meta.hashes.length;i++){const len=Math.min(pieceSize,meta.size-i*pieceSize);let block;try{block=await Promise.race([new Promise((resolve,reject)=>recv.request(i,0,len,(err,data)=>err?reject(err):resolve(data))),delay(1500).then(()=>{throw Error('request timeout')})])}catch(err){if(mode!=='truncate')throw err;break}chunks.push(block);if(block.length!==len)break}
 const bytes=new Uint8Array(chunks.reduce((n,c)=>n+c.length,0));let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length}
 const good=await verify(meta,bytes);if(good)counter.objectsVerified++;else counter.integrityRejected++
 await Promise.all([src.pending,dst.pending]);for(const e of [src,dst])e.slot.send(frame(e.g,1));await wait(()=>src.remoteFin&&dst.remoteFin&&src.closeAck&&dst.closeAck&&src.slot.bufferedAmount===0&&dst.slot.bufferedAmount===0,'FIN barrier');send.destroy();recv.destroy();src.wire=dst.wire=null
 return good?bytes:null
}
transfer.expected=0
async function run(){for(const k in counter)counter[k]=0;transfer.expected=0;let sf,fl;try{sf=await makeLink();fl=await makeLink();const initial=[counter.peerConnections,counter.offers,counter.channels];const source=new Map(),forwarder=new Map(),leaf=new Map();for(let i=1;i<=3;i++){const m=await object(i);source.set(m.infoHash,m.bytes);const f=await transfer(sf,m,source.get(m.infoHash),'normal',i===2);if(!f)throw Error('source transfer failed');forwarder.set(m.infoHash,f);const l=await transfer(fl,m,forwarder.get(m.infoHash));if(!l||!await verify(m,l)||l.some((value,index)=>value!==m.bytes[index]))throw Error('leaf mismatch');if([counter.peerConnections,counter.offers,counter.channels].some((n,index)=>n!==initial[index]))throw Error('session churn');leaf.set(m.infoHash,l)}const bad=await object(9);if(await transfer(sf,bad,bad.bytes,'corrupt'))throw Error('corruption accepted');if(await transfer(sf,bad,bad.bytes,'truncate'))throw Error('truncation accepted');if(counter.staleFramesIgnored!==1||counter.integrityRejected!==2||leaf.size!==3)throw Error('test assertion');const churnConnections={peerConnections:counter.peerConnections,offers:counter.offers,channels:counter.channels};const malformed=await makeLink();try{malformed.ends[0].slot.send(new Uint8Array([0,1,2]));await wait(()=>malformed.ends[1].retired&&malformed.ends[1].pc.connectionState==='closed','malformed retirement')}finally{malformed.close()}if(counter.malformedRetired!==1)throw Error('malformed frame not rejected');return {churnConnections,status:'PASS local synthetic subgate',topology:'source → verified forwarder → leaf; no source-to-leaf connection',objectsAtLeaf:leaf.size,...counter,limitations:'No authentication, TURN, signed descriptors, media, cross-browser interop, timeouts under fault, or T033 soak qualified.'}}finally{sf?.close();fl?.close()}}
window.runSpike=run
let testBusy=false
async function runFromUI(action,output,failPrefix){
 if(testBusy)return
 testBusy=true
 const buttons=[document.querySelector('#run'),document.querySelector('#run-av')];buttons.forEach(button=>button.disabled=true)
 output.textContent='Running…'
 try{output.textContent=JSON.stringify(await action(),null,2)}catch(e){output.textContent=failPrefix+e.message}finally{testBusy=false;buttons.forEach(button=>button.disabled=false)}
}
document.querySelector('#run').onclick=()=>runFromUI(run,document.querySelector('#result'),'FAIL: ')


let captureStream=null,captureGeneration=0,capturePending=false
const captureStatus=document.querySelector('#capture-status'), preview=document.querySelector('#preview'), stopButton=document.querySelector('#stop'),captureButton=document.querySelector('#capture')
function updateCapture(){
 if(!captureStream){captureStatus.textContent='No capture running.';return}
 const states=kind=>{const tracks=captureStream.getTracks().filter(t=>t.kind===kind);return `${tracks.length} ${kind} track(s): ${tracks.map(t=>t.readyState).join(', ')||'none'}`}
 captureStatus.textContent=states('video')+'; '+states('audio')+'.'
}
function stopCapture(){
 captureGeneration++ // Invalidate picker results arriving after Stop or pagehide.
 capturePending=false
 captureStream?.getTracks().forEach(t=>t.stop())
 captureStream=null;preview.srcObject=null;captureButton.disabled=false;stopButton.disabled=true;updateCapture()
}
captureButton.onclick=async()=>{
 if(capturePending)return
 stopCapture()
 const generation=captureGeneration
 capturePending=true;captureButton.disabled=true;stopButton.disabled=false
 captureStatus.textContent='Waiting for your browser selection. Cancel in the picker or use Stop preview to discard the result.'
 try{
  const stream=await navigator.mediaDevices.getDisplayMedia({video:true,audio:true})
  if(generation!==captureGeneration){stream.getTracks().forEach(t=>t.stop());return}
  captureStream=stream;preview.srcObject=stream
  stream.getTracks().forEach(t=>t.addEventListener('ended',()=>{if(generation===captureGeneration)updateCapture()}))
  updateCapture()
 }catch(e){if(generation===captureGeneration)captureStatus.textContent='Capture did not start: '+(e.name||'unavailable')}
 finally{if(generation===captureGeneration){capturePending=false;captureButton.disabled=false;stopButton.disabled=!captureStream}}
}
stopButton.onclick=stopCapture
window.addEventListener('pagehide',stopCapture)
const configs={
 videoEncode:{codec:'avc1.42E01F',width:1280,height:720,bitrate:2500000,framerate:30,avc:{format:'avc'}},
 videoDecode:{codec:'avc1.42E01F',codedWidth:1280,codedHeight:720},
 audioEncode:{codec:'mp4a.40.2',sampleRate:48000,numberOfChannels:2,bitrate:128000},
 audioDecode:{codec:'mp4a.40.2',sampleRate:48000,numberOfChannels:2}
}
window.probeCapabilities=async()=>{
 const out={configs,webCodecs:{},mediaSource:{}}
 for(const [key,api] of Object.entries({videoEncode:window.VideoEncoder,videoDecode:window.VideoDecoder,audioEncode:window.AudioEncoder,audioDecode:window.AudioDecoder})){
  try{out.webCodecs[key]=api?Boolean((await api.isConfigSupported(configs[key])).supported):'API unavailable'}catch(e){out.webCodecs[key]='probe failed: '+e.name}
 }
 for(const mime of ['video/mp4; codecs="avc1.42E01F"','audio/mp4; codecs="mp4a.40.2"'])out.mediaSource[mime]=window.MediaSource?MediaSource.isTypeSupported(mime):'API unavailable'
 return out
}
document.querySelector('#probe').onclick=async()=>{document.querySelector('#capabilities').textContent=JSON.stringify(await window.probeCapabilities(),null,2)}


async function produceAV(){
 const videoTarget=new BufferTarget(), audioTarget=new BufferTarget()
 const videoOutput=new Output({format:new Mp4OutputFormat({fastStart:'fragmented'}),target:videoTarget})
 const audioOutput=new Output({format:new Mp4OutputFormat({fastStart:'fragmented'}),target:audioTarget})
 const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180
 const context=canvas.getContext('2d'), videoSource=new CanvasSource(canvas,{codec:'avc',bitrate:300000})
 const audioSource=new AudioBufferSource({codec:'aac',bitrate:96000})
 videoOutput.addVideoTrack(videoSource,{frameRate:20});audioOutput.addAudioTrack(audioSource)
 await Promise.all([videoOutput.start(),audioOutput.start()])
 for(let n=0;n<40;n++){context.fillStyle='#172a39';context.fillRect(0,0,320,180);context.fillStyle='#ffcd41';context.fillRect(10+n*7,60,35,35);context.fillStyle='white';context.font='24px sans-serif';context.fillText(`Frame ${n}`,10,145);await videoSource.add(n/20,1/20,{keyFrame:n===0})}
 const audioContext=new AudioContext({sampleRate:48000});const buffer=audioContext.createBuffer(1,96000,48000), data=buffer.getChannelData(0)
 for(let i=0;i<data.length;i++)data[i]=0.25*Math.sin(2*Math.PI*440*i/48000)
 await audioSource.add(buffer);await audioContext.close()
 await Promise.all([videoOutput.finalize(),audioOutput.finalize()])
 return [{kind:'video',bytes:new Uint8Array(videoTarget.buffer),mime:await videoOutput.getMimeType()},{kind:'audio',bytes:new Uint8Array(audioTarget.buffer),mime:(await audioOutput.getMimeType()).replace(/^video\/mp4/,'audio/mp4')}]
}
async function playbackAV(objects){
 const oldElement=document.querySelector('#av-preview'),element=oldElement.cloneNode(false);oldElement.replaceWith(element);const ms=new MediaSource(),url=URL.createObjectURL(ms)
 let audioContext,frameCallback,done=false
 try{
  audioContext=new AudioContext();const node=audioContext.createMediaElementSource(element),analyser=audioContext.createAnalyser(),silent=audioContext.createGain();silent.gain.value=0;node.connect(analyser);analyser.connect(silent);silent.connect(audioContext.destination)
  await mediaEvent(ms,'sourceopen',()=>{element.src=url},'MSE open')
  const buffers=objects.map(obj=>{if(!MediaSource.isTypeSupported(obj.mime))throw Error('MSE type unsupported: '+obj.kind);try{return ms.addSourceBuffer(obj.mime)}catch(e){throw Error('addSourceBuffer '+obj.kind+' '+obj.mime+': '+e.name)}})
  for(let i=0;i<objects.length;i++)await mediaEvent(buffers[i],'updateend',()=>buffers[i].appendBuffer(objects[i].bytes),'MSE append '+objects[i].kind)
  ms.endOfStream();let frames=0,last=-1,advanced=false,peak=0,toneDb=-Infinity
  const onFrame=(_,meta)=>{frames++;if(meta.mediaTime>last&&last>=0)advanced=true;last=meta.mediaTime;if(!done)frameCallback=element.requestVideoFrameCallback(onFrame)}
  if(!element.requestVideoFrameCallback)throw Error('requestVideoFrameCallback unavailable')
  frameCallback=element.requestVideoFrameCallback(onFrame)
  await deadline(audioContext.resume(),'audio activation');await deadline(element.play(),'playback start')
  const samples=new Float32Array(analyser.fftSize),spectrum=new Float32Array(analyser.frequencyBinCount),end=Date.now()+6000
  while(!element.ended&&Date.now()<end){analyser.getFloatTimeDomainData(samples);for(const x of samples)peak=Math.max(peak,Math.abs(x));analyser.getFloatFrequencyData(spectrum);const bin=Math.round(440*analyser.fftSize/audioContext.sampleRate);toneDb=Math.max(toneDb,spectrum[bin]);await delay(20)}
  done=true;if(!element.ended||!advanced||frames<2||peak<0.01||toneDb< -45)throw Error(`output not observed: ended=${element.ended}, frames=${frames}, audioPeak=${peak}, toneDb=${toneDb}`)
  return {presentedFrames:frames,mediaTimeAdvanced:advanced,audioSignalPeak:Number(peak.toFixed(4)),tone440HzDb:Number(toneDb.toFixed(1)),instrument:'WebAudio analyser, silent output; not physical audibility'}
 }finally{
  done=true
  if(frameCallback!==undefined)element.cancelVideoFrameCallback?.(frameCallback)
  element.pause();element.removeAttribute('src');element.load();URL.revokeObjectURL(url)
  if(audioContext)await deadline(audioContext.close(),'audio cleanup')
 }
}
async function runAV(){
 for(const k in counter)counter[k]=0;transfer.expected=0;let sf,fl
 try{const generated=await produceAV();sf=await makeLink();fl=await makeLink();const received=[]
  for(const item of generated){const meta=await describe(item.bytes,'synthetic-'+item.kind+'.mp4');const f=await transfer(sf,meta,item.bytes);if(!f)throw Error('forwarder verification failed');const l=await transfer(fl,meta,f);if(!l||!await verify(meta,l))throw Error('leaf verification failed');received.push({...item,bytes:l})}
  const result=await playbackAV(received)
  return {status:'PASS short synthetic A/V slice',objects:received.map(x=>({kind:x.kind,bytes:x.bytes.length,mime:x.mime})),...result,counters:{...counter},scope:'One local browser, synthetic samples; no real capture, authentication, TURN, live distribution or T033 qualification.'}
 }finally{sf?.close();fl?.close()}
}
window.runAV=runAV
document.querySelector('#run-av').onclick=()=>runFromUI(runAV,document.querySelector('#av-result'),'Unsupported or failed: ')
