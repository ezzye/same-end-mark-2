import {AppendOnlyStreamTarget,BlobSource,Conversion,EncodedPacketSink,Input,MP4,Mp4OutputFormat,Output} from 'mediabunny';
import {validateClipCard,validateClipManifest,type ClipCard} from './clip-contract';
import {verifyObjectBytes} from './object-integrity';
import {remuxClipWindow} from './clip-window-source';
import type {MediaInput} from './contracts';
import type {RenditionFailurePhase} from './clip-rendition-experiment';

const LIMIT=2*1024*1024-65536;
const scope=self as unknown as {onmessage:((event:MessageEvent)=>void)|null;postMessage:(message:unknown,transfer?:Transferable[])=>void};
let operation:Promise<void>|undefined,conversion:Conversion|undefined,output:Output|undefined;
const abort=new AbortController();
let cleanupFailed=false,mediaWorkStarted=false,pipelineSettled=false;
let failurePhase:RenditionFailurePhase='manifest';
class NotBeneficial extends Error {}
const check=()=>{if(abort.signal.aborted)throw new DOMException('Cancelled','AbortError')};
const concat=(a:Uint8Array,b:Uint8Array)=>{const result=new Uint8Array(a.length+b.length);result.set(a);result.set(b,a.length);return result};
const box=(data:Uint8Array,type:string)=>{if(data.length<8||new DataView(data.buffer,data.byteOffset,data.byteLength).getUint32(0)!==data.length||String.fromCharCode(...data.subarray(4,8))!==type)throw Error('Invalid box');return data.slice()};
const source=(parts:Uint8Array[])=>new Input({source:new BlobSource(new Blob(parts.map(p=>p.slice().buffer))),formats:[MP4]});

