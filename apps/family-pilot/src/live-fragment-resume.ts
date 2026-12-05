import {createClipResumePool} from './clip-resume-pool';
import type {ObjectDescriptor,ObjectResumeLease} from './contracts';

type Scope={epoch:string;peer:string;descriptor:ObjectDescriptor;expiresAtMs:number;permitted():boolean};
type Entry={scope:Scope;handle:ReturnType<ReturnType<typeof createClipResumePool>['begin']>;active?:object;retired:boolean};

/** Optional in-memory staging for two live attempts, isolated by signed fragment and supplier. */
export function createLiveFragmentResume(limit:number,wall=()=>Date.now(),clock=()=>performance.now()){
 const pool=createClipResumePool(limit,30_000,wall,clock);
 const entries=new Map<string,Entry>();
 function retire(id:string,entry:Entry){
  entry.retired=true;
  entry.handle.clear();
  if(entries.get(id)===entry)entries.delete(id);
 }
 const allowed=(entry:Entry)=>!entry.retired&&entry.scope.permitted();
 function purge(){
  for(const [id,entry] of entries){
   if(!allowed(entry))retire(id,entry);
   else if(!entry.active&&!entry.handle.alive())entries.delete(id);
  }
 }
 function open(scope:Scope){
  purge();
  if(!scope.permitted()||scope.expiresAtMs<=wall())return;
  const id=JSON.stringify([scope.epoch,scope.peer,scope.descriptor]);
  let entry=entries.get(id);
  if(entry?.active)return;
  if(!entry){
   if(entries.size>=2)return;
   try{
    const handle=pool.begin(scope.epoch,id,scope.expiresAtMs,scope.descriptor.lengthBytes,0);
    entry={scope,handle,retired:false};
    entries.set(id,entry);
   }catch{return;}
  }
  const owned=entry,attempt={};
  let object:ReturnType<Entry['handle']['object']>;
  try{object=owned.handle.object(scope.descriptor,16384);}
  catch{retire(id,owned);return;}
  owned.active=attempt;
  const current=()=>owned.active===attempt&&allowed(owned)&&scope.permitted();
  const lease:ObjectResumeLease={
   alive:current,
   get:index=>current()?object.get(index):undefined,
   // An expired staging allocation must not interrupt a still-authorised
   // transfer; the engine can complete without saving any more pieces.
   put:(index,bytes)=>current()&&(object.put(index,bytes)||!object.alive()),
   invalidate:()=>{if(owned.active===attempt)retire(id,owned);},
  };
  return {lease,finish(completed:boolean){
   if(owned.active!==attempt)return;
   owned.active=undefined;
   if(completed||!allowed(owned)||!owned.handle.alive())retire(id,owned);
  }};
 }
 return {open,purge,clear(){for(const [id,entry] of entries)retire(id,entry);},withdraw(peer:string,below:number,hash?:string){
  for(const [id,entry] of entries)if(entry.scope.peer===peer&&(hash?entry.scope.descriptor.infoHash===hash:entry.scope.descriptor.sequence<below))retire(id,entry);
 }};
}
