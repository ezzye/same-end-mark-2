// Network grants have a deadline even when the page itself stays open.
// Only the currently selected page may retry. Revocation is final for that link.
export async function retryPageRenewal(
  connect:()=>Promise<void>, current:()=>boolean, signal:AbortSignal, waiting:()=>void,
  wait=(ms:number,signal:AbortSignal)=>new Promise<void>((resolve,reject)=>{
    signal.throwIfAborted();
    const abort=()=>{clearTimeout(timer);reject(signal.reason)};
    const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve()},ms);
    signal.addEventListener('abort',abort,{once:true});
  }),
){
  let delay=500;
  while(current()&&!signal.aborted){
    try{await connect();return}
    catch(error){
      if(!current()||signal.aborted)return;
      const status=(error as {status?:number})?.status;
      if(status===401||status===403||status===404||status===410)throw error;
      waiting();
      await wait(delay,signal);
      delay=Math.min(30000,delay*2);
    }
  }
}
