// Track acquisitions even when their caller times out. Once fenced, every late
// handle is disposed immediately, and an unsettled acquisition remains unknown.
export function createLifecycleFence(){
 let fenced=false,failed=false;const pending=new Set(),active=new Set();
 const track=promise=>{pending.add(promise);promise.finally(()=>pending.delete(promise)).catch(()=>{});return promise};
 function register(dispose){
  let called=false;const close=()=>{if(called)return Promise.resolve();called=true;active.delete(close);return track(Promise.resolve().then(dispose).catch(error=>{failed=true;throw error}))};
  if(fenced)void close().catch(()=>{});else active.add(close);return close;
 }
 function acquire(factory,dispose){
  if(fenced)return Promise.reject(Error('lifecycle is closing'));
  return track(Promise.resolve().then(factory).then(async value=>{
   const close=register(()=>dispose(value));
   if(fenced){await close();throw Error('acquisition completed after shutdown')}
   return value;
  }));
 }
 async function shutdown(ms=10000){
  fenced=true;for(const close of [...active])void close().catch(()=>{});
  const end=Date.now()+ms;
  while(pending.size&&Date.now()<end){let timer;await Promise.race([Promise.allSettled([...pending]),new Promise(resolve=>timer=setTimeout(resolve,Math.max(1,end-Date.now())))]);clearTimeout(timer)}
  return !failed&&pending.size===0&&active.size===0;
 }
 return {acquire,register,shutdown,get fenced(){return fenced},get pending(){return pending.size}};
}
