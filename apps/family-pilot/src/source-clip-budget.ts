/** Shared additional-source payload ceiling. Room usage includes retained
 * bytes and resumable reservations; leases cover operations before they have
 * installed their own room-level reservation. */
export function createSourceClipBudget(limit:number, usage:()=>number){
 const leases=new Map<symbol,number>();
 return {
  reserve(bytes:number){
   if(!Number.isSafeInteger(bytes)||bytes<0)throw Error('Invalid source clip reservation');
   const used=usage(),pending=[...leases.values()].reduce((sum,n)=>sum+n,0);
   if(!Number.isSafeInteger(used)||used<0||used+pending+bytes>limit)throw Error('Shared source clip memory full');
   const id=Symbol();leases.set(id,bytes);let released=false;
   return ()=>{if(!released){released=true;leases.delete(id)}};
  },
  get reserved(){return [...leases.values()].reduce((sum,n)=>sum+n,0)}
 };
}
