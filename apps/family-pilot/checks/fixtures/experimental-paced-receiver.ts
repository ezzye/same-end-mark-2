import {mediaReadyForPair,observeAndAlignPicture} from './paced-picture-alignment';
// A separate same-origin receiver realm. Test-only local bridge, not peer delivery.
import {toneSpectrum} from './experimental-tone-spectrum';
import {createNativeMarkerObserver} from './native-marker-observer';
import {createExperimentalNativeAudio} from '../../src/experimental-native-audio';
const sleep = (ms:number) => new Promise(r=>setTimeout(r,ms));
(window as any).createPacedReceiver = async (audioMime:string, videoMime:string) => {
  // The source encoder lives in a different realm; native receiver must not need JS AudioDecoder.
  Object.defineProperty(window,'AudioDecoder',{configurable:true,value:undefined});
  const audio = document.createElement('audio'), video = document.createElement('video');
  video.muted=true; video.playsInline=true; document.body.append(audio,video);
  let ac:AudioContext|undefined, analyser:AnalyserNode|undefined, graph:MediaElementAudioSourceNode|undefined, videoBuffer:SourceBuffer|undefined;
  let a:ReturnType<typeof createExperimentalNativeAudio>|undefined, observer:Awaited<ReturnType<typeof createNativeMarkerObserver>>|undefined, url:string|undefined, callback=0, closed=false, cancelDrain:(()=>void)|undefined, cancelPendingPlay:(()=>void)|undefined, currentCorrection:AbortController|undefined, currentAlignment:AbortController|undefined;
  const clockAnchors:ReturnType<Awaited<ReturnType<typeof createNativeMarkerObserver>>['sampleClock']>[]=[];const observerErrors:string[]=[];let clockTimer:ReturnType<typeof setInterval>|undefined;
  const cleanup=async()=>{
    closed=true;currentAlignment?.abort();currentAlignment=undefined;currentCorrection?.abort();currentCorrection=undefined;cancelPendingPlay?.();cancelDrain?.();if(clockTimer)clearInterval(clockTimer);const errors:string[]=[];
    const safe=async(label:string,fn:()=>unknown)=>{let timer:ReturnType<typeof setTimeout>|undefined;try{await Promise.race([Promise.resolve().then(fn),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),3000);})]);}catch(e){errors.push(label+': '+String(e));}finally{clearTimeout(timer);}};
    await safe('frame cancellation',()=>{if(callback)video.cancelVideoFrameCallback(callback);});
    await safe('observer disposal',()=>observer?.dispose());
    await safe('audio close',()=>a?.close());
    await safe('video abort',()=>{if(videoBuffer?.updating)videoBuffer.abort();});
    await safe('video detach',()=>{video.pause();video.removeAttribute('src');video.load();if(url)URL.revokeObjectURL(url);url=undefined;});
    await safe('graph disconnect',()=>{graph?.disconnect();analyser?.disconnect();});
    await safe('audio context close',()=>ac?.close());audio.remove();video.remove();
    if(errors.length)throw Error('Receiver cleanup: '+errors.join(', '));
  };
  try {
  ac = new AudioContext(); analyser=ac.createAnalyser(); analyser!.fftSize=2048; analyser.smoothingTimeConstant=0;
  graph=ac.createMediaElementSource(audio); graph.connect(analyser!); analyser.connect(ac.destination);
  const bounded=async<T>(promise:Promise<T>,label:string):Promise<T>=>{let timer:ReturnType<typeof setTimeout>|undefined;try{return await Promise.race([promise,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error(label+' timeout')),5000);})]);}finally{clearTimeout(timer);}};
  await bounded(ac.resume(),'AudioContext resume');
  let observerWanted=true;const pendingObserver=createNativeMarkerObserver(ac,graph);
  void pendingObserver.then(value=>{if(!observerWanted)value.dispose();},()=>{});
  try {observer=await bounded(pendingObserver,'marker observer start');} catch(error) {observerWanted=false;throw error;}
  const startClockSampling=()=>{if(clockTimer)throw Error('Clock sampling already started');clockTimer=setInterval(()=>{if(!observer)return;try{if(clockAnchors.length>=4096)throw Error('clock anchor limit');clockAnchors.push(observer.sampleClock());}catch(e){if(observerErrors.length<32)observerErrors.push(String(e));}},10);};
  a = createExperimentalNativeAudio(audio,audioMime);
  const media = new MediaSource(); url=URL.createObjectURL(media); video.src=url;
  await new Promise<void>((resolve,reject)=>{const done=(error?:Error)=>{clearTimeout(timer);media.removeEventListener('sourceopen',opened);media.removeEventListener('sourceclose',failed);error?reject(error):resolve();};const opened=()=>done(),failed=()=>done(Error('video source closed'));const timer=setTimeout(()=>done(Error('video sourceopen timeout')),10000);media.addEventListener('sourceopen',opened,{once:true});media.addEventListener('sourceclose',failed,{once:true});});
  const vb=media.addSourceBuffer(videoMime); videoBuffer=vb; vb.mode='segments';
  let videoChain=Promise.resolve(), frames=0, latestFrameAt=0, lastMediaTime=0, videoSourceOffset:number|undefined;
  const flashes:{at:number;mediaTime:number;expected:number;presentation:number;frameIndex:number;associationError:number|null;confident:boolean}[]=[]; const frameTiming:{now:number;expected:number;mediaTime:number}[]=[];
  const canvas=document.createElement('canvas');canvas.width=64;canvas.height=64;const ctx=canvas.getContext('2d')!;
  const onFrame=(_now:number,m:VideoFrameCallbackMetadata)=>{if(closed)return;frames++;latestFrameAt=performance.now();lastMediaTime=m.mediaTime;
    frameTiming.push({now:performance.timeOrigin+performance.now(),expected:performance.timeOrigin+m.expectedDisplayTime,mediaTime:m.mediaTime});
    ctx.drawImage(video,0,0,64,64); if(ctx.getImageData(32,32,1,1).data[0]>200){let frameIndex=0,confident=true;for(let bit=0;bit<10;bit++){const value=ctx.getImageData(bit*6+3,60,1,1).data[0];if(value>50&&value<205)confident=false;if(value>128)frameIndex|=1<<bit;}flashes.push({at:performance.timeOrigin+performance.now(),mediaTime:m.mediaTime,expected:performance.timeOrigin+m.expectedDisplayTime,presentation:performance.timeOrigin+m.presentationTime,frameIndex,confident,associationError:videoSourceOffset===undefined?null:frameIndex-Math.round((m.mediaTime+videoSourceOffset)*20)});}
    callback=video.requestVideoFrameCallback(onFrame);
  };
  if (!('requestVideoFrameCallback' in video)) throw Error('rVFC unavailable'); callback=video.requestVideoFrameCallback(onFrame);
  const appendVideo=(bytes:Uint8Array)=>{const copy=new Uint8Array(bytes); const job=videoChain.then(()=>new Promise<void>((resolve,reject)=>{
    const timer=setTimeout(()=>done(Error('video append timeout')),10000); const done=(error?:Error)=>{clearTimeout(timer);vb.removeEventListener('updateend',ok);vb.removeEventListener('error',bad);vb.removeEventListener('abort',bad);error?reject(error):resolve();};
    const ok=()=>done(),bad=()=>done(Error('video append failed'));vb.addEventListener('updateend',ok,{once:true});vb.addEventListener('error',bad,{once:true});vb.addEventListener('abort',bad,{once:true});try{vb.appendBuffer(copy);}catch(e){done(e as Error);}
  }));videoChain=job;return job;};
  let audioSequence=0; const appendAudio=(kind:'init'|'media',bytes:Uint8Array)=>a!.append(kind,audioSequence++,new Uint8Array(bytes));
  const ranges=(el:HTMLMediaElement)=>{const result:[number,number][]=[];for(let i=0;i<el.buffered.length;i++)result.push([el.buffered.start(i),el.buffered.end(i)]);return result;};
  const spectrum=(frequency:number)=>{const f=new Float32Array(analyser!.frequencyBinCount);analyser!.getFloatFrequencyData(f);const bin=Math.round(frequency*analyser!.fftSize/ac!.sampleRate);return toneSpectrum(f,bin);};
  const tone=(frequency:number)=>spectrum(frequency).targetDb;
  const calibrate=async()=>{
    if(typeof ac!.getOutputTimestamp!=='function')throw Error('AudioContext output timestamp unavailable');
    const trials:{scheduled:number;predicted:number;observed:number;errorMs:number;maxPollGapMs:number;correlation:{contextTime:number;performanceTime:number}}[]=[];
    for(let i=0;i<3;i++){
      const oscillator=ac!.createOscillator(),gain=ac!.createGain();oscillator.frequency.value=3200;gain.gain.value=.4;oscillator.connect(gain).connect(analyser!);
      let rawCorrelation=ac!.getOutputTimestamp();const correlationDeadline=performance.now()+1000;
      while((!rawCorrelation.performanceTime || !rawCorrelation.contextTime) && performance.now()<correlationDeadline){await sleep(10);rawCorrelation=ac!.getOutputTimestamp();}
      const scheduled=ac!.currentTime+.15;
      if(typeof rawCorrelation.contextTime!=='number'||typeof rawCorrelation.performanceTime!=='number'||!Number.isFinite(rawCorrelation.contextTime)||!Number.isFinite(rawCorrelation.performanceTime))throw Error('Invalid calibration correlation');
      const correlation={contextTime:rawCorrelation.contextTime,performanceTime:rawCorrelation.performanceTime},predicted=performance.timeOrigin+correlation.performanceTime+(scheduled-correlation.contextTime)*1000;
      oscillator.start(scheduled);oscillator.stop(scheduled+.15);let observed=0,last=performance.now(),maxPollGapMs=0,maxDb=-Infinity;const until=performance.now()+650;
      while(performance.now()<until){await sleep(10);const now=performance.now();maxPollGapMs=Math.max(maxPollGapMs,now-last);last=now;const db=tone(3200);maxDb=Math.max(maxDb,db);if(!observed&&db>-55)observed=performance.timeOrigin+now;}
      oscillator.disconnect();gain.disconnect();if(!observed)throw Error(`Graph calibration tone not observed (max ${maxDb}, context ${ac!.state}, correlation ${JSON.stringify(correlation)})`);
      trials.push({scheduled,predicted,observed,errorMs:observed-predicted,maxPollGapMs,correlation});await sleep(100);
    }
    return {trials,fftSize:analyser!.fftSize,sampleRate:ac!.sampleRate,fftWindowMs:1000*analyser!.fftSize/ac!.sampleRate,baseLatency:ac!.baseLatency,outputLatency:ac!.outputLatency};
  };
  const stats=()=>{return ({at:performance.now(),absolute:performance.timeOrigin+performance.now(),audio:a!.snapshot(),video:{time:video.currentTime,paused:video.paused,readyState:video.readyState,buffered:ranges(video),frames,latestFrameAt,latestFrameAbsolute:latestFrameAt?performance.timeOrigin+latestFrameAt:0,lastMediaTime,muted:video.muted},audioContext:{time:ac!.currentTime,rate:ac!.sampleRate,baseLatency:ac!.baseLatency,outputLatency:ac!.outputLatency},flashes:[...flashes],frameTiming:[...frameTiming]});};
  let playEpoch=0,playIntent=false; const playLog:{event:string;at:number;audioTime:number;videoTime:number}[]=[];
  const mark=(event:string)=>playLog.push({event,at:performance.now(),audioTime:audio.currentTime,videoTime:video.currentTime});
  const play=async(correction?:AbortController)=>{
    if(correction && currentCorrection!==correction)throw Error('Correction superseded');
    if(!correction){currentAlignment?.abort();currentAlignment=undefined;}
    if(!correction && currentCorrection){currentCorrection.abort();currentCorrection=undefined;}
    cancelPendingPlay?.();const attempt=++playEpoch;playIntent=true;mark('invoke');let timer:ReturnType<typeof setTimeout>|undefined;
    const cancelled=new Promise<'cancelled'>(resolve=>{cancelPendingPlay=()=>resolve('cancelled');});
    const cancelCorrection=()=>cancelPendingPlay?.();correction?.signal.addEventListener('abort',cancelCorrection,{once:true});
    const videoPromise=video.play();void videoPromise.then(()=>{if(closed||(attempt!==playEpoch&&!playIntent))video.pause();},()=>{});
    try {const result=await Promise.race([Promise.all([a!.play(),videoPromise]),cancelled,new Promise<never>((_,reject)=>{if(!correction)timer=setTimeout(()=>reject(Error('video play timeout')),10000);})]);
      if(result!=='cancelled'&&!closed&&attempt===playEpoch)mark('settled');
    } catch(error) {if(attempt===playEpoch){playIntent=false;playEpoch++;a!.pause();video.pause();mark('failed');}throw error;}
    finally {clearTimeout(timer);correction?.signal.removeEventListener('abort',cancelCorrection);if(attempt===playEpoch)cancelPendingPlay=undefined;}
  };
  const pause=(forCorrection=false)=>{if(!forCorrection){currentAlignment?.abort();currentAlignment=undefined;}playIntent=false;playEpoch++;currentCorrection?.abort();currentCorrection=undefined;cancelPendingPlay?.();cancelPendingPlay=undefined;a!.pause();video.pause();mark('pause');};
  const seekVideoToAudio=(sourceOffsetDifference:number,maxJump=Infinity)=>{if(!Number.isFinite(sourceOffsetDifference)||!(maxJump>0))return false;const target=audio.currentTime+sourceOffsetDifference;if(Math.abs(target-video.currentTime)>maxJump)return false; const r=ranges(video); if(!video.muted || !a!.snapshot().intent || video.paused || !r.some(([s,e])=>target>=s&&target<e-.05))return false; video.currentTime=target;return true;};
  // Startup/resume correction freezes both media clocks while the muted video seeks.
  // It does not repeat a seek or resume after pause, close, failure or a missed target.
  const primeVideoToAudio=async(sourceOffsetDifference:number,maxJump:number,signal:AbortSignal,isCurrent:()=>boolean)=>{
    if(signal.aborted||!isCurrent()||closed||!playIntent||!Number.isFinite(sourceOffsetDifference)||!Number.isFinite(maxJump)||maxJump<=0)throw Error('Correction unavailable');
    const target=audio.currentTime+sourceOffsetDifference;
    if(Math.abs(target-video.currentTime)>maxJump || !ranges(video).some(([s,e])=>target>=s&&target<e-.05))throw Error('Correction target unavailable or too far');
    pause(true);const attempt=playEpoch, cancellation=new AbortController();currentCorrection=cancellation;
    const cancel=()=>cancellation.abort();signal.addEventListener('abort',cancel,{once:true});if(signal.aborted)cancel();
    const waitEvent=(events:string[],label:string)=>new Promise<void>((resolve,reject)=>{
      const done=(error?:Error)=>{events.forEach(e=>video.removeEventListener(e,ok));video.removeEventListener('error',bad);cancellation.signal.removeEventListener('abort',cancel);error?reject(error):resolve();};
      const ok=()=>done(),bad=()=>done(Error(label+' failed')),cancel=()=>done(Error(label+' cancelled'));
      if(cancellation.signal.aborted)return cancel();events.forEach(e=>video.addEventListener(e,ok,{once:true}));video.addEventListener('error',bad,{once:true});cancellation.signal.addEventListener('abort',cancel,{once:true});
    });
    try{
      if(!isCurrent())throw Error('Correction cancelled');
      const seeked=waitEvent(['seeked'],'video seek');void seeked.catch(()=>{});video.currentTime=target;await seeked;
      if(!isCurrent())throw Error('Correction cancelled');
      if(video.readyState<2)await waitEvent(['loadeddata','canplay'],'video data');
      if(!isCurrent()||closed||cancellation.signal.aborted||attempt!==playEpoch)throw Error('Correction cancelled');
      await play(cancellation);if(!isCurrent()||closed||currentCorrection!==cancellation||cancellation.signal.aborted||!playIntent)throw Error('Correction cancelled');
      const frameStarted=performance.now();
      const frame=await new Promise<{mediaTime:number;audioTime:number;presentationTime:number}>((resolve,reject)=>{
        let id=0;
        const done=(error?:Error,metadata?:{mediaTime:number;audioTime:number;presentationTime:number})=>{if(id)video.cancelVideoFrameCallback(id);cancellation.signal.removeEventListener('abort',cancel);error?reject(error):resolve(metadata!);};
        const cancel=()=>done(Error('Correction frame cancelled'));if(cancellation.signal.aborted)return cancel();
        cancellation.signal.addEventListener('abort',cancel,{once:true});
        const onFrame=(_now:number,metadata:VideoFrameCallbackMetadata)=>{
          id=0;if(cancellation.signal.aborted||!isCurrent())return cancel();
          const audioTime=audio.currentTime;
          if(!mediaReadyForPair(video,audio)||!Number.isFinite(audioTime)||!Number.isFinite(metadata.mediaTime)||!Number.isFinite(metadata.presentationTime)||metadata.presentationTime<frameStarted){id=video.requestVideoFrameCallback(onFrame);return;}
          done(undefined,{mediaTime:metadata.mediaTime,audioTime,presentationTime:metadata.presentationTime});
        };
        id=video.requestVideoFrameCallback(onFrame);
      });
      if(!isCurrent()||closed||currentCorrection!==cancellation||cancellation.signal.aborted||!playIntent)throw Error('Correction cancelled');
      if(Math.abs(frame.mediaTime-(frame.audioTime+sourceOffsetDifference))>.1)throw Error('Correction target frame missed');
      return {target,presented:frame.mediaTime,pair:frame};
    }catch(error){if(!closed&&currentCorrection===cancellation)pause(true);throw error;}finally{signal.removeEventListener('abort',cancel);if(currentCorrection===cancellation)currentCorrection=undefined;}
  };
  const alignPicture=async(offset:number)=>{
    if(closed||!playIntent)throw Error('Picture alignment unavailable');
    currentAlignment?.abort();const owner=new AbortController();currentAlignment=owner;
    try{return await observeAndAlignPicture({video,audio,offset,signal:owner.signal,
      isCurrent:()=>!closed&&currentAlignment===owner&&(playIntent||currentCorrection!==undefined),
      prime:(signal,isCurrent)=>primeVideoToAudio(offset,.2,signal,isCurrent)});}
    finally{if(currentAlignment===owner)currentAlignment=undefined;}
  };
  const drain=async()=>{
    const cancellation=new AbortController();cancelDrain=()=>cancellation.abort();
    const waitEnded=(element:HTMLMediaElement,label:string)=>new Promise<void>((resolve,reject)=>{
      if(element.ended)return resolve();
      const done=(error?:Error)=>{clearTimeout(timer);element.removeEventListener('ended',ok);element.removeEventListener('error',bad);cancellation.signal.removeEventListener('abort',cancel);error?reject(error):resolve();};
      const ok=()=>done(),bad=()=>done(Error(label+' error')),cancel=()=>done(Error(label+' drain cancelled'));const timer=setTimeout(()=>done(Error(label+' ended timeout')),8000);
      element.addEventListener('ended',ok,{once:true});element.addEventListener('error',bad,{once:true});cancellation.signal.addEventListener('abort',cancel,{once:true});
    });
    const audioEnded=waitEnded(audio,'audio'),videoEnded=waitEnded(video,'video');void audioEnded.catch(()=>{});void videoEnded.catch(()=>{});
    let timer:ReturnType<typeof setTimeout>|undefined, rejectCancellation:(()=>void)|undefined;
    const cancelled=new Promise<never>((_,reject)=>{rejectCancellation=()=>reject(Error('Drain cancelled'));cancellation.signal.addEventListener('abort',rejectCancellation,{once:true});});
    const operation=(async()=>{a!.end();await videoChain;if(cancellation.signal.aborted)throw Error('Drain cancelled');if(media.readyState==='open'&&!vb.updating)media.endOfStream();await Promise.all([audioEnded,videoEnded]);return {audio:a!.snapshot(),video:{ended:video.ended,time:video.currentTime}};})();
    void operation.catch(()=>{});
    try {return await Promise.race([operation,cancelled,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Drain timeout')),8000);})]);}
    catch(error){cancellation.abort();throw error;}finally{clearTimeout(timer);if(rejectCancellation)cancellation.signal.removeEventListener('abort',rejectCancellation);cancelDrain=undefined;}
  };
  const close=cleanup;
  return {appendAudio,appendVideo,play,pause,stats,tone,spectrum,calibrate,startClockSampling,playHistory:()=>[...playLog],markerEvidence:()=>({clockAnchors:[...clockAnchors],observer:observer?.events(),errors:[...observerErrors],realmTimeOrigin:performance.timeOrigin}),seekVideoToAudio,alignPicture,drain,setVideoSourceOffset:(value:number)=>{if(!Number.isFinite(value))throw Error('Invalid video offset');videoSourceOffset=value;},close,decoderAbsent:typeof AudioDecoder==='undefined'};
  } catch(error) { try { await cleanup(); } catch(cleanupError) { throw new AggregateError([error,cleanupError],'Receiver setup and cleanup failed'); } throw error; }
};
