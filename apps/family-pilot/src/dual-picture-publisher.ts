import type {MediaInput, Publisher, PublisherOptions} from './contracts';

type Dependencies={
  start:(stream:MediaStream,options:PublisherOptions)=>Promise<Publisher>;
  observe:(part:MediaInput,signal:AbortSignal)=>void;
  finish:(signal:AbortSignal)=>boolean;
  addLive:(publisher:Publisher)=>void;
  removeLive:(publisher:Publisher)=>void;
  syncLive:(publisher:Publisher)=>void;
  liveFailed:(detail:string)=>void;
};

/** Keep the nominal saved recording independent from the optional adjustable live encoder. */
export async function startDualPicturePublisher(stream:MediaStream,options:PublisherOptions,deps:Dependencies):Promise<Publisher>{
  const liveAbort=new AbortController();let clone:MediaStream|undefined,live:Publisher|undefined;
  let readyLive:Publisher|undefined;
  let mode:'pending'|'live'|'nominal'|'failed'|'stopped'='pending',liveFailure='',released=false;
  let nominalQueue:MediaInput[]=[],liveQueue:MediaInput[]=[],nominalBytes=0,liveBytes=0;
  const MAX_BYTES=4*1024*1024,MAX_PARTS=8;
  const release=()=>{if(released)return;released=true;for(const track of clone?.getTracks()??[])try{track.stop()}catch{}};
  const abortLive=()=>{if(!liveAbort.signal.aborted)liveAbort.abort();};
  const parentAbort=()=>{abortLive();release()};options.signal.addEventListener('abort',parentAbort,{once:true});
  const clear=()=>{nominalQueue=[];liveQueue=[];nominalBytes=0;liveBytes=0};
  const fallback=()=>{
    if(mode!=='pending')return;mode='nominal';abortLive();release();
    const parts=nominalQueue;clear();for(const part of parts)deps.observe(part,options.signal);
  };
  const liveError=(detail:string)=>{
    liveFailure=detail||'Live picture encoder failed.';
    if(mode==='pending'){fallback();return}
    if(mode==='live'){mode='failed';if(live)deps.removeLive(live);const owned=deps.finish(liveAbort.signal);abortLive();release();if(owned)deps.liveFailed(liveFailure)}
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
        onState:(state,detail)=>{if(state==='error'||state==='capture-ended')liveError(detail||'Live picture stopped.')},
        onObject:async part=>{if(mode==='pending')buffer('live',part);else if(mode==='live'){if(live)deps.syncLive(live);deps.observe(part,liveAbort.signal)}}};
      liveStart=deps.start(clone,liveOptions);
      void liveStart.then(p=>{readyLive=p;if(mode!=='pending'&&mode!=='live'){void p.stop().catch(()=>{});release()}},()=>{});
    }catch{fallback()}
    const nominal=await deps.start(stream,{...options,onObject:async part=>{
      await options.onObject(part);
      if(mode==='pending')buffer('nominal',part);else if(mode==='nominal')deps.observe(part,options.signal);
    }});
    if(liveStart&&mode==='pending'){
      try{
        const candidate=await liveStart;
        if(mode==='pending'&&!options.signal.aborted){
          live=candidate;mode='live';deps.addLive(candidate);const parts=liveQueue;clear();for(const part of parts)deps.observe(part,liveAbort.signal);
        }else{void candidate.stop().catch(()=>{});release()}
      }catch{fallback()}
    }
    if(options.signal.aborted){abortLive();release();await nominal.stop().catch(()=>{});throw new DOMException('Capture cancelled','AbortError')}
    let stopping:Promise<void>|undefined;
    return {muxedTimingSettled:nominal.muxedTimingSettled,stop:()=>stopping??=(async()=>{
      const active=live;mode='stopped';clear();if(active)deps.removeLive(active);
      try{const [,saved]=await Promise.allSettled([active?.stop(),nominal.stop()]);if(saved.status==='rejected')throw saved.reason}
      finally{abortLive();release();options.signal.removeEventListener('abort',parentAbort)}
    })()};
  }catch(error){mode='stopped';clear();abortLive();release();options.signal.removeEventListener('abort',parentAbort);if(live||readyLive)void (live??readyLive)!.stop().catch(()=>{});throw error}
}
