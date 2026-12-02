/** Pause picture downloads after sustained slow-delivery advice, then test one
 * fragment at a time. The sound lane and signed metadata remain independent. */
export function createStreamNetworkPolicy(o:{cooldownMs:number;probeMs:number;minimumBitsPerSecond:number}){
 let mode:'normal'|'cooldown'|'probing'='normal',deadline=0,armed=true,extended=false,pauses=0,probes=0,recoveries=0;
 function startProbe(now:number){mode='probing';deadline=now+o.probeMs;extended=false;probes++;return mode;}
 function fast(bytes:number,ms:number,minimumBitsPerSecond=o.minimumBitsPerSecond){
  return bytes>0&&ms>0&&bytes*8000/ms>=minimumBitsPerSecond;
 }
 function cool(now:number){mode='cooldown';deadline=now+o.cooldownMs;pauses++;return mode;}
 return {
  state:()=>mode,
  fast,
  remainingProbeMs:(now:number)=>mode==='probing'?Math.max(0,deadline-now):0,
  tick(now:number,slow:boolean,userPaused:boolean,recovering=false){
   if(mode==='normal'){
    if(!slow){armed=true;deadline=0;}
    else if(armed&&!userPaused&&now>=deadline){armed=false;return recovering?startProbe(now):cool(now)}
   }else if(mode==='cooldown'&&now>=deadline&&!userPaused){return startProbe(now);}
   else if(mode==='probing'&&now>=deadline)return cool(now);
   return mode;
  },
  probe(bytes:number,ms:number,now:number,minimumBitsPerSecond=o.minimumBitsPerSecond,oneMore=false){
   if(mode!=='probing')return mode;
   if(!fast(bytes,ms,minimumBitsPerSecond)){
    if(oneMore&&!extended&&now<deadline){extended=true;return mode;}
    return cool(now);
   }
   mode='normal';armed=true;deadline=now+o.probeMs;recoveries++;return mode;
  },
  reset(){mode='normal';deadline=0;armed=true;},
  snapshot(){return {state:mode,pauses,probes,recoveries};},
 };
}
