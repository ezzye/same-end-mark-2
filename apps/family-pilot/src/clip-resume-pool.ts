import type {ObjectDescriptor} from './contracts';

type ObjectState={signature:string;pieceSize:number;bytes:Uint8Array;present:Set<number>};
type Entry={family:string;identity:string;expires:number;deadline:number;startedMono:number;reserved:number;objects:Map<string,ObjectState>};
export type ResumeSnapshot=Readonly<{reserved:number;presentBytes:number}>;
/** Up to two exact assets of one parent. Each handle permanently owns one
 * generation: late callbacks can invalidate only that generation. */
export function createClipResumePool(limit:number,ttlMs:number,now=()=>Date.now(),monotonic=()=>typeof performance==='undefined'?now():performance.now()){
 if(!Number.isSafeInteger(limit)||limit<1||!Number.isSafeInteger(ttlMs)||ttlMs<1)throw Error('Invalid clip resume limits');
 const entries=new Map<string,Entry>();let family:string|undefined;
 function remove(entry:Entry){if(entries.get(entry.identity)===entry)entries.delete(entry.identity);if(!entries.size)family=undefined}
 function purge(){const wall=now(),mono=monotonic();for(const entry of entries.values())if(wall>=entry.deadline||wall>=entry.expires||!Number.isFinite(mono)||mono<entry.startedMono||mono-entry.startedMono>=ttlMs)remove(entry)}
 function clear(){entries.clear();family=undefined}
 const total=()=>[...entries.values()].reduce((sum,entry)=>sum+entry.reserved,0);
 function handle(entry:Entry){
  const alive=()=>{purge();return entries.get(entry.identity)===entry};
  const snapshot=():ResumeSnapshot|undefined=>{if(!alive())return;let presentBytes=0;for(const item of entry.objects.values())for(const index of item.present)presentBytes+=Math.min(item.pieceSize,item.bytes.length-index*item.pieceSize);if(!Number.isSafeInteger(presentBytes)||presentBytes<0||presentBytes>entry.reserved)return;return Object.freeze({reserved:entry.reserved,presentBytes})};
  return Object.freeze({identity:entry.identity,family:entry.family,reserved:entry.reserved,alive,snapshot,clear(){remove(entry)},object(descriptor:ObjectDescriptor,pieceSize:number){
   if(!alive())throw Error('Clip resume unavailable');
   const signature=JSON.stringify(descriptor);let state=entry.objects.get(descriptor.infoHash);
   if(state&&(state.signature!==signature||state.pieceSize!==pieceSize)){remove(entry);throw Error('Clip resume descriptor changed')}
   if(!state){const allocated=[...entry.objects.values()].reduce((sum,item)=>sum+item.bytes.length,0);if(!Number.isSafeInteger(pieceSize)||pieceSize<1||!Number.isSafeInteger(descriptor.lengthBytes)||descriptor.lengthBytes<1||allocated+descriptor.lengthBytes>entry.reserved){remove(entry);throw Error('Clip resume reservation exceeded')};state={signature,pieceSize,bytes:new Uint8Array(descriptor.lengthBytes),present:new Set()};entry.objects.set(descriptor.infoHash,state)}
   const object=state;
   const range=(index:number)=>{if(!Number.isSafeInteger(index)||index<0||index>=Math.ceil(object.bytes.length/pieceSize))throw Error('Invalid resume piece');const start=index*pieceSize;return {start,length:Math.min(pieceSize,object.bytes.length-start)}};
   return Object.freeze({alive,discard(){if(alive())object.present.clear()},get(index:number){if(!alive()||!object.present.has(index))return undefined;const {start,length}=range(index);return object.bytes.slice(start,start+length)},put(index:number,bytes:Uint8Array){if(!alive())return false;const {start,length}=range(index);if(bytes.length!==length)throw Error('Invalid resume piece length');object.bytes.set(bytes,start);object.present.add(index);return true}});
  }});
 }
 return {
  clear,purge,
  retainFamily(owner:string){purge();if(family!==owner)clear()},
  get reserved(){purge();return total()},
  reservedExcluding(owner:ReturnType<typeof handle>){if(!owner.alive())throw Error('Clip resume expired before commit');return total()-owner.reserved},
  find(identity:string){purge();const entry=entries.get(identity);return entry?handle(entry):undefined},
  begin(owner:string,identity:string,expires:number,reserved:number,storedBytes:number){
   purge();if(!owner||!identity||!Number.isSafeInteger(expires)||expires<=now()||!Number.isSafeInteger(reserved)||reserved<1||!Number.isSafeInteger(storedBytes)||storedBytes<0)throw Error('Invalid clip resume reservation');
   const previous=entries.get(identity);if(previous){if(previous.family!==owner||previous.expires!==expires||previous.reserved!==reserved)throw Error('Clip resume identity mismatch');return handle(previous)}
   if(family&&family!==owner||entries.size>=2||storedBytes+total()+reserved>limit)throw Error('Not enough room in the temporary clip memory');
   const at=monotonic();if(!Number.isFinite(at))throw Error('Invalid resume clock');
   const entry:Entry={family:owner,identity,expires,deadline:Math.min(expires,now()+ttlMs),startedMono:at,reserved,objects:new Map()};entries.set(identity,entry);family=owner;return handle(entry);
  }
 };
}
