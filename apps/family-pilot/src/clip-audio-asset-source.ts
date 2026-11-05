import {BlobSource, EncodedAudioPacketSource, EncodedPacketSink, Input, MP4, Mp4OutputFormat, Output, StreamTarget} from 'mediabunny';
import {CLIP_MAX_BYTES, type ClipCard} from './clip-contract';

const MAX_OUTPUT=3*1024*1024, MAX_PACKETS=20000, MAX_SECONDS=180, MAX_WORK_MS=15000;
const aborted=()=>new DOMException('Clip audio cancelled.','AbortError');
type AudioAsset={bytes:Uint8Array;durationMs:number};

/** Mediabunny 1.65 warns and ignores unsupported multi-edit lists. Reject
 * those before demuxing so we never silently change an audio timeline. */
function validateEdits(bytes:Uint8Array){
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let boxes=0;
 const walk=(start:number,end:number,depth:number)=>{
  if(depth>4)throw Error('Unsupported MP4 structure.');let at=start;
  while(at<end){
   if(++boxes>20000)throw Error('MP4 box limit exceeded.');
   if(end-at<8)throw Error('Incomplete MP4 box.');let size=view.getUint32(at),header=8;
   const type=String.fromCharCode(...bytes.subarray(at+4,at+8));
   if(size===1){if(end-at<16)throw Error('Incomplete MP4 box.');const n=view.getBigUint64(at+8);if(n>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Invalid MP4 box.');size=Number(n);header=16}else if(size===0)size=end-at;
   if(size<header||at+size>end)throw Error('Invalid MP4 box.');
   if(type==='moov'||type==='trak'||type==='edts')walk(at+header,at+size,depth+1);
   else if(type==='elst'){
    const p=at+header;if(at+size-p<8)throw Error('Invalid MP4 edit list.');const version=view.getUint8(p),count=view.getUint32(p+4),width=version===0?12:version===1?20:0;
    if(!width||count>2||p+8+count*width!==at+size)throw Error('Unsupported MP4 edit list.');let seenMedia=false;
    for(let i=0;i<count;i++){const q=p+8+i*width,time=version===0?BigInt(view.getInt32(q+4)):view.getBigInt64(q+8),rate=q+(version===0?8:16);
     if(view.getInt16(rate)!==1||view.getInt16(rate+2)!==0||time < -1n||time===-1n&&seenMedia||time!==-1n&&seenMedia)throw Error('Unsupported MP4 edit list.');
     if(time!==-1n)seenMedia=true;
    }
   }
   at+=size;
  }
 };
 walk(0,bytes.length,0);
}

/** Inspect packet timing without requiring AudioDecoder or decoding programme audio. */
async function trackInfo(input:Input, parentDurationMs:number, signal:AbortSignal, check:()=>void){
 if(!Number.isSafeInteger(parentDurationMs)||parentDurationMs<1||parentDurationMs>180000)throw Error('Invalid parent duration.');
 const tracks=await input.getAudioTracks();check();
 if(tracks.length!==1)throw Error('Audio asset must contain one audio track.');
 const track=tracks[0],codec=await track.getCodec();check();const codecString=await track.getCodecParameterString();check();
 const config=await track.getDecoderConfig();check();
 if(codec!=='aac'||codecString!=='mp4a.40.2'||!config||config.codec!=='mp4a.40.2'||!Number.isFinite(config.sampleRate)||config.sampleRate<8000||config.sampleRate>192000||!Number.isInteger(config.numberOfChannels)||config.numberOfChannels<1||config.numberOfChannels>2)throw Error('Unsupported clip audio format.');
 const first=await track.getFirstTimestamp();check();const end=await track.computeDuration();check();
 if(!Number.isFinite(first)||!Number.isFinite(end)||first < -0.25||end<=0||end>MAX_SECONDS||end*1000>parentDurationMs+250||first>=end)throw Error('Unsupported clip audio timing.');
 if(signal.aborted)throw aborted();
 return {track,config,first,end,durationMs:Math.ceil(end*1000)};
}
function makeGuard(signal:AbortSignal, cancel:()=>void){
 let stopped=false,rejectStop:(error:Error)=>void=()=>{};
 const interrupted=new Promise<never>((_,reject)=>{rejectStop=reject});void interrupted.catch(()=>{});
 const stop=(error:Error)=>{if(!stopped){stopped=true;try{cancel()}finally{rejectStop(error)}}};
 const onAbort=()=>stop(aborted()),timer=setTimeout(()=>stop(Error('Clip audio timed out.')),MAX_WORK_MS);
 signal.addEventListener('abort',onAbort,{once:true});if(signal.aborted)onAbort();
 return {interrupted,check(){if(stopped||signal.aborted)throw aborted()},close(){clearTimeout(timer);signal.removeEventListener('abort',onAbort)}};
}

/** Validate an audio-only AAC-LC MP4 before publication or after peer retrieval. */
export async function inspectClipAudioAsset(bytes:Uint8Array,parentDurationMs:number,signal:AbortSignal):Promise<{durationMs:number}>{
 if(!(bytes instanceof Uint8Array)||bytes.byteLength<1||bytes.byteLength>MAX_OUTPUT)throw Error('Audio asset exceeds size limit.');
 if(signal.aborted)throw aborted();validateEdits(bytes);
 const input=new Input({source:new BlobSource(new Blob([bytes.slice().buffer])),formats:[MP4]});
 const guard=makeGuard(signal,()=>input.dispose());
 try{
  const run=async()=>{
  guard.check();const video=await input.getVideoTracks();guard.check();if(video.length)throw Error('Audio asset contains video.');
  const info=await trackInfo(input,parentDurationMs,signal,guard.check);guard.check();
  let count=0,previous=-Infinity,last=-Infinity;
  for await(const packet of new EncodedPacketSink(info.track).packets()){
   guard.check();if(++count>MAX_PACKETS||!Number.isFinite(packet.timestamp)||!Number.isFinite(packet.duration)||packet.duration<=0||packet.timestamp<previous-0.001||packet.timestamp < -0.25||packet.timestamp+packet.duration>info.end+0.1)throw Error('Unsupported audio packet timing.');
   previous=packet.timestamp;last=Math.max(last,packet.timestamp+packet.duration);
  }
  guard.check();if(!count||last<=0||Math.abs(last-info.end)>0.1)throw Error('Incomplete audio asset.');
  return {durationMs:info.durationMs};
  };
  return await Promise.race([run(),guard.interrupted]);
 }finally{guard.close();input.dispose()}
}

/** Remux verified captured AAC locally; no microphone, decoder, provider, or network. */
export async function extractClipAudioAsset(parent:ClipCard,verifiedParts:Uint8Array[],signal:AbortSignal):Promise<AudioAsset|undefined>{
 if(signal.aborted)throw aborted();
 const size=verifiedParts.reduce((n,p)=>n+(p instanceof Uint8Array?p.byteLength:Infinity),0);
 if(!parent||parent.expiresAtMs<=Date.now()||!Number.isSafeInteger(parent.durationMs)||parent.durationMs<1||parent.durationMs>180000||verifiedParts.length!==parent.objectCount||size!==parent.totalBytes||size>CLIP_MAX_BYTES)throw Error('Invalid verified clip.');
 validateEdits(verifiedParts[0]);
 const input=new Input({source:new BlobSource(new Blob(verifiedParts.map(p=>p.slice().buffer))),formats:[MP4]});
 const buffer=new Uint8Array(MAX_OUTPUT);let high=0,written=0,output:Output|undefined;
 const guard=makeGuard(signal,()=>{input.dispose();if(output)void output.cancel().catch(()=>{})});
 const check=()=>{guard.check();if(parent.expiresAtMs<=Date.now())throw Error('Clip expired.')};
 try{
  const run=async()=>{
  check();const tracks=await input.getAudioTracks();check();if(!tracks.length)return undefined;if(tracks.length!==1)throw Error('Unsupported clip audio tracks.');
  const info=await trackInfo(input,parent.durationMs,signal,check);check();
  const target=new StreamTarget(new WritableStream({write(chunk){check();const pos=chunk.position,data=chunk.data;if(!Number.isSafeInteger(pos)||pos<0||pos+data.byteLength>MAX_OUTPUT||(written+=data.byteLength)>MAX_OUTPUT*4)throw Error('Audio asset exceeds size limit.');buffer.set(data,pos);high=Math.max(high,pos+data.byteLength)}}),{chunked:false});
  const source=new EncodedAudioPacketSource('aac');output=new Output({format:new Mp4OutputFormat({fastStart:'fragmented'}),target});output.addAudioTrack(source);await output.start();check();
  let count=0,previous=-Infinity;for await(const packet of new EncodedPacketSink(info.track).packets()){
   check();if(++count>MAX_PACKETS||!Number.isFinite(packet.timestamp)||!Number.isFinite(packet.duration)||packet.duration<=0||packet.timestamp<previous-0.001||packet.timestamp < -0.25||packet.timestamp+packet.duration>info.end+0.1)throw Error('Unsupported audio packet timing.');
   previous=packet.timestamp;await source.add(packet,count===1?{decoderConfig:info.config}:undefined);check();
  }
  if(!count)throw Error('Clip audio is incomplete.');await output.finalize();check();
  if(!high||high>MAX_OUTPUT)throw Error('Audio asset exceeds size limit.');const bytes=buffer.slice(0,high);
  const inspected=await inspectClipAudioAsset(bytes,parent.durationMs,signal);check();
  if(Math.abs(inspected.durationMs-info.durationMs)>100)throw Error('Audio remux timing changed.');
  return {bytes,durationMs:inspected.durationMs};
  };
  return await Promise.race([run(),guard.interrupted]);
 }finally{guard.close();input.dispose();if(output&&output.state!=='finalized')void output.cancel().catch(()=>{})}
}
