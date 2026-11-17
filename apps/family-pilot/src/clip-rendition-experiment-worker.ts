import {qualifyClipDecode} from './clip-decode-qualification';
import {AppendOnlyStreamTarget,BlobSource,Conversion,EncodedPacketSink,Input,MP4,Mp4OutputFormat,Output} from 'mediabunny';
import {validateClipCard,validateClipManifest,type ClipCard} from './clip-contract';
import {verifyObjectBytes} from './object-integrity';
import {remuxClipWindow} from './clip-window-source';
import type {MediaInput} from './contracts';
import type {InputAudioTrack,InputVideoTrack} from 'mediabunny';
import type {RenditionFailurePhase} from './clip-rendition-experiment';

const LIMIT=2*1024*1024-65536;
const scope=self as unknown as {onmessage:((event:MessageEvent)=>void)|null;postMessage:(message:unknown,transfer?:Transferable[])=>void};
let operation:Promise<void>|undefined,conversion:Conversion|undefined,output:Output|undefined;
const abort=new AbortController();
let cleanupFailed=false,mediaWorkStarted=false,pipelineSettled=false,remuxStarted=false,publicCancelJoined=false;
let cancelPromise:Promise<void>|undefined,cancelHandling=false;
function cancelConversion(){if(!cancelPromise&&conversion)cancelPromise=conversion.cancel();return cancelPromise}
let failurePhase:RenditionFailurePhase='manifest';
class NotBeneficial extends Error {}
const check=()=>{if(abort.signal.aborted)throw new DOMException('Cancelled','AbortError')};
const concat=(a:Uint8Array,b:Uint8Array)=>{const result=new Uint8Array(a.length+b.length);result.set(a);result.set(b,a.length);return result};
const box=(data:Uint8Array,type:string)=>{if(data.length<8||new DataView(data.buffer,data.byteOffset,data.byteLength).getUint32(0)!==data.length||String.fromCharCode(...data.subarray(4,8))!==type)throw Error('Invalid box');return data.slice()};
const source=(parts:Uint8Array[])=>new Input({source:new BlobSource(new Blob(parts.map(p=>p.slice().buffer))),formats:[MP4]});


function description(config:AudioDecoderConfig){
 const value=config.description;if(value===undefined)return new Uint8Array();
 const bytes=ArrayBuffer.isView(value)?new Uint8Array(value.buffer,value.byteOffset,value.byteLength):new Uint8Array(value);
 if(bytes.length>65536)throw Error('Audio config limit');return bytes;
}
async function copiedAudio(original:InputAudioTrack,copy:InputAudioTrack,origin:number){
 const [a,b]=await Promise.all([original.getDecoderConfig(),copy.getDecoderConfig()]);check();
 if(!a||!b||a.codec!=='mp4a.40.2'||b.codec!==a.codec||a.sampleRate!==b.sampleRate||a.numberOfChannels!==b.numberOfChannels)throw Error('Audio configuration changed');
 const x=description(a),y=description(b);if(x.length!==y.length||!x.every((v,i)=>v===y[i]))throw Error('Audio configuration changed');
   const left=new EncodedPacketSink(original).packets()[Symbol.asyncIterator](),right=new EncodedPacketSink(copy).packets()[Symbol.asyncIterator]();let count=0,bytes=0;
   try{while(true){check();const [a,b]=await Promise.all([left.next(),right.next()]);if(a.done||b.done){if(a.done!==b.done||!count)throw Error('Audio packet count');break}const x=a.value,y=b.value;
    if(++count>10000||(bytes+=x.data.length)>3*1024*1024||!x.data.length||x.data.length!==y.data.length||!Number.isFinite(x.timestamp)||!Number.isFinite(y.timestamp)||!Number.isFinite(x.duration)||!Number.isFinite(y.duration)||Math.abs(x.timestamp-origin-y.timestamp)>0.003||Math.abs(x.duration-y.duration)>0.003||!x.data.every((v,i)=>v===y.data[i]))throw Error('Audio packet changed');
   }}finally{await left.return?.(undefined);await right.return?.(undefined)}
}
async function videoClock(original:InputVideoTrack,copy:InputVideoTrack,origin:number){
 const times=await Promise.all([original.getFirstTimestamp(),original.computeDuration(),copy.getFirstTimestamp(),copy.computeDuration()]);check();
 if(times.some(t=>!Number.isFinite(t))||Math.abs(times[0]-times[2])>0.1||Math.abs(times[1]-times[3])>0.1||Math.abs(times[0]-origin-times[2])>0.1||Math.abs(times[1]-origin-times[3])>0.1)throw Error('Video clock changed');
}

