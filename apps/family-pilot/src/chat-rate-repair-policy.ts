/** Session-bounded recovery for receive bursts. No wire or ingress limit changes. */
export function createChatRateRepairPolicy(){
 const peers=new Map<string,{count:number;nextAt:number}>(),MAX_PEERS=256,MAX_REPAIRS=12,COOLDOWN_MS=60000;
 return {reserve(id:string,now:number):number|undefined{
  if(!id||!Number.isFinite(now)||now<0)return;
  let state=peers.get(id);if(!state){if(peers.size>=MAX_PEERS)return;state={count:0,nextAt:now};peers.set(id,state)}
  if(state.count>=MAX_REPAIRS)return;
  const at=Math.max(now,state.nextAt);state.count++;state.nextAt=at+COOLDOWN_MS;return Math.min(COOLDOWN_MS,at-now);
 }};
}
