// Serializes only deliberate fixture disposal with the resource observations.
// The monitor is paused during disposal: this is an observed gap, not proof
// about transient processes or asynchronous browser shutdown.
export function createInviteResourceFence({drain,observe,dispose,settle,failed,record,now=()=>performance.now()}) {
 let locked=false, stopped=false;const maxTransitionMs=2000;
 return {
  canTick(){return !locked&&!stopped},
  async close(target){
   if(locked||stopped){stopped=true;throw Error('fixture resource fence unavailable')}
   locked=true;
   const controller=new AbortController();const transition={maxTransitionMs,startMs:now(),drainedMs:null,beforeMs:null,disposedMs:null,settledMs:null,census:[],afterMs:null,endMs:null,outcome:'failed'};
   const bounded=async operation=>{const remaining=maxTransitionMs-(now()-transition.startMs);if(remaining<=0)throw Error('fixture transition timeout');let timer;try{const result=await Promise.race([Promise.resolve().then(operation),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('fixture transition timeout')),remaining)})]);if(now()-transition.startMs>=maxTransitionMs)throw Error('fixture transition timeout');return result}finally{clearTimeout(timer)}};
   try{
    await bounded(drain);transition.drainedMs=now();if(stopped||failed())throw Error('resource observation failed before fixture disposal');
    await bounded(observe);transition.beforeMs=now();if(stopped||failed())throw Error('resource observation failed before fixture disposal');
    await bounded(()=>dispose(target));transition.disposedMs=now();if(stopped||failed())throw Error('fixture disposal interrupted');
    await bounded(()=>settle({signal:controller.signal,observations:transition.census}));transition.settledMs=now();if(stopped||failed())throw Error('fixture census interrupted');
    await bounded(observe);transition.afterMs=now();if(stopped||failed())throw Error('resource observation failed after fixture disposal');
    transition.outcome='complete';
   }catch(error){stopped=true;controller.abort();throw error}
   finally{transition.endMs=now();transition.gapMs=transition.endMs-transition.startMs;record(transition);locked=false}
  }
 };
}
