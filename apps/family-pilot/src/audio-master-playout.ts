import {createPlayout} from './playout';
import {createExperimentalNativeAudio} from './experimental-native-audio';
import {commonFromNative, nativeFromCommon} from './independent-timeline';
import type {ObjectDescriptorV2, TimelineMapV2, TrackV2} from './contracts-v2';

export interface AudioMasterOptions {
  element: HTMLVideoElement;
  audioMap: TimelineMapV2;
  videoMap: TimelineMapV2;
  startCommonSeconds: number;
  firstAudioSequence: number;
  onState?: (state: string, detail?: string) => void;
  onStats?: (stats: AudioMasterStats) => void;
}
export interface AudioMasterStats {
  failed: boolean; intent: boolean; audioEnded: boolean; videoEnded: boolean; audioTime: number; videoTime: number; audioCommon: number; videoCommon: number;
  skewSeconds: number; presentedVideoTime?: number; presentedSkewSeconds?: number;
  audio: ReturnType<ReturnType<typeof createExperimentalNativeAudio>['snapshot']> | undefined;
  video: Record<string, number | string | boolean>;
  recoveryTrace: RecoverySample[];
}
export interface RecoverySample {
  attempt: number; target: number; elapsedMs: number; frame: number; audio: number; skew: number; rate: number;
}
const owners = new WeakMap<HTMLVideoElement, object>();
const AAC = 'audio/mp4; codecs="mp4a.40.2"';
// Bounded initial-edge representation allowance; real gaps this small are indistinguishable.
const INITIAL_EDGE_TOLERANCE = 0.000002;
class PictureNotReady extends Error {}
class LaneEndedDuringOperation extends Error {}
class PlaybackCancelled extends Error {}
const contains = (ranges: TimeRanges, time: number) => {
  for (let i=0;i<ranges.length;i++) if (time >= ranges.start(i) && time < ranges.end(i)-0.05) return true;
  return false;
};

