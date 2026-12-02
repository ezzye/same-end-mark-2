import type {Target} from './kept-page-replica-wire';

// A peer's page offer is not a claim that it has every file. Keep a short,
// bounded negative hint only for explicit unavailable replies to background work.
const FIRST_MS=5000,MAX_MS=30000,MAX_ENTRIES=1024;
type Entry={peer:string;failures:number;failedAt:number;until:number};
export function createKeptUnavailable(now:()=>number=Date.now){
 const entries=new Map<string,Entry>();
 const key=(peer:string,head:string,target:Target)=>JSON.stringify([peer,head,target.kind,target.key]);
 return {
  remaining(peer:string,head:string,target:Target){return Math.max(0,(entries.get(key(peer,head,target))?.until??0)-now())},
  unavailable(peer:string,head:string,target:Target){
   const k=key(peer,head,target),old=entries.get(k),at=now(),failures=Math.min(4,(old?.failures??0)+1);
   entries.delete(k);if(entries.size>=MAX_ENTRIES)entries.delete(entries.keys().next().value!);
   entries.set(k,{peer,failures,failedAt:at,until:at+Math.min(MAX_MS,FIRST_MS*2**(failures-1))});
  },
  available(peer:string,head:string,target:Target){return entries.delete(key(peer,head,target))},
  // A new possession announcement can shorten a long backoff, but cannot
  // make an untrusted repeated hint defeat the five-second minimum.
  hinted(peer:string,head:string,hash:string){
   const entry=entries.get(key(peer,head,{kind:'asset',key:hash}));
   if(!entry)return false;const until=Math.min(entry.until,Math.max(now()+1,entry.failedAt+FIRST_MS));
   if(until===entry.until)return false;entry.until=until;return true;
  },
  next(){let at=Infinity;for(const entry of entries.values())if(entry.until>now())at=Math.min(at,entry.until);return at},
  forget(peer:string){for(const [k,entry] of entries)if(entry.peer===peer)entries.delete(k)},
  clear(){entries.clear()},
 };
}
