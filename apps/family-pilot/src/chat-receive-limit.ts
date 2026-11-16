/** Per-channel bound: up to 32 immediately, then 20 messages/second sustained. */
export function createChatReceiveLimit(now:()=>number=()=>performance.now()) {
 const burst=32,perMs=20/1000;let tokens=burst,last:number|undefined;let failure:'invalid-frame'|'clock'|'rate'|undefined;
 return {
  accept(raw:unknown){
   failure=undefined;if(typeof raw!=='string'||raw.length>4096||new TextEncoder().encode(raw).byteLength>4096){failure='invalid-frame';return false;}
   let at:number;try{at=now()}catch{failure='clock';return false}if(!Number.isFinite(at)||at<0||(last!==undefined&&at<last)){failure='clock';return false;}
   if(last!==undefined)tokens=Math.min(burst,tokens+(at-last)*perMs);last=at;
   if(tokens<1){failure='rate';return false}tokens-=1;return true;
  },
  get failure(){return failure},
 };
}
