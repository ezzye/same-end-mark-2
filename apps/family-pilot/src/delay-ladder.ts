// How far behind live one viewer plays (ADR-126). A longer delay is a bigger buffer: it smooths a connection that
// delivers in bursts, at the price of memory. It cannot help a connection that is too slow on average; that needs
// a smaller picture, which is the other ladder.
import type {StreamingConfig,DeviceClass} from './streaming-config';

export type DelayLadder={
  /** Counted from 1, to match D1, D2, … in the config. */
  rung():number;
  delaySeconds():number;
  /** The highest rung this device may use: the lower of its setting and what its memory can hold. */
  topRung():number;
  /** Playback ran out. True when this moved the viewer a rung further behind. */
  stall():boolean;
  /** True once playback has been steady long enough that a rung nearer to live is worth offering. */
  canDescend():boolean;
  descend():boolean;
  /** Back to the starting rung, for "Go to live". */
  goLive():void;
  memoryBytes():number;
};

export function createDelayLadder(o:{config:StreamingConfig;device:DeviceClass;bitsPerSecond:number;now?:()=>number}):DelayLadder{
  const {config}=o,device=config.devices[o.device],now=o.now??(()=>performance.now());
  const bytes=(rung:number)=>config.delayLadderSeconds[rung-1]*o.bitsPerSecond/8;
  const room=device.cacheBytes*config.cacheShareForStream;
  let top=1;
  for(let rung=1;rung<=device.maxRung;rung++)if(bytes(rung)<=room)top=rung;
  let rung=Math.min(device.startRung,top),stalls:number[]=[],steadySince=now();
  return {
    rung:()=>rung,
    delaySeconds:()=>config.delayLadderSeconds[rung-1],
    topRung:()=>top,
    stall(){
      const t=now();
      steadySince=t;
      stalls=stalls.filter(at=>t-at<config.climb.withinSeconds*1000);
      stalls.push(t);
      if(stalls.length<config.climb.afterStalls||rung>=top)return false;
      rung++;stalls=[];
      return true;
    },
    canDescend:()=>rung>1&&now()-steadySince>=config.descendAfterStableSeconds*1000,
    descend(){
      if(rung<=1)return false;
      rung--;steadySince=now();stalls=[];
      return true;
    },
    goLive(){rung=Math.min(device.startRung,top);steadySince=now();stalls=[];},
    memoryBytes:()=>bytes(rung),
  };
}

export type LadderStep='hold'|'raise-delay'|'lower-quality';
/**
 * Which ladder to move. Delivery is the speed measured while fragments are actually transferring, or null when
 * nothing has arrived lately. On its own this answers for one moment; use createStepAdvisor to act on it. Too slow on average means a smaller picture; fast enough but stalling means
 * more delay, until the delay ladder has no rung left.
 */
export function nextStep(o:{state:'filling'|'playing'|'stalled';deliveryBitsPerSecond:number|null;streamBitsPerSecond:number;rung:number;topRung:number}):LadderStep{
  if(o.deliveryBitsPerSecond!==null&&o.deliveryBitsPerSecond<o.streamBitsPerSecond)return 'lower-quality';
  // Waiting with nothing arriving at all is the slowest connection there is.
  if(o.deliveryBitsPerSecond===null&&o.state!=='playing')return 'lower-quality';
  if(o.state!=='stalled')return 'hold';
  return o.rung<o.topRung?'raise-delay':'lower-quality';
}

/**
 * Says "lower-quality" only once the connection has been too slow for a while. A room where everyone joins at once
 * is slow for its first seconds whatever the connection, and that is not a reason to shrink the picture.
 */
export function createStepAdvisor(o:{config:StreamingConfig;now?:()=>number}){
  const now=o.now??(()=>performance.now());
  let slowSince:number|undefined,waitingSince:number|undefined;
  return (input:Parameters<typeof nextStep>[0]):LadderStep=>{
    // A viewer can receive at exactly the speed of the stream and never fill the buffer. However the speed looks,
    // waiting this long without a picture is the sign to try a smaller one.
    if(input.state==='playing')waitingSince=undefined;else waitingSince??=now();
    if(waitingSince!==undefined&&now()-waitingSince>=o.config.quality.giveUpWaitingSeconds*1000)return 'lower-quality';
    const step=nextStep(input);
    if(step!=='lower-quality'){slowSince=undefined;return step;}
    slowSince??=now();
    return now()-slowSince>=o.config.quality.lowerAfterSeconds*1000?'lower-quality':'hold';
  };
}