async function run(parent:ClipCard,manifest:Uint8Array,parts:Uint8Array[]){
 const inputs=new Set<Input>();let failure=false;
 const open=(data:Uint8Array[])=>{const input=source(data);inputs.add(input);return input};
 try{
  validateClipCard(parent,parent.roomId,parent.sourceKey);check();
  if(!await verifyObjectBytes(manifest,parent.manifest))throw Error('Invalid manifest hash');check();
  const parsed=validateClipManifest(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(manifest)),parent);
  failurePhase='media';
  if(parts.length!==parsed.objects.length)throw Error('Missing media');
  const originals:MediaInput[]=[];
  for(let i=0;i<parts.length;i++){
   const d=parsed.objects[i];if(!await verifyObjectBytes(parts[i],d))throw Error('Invalid media hash');check();
   const {lengthBytes,infoHash,sha256,...metadata}=d;void lengthBytes;void infoHash;void sha256;originals.push({...metadata,bytes:parts[i]});
  }
  failurePhase='prepare';
  const input=open(parts),inputVideos=await input.getVideoTracks(),inputAudio=await input.getAudioTracks(),inputAll=await input.getTracks();check();
  if(inputVideos.length!==1||inputAudio.length>1||inputAll.length!==1+inputAudio.length||await inputVideos[0].getCodec()!=='avc'||inputAudio.length&&await inputAudio[0].getCodec()!=='aac')throw Error('Unsupported input tracks');
  let ftyp:Uint8Array|undefined,initial:Uint8Array|undefined,moof:{bytes:Uint8Array;time:number}|undefined;
  const fragments:{bytes:Uint8Array;time:number}[]=[];let total=0;
  const count=(bytes:Uint8Array)=>{check();total+=bytes.length;if(total>LIMIT)throw Error('Output limit');return bytes};
  output=new Output({format:new Mp4OutputFormat({fastStart:'fragmented',minimumFragmentDuration:1.8,
   onFtyp(data){if(ftyp||initial)throw Error('Duplicate ftyp');ftyp=count(box(data,'ftyp'))},
   onMoov(data){if(!ftyp||initial)throw Error('Missing ftyp');const moov=count(box(data,'moov'));initial=concat(ftyp,moov);ftyp=undefined},
   onMoof(data,_position,time){if(moof||!initial||!Number.isFinite(time)||time<0||fragments.length>=23)throw Error('Invalid moof');moof={bytes:count(box(data,'moof')),time}},
   onMdat(data){if(!moof)throw Error('Missing moof');const mdat=count(box(data,'mdat'));if(fragments.length&&moof.time<=fragments[fragments.length-1].time)throw Error('Fragment order');fragments.push({bytes:concat(moof.bytes,mdat),time:moof.time});moof=undefined}
  }),target:new AppendOnlyStreamTarget(new WritableStream<Uint8Array>({write(){check()}}))});
  mediaWorkStarted=true;
  conversion=await Conversion.init({input,output,tracks:'all',video:{width:320,height:180,fit:'contain',frameRate:15,codec:'avc',bitrate:180000,forceTranscode:true,hardwareAcceleration:'no-preference'},audio:{codec:'aac',forceTranscode:false},showWarnings:false});check();
  if(!conversion.isValid||conversion.discardedTracks.length||conversion.utilizedTracks.length!==inputAll.length)throw Error('Unsupported conversion');
  failurePhase='convert';await conversion.execute();check();
  failurePhase='inspect';
  if(!initial||moof||!fragments.length)throw Error('Incomplete output');
  const converted=open([initial,...fragments.map(f=>f.bytes)]),videos=await converted.getVideoTracks(),audio=await converted.getAudioTracks(),all=await converted.getTracks();
  if(videos.length!==1||audio.length!==inputAudio.length||all.length!==inputAll.length||await videos[0].getCodec()!=='avc'||await videos[0].getDisplayWidth()!==320||await videos[0].getDisplayHeight()!==180)throw Error('Unexpected output tracks');
  const videoCodec=await videos[0].getCodecParameterString(),audioCodec=audio.length?await audio[0].getCodecParameterString():null;
  if(!videoCodec||!/^avc1\.[0-9a-fA-F]{6}$/.test(videoCodec)||audio.length&&audioCodec!=='mp4a.40.2')throw Error('Unexpected output codecs');
  // Require identical AAC bytes and packet timing; codec options alone cannot prove copying.
  if(audio.length){
   failurePhase='audio';
   const left=new EncodedPacketSink(inputAudio[0]).packets()[Symbol.asyncIterator](),right=new EncodedPacketSink(audio[0]).packets()[Symbol.asyncIterator]();let count=0,bytes=0;
   try{while(true){check();const [a,b]=await Promise.all([left.next(),right.next()]);if(a.done||b.done){if(a.done!==b.done||!count)throw Error('Audio packet count');break}const x=a.value,y=b.value;
    if(++count>10000||(bytes+=x.data.length)>3*1024*1024||!x.data.length||x.data.length!==y.data.length||!Number.isFinite(x.timestamp)||!Number.isFinite(y.timestamp)||!Number.isFinite(x.duration)||!Number.isFinite(y.duration)||Math.abs(x.timestamp-y.timestamp)>0.003||Math.abs(x.duration-y.duration)>0.003||!x.data.every((v,i)=>v===y.data[i]))throw Error('Audio packet changed');
   }}finally{await left.return?.(undefined);await right.return?.(undefined)}
  }
  failurePhase='inspect';
  const durationMs=Math.round((await converted.computeDuration())*1000);check();
  if(!Number.isSafeInteger(durationMs)||durationMs<1||Math.abs(durationMs-parent.durationMs)>250)throw Error('Output duration');
  const mime=`video/mp4; codecs="${videoCodec}${audioCodec?', '+audioCodec:''}"`,codecConfigId='small-video/1';
  const objects:MediaInput[]=[{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime,codecConfigId,bytes:initial}];
  for(let i=0;i<fragments.length;i++){
   const start=Math.round(fragments[i].time*1000),end=i+1<fragments.length?Math.round(fragments[i+1].time*1000):durationMs;
   if(start<0||end<=start)throw Error('Invalid output timing');objects.push({kind:'media',track:'muxed',sequence:i+1,mediaStartMs:start,durationMs:end-start,mime,codecConfigId,bytes:fragments[i].bytes});
  }
  // Existing bounded remux additionally checks boxes, packet sequences and timing.
  failurePhase='remux';
  const verified=await remuxClipWindow(objects,abort.signal);check();
  pipelineSettled=true;failurePhase='benefit';
  const size=verified.objects.reduce((n,item)=>n+item.bytes.length,0);
  if(size>LIMIT||Math.abs(verified.durationMs-parent.durationMs)>250)throw Error('Invalid verified output');
  if(size+65536>=parent.totalBytes+parent.manifest.lengthBytes)throw new NotBeneficial();
  return {objects:verified.objects,durationMs:verified.durationMs};
 }catch(e){failure=true;throw e}
 finally{
  try {
   for(const input of inputs)input.dispose();
   if(conversion&&conversion.state!=='done'&&conversion.state!=='canceled')await conversion.cancel();
   if(output&&output.state!=='finalized'&&output.state!=='canceled')await output.cancel();
  }catch{cleanupFailed=true;failurePhase='cleanup';throw Error('cleanup failed')}
  if(failure)check();
 }
}
scope.onmessage=event=>{
 const msg=event.data;
 if(msg?.type==='cancel'){
  abort.abort();
  void (async()=>{try{if(conversion)await conversion.cancel();if(operation)await operation;if(cleanupFailed||mediaWorkStarted&&!pipelineSettled){scope.postMessage({type:'fatal',failurePhase});return}scope.postMessage({type:'cancelled'})}catch{/* Parent terminates and disables after missing acknowledgement. */}})();return;
 }
 if(msg?.type!=='convert'||operation)return;
 operation=(async()=>{try{const result=await run(msg.parent,msg.manifest,msg.parts);if(!abort.signal.aborted)scope.postMessage({type:'result',...result},result.objects.map(item=>item.bytes.buffer as ArrayBuffer))}catch(error){const uncertain=cleanupFailed||mediaWorkStarted&&!(pipelineSettled&&error instanceof NotBeneficial);if(uncertain)scope.postMessage({type:'fatal',failurePhase});else if(!abort.signal.aborted)scope.postMessage({type:'unavailable',failurePhase})}})();
};
