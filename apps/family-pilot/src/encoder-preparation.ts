import {abortReason} from './capture-lifetime';
import {programmeEncoderConfig, sameProgrammeConfig} from './encoder-profile';
import type {EncoderProfile} from './encoder-profile';

// Levels emitted by the pinned AVC profile builder in ascending H.264 order.
// Level 1b has profile-dependent signalling and is deliberately unsupported.
const AVC_LEVELS = [10,11,12,13,20,21,22,30,31,32,40,41,42,50,51,52,60,61,62] as const;

/** Check only the bounded AVC configuration header, not the complete bitstream. */
export function validAvcDescription(value:unknown,codec:string):boolean {
  const match=/^avc1\.([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(codec);
  if(!match)return false;
  try {
    let bytes:Uint8Array;
    if(value instanceof ArrayBuffer) bytes=new Uint8Array(value);
    else if(ArrayBuffer.isView(value)) bytes=new Uint8Array(value.buffer,value.byteOffset,value.byteLength);
    else return false;
    if(bytes.byteLength<7||bytes.byteLength>64*1024)return false;
    // Copy the view, including its byte offset; no media metadata escapes this check.
    const copy=bytes.slice();
    const profile=parseInt(match[1],16),compatibility=parseInt(match[2],16),requestedLevel=parseInt(match[3],16);
    // The pinned builder produces High or constrained Baseline. Reject all
    // other profile/constraint combinations, including ambiguous level 1b.
    if(!((profile===100&&compatibility===0)||(profile===66&&compatibility===0x40)))return false;
    const requested=AVC_LEVELS.indexOf(requestedLevel as typeof AVC_LEVELS[number]);
    const actual=AVC_LEVELS.indexOf(copy[3] as typeof AVC_LEVELS[number]);
    // Safari sets extra constraint_set0 and constraint_set2 bits on its
    // constrained Baseline output. RFC 6184 table 5 permits both.
    const actualFlags = copy[2];
    const flagsMatch = profile === 66
      ? (actualFlags & 0x5f) === compatibility
      : actualFlags === compatibility;
    return copy[0]===1 && copy[1]===profile && flagsMatch && requested>=0 && actual>=0 && actual<=requested;
  } catch { return false; }
}

/** Encode one owned blank frame before the live capture clock starts. */
export async function prepareVideoEncoder(signal: AbortSignal, profile:EncoderProfile): Promise<VideoEncoderConfig> {
  const deadline=performance.now()+15000, errors:unknown[]=[];
  let encoder:VideoEncoder|undefined,frame:VideoFrame|undefined,timer:ReturnType<typeof setTimeout>|undefined;
  let active=true, outputValid=false, outputError:Error|undefined, interruptionReason:Error|undefined;
  const closeEncoder=()=>{try{if(encoder&&encoder.state!=='closed')encoder.close();}catch(error){errors.push(error);}};
  let interrupt!: (error:Error)=>void;
  const interrupted=new Promise<never>((_,reject)=>{interrupt=error=>{if(!active)return;interruptionReason=error;active=false;closeEncoder();reject(error);};});
  void interrupted.catch(()=>{});
  const abort=()=>interrupt(abortReason(signal));
  signal.addEventListener('abort',abort,{once:true});
  const timeout=()=>Error('Video encoder preparation timed out. Please try again.');
  timer=setTimeout(()=>interrupt(timeout()),15000);
  const check=()=>{
    if(interruptionReason)throw interruptionReason;
    if(signal.aborted){const reason=abortReason(signal);interrupt(reason);throw reason;}
    if(performance.now()>=deadline){const reason=timeout();interrupt(reason);throw reason;}
  };
  try {
    check();
    const config=programmeEncoderConfig(profile);check();
    const capability=VideoEncoder.isConfigSupported(config);void capability.catch(()=>{});check();
    const support=await Promise.race([capability,interrupted]);check();
    if(!support||support.supported!==true||!support.config||!sameProgrammeConfig(config,support.config,true)) throw Error('This browser cannot prepare the pilot H.264 encoder. Try another desktop Chrome or Edge browser.');
    let rejectEncoder!: (error:Error)=>void;
    const failed=new Promise<never>((_,reject)=>{rejectEncoder=reject;});void failed.catch(()=>{});
    encoder=new VideoEncoder({output:(chunk,metadata)=>{
      if(!active)return;
      const decoder=metadata?.decoderConfig;
      if(chunk.type!=='key'||chunk.byteLength<=0||!decoder||decoder.codec!==config.codec||decoder.codedWidth!==config.width||decoder.codedHeight!==config.height||!validAvcDescription(decoder.description,config.codec)){ outputError=Error('Video encoder returned an invalid preparation packet');rejectEncoder(outputError);return;}
      outputValid=true;
    },error:error=>{if(active)rejectEncoder(error);}});
    check();encoder.configure(config);check();
    const canvas=document.createElement('canvas');check();canvas.width=profile.width;canvas.height=profile.height;check();
    const context=canvas.getContext('2d',{alpha:false});check();if(!context)throw Error('Could not prepare the blank video frame');
    context.fillStyle='black';context.fillRect(0,0,profile.width,profile.height);check();
    frame=new VideoFrame(canvas,{timestamp:0,duration:Math.round(1_000_000/profile.frameRate)});check();
    encoder.encode(frame,{keyFrame:true});check();frame.close();frame=undefined;check();
    const flushing=encoder.flush();void flushing.catch(()=>{});check();
    await Promise.race([flushing,failed,interrupted]);check();
    if(outputError)throw outputError;
    if(!outputValid)throw Error('Video encoder preparation produced no picture. Please try again.');
    check();return config;
  } finally {
    active=false;clearTimeout(timer);signal.removeEventListener('abort',abort);
    try{frame?.close();}catch(error){errors.push(error);}closeEncoder();
    if(errors.length)throw new AggregateError(errors,'Video encoder cleanup failed');
  }
}
