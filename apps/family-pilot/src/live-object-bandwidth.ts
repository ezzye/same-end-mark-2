import {engineAbort} from './peer-fetch-abort';
import type {LiveObjectCapacity} from './contracts';

export type BulkCheckpoint={
  get(index:number):Uint8Array|undefined;
  readonly length:number;
  put(index:number,piece:Uint8Array):void;
  release():void;
};

/** One active signed live fetch takes precedence over bulk requests on this browser's links. */
export function createLiveObjectBandwidth(checkpointLimit:number,now=()=>performance.now()){
  const waiting=new Set<()=>void>();
  let activeLive=0,closed=false,retainedBytes=0,liveWait=0;
  let capacity:LiveObjectCapacity='idle',pausedAt:number|undefined;
  const hasHeadroom=()=>capacity==='spare'||capacity==='deep';
  const needsSharedLink=()=>capacity==='reserved'||(activeLive>0&&!hasHeadroom());
  const wake=()=>{for(const done of waiting)done();};
  function updateClock(){
    const hold=!closed&&(activeLive>0||capacity==='reserved');
    if(hold&&pausedAt===undefined)pausedAt=now();
    if(!hold&&pausedAt!==undefined){liveWait+=now()-pausedAt;pausedAt=undefined;}
  }
  return {
    needed:needsSharedLink,
    hasHeadroom,
    canShareBusyLink:()=>capacity==='deep',
    setCapacity(next:LiveObjectCapacity){
      if(closed||capacity===next)return;
      capacity=next;updateClock();
      if(!needsSharedLink())wake();
    },
    clock:()=>(pausedAt??now())-liveWait,
    beginLive(){
      activeLive++;updateClock();
      let released=false;
      return ()=>{
        if(released)return;
        released=true;activeLive--;updateClock();
        if(!needsSharedLink())wake();
      };
    },
    async waitForHeadroom(signal?:AbortSignal){
      while(needsSharedLink()&&!signal?.aborted&&!closed){
        await new Promise<void>(resolve=>{
          const done=()=>{waiting.delete(done);signal?.removeEventListener('abort',done);resolve();};
          waiting.add(done);signal?.addEventListener('abort',done,{once:true});
        });
      }
      if(signal?.aborted)throw engineAbort();
      if(closed)throw Error('engine closed');
    },
    checkpoint():BulkCheckpoint{
      const pieces=new Map<number,Uint8Array>();
      let bytes=0;
      return {
        get:(index:number)=>pieces.get(index),
        get length(){return pieces.size;},
        put(index:number,piece:Uint8Array){
          if(pieces.has(index)||retainedBytes+piece.length>checkpointLimit)return;
          pieces.set(index,piece.slice());bytes+=piece.length;retainedBytes+=piece.length;
        },
        release(){pieces.clear();retainedBytes-=bytes;bytes=0;},
      };
    },
    close(){if(closed)return;closed=true;updateClock();wake();},
  };
}
