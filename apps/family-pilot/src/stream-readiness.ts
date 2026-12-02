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

/** A ramp-up or a refill gets the link before ordinary automatic media. A
 * healthy buffer may use idle capacity while the cast still runs. */
export function pictureNeedsObjectBandwidth(s:{available:boolean;pausedByUser:boolean;networkPaused:boolean;failed:boolean;away:boolean;
  breakMode:string;breakSoundChosen:boolean;playing:boolean;bufferedSeconds:number;stalled:boolean;state:string},fragmentSeconds:number):boolean{
  if(!s.available||s.pausedByUser||s.failed||s.away||s.breakSoundChosen||s.breakMode==='words')return false;
  // During startup the player may already have several fragments but still
  // be waiting for its configured playback buffer. Give it that whole window.
  const waitingToPlay=(!s.playing||s.stalled)&&s.state!=='ready';
  return s.networkPaused||waitingToPlay||s.bufferedSeconds<3*fragmentSeconds;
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
