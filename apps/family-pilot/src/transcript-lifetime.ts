/** Owns a pending or active recognizer without owning the shared capture. */
export function createTranscriptLifetime(){
 let current:{abort:AbortController;remove:()=>void;run?:{stop():Promise<void>}}|undefined;
 function stop(){const old=current;current=undefined;if(!old)return;old.remove();old.abort.abort();if(old.run)void old.run.stop().catch(()=>{})}
 async function start(source:AbortSignal,create:(signal:AbortSignal)=>Promise<{stop():Promise<void>}>){
  stop();const abort=new AbortController();const onAbort=()=>{if(current===state)stop()};const state={abort,remove:()=>source.removeEventListener('abort',onAbort),run:undefined as {stop():Promise<void>}|undefined};current=state;source.addEventListener('abort',onAbort,{once:true});if(source.aborted){stop();return false}
  try{const run=await create(abort.signal);if(current!==state||abort.signal.aborted){await run.stop().catch(()=>{});return false}state.run=run;return true}catch(error){if(current===state){stop();throw error}return false}
 }
 return {start,stop};
}
