// A queued duplicate can give an active forwarding upload a short lead.
// Only the source uses this short-lived evidence for admission and re-offers.
const FIRST_PAYLOAD_GRACE_MS=180, PROGRESS_GRACE_MS=550, RELAY_OFFER_GRACE_MS=250;
type Copy={peer:string;granted:number;progress?:number;heldUntil?:number;current():boolean};

export function createLiveDuplicateYield(now=()=>performance.now()){
 const copies=new Map<string,Copy>();
 const valid=(copy:Copy)=>{try{return copy.current()}catch{return false;}};
 function active(hash:string){
  const copy=copies.get(hash);
  if(copy&&(!valid(copy)||copy.heldUntil!==undefined&&copy.heldUntil<=now())){
   copies.delete(hash);
   return;
  }
  return copy;
 }
 // The serve gate and the first-copy scheduler use the same short-lived evidence.
 function leading(hash:string){
  const copy=active(hash);
  if(!copy)return;
  if(copy.heldUntil!==undefined||
     now()-(copy.progress??copy.granted)<(copy.progress===undefined?FIRST_PAYLOAD_GRACE_MS:PROGRESS_GRACE_MS))return copy.peer;
 }
 return {
  leading,
  defer(hash:string,peer:string){
   const relay=leading(hash);
   return relay!==undefined&&relay!==peer;
  },
  admit(hash:string,peer:string,current:()=>boolean){
   for(const key of copies.keys())active(key);
   if(active(hash)||copies.size>=32)return;
   const copy:Copy={peer,granted:now(),current};
   copies.set(hash,copy);
   let released=false;
   return {
    progress(){if(copies.get(hash)===copy)copy.progress=now();},
    release(verified:boolean){
     if(released||copies.get(hash)!==copy)return;
     released=true;
     if(verified&&copy.progress!==undefined&&valid(copy))copy.heldUntil=now()+RELAY_OFFER_GRACE_MS;
     else copies.delete(hash);
    },
   };
  },
 };
}
