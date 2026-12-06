/** Hears the crowd underneath the commentary, on the sharer's laptop (ADR-131). A broadcast mix puts the voice in
 * front, so the overall level rises whenever a commentator starts to speak. The crowd is what is left when the voice
 * pauses. Each second is cut into twenty frames and the quietest tenth of them is taken as the bed. When the bed
 * stands well above its own median for the minute and a half before, and stays there, the crowd has risen. Only
 * numbers leave this module: no audio is kept or sent. It is a hint and can be wrong: music and a noisy advert
 * fill the pauses too. */
export type CrowdBedEvent = {startMs:number; endMs:number; peakRiseDb:number};
export type CrowdBedOptions = {rate?:number; onEvent:(event:CrowdBedEvent)=>void};

/** Chosen on one recorded match and then held on a second that was not seen first (see the ADR-131 evidence). */
export const CROWD_BED_RISE_DB=8, CROWD_BED_HOLD_S=6, CROWD_BED_BASE_S=90;
const FRAME_MS=50, FRAMES=20, SMOOTH_S=5, BRIDGE_S=2, MAX_S=60, HALF=(SMOOTH_S-1)/2, GAP_MS=1_000;

/** The value a tenth of the way up the sorted frames of a second, between the second and third quietest. */
function bedOf(frames:Float32Array):number {
  const sorted=Float32Array.from(frames).sort(),at=(sorted.length-1)*0.1,lo=Math.floor(at);
  return sorted[lo]+(sorted[Math.min(sorted.length-1,lo+1)]-sorted[lo])*(at-lo);
}
function median(values:number[]):number {
  const sorted=[...values].sort((a,b)=>a-b),mid=sorted.length>>1;
  return sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2;
}

export function createCrowdBed(options:CrowdBedOptions) {
  const rate=options.rate??16000,frameSamples=Math.round(rate*FRAME_MS/1000);
  let originMs:number|undefined,nextMs=0,energy=0,filled=0;
  let frames=new Float32Array(FRAMES),frame=0;
  // One entry a second since the origin: the bed, and its rise over the base once there is a base.
  let beds:number[]=[],rises:number[]=[],first=0,judged=0;
  let open:{start:number;last:number;peak:number}|undefined,events=0;
  function reset(){originMs=undefined;energy=0;filled=0;frame=0;beds=[];rises=[];first=0;judged=0;open=undefined}
  function emit(start:number,end:number,peak:number){
    events++;
    try{options.onEvent({startMs:Math.round(originMs!+start*1000),endMs:Math.round(originMs!+end*1000),peakRiseDb:Math.round(peak*10)/10})}catch{/* The listener is an observer. */}
  }
  function close(){
    if(!open)return;
    const start=open.start,end=open.last+1,peak=open.peak;open=undefined;
    if(end-start>=CROWD_BED_HOLD_S)emit(start,end,peak);
  }
  /** Judges each second once the two seconds after it are known, so its five-second mean is complete. */
  function judge(){
    for(;judged+HALF<first+rises.length;judged++){
      let sum=0;for(let k=judged-HALF;k<=judged+HALF;k++)sum+=k>=first?rises[k-first]:0;
      const mean=sum/SMOOTH_S;
      if(mean>CROWD_BED_RISE_DB){
        if(!open)open={start:judged,last:judged,peak:mean};else{open.last=judged;open.peak=Math.max(open.peak,mean)}
        if(open.last+1-open.start>=MAX_S)close();
      }else if(open&&judged-open.last>BRIDGE_S)close();
    }
    // Keep the base window and what the mean still reads.
    const keep=CROWD_BED_BASE_S+SMOOTH_S;
    if(beds.length>keep*2){const drop=beds.length-keep;beds=beds.slice(drop);rises=rises.slice(drop);first+=drop}
  }
  function second(){
    const bed=bedOf(frames);
    rises.push(beds.length>=CROWD_BED_BASE_S?bed-median(beds.slice(-CROWD_BED_BASE_S)):0);
    beds.push(bed);
    judge();
  }
  return {
    /** Mono samples of the programme, in order, with the time of the first sample on the programme clock. */
    push(block:Float32Array,startMs:number){
      if(!(block instanceof Float32Array)||!block.length||!Number.isFinite(startMs))return;
      if(originMs===undefined||Math.abs(startMs-nextMs)>GAP_MS){reset();originMs=startMs}
      nextMs=startMs+block.length/rate*1000;
      for(let i=0;i<block.length;i++){
        energy+=block[i]*block[i];
        if(++filled<frameSamples)continue;
        frames[frame++]=10*Math.log10(energy/frameSamples+1e-12);energy=0;filled=0;
        if(frame===FRAMES){frame=0;second()}
      }
    },
    reset,
    stats:()=>({seconds:first+beds.length,rising:Boolean(open),events}),
  };
}
