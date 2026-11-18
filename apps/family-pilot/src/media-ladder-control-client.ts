import type {LadderRequest} from './media-ladder-cloud-client';
/** Request/reply correlation is scoped to the current authenticated socket. */
export function createMediaLadderControlClient(send:(message:unknown)=>void,current:()=>boolean){
 const pending=new Map<string,{resolve:(v:any)=>void;reject:(e:Error)=>void;clear:()=>void}>();
 function close(){for(const p of pending.values()){p.clear();p.reject(Error('Smaller-video session ended'))}pending.clear()}
 return {close,receive(m:any){if(m?.type!=='media-ladder-result')return false;const p=pending.get(m.requestId);if(p){pending.delete(m.requestId);p.clear();if(!current()||m.error)p.reject(Error('Smaller video unavailable'));else p.resolve(m.result)}return true},
 request(sourceKey:string):LadderRequest{return (operation,body,signal)=>new Promise((resolve,reject)=>{
  if(!current()||signal.aborted||pending.size>=2){reject(Error('Smaller-video session unavailable'));return}
  const requestId=crypto.randomUUID();const abort=()=>{const p=pending.get(requestId);if(p){pending.delete(requestId);p.clear();reject(new DOMException('Cancelled','AbortError'))}},timer=setTimeout(()=>{const p=pending.get(requestId);if(p){pending.delete(requestId);p.clear();reject(Error('Smaller-video request timed out'))}},15000);
  const clear=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort)};pending.set(requestId,{resolve,reject,clear});signal.addEventListener('abort',abort,{once:true});
  try{const message={type:'media-ladder-request',requestId,sourceKey,operation,body};if(new TextEncoder().encode(JSON.stringify(message)).byteLength>30*1024)throw Error('Smaller-video metadata exceeds socket limit');send(message)}catch(e){pending.delete(requestId);clear();reject(e)}
 })}
 };
}
