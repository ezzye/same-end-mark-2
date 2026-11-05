import {BlobSource, Input, MP4, VideoSampleSink, type VideoSample} from 'mediabunny';
import {CLIP_MAX_BYTES, CLIP_MAX_OBJECTS, type ClipCard} from './clip-contract';
import {CLIP_JPEG_MAX_BYTES, validateClipJpeg} from './clip-jpeg';
import type {ClipFocus} from './clip-focus';

export type ClipStill = {bytes:Uint8Array; width:number; height:number; atMs:number};
const cancelled=()=>new DOMException('Clip still cancelled.', 'AbortError');
const validDimensions=(w:number,h:number)=>Number.isSafeInteger(w)&&Number.isSafeInteger(h)&&w>0&&h>0&&w<=1280&&h<=720;
// Cancellation can return before the decoder settles. Keep its slot until the
// underlying operation really finishes, even across controller lifetimes.
let extractionActive=false;

/** Choose within a valid cue interval; absent focus retains the early-frame target. */
export function clipStillTargetMs(durationMs:number,focus?:ClipFocus):number {
  if(!Number.isSafeInteger(durationMs)||durationMs<1||durationMs>180000)throw Error('Invalid clip duration.');
  if(focus===undefined)return Math.min(5000,durationMs/2);
  if(!focus || !Number.isSafeInteger(focus.startMs) || !Number.isSafeInteger(focus.endMs) || focus.startMs<0 || focus.startMs>=focus.endMs || focus.endMs>durationMs)throw Error('Invalid clip focus.');
  return (focus.startMs+focus.endMs)/2;
}

/** Parts must come from clips.audioInput, which verifies the signed manifest and fragment hashes.
 * Source signatures attest the issuer, not the truth of the picture. */
export async function extractClipStill(card:ClipCard, parts:readonly Uint8Array[], signal:AbortSignal, focus?:ClipFocus):Promise<ClipStill> {
  if (signal.aborted) throw cancelled();
  if (extractionActive) throw Error('Clip still extraction is already settling.');
  if (typeof VideoDecoder==='undefined') throw Error('Local video decoder unavailable.');
  if (!Array.isArray(parts) || parts.length<2 || parts.length>CLIP_MAX_OBJECTS || parts.length!==card.objectCount || !Number.isSafeInteger(card.durationMs) || card.durationMs<1 || card.durationMs>180000) throw Error('Invalid clip still input.');
  const targetMs=clipStillTargetMs(card.durationMs,focus);
  let size=0;
  for (const part of parts) {
    if (!(part instanceof Uint8Array) || !(part.buffer instanceof ArrayBuffer) || !part.byteLength) throw Error('Invalid clip still input.');
    size+=part.byteLength;
    if (size>CLIP_MAX_BYTES) throw Error('Clip still input too large.');
  }
  if (size!==card.totalBytes) throw Error('Incomplete clip still input.');
  const input=new Input({source:new BlobSource(new Blob(parts.map(p=>new Uint8Array(p.buffer as ArrayBuffer,p.byteOffset,p.byteLength)))),formats:[MP4]});
  let stopped=false, rejectInterrupt:(error:Error)=>void=()=>{};
  let activeSample:VideoSample|undefined;
  const closeSample=()=>{const sample=activeSample;activeSample=undefined;sample?.close()};
  const interrupted=new Promise<never>((_,reject)=>{rejectInterrupt=reject});
  const stop=(error:Error)=>{if(stopped)return;stopped=true;closeSample();input.dispose();rejectInterrupt(error)};
  const abort=()=>stop(cancelled());
  const timer=setTimeout(()=>stop(Error('Clip still decode timed out.')),10000);
  signal.addEventListener('abort',abort,{once:true});
  const check=()=>{if(stopped || signal.aborted) throw cancelled()};
  const run=async():Promise<ClipStill>=>{
    const track=await input.getPrimaryVideoTrack();check();
    if (!track) throw Error('Clip video unavailable.');
    const [cw,ch,dw,dh,canDecode]=await Promise.all([track.getCodedWidth(),track.getCodedHeight(),track.getDisplayWidth(),track.getDisplayHeight(),track.canDecode()]);check();
    if (!canDecode || !validDimensions(cw,ch) || !validDimensions(dw,dh)) throw Error('Clip video unsupported or too large.');
    const sample=await new VideoSampleSink(track).getSample(targetMs/1000);
    if (!sample) throw Error('Clip frame unavailable.');
    activeSample=sample;
    try {
      check();
      if (!validDimensions(sample.codedWidth,sample.codedHeight) || !validDimensions(sample.displayWidth,sample.displayHeight) || !Number.isFinite(sample.timestamp) || sample.timestamp<0 || sample.timestamp*1000>card.durationMs) throw Error('Invalid clip frame.');
      const atMs=Math.round(sample.timestamp*1000);
      if (!Number.isSafeInteger(atMs) || atMs<0 || atMs>=card.durationMs) throw Error('Invalid clip frame time.');
      for (const [limit,quality] of [[640,0.65],[640,0.45],[480,0.3]]) {
        check();
        const scale=Math.min(1,limit/sample.displayWidth,360/sample.displayHeight);
        const width=Math.max(1,Math.round(sample.displayWidth*scale)), height=Math.max(1,Math.round(sample.displayHeight*scale));
        let blob:Blob;
        if (typeof OffscreenCanvas!=='undefined') {
          const canvas=new OffscreenCanvas(width,height), context=canvas.getContext('2d');
          if(!context)throw Error('Canvas unavailable.');
          sample.draw(context,0,0,width,height);
          blob=await canvas.convertToBlob({type:'image/jpeg',quality});
        } else if (typeof document!=='undefined') {
          const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
          const context=canvas.getContext('2d');if(!context)throw Error('Canvas unavailable.');
          sample.draw(context,0,0,width,height);
          blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('JPEG encoding unavailable.')),'image/jpeg',quality));
        } else throw Error('Canvas unavailable.');
        check();
        if(blob.size>CLIP_JPEG_MAX_BYTES)continue;
        const bytes=new Uint8Array(await blob.arrayBuffer());check();
        validateClipJpeg(bytes,{width,height});
        return {bytes,width,height,atMs};
      }
      throw Error('Clip still exceeds size limit.');
    } finally {closeSample()}
  };
  extractionActive=true;
  const operation=run();
  operation.then(()=>{extractionActive=false},()=>{extractionActive=false});
  try {return await Promise.race([operation,interrupted])}
  finally {clearTimeout(timer);signal.removeEventListener('abort',abort);stopped=true;input.dispose()}
}
