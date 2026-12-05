import type {ClipAudioAssetCard} from './clip-audio-asset-contract';
import type {AdaptiveDeliveryPolicy} from './adaptive-delivery';

/** Bounded background verification only; it never mounts or plays media. */
export function createSocialAudioPreparation(options:{
 cards:()=>readonly ClipAudioAssetCard[];current:()=>boolean;has:(id:string)=>boolean;available:(id:string)=>number;
 busy:()=>boolean;holdRemoteAutomatic?:()=>boolean;download:(id:string,signal:AbortSignal)=>Promise<Uint8Array>;delivery:()=>AdaptiveDeliveryPolicy;
 changed:()=>void;
}){
 let active:{id:string;abort:AbortController}|undefined,timer:ReturnType<typeof setTimeout>|undefined,closed=false,timerDue=Infinity,lastInventory='';
 const retry=new Map<string,number>();
 function schedule(delay=0){if(closed)return;const due=performance.now()+delay;if(timer!==undefined&&timerDue<=due)return;if(timer!==undefined)clearTimeout(timer);timerDue=due;timer=setTimeout(()=>{timer=undefined;timerDue=Infinity;void pump()},delay)}
 async function pump(){
  if(closed||active||!options.current())return;
  if(options.busy()){schedule(1000);return}
  const now=Date.now(),at=performance.now(),policy=options.delivery();
  // A denied large clip must not hide a smaller one that can be admitted now.
  let card:ClipAudioAssetCard|undefined,decision:ReturnType<AdaptiveDeliveryPolicy['decide']>|undefined,earliest=Infinity;
  for(const candidate of options.cards()){
   if(candidate.expiresAtMs<=now||options.has(candidate.clipId)||options.available(candidate.clipId)<=0)continue;
   // A pending audio card retries on its own timer, outside the live player's callback.
   if(options.holdRemoteAutomatic?.()){schedule(1000);return}
   const wait=(retry.get(candidate.clipId)??0)-now;if(wait>0){earliest=Math.min(earliest,wait);continue}
   const attempt=policy.decide({kind:'audio',bytes:candidate.audioDescriptor.lengthBytes,local:false,atMs:at});
   if(!attempt.allowed){earliest=Math.min(earliest,Number.isFinite(attempt.retryAtMs)?Math.max(500,attempt.retryAtMs-at):5000);continue}
   if(attempt.reservationId!==undefined&&!policy.begin(attempt.reservationId,performance.now())){policy.cancel(attempt.reservationId);earliest=Math.min(earliest,1000);continue}
   card=candidate;decision=attempt;break;
  }
  if(!card||!decision){if(Number.isFinite(earliest))schedule(Math.min(30000,Math.max(500,earliest)));return}
  const id=decision.reservationId;
  const abort=new AbortController();active={id:card.clipId,abort};const timeout=setTimeout(()=>abort.abort(),Math.max(1,Math.min(decision.probeTimeoutMs??30000,card.expiresAtMs-now)));
  try{await options.download(card.clipId,abort.signal);retry.delete(card.clipId)}catch{retry.set(card.clipId,Date.now()+5000);while(retry.size>128)retry.delete(retry.keys().next().value!)}
  finally{clearTimeout(timeout);if(id!==undefined)policy.settle(id,performance.now(),0);if(active?.abort===abort)active=undefined;try{options.changed()}catch{}schedule(0)}
 }
 return {observe:()=>{const inventory=options.cards().map(c=>[c.clipId,c.signature,c.expiresAtMs,c.audioDescriptor.lengthBytes,options.has(c.clipId),options.available(c.clipId)]);const stamp=JSON.stringify([options.holdRemoteAutomatic?.()===true,inventory]);if(stamp!==lastInventory){lastInventory=stamp;schedule()}else if(timer===undefined&&!active)schedule()},isPreparing:(id:string)=>active?.id===id,cancel(){active?.abort.abort()},close(){closed=true;active?.abort.abort();if(timer!==undefined)clearTimeout(timer);timer=undefined;timerDue=Infinity}};
}
