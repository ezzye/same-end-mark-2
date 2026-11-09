import type {ClipCard} from './clip-contract';
import type {AdaptiveDeliveryPolicy,LiveAudioHealth} from './adaptive-delivery';

/** Choose before admission; this function spends no tokens or probe cooldowns.
 * Delivery observations describe achieved payload throughput, not line capacity.
 */
export function preferSmallClip(
 card:ClipCard,
 delivery:ReturnType<AdaptiveDeliveryPolicy['snapshot']>,
 audio:LiveAudioHealth,
):boolean {
 const bytes=card.totalBytes+card.manifest.lengthBytes;
 if(!Number.isSafeInteger(bytes)||bytes<1||bytes>3*1024*1024||!Number.isFinite(card.durationMs)||card.durationMs<1||
    !delivery||delivery.blocked||delivery.confidence<2||!Number.isFinite(delivery.estimatedBytesPerSecond)||
    !Number.isFinite(delivery.availableBytes)||delivery.availableBytes<bytes)return true;
 if(audio.required&&audio.critical)return true;
 const reserve=audio.required?audio.reserveBytesPerSecond:0;
 if(!Number.isFinite(reserve)||reserve<0)return true;
 const spare=Math.max(0,delivery.estimatedBytesPerSecond-reserve);
 // Keep a twofold margin and aim to finish within half the clip's duration,
 // bounded to 5–30 seconds. Normal admission still applies to the chosen copy.
 const targetSeconds=Math.min(30,Math.max(5,card.durationMs/2000));
 return bytes>spare*targetSeconds*0.5;
}

/** A short bounded grace lets a newly announced moment acquire its optional
 * smaller copy before a cold viewer commits to the original. No media is held.
 */
export function createClipRepresentationWindow(now:()=>number=()=>performance.now()){
 const arrivals=new Map<string,number>();
 return {
  wait(card:ClipCard){
   const at=now();if(!Number.isFinite(at))return 0;
   const key=card.signature;let start=arrivals.get(key);
   if(start===undefined){start=at;arrivals.set(key,start);while(arrivals.size>64)arrivals.delete(arrivals.keys().next().value!)}
   return at<start?0:Math.max(0,5000-at+start);
  },
  clear(){arrivals.clear()},
 };
}
