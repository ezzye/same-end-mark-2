import {AudioSampleSink, BlobSource, Input, MP4, VideoSampleSink} from 'mediabunny';
import {CLIP_MAX_BYTES, CLIP_MAX_OBJECTS} from './clip-contract';
import type {MediaInput} from './contracts';

const TIMEOUT_MS=10000;
const cancelled=()=>new DOMException('Clip preparation cancelled.', 'AbortError');
// A timed-out read may settle later. Keep its slot until the public iterator
// settles, even if the caller has already received the error. Mediabunny does
// not expose a promise for its internal decoder pump to finish closing.
let active=false;

/** Decode the beginning of the actual bytes to be published. This is a small
 * readiness sample, not a full-file integrity or viewer-playback guarantee. */
export async function qualifyClipDecode(objects:readonly MediaInput[], signal:AbortSignal):Promise<void>{
 if(signal.aborted)throw cancelled();
 if(active)throw Error('Clip decoder is still settling.');
 if(!Array.isArray(objects)||objects.length<2||objects.length>CLIP_MAX_OBJECTS)throw Error('Invalid clip decode input.');
 let size=0;
 for(const item of objects){
  if(!item||!(item.bytes instanceof Uint8Array)||!item.bytes.length||(size+=item.bytes.length)>CLIP_MAX_BYTES)throw Error('Invalid clip decode input.');
 }
 const mime=objects[0].mime;
 if(typeof mime!=='string'||!/^video\/mp4;\s*codecs="avc1\.[0-9a-fA-F]{6}(?:,\s*mp4a\.40\.2)?"$/i.test(mime))throw Error('Unsupported clip MIME.');
 const audioDeclared=/mp4a\.40\.2/i.test(mime);
 const input=new Input({source:new BlobSource(new Blob(objects.map(o=>o.bytes))),formats:[MP4]});
 let stopped=false, rejectStop!:(reason:Error)=>void;
 const interrupted=new Promise<never>((_,reject)=>{rejectStop=reject});
 const stop=(reason:Error)=>{if(stopped)return;stopped=true;input.dispose();rejectStop(reason)};
 const abort=()=>stop(cancelled());
 const check=()=>{if(stopped||signal.aborted)throw cancelled()};
 active=true;
 const timer=setTimeout(()=>stop(Error('Clip decode check timed out.')),TIMEOUT_MS);
 signal.addEventListener('abort',abort,{once:true});
 const run=async()=>{
  const [videos,audios,all]=await Promise.all([input.getVideoTracks(),input.getAudioTracks(),input.getTracks()]);check();
  if(videos.length!==1||audios.length!==(audioDeclared?1:0)||all.length!==videos.length+audios.length)throw Error('Clip tracks do not match its declared media.');
  const video=videos[0];
  const [videoCodec,videoFirst,videoReady]=await Promise.all([video.getCodec(),video.getFirstTimestamp(),video.canDecode()]);check();
  if(videoCodec!=='avc'||!videoReady||!Number.isFinite(videoFirst))throw Error('Clip video cannot be decoded.');
  const frames=new VideoSampleSink(video).samples()[Symbol.asyncIterator]();
  try{
   let first=0;
   for(let i=0;i<2;i++){
    const next=await frames.next();
    if(next.done||!next.value)throw Error('Clip does not contain advancing video frames.');
    const frame=next.value;
    try{check();if(!Number.isFinite(frame.timestamp)||!Number.isFinite(frame.duration)||frame.duration<=0||frame.codedWidth<=0||frame.codedHeight<=0||frame.displayWidth<=0||frame.displayHeight<=0||(!i&&Math.abs(frame.timestamp-videoFirst)>0.1)||(i>0&&frame.timestamp<=first))throw Error('Invalid decoded clip frame.');first=frame.timestamp}finally{frame.close()}
   }
  }finally{await frames.return?.(undefined)}
  check();
  if(audioDeclared){
   const track=audios[0], [codec,first,ready]=await Promise.all([track.getCodec(),track.getFirstTimestamp(),track.canDecode()]);check();
   if(codec!=='aac'||!ready||!Number.isFinite(first))throw Error('Clip audio cannot be decoded.');
   const samples=new AudioSampleSink(track).samples()[Symbol.asyncIterator]();
   try{
    const next=await samples.next();
    if(next.done||!next.value)throw Error('Clip audio contains no decoded samples.');
    const sample=next.value;
    try{check();if(!Number.isFinite(sample.timestamp)||Math.abs(sample.timestamp-first)>0.1||sample.numberOfFrames<=0||sample.numberOfChannels<=0||sample.sampleRate<=0)throw Error('Invalid decoded clip audio.')}finally{sample.close()}
   }finally{await samples.return?.(undefined)}
  }
  check();
 };
 const work=run().finally(()=>{input.dispose();active=false});
 try{await Promise.race([work,interrupted])}
 finally{clearTimeout(timer);signal.removeEventListener('abort',abort);input.dispose()}
}