async function run(parent:ClipCard,manifest:Uint8Array,parts:Uint8Array[]){
 const inputs=new Set<Input>();let failure=false;
 const open=(data:Uint8Array[])=>{check();const input=source(data);inputs.add(input);return input};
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
  const input=open(parts),inputVideos=await input.getVideoTracks();check();const inputAudio=await input.getAudioTracks();check();const inputAll=await input.getTracks();check();
  if(inputVideos.length!==1||inputAudio.length>1||inputAll.length!==1+inputAudio.length||await inputVideos[0].getCodec()!=='avc'||inputAudio.length&&await inputAudio[0].getCodec()!=='aac')throw Error('Unsupported input tracks');
  check();
  // Include the encoder's leading AAC packets. Conversion normally trims at
  // zero, which can drop pre-roll. Both tracks use the same time origin.
  const origin=Math.min(0,await input.getFirstTimestamp());check();
  if(!Number.isFinite(origin)||origin < -0.1)throw Error('Unsupported capture pre-roll');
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
  conversion=await Conversion.init({input,output,tracks:'all',trim:{start:origin},video:{width:320,height:180,fit:'contain',frameRate:15,codec:'avc',bitrate:180000,forceTranscode:true,hardwareAcceleration:'no-preference'},audio:{codec:'aac',forceTranscode:false},showWarnings:false});check();
  if(!conversion.isValid||conversion.discardedTracks.length||conversion.utilizedTracks.length!==inputAll.length)throw Error('Unsupported conversion');
  failurePhase='convert';await conversion.execute();check();
  failurePhase='inspect';
  if(!initial||moof||!fragments.length)throw Error('Incomplete output');
  const converted=open([initial,...fragments.map(f=>f.bytes)]),videos=await converted.getVideoTracks(),audio=await converted.getAudioTracks(),all=await converted.getTracks();
  if(videos.length!==1||audio.length!==inputAudio.length||all.length!==inputAll.length||await videos[0].getCodec()!=='avc'||await videos[0].getDisplayWidth()!==320||await videos[0].getDisplayHeight()!==180)throw Error('Unexpected output tracks');
  const videoCodec=await videos[0].getCodecParameterString(),audioCodec=audio.length?await audio[0].getCodecParameterString():null;
  if(!videoCodec||!/^avc1\.[0-9a-fA-F]{6}$/.test(videoCodec)||audio.length&&audioCodec!=='mp4a.40.2')throw Error('Unexpected output codecs');
  // Check the intermediate and the actual final bytes, not conversion options alone.
  if(audio.length){failurePhase='audio';await copiedAudio(inputAudio[0],audio[0],origin)}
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
  failurePhase='remux';remuxStarted=true;
  const verified=await remuxClipWindow(objects,abort.signal);check();
  if(!Number.isFinite(verified.sourceStartMs)||Math.abs(verified.sourceStartMs)>3)throw Error('Remux moved the parent clock');
  const final=open(verified.objects.map(item=>item.bytes)),finalVideos=await final.getVideoTracks(),finalAudio=await final.getAudioTracks();check();
  if(finalVideos.length!==1||finalAudio.length!==inputAudio.length)throw Error('Final tracks changed');
  await videoClock(inputVideos[0],finalVideos[0],origin);
  if(finalAudio.length){failurePhase='audio';await copiedAudio(inputAudio[0],finalAudio[0],origin)}
  failurePhase='inspect';await qualifyClipDecode(verified.objects,abort.signal);check();
  pipelineSettled=true;failurePhase='benefit';
  const size=verified.objects.reduce((n,item)=>n+item.bytes.length,0);
  if(size>LIMIT||Math.abs(verified.durationMs-parent.durationMs)>250)throw Error('Invalid verified output');
  if(size+65536>=parent.totalBytes+parent.manifest.lengthBytes)throw new NotBeneficial();
  return {objects:verified.objects,durationMs:verified.durationMs};
 }catch(e){failure=true;throw e}
 finally{
  // Join the public cancellation promises even if the SDK already reports
  // "canceled": Output.cancel returns the still-pending cached release promise.
  const tasks:Promise<unknown>[]=[];
  try {if(conversion&&conversion.state!=='done')tasks.push(cancelConversion()!)}catch {cleanupFailed=true}
  try {if(output&&output.state!=='finalized')tasks.push(output.cancel())}catch {cleanupFailed=true}
  const settled=await Promise.allSettled(tasks);
  if(settled.some(x=>x.status==='rejected'))cleanupFailed=true;
  // Input.dispose synchronously cancels reads and closes decoders according to
  // the public API; its internal asynchronous demux disposal is not awaitable.
  for(const input of inputs)try{input.dispose()}catch{cleanupFailed=true}
  publicCancelJoined=abort.signal.aborted&&!remuxStarted&&!cleanupFailed;
  if(cleanupFailed){failurePhase='cleanup';throw Error('cleanup failed')}

  if(failure)check();
 }
}
scope.onmessage=event=>{
 const msg=event.data;
 if(msg?.type==='cancel'){
  if(cancelHandling)return;cancelHandling=true;abort.abort();
  // Start cancellation promptly while execute is running. run() joins this
  // promise and the output release before the operation can settle.
  try{const pending=cancelConversion();if(pending)void pending.catch(()=>{})}catch{cleanupFailed=true}
  void (async()=>{try{if(operation)await operation;if(cleanupFailed||remuxStarted||!publicCancelJoined){scope.postMessage({type:'fatal',failurePhase});return}scope.postMessage({type:'cancelled'})}catch{scope.postMessage({type:'fatal',failurePhase})}})();return;
 }
 if(msg?.type!=='convert'||operation)return;
 operation=(async()=>{try{const result=await run(msg.parent,msg.manifest,msg.parts);if(!abort.signal.aborted)scope.postMessage({type:'result',...result},result.objects.map(item=>item.bytes.buffer as ArrayBuffer))}catch(error){if(abort.signal.aborted)return;const uncertain=cleanupFailed||mediaWorkStarted&&!(pipelineSettled&&error instanceof NotBeneficial);if(uncertain)scope.postMessage({type:'fatal',failurePhase});else scope.postMessage({type:'unavailable',failurePhase})}})();
};
