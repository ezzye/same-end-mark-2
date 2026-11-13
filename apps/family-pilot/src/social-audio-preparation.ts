import type {ClipAudioAssetCard} from './clip-audio-asset-contract';
import type {AdaptiveDeliveryPolicy} from './adaptive-delivery';

/** Bounded background verification only; it never mounts or plays media. */
export function createSocialAudioPreparation(options:{
 cards:()=>readonly ClipAudioAssetCard[];current:()=>boolean;has:(id:string)=>boolean;available:(id:string)=>number;
 busy:()=>boolean;download:(id:string,signal:AbortSignal)=>Promise<Uint8Array>;delivery:()=>AdaptiveDeliveryPolicy;
 changed:()=>void;
}){
 let active:{id:string;abort:AbortController}|undefined,timer:ReturnType<typeof setTimeout>|undefined,closed=false;
 const retry=new Map<string,number>();
 function schedule(delay=0){if(closed||timer!==undefined)return;timer=setTimeout(()=>{timer=undefined;void pump()},delay)}
 async function pump(){
  if(closed||active||!options.current())return;
  if(options.busy()){schedule(1000);return}
  const now=Date.now(),card=options.cards().find(c=>c.expiresAtMs>now&&!options.has(c.clipId)&&options.available(c.clipId)>0&&(retry.get(c.clipId)??0)<=now);
  if(!card){if(options.cards().some(c=>!options.has(c.clipId)&&options.available(c.clipId)>0))schedule(5000);return}
  const policy=options.delivery(),at=performance.now(),decision=policy.decide({kind:'audio',bytes:card.audioDescriptor.lengthBytes,local:false,atMs:at});
  if(!decision.allowed){schedule(Number.isFinite(decision.retryAtMs)?Math.min(30000,Math.max(500,decision.retryAtMs-at)):5000);return}
  const id=decision.reservationId;if(id!==undefined&&!policy.begin(id,performance.now())){policy.cancel(id);schedule(1000);return}
  const abort=new AbortController();active={id:card.clipId,abort};const timeout=setTimeout(()=>abort.abort(),Math.max(1,Math.min(decision.probeTimeoutMs??30000,card.expiresAtMs-now)));
  try{await options.download(card.clipId,abort.signal);retry.delete(card.clipId)}catch{retry.set(card.clipId,Date.now()+5000);while(retry.size>128)retry.delete(retry.keys().next().value!)}
  finally{clearTimeout(timeout);if(id!==undefined)policy.settle(id,performance.now(),0);if(active?.abort===abort)active=undefined;try{options.changed()}catch{}schedule(0)}
 }
 return {observe:()=>schedule(),isPreparing:(id:string)=>active?.id===id,cancel(){active?.abort.abort()},close(){closed=true;active?.abort.abort();if(timer!==undefined)clearTimeout(timer);timer=undefined}};
}
