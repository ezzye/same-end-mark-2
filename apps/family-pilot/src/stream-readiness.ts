// What the stream's play button shows (ADR-126): whether enough has arrived to play, and whether it is arriving
// fast enough to keep playing.
import type {StreamingConfig} from './streaming-config';

export type StreamButton={
  /** none: no stream here. filling: still buffering. slow: buffered, but arriving too slowly to last. ready: play. */
  state:'none'|'filling'|'slow'|'ready';
  /** 0 to 1: how much of the buffer for the current delay has arrived. Drawn as the button's fill. */
  fill:number;
  label:string;
};

export function streamButton(o:{config:StreamingConfig;hasStream:boolean;bufferedSeconds:number;delaySeconds:number;
  deliveryBitsPerSecond:number|null;streamBitsPerSecond:number;caughtUp?:boolean;recovering?:boolean}):StreamButton{
  if(!o.hasStream)return {state:'none',fill:0,label:'No stream in this room yet'};
  const need=o.delaySeconds*o.config.ready.bufferFraction;
  const fill=need>0?Math.max(0,Math.min(1,o.bufferedSeconds/need)):0;
  if(fill<1)return {state:'filling',fill,label:`Buffering: ${Math.floor(o.bufferedSeconds)} of ${Math.ceil(need)} seconds`};
  // Once a viewer holds everything published so far, fragments can only arrive as fast as they are made, so the
  // speed test has nothing left to measure and the full buffer decides.
  // Arriving slowly, but with this much in hand it will play for a long time before it could run out.
  if(o.bufferedSeconds>=need*o.config.ready.playWhenSlowAtFraction)return {state:'ready',fill:1,label:'Play stream'};
  // A completed recovery buffer can start playback even if recent transfer
  // history includes the interruption.
  const ready=o.caughtUp===true||o.recovering===true||(o.deliveryBitsPerSecond!==null&&o.deliveryBitsPerSecond>=o.streamBitsPerSecond*o.config.ready.rateMargin);
  return ready?{state:'ready',fill:1,label:'Play stream'}:{state:'slow',fill:1,label:'Buffered, but arriving too slowly to keep playing'};
}

/** The live picture is working for this viewer: there is one, they have not paused it, it can play here, and it has not been set aside for being too slow. While this holds, automatic copies of posts' video, sound and pictures wait. */
export function picturePlayable(s:{available:boolean;pausedByUser:boolean;networkPaused:boolean;failed:boolean;away?:boolean}):boolean{
  // Out of sight counts as not working: nobody is watching it, so posts need not wait for it.
  return s.available&&!s.pausedByUser&&!s.networkPaused&&!s.failed&&!s.away;
}

/** A live picture is running in the room and this viewer has not turned it off, even when it is arriving too slowly here
 * or the page is out of sight. While this holds, automatic copies of posts' video wait: fetching them would take upload
 * the picture needs, from the sharer and from the viewers passing it on (ADR-127). Words, pictures, sound and any post
 * the viewer chooses are not held by this. */
export function liveHoldsPostVideo(s:{available:boolean;pausedByUser:boolean;failed:boolean}):boolean{
  return s.available&&!s.pausedByUser&&!s.failed;
}

export type DeliveryMeter={
  /** One finished transfer: when it began and ended on the meter's clock, and how many bytes it carried. */
  add(beganMs:number,endedMs:number,bytes:number):void;
  /** Bits per second over the time transfers were actually running, or null with too little to go on. A longer window suits a longer delay: it sees past a dip the buffer is there to cover. */
  bitsPerSecond(windowMs?:number):number|null;
};
/** Speed while transferring. Idle time does not count, so a viewer who is caught up is not mistaken for a slow one. */
export function createDeliveryMeter(o:{windowMs?:number;minimumBusyMs?:number;now?:()=>number}={}):DeliveryMeter{
  const windowMs=o.windowMs??20_000,minimumBusyMs=o.minimumBusyMs??500,now=o.now??(()=>performance.now());
  let spans:{from:number;to:number;bytes:number}[]=[];
  return {
    add(from,to,bytes){
      if(!(to>=from)||!(bytes>0))return;
      spans.push({from,to,bytes});
      if(spans.length>512)spans.shift();
    },
    bitsPerSecond(window=windowMs){
      const t=now(),since=t-window;
      spans=spans.filter(s=>s.to>t-Math.max(window,windowMs)*4);
      let busy=0,bytes=0,covered=-Infinity;
      for(const s of spans.filter(s=>s.to>since).sort((a,b)=>a.from-b.from)){
        // A transfer that began before the window counts only for the part inside it.
        const from=Math.max(s.from,since),whole=s.to-s.from;
        bytes+=whole>0?s.bytes*(s.to-from)/whole:s.bytes;
        const start=Math.max(from,covered);
        if(s.to>start){busy+=s.to-start;covered=s.to;}
      }
      return busy<minimumBusyMs?null:bytes*8000/busy;
    },
  };
}
