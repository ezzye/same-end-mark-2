import type {ObjectDescriptor} from './contracts';

/** A single room-owned reservation. Buffers never escape without being copied. */
export function createClipResume(limit:number, ttlMs:number, now=()=>Date.now(), monotonic=()=>typeof performance==='undefined'?now():performance.now()) {
 type ObjectState={signature:string; pieceSize:number; bytes:Uint8Array; present:Set<number>};
 type Session={identity:string; expires:number; deadline:number; startedMono:number; generation:number; reserved:number; objects:Map<string,ObjectState>};
 if(!Number.isSafeInteger(limit)||limit<1||!Number.isSafeInteger(ttlMs)||ttlMs<1)throw Error('Invalid clip resume limits');
 let current:Session|undefined, generation=0;
 const clear=()=>{current=undefined;generation++};
 function purge(){if(current&&(now()>=current.deadline||now()>=current.expires||monotonic()-current.startedMono>=ttlMs))clear()}
 return {
  clear,purge,
  begin(identity:string,expires:number,reserved:number){
   purge();if(!identity||!Number.isSafeInteger(expires)||!Number.isSafeInteger(reserved)||reserved<1||reserved>limit||expires<=now())throw Error('Invalid clip resume reservation');
   if(current&&(current.identity!==identity||current.expires!==expires||current.reserved!==reserved))clear();
   if(!current)current={identity,expires,deadline:Math.min(expires,now()+ttlMs),startedMono:monotonic(),generation:++generation,reserved,objects:new Map()};
  },
  get reserved(){purge();return current?.reserved??0},
  matches(identity:string){purge();return current?.identity===identity},
  guard(){purge();const session=current;return ()=>{purge();return !!session&&current===session}},
  object(descriptor:ObjectDescriptor,pieceSize:number){
   purge();const session=current;if(!session)throw Error('Clip resume unavailable');
   const signature=JSON.stringify(descriptor);let state=session.objects.get(descriptor.infoHash);
   if(state&&(state.signature!==signature||state.pieceSize!==pieceSize)){clear();throw Error('Clip resume descriptor changed')}
   if(!state){
    const allocated=[...session.objects.values()].reduce((sum,item)=>sum+item.bytes.length,0);
    if(!Number.isSafeInteger(pieceSize)||pieceSize<1||!Number.isSafeInteger(descriptor.lengthBytes)||descriptor.lengthBytes<1||allocated+descriptor.lengthBytes>session.reserved){clear();throw Error('Clip resume reservation exceeded')}
    state={signature,pieceSize,bytes:new Uint8Array(descriptor.lengthBytes),present:new Set()};session.objects.set(descriptor.infoHash,state);
   }
   const entry=state,token=session.generation;
   const alive=()=>{purge();return current===session&&generation===token};
   const range=(index:number)=>{if(!Number.isSafeInteger(index)||index<0||index>=Math.ceil(entry.bytes.length/pieceSize))throw Error('Invalid resume piece');const start=index*pieceSize;return {start,length:Math.min(pieceSize,entry.bytes.length-start)}};
   return {
    get(index:number){if(!alive()||!entry.present.has(index))return undefined;const {start,length}=range(index);return entry.bytes.slice(start,start+length)},
    put(index:number,bytes:Uint8Array){if(!alive())return false;const {start,length}=range(index);if(bytes.length!==length)throw Error('Invalid resume piece length');entry.bytes.set(bytes,start);entry.present.add(index);return true},
    alive,
   };
  }
 };
}
