// Serializes only deliberate fixture disposal with the resource observations.
// The monitor is paused during disposal: this is an observed gap, not proof
// about transient processes or asynchronous browser shutdown.
export function createInviteResourceFence({drain,observe,dispose,failed,record,now=()=>performance.now()}) {
 let locked=false, stopped=false;
 return {
  canTick(){return !locked&&!stopped},
  async close(target){
   if(locked||stopped){stopped=true;throw Error('fixture resource fence unavailable')}
   locked=true;
   const transition={startMs:now(),drainedMs:null,beforeMs:null,disposedMs:null,afterMs:null,endMs:null,outcome:'failed'};
   try{
    await drain();transition.drainedMs=now();if(stopped||failed())throw Error('resource observation failed before fixture disposal');
    await observe();transition.beforeMs=now();if(stopped||failed())throw Error('resource observation failed before fixture disposal');
    await dispose(target);transition.disposedMs=now();if(stopped||failed())throw Error('fixture disposal interrupted');
    await observe();transition.afterMs=now();if(stopped||failed())throw Error('resource observation failed after fixture disposal');
    transition.outcome='complete';
   }catch(error){stopped=true;throw error}
   finally{transition.endMs=now();record(transition);locked=false}
  }
 };
}