/** Caller supplies verified object bytes and exclusively owns the video element for this session. */
export function createAudioMasterPlayout(options: AudioMasterOptions) {
  const video = options.element;
  if (owners.has(video)) throw Error('Video element already has a playback owner');
  if (!Number.isFinite(options.startCommonSeconds) || !Number.isSafeInteger(options.firstAudioSequence) || options.firstAudioSequence < 1) throw Error('Invalid starting position');
  if (typeof video.requestVideoFrameCallback !== 'function') throw Error('Presented frame measurement unavailable');
  // Validate both maps before acquiring resources.
  nativeFromCommon(options.audioMap, options.startCommonSeconds);
  nativeFromCommon(options.videoMap, options.startCommonSeconds);
  const audioElement = document.createElement('audio'); audioElement.hidden = true; audioElement.dataset.role = 'independent-audio'; video.after(audioElement); video.muted = true;
  const owner = {}; owners.set(video,owner);
  let audio: ReturnType<typeof createExperimentalNativeAudio> | undefined;
  let closed=false, intent=false, started=false, generation=0, correction:AbortController|undefined, closing:Promise<void>|undefined;
  let audioEnded=false,videoEnded=false,completed=false;const endInterrupts=new WeakSet<AbortController>();
  let presentedVideoTime:number|undefined, presentedSkewSeconds:number|undefined, observerError:string|undefined, failure:string|undefined;
  let cancelPlay:(()=>void)|undefined, recovery:Promise<void>|undefined, pictureDelayed=false;
  let resumeNative:{attempt:number;promise:Promise<void>}|undefined;
  let recoveryTrace:RecoverySample[]=[], appendVersion=0;
  const notify=(state:string,detail?:string)=>{try{options.onState?.(state,detail);}catch(e){observerError ||= String(e);}};
  let videoPlayer: ReturnType<typeof createPlayout>;
  try { videoPlayer = createPlayout({element:video,onState:(state,detail)=>{if(!closed && state==='error') fail(Error(detail || 'Video playback failed'));else if(!closed && state==='ended' && video.ended) nativeEnd('video');},onStats:()=>emit()}); }
  catch(error) { owners.delete(video); audioElement.remove(); throw error; }
  const stats=():AudioMasterStats=>{
    const audioTime=audioElement.currentTime,videoTime=video.currentTime;
    const audioCommon=commonFromNative(options.audioMap,audioTime),videoCommon=commonFromNative(options.videoMap,videoTime);
    return {failed:!!failure,intent,audioEnded,videoEnded,audioTime,videoTime,audioCommon,videoCommon,skewSeconds:videoCommon-audioCommon,presentedVideoTime,presentedSkewSeconds,audio:audio?.snapshot(),video:videoPlayer.stats(),recoveryTrace:[...recoveryTrace]};
  };
  function emit(){if(!closed)try{options.onStats?.(stats());}catch(e){observerError ||= String(e);}}
  const restoreRate=()=>{if(owners.get(video)===owner)try{video.playbackRate=1;}catch(e){observerError ||= String(e);}};
  const invalidate=()=>{generation++; correction?.abort();correction=undefined;cancelPlay?.();cancelPlay=undefined;restoreRate();};
  function stopBoth(){try{audio?.pause();}catch(e){observerError ||= String(e);}try{videoPlayer.pause();}catch(e){observerError ||= String(e);}}
  function fail(error:unknown){if(closed||failure)return;failure=error instanceof Error?error.message:String(error);intent=false;invalidate();stopBoth();notify('error',failure);}
  function nativeEnd(lane:'audio'|'video'){
    if(closed || failure || owners.get(video)!==owner || completed)return;
    if(lane==='audio'){if(audioEnded || !audioElement.ended)return;audioEnded=true;}
    else {if(videoEnded || !video.ended)return;videoEnded=true;}
    if(correction&&!correction.signal.aborted)endInterrupts.add(correction);
    if(audioEnded && videoEnded){completed=true;intent=false;invalidate();notify('ended');emit();return;}
    correction?.abort();
    emit();
  }
  const waitEvent=(target:EventTarget,event:string,signal:AbortSignal,label:string) => new Promise<void>((resolve,reject)=>{
    const done=(error?:Error)=>{target.removeEventListener(event,ok);target.removeEventListener('error',bad);signal.removeEventListener('abort',cancel);error?reject(error):resolve();};
    const ok=()=>done(),bad=()=>done(Error(label+' failed')),cancel=()=>done(Error(label+' cancelled'));
    if(signal.aborted)return cancel();target.addEventListener(event,ok,{once:true});target.addEventListener('error',bad,{once:true});signal.addEventListener('abort',cancel,{once:true});
  });
  const seek=async(element:HTMLMediaElement,target:number,signal:AbortSignal)=>{
    // An aborted wait does not cancel the browser's native seek. Serialize a later attempt.
    if(element.seeking)await waitEvent(element,'seeked',signal,'Previous seek');
    if(signal.aborted)throw Error('Seek cancelled');
    if(!contains(element.buffered,target))throw Error('Playback target is not buffered');
    if(Math.abs(element.currentTime-target)<0.001)return;
    const local=new AbortController();const cancel=()=>local.abort();signal.addEventListener('abort',cancel,{once:true});
    try{
      if(signal.aborted)throw Error('Seek cancelled');
      const pending=waitEvent(element,'seeked',local.signal,'Seek');void pending.catch(()=>{});
      try{element.currentTime=target;}catch(error){local.abort();throw error;}
      await pending;
      if(element.readyState<2)await waitEvent(element,'canplay',local.signal,'Playback readiness');
    }finally{signal.removeEventListener('abort',cancel);local.abort();}
  };
  const nextFrame=(signal:AbortSignal)=>new Promise<{metadata:VideoFrameCallbackMetadata;audioTime:number;now:number}>((resolve,reject)=>{
    let id=0;const done=(error?:Error,value?:{metadata:VideoFrameCallbackMetadata;audioTime:number;now:number})=>{if(id)video.cancelVideoFrameCallback(id);signal.removeEventListener('abort',cancel);error?reject(error):resolve(value!);};
    const cancel=()=>done(Error('Presented frame cancelled'));if(signal.aborted)return cancel();signal.addEventListener('abort',cancel,{once:true});id=video.requestVideoFrameCallback((now,metadata)=>done(undefined,{metadata,audioTime:audioElement.currentTime,now}));
  });
  const withDeadline=async<T>(controller:AbortController,ms:number,work:()=>Promise<T>)=>{
    const timer=setTimeout(()=>controller.abort(),ms);let cancel!:()=>void; const cancelled=new Promise<never>((_,reject)=>{cancel=()=>reject(Error('Operation cancelled or timed out'));controller.signal.addEventListener('abort',cancel,{once:true});});try{return await Promise.race([work(),cancelled]);}finally{clearTimeout(timer);controller.signal.removeEventListener('abort',cancel);}
  };
  const runPlay=async(attempt:number)=>{
    if(!audio)throw Error('Audio initialization is missing');
    const check=()=>{if(closed || !intent || attempt!==generation || owners.get(video)!==owner)throw new PlaybackCancelled('Playback cancelled');};
    check();
    let timer:ReturnType<typeof setTimeout>|undefined;
    const cancelled=new Promise<never>((_,reject)=>{cancelPlay=()=>reject(new PlaybackCancelled('Playback cancelled'));});
    check();const videoPromise=videoEnded?Promise.resolve():videoPlayer.play();
    void videoPromise.then(()=>{if((closed || (attempt!==generation&&!intent)) && owners.get(video)===owner)try{video.pause();}catch{}},()=>{});
    try{check();await Promise.race([Promise.all([audioEnded?Promise.resolve():audio.play(),videoPromise]),cancelled,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Playback timed out')),10000);})]);
      if(closed || attempt!==generation || !intent)throw new PlaybackCancelled('Playback cancelled');
    }finally{clearTimeout(timer);if(attempt===generation)cancelPlay=undefined;}
  };
  const initialVideoEdge=(target:number)=>{
    if(!video.buffered.length)return target;
    const edge=video.buffered.start(0),requested=nativeFromCommon(options.videoMap,options.startCommonSeconds);
    return target<edge && edge-target<=INITIAL_EDGE_TOLERANCE && Math.abs(requested-edge)<=INITIAL_EDGE_TOLERANCE ? edge : target;
  };
  // Before the first play, native clocks may precede retained media. The
  // existing owned startup seeks use these same signed-map targets.
  const readyToPlay=(minimum:number):boolean=>{
    if(closed || failure || completed || owners.get(video)!==owner || !audio || !Number.isFinite(minimum) || minimum<0)return false;
    const ahead=(ranges:TimeRanges,point:number)=>{
      if(!Number.isFinite(point))return false;
      for(let i=0;i<ranges.length;i++)if(point>=ranges.start(i) && point<ranges.end(i)){
        const remaining=ranges.end(i)-point;
        return remaining>0 && remaining>=minimum && (started || contains(ranges,point));
      }
      return false;
    };
    const audioPoint=started?audioElement.currentTime:nativeFromCommon(options.audioMap,options.startCommonSeconds);
    const videoPoint=started?video.currentTime:initialVideoEdge(nativeFromCommon(options.videoMap,options.startCommonSeconds));
    return (audioEnded || ahead(audioElement.buffered,audioPoint)) && (videoEnded || ahead(video.buffered,videoPoint));
  };
  const correct=async(mode:'startup'|'recovery',attempt:number,automatic=false)=>{
    const check=()=>{if(!audio||closed||!intent||attempt!==generation||owners.get(video)!==owner)throw Error('Correction cancelled');if(audioEnded||videoEnded)throw new LaneEndedDuringOperation('A lane ended during correction');};
    check();
    let target=nativeFromCommon(options.videoMap,commonFromNative(options.audioMap,audioElement.currentTime));
    const jump=Math.abs(target-video.currentTime);
    const needsSeek=mode==='recovery' || jump>0.02;
    if(mode==='startup' && jump>0.2)throw Error('Startup alignment exceeds its limit');
    const controller=new AbortController();correction?.abort();correction=controller;
    const startedAt=performance.now();
    try{await withDeadline(controller,3000,async()=>{
      if(mode==='recovery' && video.seeking){await waitEvent(video,'seeked',controller.signal,'Previous seek');check();target=nativeFromCommon(options.videoMap,commonFromNative(options.audioMap,audioElement.currentTime));}
      // Only the first startup range edge may absorb clock representation rounding.
      if(mode==='startup' && !started)target=initialVideoEdge(target);
      check();if(!contains(video.buffered,target)){if(automatic)throw new PictureNotReady('Picture target is not buffered');throw Error('Correction target is not buffered');}
      check();if(mode==='startup' && needsSeek)stopBoth();
      check();if(needsSeek)await seek(video,target,controller.signal);
      check();if(controller.signal.aborted)throw Error('Correction cancelled');
      if(mode==='startup'){
        const frame=nextFrame(controller.signal);void frame.catch(()=>{});
        if(needsSeek){check();await runPlay(attempt);}
        const sample=await frame;check();
        if(Math.abs(sample.metadata.mediaTime-target)>.1)throw Error('Correction target frame missed');
        presentedVideoTime=sample.metadata.mediaTime;presentedSkewSeconds=commonFromNative(options.videoMap,sample.metadata.mediaTime)-commonFromNative(options.audioMap,sample.audioTime);
        if(Math.abs(presentedSkewSeconds)>0.1)throw Error('Presented video remains out of sync');
        emit();return;
      }
      // One bounded, video-only correction. Keep all observations in a capped diagnostic ring.
      recoveryTrace=[];let settling=false,stableStart:number|undefined,previousNow:number|undefined,previousFrame:number|undefined,stableFrame:number|undefined,stableCount=0;
      while(true){
        check();const sample=await nextFrame(controller.signal);check();if(controller.signal.aborted)throw Error('Correction cancelled');
        const measuredRate=video.playbackRate;
        const frame=sample.metadata.mediaTime,skew=commonFromNative(options.videoMap,frame)-commonFromNative(options.audioMap,sample.audioTime);
        presentedVideoTime=frame;presentedSkewSeconds=skew;
        recoveryTrace.push({attempt,target,elapsedMs:performance.now()-startedAt,frame,audio:sample.audioTime,skew,rate:video.playbackRate});if(recoveryTrace.length>128)recoveryTrace.shift();
        const valid=Number.isFinite(skew)&&Number.isFinite(sample.now)&&Number.isFinite(frame);
        if(!valid)throw Error('Invalid presented frame measurement');
        const advancing=previousFrame===undefined||frame>previousFrame;
        const gap=previousNow===undefined?0:sample.now-previousNow;
        if(!advancing||gap<0||gap>150||Math.abs(skew)>.1||measuredRate!==1){stableStart=undefined;stableFrame=undefined;stableCount=0;}
        if(settling && Math.abs(skew)>.075)settling=false;
        if(!settling){
          if(skew<-.025){check();video.playbackRate=1.25;}
          else if(skew>.025){check();video.playbackRate=.8;}
          else {check();video.playbackRate=1;settling=true;}
        }
        if(settling && measuredRate===1 && video.playbackRate===1 && Math.abs(skew)<=.1 && advancing && gap>=0 && gap<=150){
          if(stableStart===undefined){stableStart=sample.now;stableFrame=frame;stableCount=1;}else stableCount++;
          if(sample.now-stableStart>=500 && stableCount>=5 && frame-stableFrame!>=.35){emit();return;}
        }
        previousNow=sample.now;previousFrame=frame;emit();
      }
    });}catch(error){if(endInterrupts.has(controller)&&error instanceof Error&&/^(Operation cancelled or timed out|Presented frame cancelled|Seek cancelled|Previous seek cancelled|Playback readiness cancelled)$/.test(error.message))throw new LaneEndedDuringOperation('A lane ended during correction');throw error;}finally{if(correction===controller){restoreRate();correction=undefined;}}
  };
  const delayed=(error:unknown,attempt:number)=>{
    if(closed||!intent||attempt!==generation||owners.get(video)!==owner||failure||error instanceof LaneEndedDuringOperation||error instanceof PictureNotReady)return;
    pictureDelayed=true;notify('picture-delayed','Picture could not catch up. Rejoin to try again.');emit();
  };
  const startRecovery=(attempt:number,automatic=false)=>{
    const version=appendVersion;let waitingForPicture=false;
    const current=correct('recovery',attempt,automatic).catch(error=>{waitingForPicture=automatic && error instanceof PictureNotReady;delayed(error,attempt);});
    recovery=current;void current.finally(()=>{
      if(recovery!==current)return;recovery=undefined;
      // An append can land after the readiness check but before this attempt releases its marker.
      // Retry only for that new data and only through the normal buffer-readiness guard.
      if(waitingForPicture && appendVersion!==version)maybeRecover();
    });return current;
  };
  const maybeRecover=()=>{
    if(closed||!intent||!started||recovery||!audio||pictureDelayed||audioEnded||videoEnded)return;
    const target=nativeFromCommon(options.videoMap,commonFromNative(options.audioMap,audioElement.currentTime));
    if(Math.abs(target-video.currentTime)<=0.1||!contains(video.buffered,target))return;
    void startRecovery(generation,true);
  };
  const append=async(descriptor:ObjectDescriptorV2,bytes:Uint8Array)=>{
    if(closed||failure)throw Error(failure||'Playback is closed');
    try{
      if(descriptor.track==='audio'){
        if(descriptor.kind==='init'){
          if(audio||descriptor.sequence!==0||descriptor.mime!==AAC)throw Error('Unexpected audio initialization');
          audio=createExperimentalNativeAudio(audioElement,descriptor.mime,s=>{if(s.state==='error')fail(Error(s.detail||'Audio playback failed'));else if(s.state==='ended'&&audioElement.ended)nativeEnd('audio');},{retainSeconds:30,maxForwardSeconds:60,firstMediaSequence:options.firstAudioSequence});
        }
        if(!audio)throw Error('Audio initialization is missing');await audio.append(descriptor.kind,descriptor.sequence,bytes);
      }else if(descriptor.track==='muxed')await videoPlayer.append({...descriptor,track:'muxed'},bytes);
      else throw Error('Unknown playback track');
      if(closed)throw Error('Playback is closed');appendVersion++;maybeRecover();emit();
    }catch(error){if(!closed)fail(error);throw error;}
  };
  const resumePaused=async(attempt:number,check:()=>void)=>{
    if(resumeNative?.attempt===attempt){await resumeNative.promise;check();return;}
    let timer:ReturnType<typeof setTimeout>|undefined,expired=false;
    const checkResume=()=>{check();if(expired)throw Error('Playback timed out');};
    const cancelled=new Promise<never>((_,reject)=>{cancelPlay=()=>reject(new PlaybackCancelled('Playback cancelled'));});
    const work=async()=>{
      // Recheck once after native promises settle: another element may have paused meanwhile.
      for(let pass=0;pass<2;pass++){
        checkResume();const pending:Promise<void>[]=[];
        if(!audioEnded&&audioElement.paused){checkResume();pending.push(audio!.play());}
        if(!videoEnded&&video.paused){checkResume();const p=videoPlayer.play();void p.then(()=>{if((closed||(attempt!==generation&&!intent))&&owners.get(video)===owner)try{video.pause();}catch{}},()=>{});pending.push(p);}
        if(!pending.length)return;
        await Promise.all(pending);checkResume();
      }
      if((!audioEnded&&audioElement.paused)||(!videoEnded&&video.paused))throw Error('Playback remains paused');
    };
    const promise=Promise.race([work(),cancelled,new Promise<never>((_,reject)=>{timer=setTimeout(()=>{expired=true;reject(Error('Playback timed out'));},10000);})]);
    const active={attempt,promise};resumeNative=active;
    try{await promise;check();}finally{clearTimeout(timer);if(resumeNative===active)resumeNative=undefined;if(attempt===generation)cancelPlay=undefined;}
  };
  const resumeTail=async(attempt:number,check:()=>void)=>{
    const controller=new AbortController();correction=controller;
    try{await withDeadline(controller,3000,async()=>{
      check();const remaining=audioEnded?video:audioElement;
      if(remaining.seeking)await waitEvent(remaining,'seeked',controller.signal,'Tail seek');
      check();
    });}catch(error){if(endInterrupts.has(controller)&&error instanceof Error&&/^(Operation cancelled or timed out|Tail seek cancelled)$/.test(error.message))throw new LaneEndedDuringOperation('A lane ended during tail seek');throw error;}
    finally{if(correction===controller)correction=undefined;}
    check();await resumePaused(attempt,check);
  };
  const playInternal=async()=>{
    if(closed||failure)throw Error(failure||'Playback is closed');
    if(completed)return;
    if(started && intent){
      const attempt=generation;
      const check=()=>{if(closed||!intent||attempt!==generation||owners.get(video)!==owner)throw new PlaybackCancelled('Playback cancelled');};
      const needsResume=(!audioEnded&&audioElement.paused) || (!videoEnded&&video.paused) || resumeNative?.attempt===attempt;
      if(needsResume){await resumePaused(attempt,check);check();}
      if(audioEnded||videoEnded){if(needsResume){notify('playing');emit();}return;}
      if(recovery){await recovery;check();return;}
      if(!needsResume&&!pictureDelayed)return;
      if(pictureDelayed || video.seeking || Math.abs(nativeFromCommon(options.videoMap,commonFromNative(options.audioMap,audioElement.currentTime))-video.currentTime)>.02){
        pictureDelayed=false;await startRecovery(attempt);check();
        if(!pictureDelayed){notify('playing');emit();}
      }
      return;
    }
    invalidate();intent=true;pictureDelayed=false;const attempt=generation;
    try{
      if(!started){const controller=new AbortController();correction=controller;try{await withDeadline(controller,3000,async()=>{
        await Promise.all([audioEnded?Promise.resolve():seek(audioElement,nativeFromCommon(options.audioMap,options.startCommonSeconds),controller.signal),videoEnded?Promise.resolve():seek(video,initialVideoEdge(nativeFromCommon(options.videoMap,options.startCommonSeconds)),controller.signal)]);
      });}catch(error){if(endInterrupts.has(controller)&&error instanceof Error&&/^(Operation cancelled or timed out|Seek cancelled|Previous seek cancelled|Playback readiness cancelled)$/.test(error.message))throw new LaneEndedDuringOperation('A lane ended during initial seek');throw error;}finally{if(correction===controller)correction=undefined;}}
      await runPlay(attempt);
      if(audioEnded||videoEnded){if(closed||!intent||attempt!==generation||owners.get(video)!==owner)throw new PlaybackCancelled('Playback cancelled');started=true;notify('playing');emit();return;}
      if(started){
        if(video.seeking || Math.abs(nativeFromCommon(options.videoMap,commonFromNative(options.audioMap,audioElement.currentTime))-video.currentTime)>0.02){await startRecovery(attempt);if(pictureDelayed)return;}
      }else await correct('startup',attempt);
      if(closed||!intent||attempt!==generation||owners.get(video)!==owner)throw new PlaybackCancelled('Playback cancelled');started=true;notify('playing');emit();
    }catch(error){if(error instanceof LaneEndedDuringOperation&&!closed&&intent&&attempt===generation&&owners.get(video)===owner){const check=()=>{if(closed||!intent||attempt!==generation||owners.get(video)!==owner)throw new PlaybackCancelled('Playback cancelled');};await resumeTail(attempt,check);check();started=true;notify('playing');emit();return;}if(completed&&!failure&&(error instanceof LaneEndedDuringOperation||error instanceof PlaybackCancelled))return;if(!closed&&attempt===generation){intent=false;invalidate();stopBoth();notify('play-blocked',error instanceof Error?error.message:String(error));}throw error;}
  };
  const play=async()=>{try{await playInternal();}catch(error){if(completed&&!failure&&(error instanceof LaneEndedDuringOperation||error instanceof PlaybackCancelled))return;throw error;}};
  const pause=()=>{if(closed||completed)return;intent=false;invalidate();stopBoth();notify('paused');emit();};
  const end=(track:TrackV2)=>{if(closed)return;if(track==='audio')audio?.end();else if(track==='muxed')videoPlayer.end();else throw Error('Unknown playback track');};
  const close=()=>{
    if(closing)return closing;closed=true;intent=false;invalidate();const errors:unknown[]=[];
    closing=(async()=>{for(const action of [()=>audio?.close(),()=>videoPlayer.close(),()=>audioElement.remove()])try{await action();}catch(e){errors.push(e);}if(owners.get(video)===owner)owners.delete(video);if(observerError)errors.push(Error(observerError));if(errors.length)throw new AggregateError(errors,'Playback cleanup failed');})();return closing;
  };
  return {append,play,pause,end,close,stats,readyToPlay,audioElement};
}
