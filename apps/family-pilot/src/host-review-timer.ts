// A hidden, quiet tab can get one window timer per minute. Use one local
// clock for the usual admission cadence. Only the main thread knows the room
// and still performs the normal signed approval, with its in-flight guard.
type Start = (ms:number, tick:()=>void, failed:()=>void)=>()=>void;
const startClock:Start=(ms,tick,failed)=>{
 const url=URL.createObjectURL(new Blob(['onmessage = e => { setInterval(() => postMessage(0), e.data); };'],{type:'text/javascript'}));
 let worker:Worker|undefined;
 try{
  worker=new Worker(url);
  worker.onmessage=tick;
  worker.onerror=failed;
  worker.postMessage(ms);
  return ()=>worker?.terminate();
 }catch(error){
  worker?.terminate();
  throw error;
 }finally{URL.revokeObjectURL(url)}
};

export function createHostReviewTimer({ms,needed,review,now=()=>performance.now(),start=startClock}:{
 ms:number; needed:()=>boolean; review:()=>void; now?:()=>number; start?:Start;
}){
 let current:object|undefined,close:(()=>void)|undefined,last=-Infinity;
 function stop(){
  current=undefined;
  const end=close;close=undefined;end?.();
 }
 function due(){
  const at=now();
  // The window timer backs up the worker. Coalesce both clocks and queued pulses.
  if(at-last<ms*.95)return;
  last=at;
  review();
 }
 function sync(){
  if(!needed()){stop();return}
  if(current)return;
  const run=current={};
  last=-Infinity;
  try{
   close=start(ms,()=>{
    if(current!==run)return;
    if(!needed()){stop();return}
    due();
   },()=>{
    if(current!==run)return;
    const end=close;close=undefined;end?.();
   });
  }catch{/* The regular window interval is still available. */}
  due();
 }
 function tick(){sync();if(current)due()}
 return {sync,tick,stop};
}
