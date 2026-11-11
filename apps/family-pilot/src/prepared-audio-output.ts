/** A graph only: callers own player readiness, source clocks, gestures and the AudioContext. */
export type PreparedSlot = 0|1;
type Ramp = {start:number; end:number; from:[number,number]; to:[number,number]; target:PreparedSlot};
export type PreparedAudioStatus = {phase:'idle'|'scheduled'|'settled'|'failed'|'cleanup-failed'|'closed'; generation:number; gains:[number,number]|null; active:PreparedSlot|null; reserved:PreparedSlot|null; muted:boolean; volume:number; automationKnown:boolean; modelOnly:true; contextState:AudioContextState; pendingDisconnects:number; detail?:string};
const acquired = new WeakSet<HTMLMediaElement>();
const MAX_TRANSITION_SECONDS = 2, TRANSITION_LEAD_SECONDS = 0.020;

/** Elements must be new, empty, paused, unmuted and at volume 1. The observer is caller-owned and trusted. */
export function createPreparedAudioOutput(context:AudioContext, elements:readonly [HTMLAudioElement,HTMLAudioElement], observer?:AudioNode) {
  if(!context || context.state==='closed' || (!Number.isFinite(context.currentTime)||context.currentTime<0) || elements.length!==2 || elements[0]===elements[1]) throw Error('Invalid audio graph');
  for(const el of elements) if(!el || acquired.has(el) || !el.paused || el.muted || el.volume!==1 || el.srcObject || el.getAttribute('src')!==null || el.currentSrc) throw Error('Audio elements must be distinct, unused, empty and paused');
  if(observer && observer.context!==context) throw Error('Audio observer belongs to another context');
  const nodes:AudioNode[]=[];
  let master:GainNode, gains:[GainNode,GainNode];
  try {
    master=context.createGain();nodes.push(master);master.gain.value=0;
    const a=context.createGain();nodes.push(a);a.gain.value=1;
    const b=context.createGain();nodes.push(b);b.gain.value=0;gains=[a,b];
    acquired.add(elements[0]);const source0=context.createMediaElementSource(elements[0]);nodes.push(source0);
    acquired.add(elements[1]);const source1=context.createMediaElementSource(elements[1]);nodes.push(source1);
    source0.connect(a);source1.connect(b);a.connect(master);b.connect(master);master.connect(context.destination);if(observer)master.connect(observer);
  } catch(error) {
    const errors:unknown[]=[error];for(const node of nodes.reverse())try{node.disconnect()}catch(e){errors.push(e)}
    if(errors.length>1)throw new AggregateError(errors,'Audio graph construction and cleanup failed; caller must clean up context');
    throw error;
  }
  let phase:PreparedAudioStatus['phase']='idle', generation=0, active:PreparedSlot|null=0, reserved:PreparedSlot|null=null;
  let muted=true,volume=1, ramp:Ramp|undefined, values:[number,number]|null=[1,0], detail:string|undefined;
  let automationKnown=true,lastTime=context.currentTime;
  const pending=new Set(nodes);
  const fail=(error:unknown)=>{
    if(phase==='closed'||phase==='cleanup-failed')return;
    phase='failed';detail=error instanceof Error?error.message:String(error);generation++;ramp=undefined;values=null;active=null;reserved=null;automationKnown=false;
    // A best-effort mute is not evidence of actual output state.
    try{master.gain.cancelScheduledValues(lastTime);master.gain.setValueAtTime(0,lastTime)}catch{}
  };
  const clock=():number|undefined=>{
    try{if(context.state==='closed' && phase!=='closed' && phase!=='cleanup-failed')throw Error('Audio context closed');const t=context.currentTime;if(!Number.isFinite(t)||t<0||t<lastTime)throw Error('Audio context clock invalid or regressed');lastTime=t;return t}
    catch(e){fail(e);return undefined}
  };
  const interpolate=(r:Ramp,t:number):[number,number]=>{const f=Math.max(0,Math.min(1,(t-r.start)/(r.end-r.start)));return [r.from[0]+(r.to[0]-r.from[0])*f,r.from[1]+(r.to[1]-r.from[1])*f];};
  const sync=(t:number)=>{if(ramp && t>=ramp.end){values=ramp.to;active=ramp.target;reserved=ramp.target===0?1:0;ramp=undefined;phase='settled';}};
  const snapshot=():PreparedAudioStatus=>{
    const t=clock();if(t!==undefined && phase!=='failed' && phase!=='cleanup-failed' && phase!=='closed')sync(t);
    return {phase,generation,gains:values?(ramp&&t!==undefined?interpolate(ramp,t):[...values]):null,active,reserved,muted,volume,automationKnown,modelOnly:true,contextState:context.state,pendingDisconnects:pending.size,detail};
  };
  const now=()=>{const t=clock();if(t===undefined||phase==='closed'||phase==='failed'||phase==='cleanup-failed'||context.state==='closed')throw Error('Audio graph unavailable');return t;};
  const setMuted=(value:boolean)=>{const t=now();if(typeof value!=='boolean')throw Error('Invalid mute');muted=value;try{master.gain.setValueAtTime(muted?0:volume,t)}catch(e){fail(e);throw e}};
  const setVolume=(value:number)=>{const t=now();if(!Number.isFinite(value)||value<0||value>1)throw Error('Invalid volume');volume=value;try{master.gain.setValueAtTime(muted?0:volume,t)}catch(e){fail(e);throw e}};
  const cancel=()=>{const t=now();sync(t);if(!ramp)return false;const current=interpolate(ramp,t);try{for(let i=0;i<2;i++){gains[i].gain.cancelScheduledValues(t);gains[i].gain.setValueAtTime(current[i],t)}}catch(e){fail(e);throw e}values=current;ramp=undefined;generation++;phase='idle';return true;};
  const schedule=(target:PreparedSlot,duration:number)=>{const current=now();sync(current);if((target!==0&&target!==1)||!Number.isFinite(duration)||duration<=0||duration>MAX_TRANSITION_SECONDS)throw Error('Invalid audio transition');if(ramp||reserved!==null)throw Error('Audio transition or grace is pending');if(!values||active===null)throw Error('Audio gains unknown');if(target===active && values[target]===1)throw Error('Audio slot already active');
    const start=current+TRANSITION_LEAD_SECONDS,end=start+duration,from:[number,number]=[...values],to:[number,number]=target===0?[1,0]:[0,1];if(!Number.isFinite(start)||start<=current||!Number.isFinite(end)||end<=start)throw Error('Invalid audio clock or transition duration');
    try{for(const i of [target===0?1:0,target]){gains[i].gain.cancelScheduledValues(current);gains[i].gain.setValueAtTime(from[i],start);gains[i].gain.linearRampToValueAtTime(to[i],end)}}catch(e){fail(e);throw e}
    generation++;ramp={start,end,from,to,target};phase='scheduled';return generation;
  };
  const releaseReserved=(token:number)=>{const t=now();sync(t);if(token!==generation||phase!=='settled'||reserved===null||reserved===active||!values||values[reserved]!==0)return false;reserved=null;phase='idle';return true;};
  const close=()=>{
    if(phase==='closed')return;
    clock();generation++;ramp=undefined;values=null;active=null;reserved=null;automationKnown=false;
    const errors:unknown[]=[];for(const node of [...pending].reverse())try{node.disconnect();pending.delete(node)}catch(e){errors.push(e)}
    if(errors.length){phase='cleanup-failed';detail='Audio graph cleanup not verified';throw new AggregateError(errors,detail)}
    phase='closed';detail=undefined;
  };
  return {setMuted,setVolume,schedule,cancel,releaseReserved,status:snapshot,close};
}
