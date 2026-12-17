import type {MediaInput, Publisher, PublisherOptions} from './contracts';
import type {LiveGoalClock} from './live-goal-window';

type Dependencies={
  start:(stream:MediaStream,options:PublisherOptions)=>Promise<Publisher>;
  observe:(part:MediaInput,signal:AbortSignal)=>void;
  finish:(signal:AbortSignal)=>boolean;
  addLive:(publisher:Publisher)=>void;
  removeLive:(publisher:Publisher)=>void;
  syncLive:(publisher:Publisher)=>void;
  liveFailed:(detail:string)=>void;
  /** On a shared tab, measure the second encoder's own media zero. */
  liveNow?:()=>number;
};

// A new signal is issued for a source change, actual stop or suspension.
// A change of recording method alone must not reset the viewer's buffer.
const liveSelections=new WeakMap<AbortSignal,{clock?:LiveGoalClock}>();
export function livePictureClock(selection:AbortSignal){
  return selection.aborted?undefined:liveSelections.get(selection)?.clock;
}

/** Keep the nominal saved recording independent from the optional adjustable live encoder. */
export async function startDualPicturePublisher(stream:MediaStream,options:PublisherOptions,deps:Dependencies,selection?:AbortSignal):Promise<Publisher>{
  if(options.signal.aborted||selection?.aborted)throw new DOMException('Capture cancelled','AbortError');
  if(selection&&liveSelections.has(selection))return deps.start(stream,options);
  const liveAbort=new AbortController();let clone:MediaStream|undefined,live:Publisher|undefined;
  let readyLive:Publisher|undefined,stoppingLive:Promise<void>|undefined;
  // The startup promise and the abort handler may both see the same encoder.
  const stopLive=(p:Publisher)=>stoppingLive??=p.stop().catch(()=>{});
  let mode:'pending'|'live'|'nominal'|'failed'|'stopped'='pending',liveFailure='',released=false;
  let nominalQueue:MediaInput[]=[],liveQueue:MediaInput[]=[],nominalBytes=0,liveBytes=0;
  const MAX_BYTES=4*1024*1024,MAX_PARTS=8;
  const release=()=>{if(released)return;released=true;for(const track of clone?.getTracks()??[])try{track.stop()}catch{}};
  const abortLive=()=>{if(!liveAbort.signal.aborted)liveAbort.abort();};
  const parent=selection??options.signal;
  const binding:{clock?:LiveGoalClock}={};
  let originEarliestMonoMs:number|undefined,originLatestMonoMs:number|undefined,opened=false;
  const measure=(bound:'earliest'|'latest')=>{
    if(opened||liveAbort.signal.aborted)return;
    try{
      if(bound==='earliest'&&originEarliestMonoMs===undefined)originEarliestMonoMs=deps.liveNow?.();
      else if(bound==='latest'&&originEarliestMonoMs!==undefined&&originLatestMonoMs===undefined)originLatestMonoMs=deps.liveNow?.();
    }catch{/* Failure to time the extra copy cannot prevent sharing. */}
  };
  const identify=(part:MediaInput)=>{
    if(part.kind!=='init')return;
    binding.clock=undefined;
    if(!opened&&part.sequence===0&&originEarliestMonoMs!==undefined&&originLatestMonoMs!==undefined){
      binding.clock={originEarliestMonoMs,originLatestMonoMs,codecConfigId:part.codecConfigId,
        current:()=>!!selection&&!!binding.clock&&!selection.aborted&&!liveAbort.signal.aborted&&mode==='live'&&liveSelections.get(selection)===binding};
    }
    opened=true;
  };
  const disconnect=()=>{
    if(live){
      if(selection&&liveSelections.get(selection)===binding)liveSelections.delete(selection);
      deps.removeLive(live);
      const active=live;live=undefined;
      return active;
    }
  };
  const parentAbort=()=>{
    mode='stopped';
    const active=disconnect();
    abortLive();release();
    if(active)void stopLive(active);
  };
  parent.addEventListener('abort',parentAbort,{once:true});
  const clear=()=>{nominalQueue=[];liveQueue=[];nominalBytes=0;liveBytes=0};
  const fallback=()=>{
    if(mode!=='pending')return;mode='nominal';abortLive();release();
    const parts=nominalQueue;clear();for(const part of parts)deps.observe(part,options.signal);
  };
  const liveError=(detail:string)=>{
    liveFailure=detail||'Live picture encoder failed.';
    if(mode==='pending'){fallback();return}
    if(mode==='live'){
      mode='failed';const active=disconnect();
      const owned=deps.finish(liveAbort.signal);abortLive();release();
      parent.removeEventListener('abort',parentAbort);
      if(active)void stopLive(active);
      if(owned)deps.liveFailed(liveFailure);
    }
  };
  const buffer=(which:'nominal'|'live',part:MediaInput)=>{
    const queue=which==='nominal'?nominalQueue:liveQueue;
    const bytes=(which==='nominal'?nominalBytes:liveBytes)+part.bytes.byteLength;
    if(queue.length>=MAX_PARTS||bytes>MAX_BYTES){fallback();if(which==='nominal'&&mode==='nominal')deps.observe(part,options.signal);return}
    queue.push(part);if(which==='nominal')nominalBytes=bytes;else liveBytes=bytes;
  };
  let liveStart:Promise<Publisher>|undefined;
  try{
    try{
      clone=stream.clone();
      const liveOptions:PublisherOptions={width:options.width,height:options.height,frameRate:options.frameRate,videoBitrate:options.videoBitrate,
        audioBitrate:options.audioBitrate,videoFrameTiming:options.videoFrameTiming,fragmentSeconds:options.fragmentSeconds,signal:liveAbort.signal,
        ...(selection&&deps.liveNow?{onMediaOrigin:measure}:{}),
        onState:(state,detail)=>{if(state==='error'||state==='capture-ended')liveError(detail||'Live picture stopped.')},
        onObject:async part=>{identify(part);if(mode==='pending')buffer('live',part);else if(mode==='live'){if(live)deps.syncLive(live);deps.observe(part,liveAbort.signal)}}};
      liveStart=deps.start(clone,liveOptions);
      void liveStart.then(p=>{readyLive=p;if(mode!=='pending'&&mode!=='live'){void stopLive(p);release()}},()=>{});
    }catch{fallback()}
    const nominal=await deps.start(stream,{...options,onObject:async part=>{
      await options.onObject(part);
      if(mode==='pending')buffer('nominal',part);else if(mode==='nominal')deps.observe(part,options.signal);
    }});
    if(liveStart&&mode==='pending'){
      try{
        const candidate=await liveStart;
        if(mode==='pending'&&!options.signal.aborted){
          live=candidate;mode='live';if(selection)liveSelections.set(selection,binding);deps.addLive(candidate);const parts=liveQueue;clear();for(const part of parts)deps.observe(part,liveAbort.signal);
        }else{void stopLive(candidate);release()}
      }catch{fallback()}
    }
    if(options.signal.aborted||parent.aborted){abortLive();release();await nominal.stop().catch(()=>{});throw new DOMException('Capture cancelled','AbortError')}
    let stopping:Promise<void>|undefined;
    return {muxedTimingSettled:nominal.muxedTimingSettled,stop:()=>stopping??=(async()=>{
      // Keep this encoder and its init segment until the source is actually
      // retired. Each further draft starts only its own short recorder.
      if(selection&&mode==='live'&&!selection.aborted){await nominal.stop();return}
      const active=disconnect();mode='stopped';clear();
      try{const [,saved]=await Promise.allSettled([active?stopLive(active):stoppingLive,nominal.stop()]);if(saved.status==='rejected')throw saved.reason}
      finally{abortLive();release();parent.removeEventListener('abort',parentAbort)}
    })()};
  }catch(error){mode='stopped';clear();abortLive();release();parent.removeEventListener('abort',parentAbort);const active=disconnect()??readyLive;if(active)void stopLive(active);throw error}
}
