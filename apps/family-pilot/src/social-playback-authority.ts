/** Keeps already verified local playback bounded by the room's welcome expiry. */
export function createSocialPlaybackAuthority(options:{onExpire:()=>void;wall?:()=>number;mono?:()=>number;setTimer?:typeof setTimeout;clearTimer?:typeof clearTimeout}){
 const wall=options.wall??Date.now,mono=options.mono??(()=>performance.now()),set=options.setTimer??setTimeout,clear=options.clearTimer??clearTimeout;
 let current:{roomId:string;sourceKey:string;expiresAtMs:number;deadlineMono:number;timer:ReturnType<typeof setTimeout>}|undefined;
 function reset(){if(current)clear(current.timer);current=undefined}
 function expire(a:NonNullable<typeof current>){if(current!==a)return;reset();try{options.onExpire()}catch{}}
 function valid(roomId:string,sourceKey:string){const a=current;if(!a||a.roomId!==roomId||a.sourceKey!==sourceKey)return false;const w=wall(),m=mono();if(!Number.isFinite(w)||!Number.isFinite(m)||w>=a.expiresAtMs||m>=a.deadlineMono){expire(a);return false}return true}
 function begin(roomId:string,sourceKey:string,expiry:number){
  reset();const w=wall(),m=mono();if(!roomId||!sourceKey||!Number.isSafeInteger(expiry)||!Number.isFinite(w)||!Number.isFinite(m)||expiry<=w)return false;
  const value={roomId,sourceKey,expiresAtMs:expiry,deadlineMono:m+expiry-w,timer:undefined as unknown as ReturnType<typeof setTimeout>};
  value.timer=set(()=>expire(value),Math.max(1,expiry-w));current=value;return true;
 }
 return {begin,valid,clear:reset};
}
