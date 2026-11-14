/** Detach the expired signer while preserving the room's no-downgrade rule. */
export function suspendMemberHistory(feed:{setSigner:(create?:undefined,save?:undefined,required?:boolean)=>void;demoteSigned:()=>void},required:boolean){
 feed.setSigner(undefined,undefined,required);
 feed.demoteSigned();
}
