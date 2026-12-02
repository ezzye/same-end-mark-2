import {engineAbort} from './peer-fetch-abort';

export type BulkCheckpoint={
  get(index:number):Uint8Array|undefined;
  readonly length:number;
  put(index:number,piece:Uint8Array):void;
  release():void;
};

/** One active signed live fetch takes precedence over bulk requests on this browser's links. */
export function createLiveObjectBandwidth(checkpointLimit:number,now=()=>performance.now()){
  const waiting=new Set<()=>void>();
  let activeLive=0,closed=false,retainedBytes=0,liveSince=0,liveWait=0;
  let headroom=false;
  const needsSharedLink=()=>activeLive>0&&!headroom;
  const wake=()=>{for(const done of waiting)done();};
  return {
    needed:needsSharedLink,
    hasHeadroom:()=>headroom,
    setHeadroom(available:boolean){
      if(headroom===available)return;
      headroom=available;
      if(available)wake();
    },
    clock:()=>((!closed&&activeLive)?liveSince:now())-liveWait,
    beginLive(){
      if(activeLive++===0)liveSince=now();
      let released=false;
      return ()=>{
        if(released)return;
        released=true;
        if(--activeLive===0){if(!closed)liveWait+=now()-liveSince;wake();}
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
    close(){if(closed)return;if(activeLive)liveWait+=now()-liveSince;closed=true;wake();},
  };
}
