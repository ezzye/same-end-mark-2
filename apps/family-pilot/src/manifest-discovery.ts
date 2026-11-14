import type {ClipCard} from './clip-contract';

export type ManifestEntry = {card:ClipCard; local:boolean; offered:boolean};
type Options = {
 entries:()=>ManifestEntry[];
 current:()=>boolean;
 canForward:()=>boolean;
 ready:(peer:string)=>boolean;
 control:(frame:object)=>void;
 direct:(peer:string,raw:string)=>boolean;
 confirm:(peer:string,id:string,hash:string)=>void;
 now?:()=>number;
};
const isHash=(value:unknown):value is string=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);

// Tracker results only trigger a direct question. The ordinary clip path still
// checks the signed manifest, every piece, and the completed object.
export function createManifestDiscovery(options:Options) {
 const clock=options.now??(()=>performance.now());
 const lookups=new Map<string,number>();
 const pending=new Map<string,Set<string>>();
 const inbound=new Map<string,{at:number;count:number}>();
 let lastInventory='',sentAt=-Infinity,lastQuery=-Infinity;
 function run(){
  if(!options.current())return;
  const now=clock(),entries=options.entries();
  const hashes=options.canForward()?[...new Set(entries.filter(e=>e.local).map(e=>e.card.manifest.sha256))].sort().slice(0,64):[];
  const inventory=hashes.join(',');
  if((inventory!==lastInventory&&(now-sentAt>=1100||!hashes.length))||(hashes.length>0&&now-sentAt>=15000)){
   options.control({type:'holder-inventory',hashes});lastInventory=inventory;sentAt=now;
  }
  for(const [hash,at] of lookups)if(now-at>=15000){lookups.delete(hash);pending.delete(hash)}
  if(now-lastQuery<175||lookups.size>=64)return;
  const entry=entries.find(e=>!e.local&&!e.offered&&!lookups.has(e.card.manifest.sha256));
  if(!entry)return;
  const hash=entry.card.manifest.sha256;
  options.control({type:'holder-lookup',hash});lookups.set(hash,now);lastQuery=now;
 }
 function result(hash:unknown,peers:unknown){
  if(!options.current()||!isHash(hash)||!Array.isArray(peers)||peers.length>8)return;
  const requestedAt=lookups.get(hash);
  if(requestedAt===undefined||clock()-requestedAt>=5000)return;
  if(!options.entries().some(e=>e.card.manifest.sha256===hash&&!e.local&&!e.offered))return;
  const requests=new Set<string>();pending.set(hash,requests);
  for(const peer of peers)if(typeof peer==='string'&&options.ready(peer)&&!requests.has(peer)){
   if(options.direct(peer,JSON.stringify({type:'holder-check/1',hash})))requests.add(peer);
  }
 }
 function receive(peer:string,raw:string){
  if(!raw.includes('holder-check/1')&&!raw.includes('holder-confirm/1'))return false;
  let frame;try{frame=JSON.parse(raw)}catch{return false}
  if(frame?.type!=='holder-check/1'&&frame?.type!=='holder-confirm/1')return false;
  if(!options.current()||!options.ready(peer)||Object.keys(frame).length!==2||!isHash(frame.hash))return true;
  const hash=frame.hash,now=clock();
  if(frame.type==='holder-check/1'){
   if(!options.canForward())return true;
   const limit=inbound.get(peer);
   if(limit&&now-limit.at<1000&&limit.count>=8)return true;
   inbound.set(peer,limit&&now-limit.at<1000?{at:limit.at,count:limit.count+1}:{at:now,count:1});
   if(options.entries().some(e=>e.local&&e.card.manifest.sha256===hash))options.direct(peer,JSON.stringify({type:'holder-confirm/1',hash}));
  }else if(pending.get(hash)?.delete(peer)&&now-(lookups.get(hash)??-Infinity)<5000){
   const entry=options.entries().find(e=>e.card.manifest.sha256===hash&&!e.local);
   if(entry)options.confirm(peer,entry.card.clipId,hash);
  }
  return true;
 }
 return {run,result,receive,forget(peer:string){inbound.delete(peer);for(const peers of pending.values())peers.delete(peer)}};
}
