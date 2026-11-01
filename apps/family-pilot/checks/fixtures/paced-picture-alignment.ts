// Test-fixture policy: a single bounded observation and, if needed, one prime.
export function mediaReadyForPair(video:HTMLVideoElement,audio:HTMLAudioElement):boolean {
  return !video.paused && !audio.paused && !video.seeking && !audio.seeking &&
    video.readyState>=2 && audio.readyState>=2;
}
export interface PresentedPair {
  mediaTime:number;
  audioTime:number;
  presentationTime:number;
  presentedFrames:number;
}
interface AlignmentOptions {
  video:HTMLVideoElement;
  audio:HTMLAudioElement;
  offset:number;
  signal:AbortSignal;
  isCurrent:()=>boolean;
  prime:(signal:AbortSignal,isCurrent:()=>boolean)=>Promise<unknown>;
}

export async function observeAndAlignPicture(options:AlignmentOptions) {
  const {video,audio,offset,signal,isCurrent,prime}=options;
  if (!Number.isFinite(offset)) throw Error('Invalid alignment offset');
  const cancellation=new AbortController();
  const cancel=()=>cancellation.abort();
  signal.addEventListener('abort',cancel,{once:true});
  if(signal.aborted)cancel();
  const deadline=performance.now()+3000;
  const timer=setTimeout(cancel,3000);
  const current=()=>!cancellation.signal.aborted&&performance.now()<deadline&&isCurrent();
  const requireCurrent=()=>{if(!current())throw Error('Picture alignment cancelled or timed out');};
  let callback=0;
  try {
    requireCurrent();
    const started=performance.now();
    const samples=await new Promise<PresentedPair[]>((resolve,reject)=>{
      const pairs:PresentedPair[]=[];
      let done=false;
      const finish=(error?:Error)=>{
        if(done)return;done=true;
        if(callback)video.cancelVideoFrameCallback(callback);
        callback=0;cancellation.signal.removeEventListener('abort',aborted);
        error?reject(error):resolve(pairs);
      };
      const aborted=()=>finish(Error('Picture alignment cancelled or timed out'));
      const onFrame=(_now:number,frame:VideoFrameCallbackMetadata)=>{
        callback=0;
        if(!current())return finish(Error('Picture alignment cancelled or timed out'));
        const pair={mediaTime:frame.mediaTime,audioTime:audio.currentTime,presentationTime:frame.presentationTime,presentedFrames:frame.presentedFrames};
        const previous=pairs.at(-1);
        if(mediaReadyForPair(video,audio)&&Number.isFinite(pair.mediaTime)&&Number.isFinite(pair.audioTime)&&Number.isFinite(pair.presentationTime)&&
          Number.isSafeInteger(pair.presentedFrames)&&pair.presentedFrames>0&&pair.presentationTime>=started&&
          (!previous||(pair.mediaTime>previous.mediaTime&&pair.presentationTime>previous.presentationTime&&pair.presentedFrames>previous.presentedFrames))){
          pairs.push(pair);
        }
        if(pairs.length===2)return finish();
        callback=video.requestVideoFrameCallback(onFrame);
      };
      cancellation.signal.addEventListener('abort',aborted,{once:true});
      if(cancellation.signal.aborted)return aborted();
      callback=video.requestVideoFrameCallback(onFrame);
    });
    requireCurrent();
    const latest=samples[1];
    if(Math.abs(latest.audioTime+offset-latest.mediaTime)<=.02)return {samples,aligned:true,corrected:false};
    const cancelled=new Promise<never>((_,reject)=>{
      if(cancellation.signal.aborted)return reject(Error('Picture alignment cancelled or timed out'));
      cancellation.signal.addEventListener('abort',()=>reject(Error('Picture alignment cancelled or timed out')),{once:true});
    });
    const result=await Promise.race([prime(cancellation.signal,current),cancelled]);
    requireCurrent();
    return {samples,aligned:true,corrected:true,result};
  } finally {
    clearTimeout(timer);signal.removeEventListener('abort',cancel);cancellation.abort();
    if(callback)video.cancelVideoFrameCallback(callback);
  }
}
