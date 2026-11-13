/** Main-chat archive controls are recognised before legacy live-audio dispatch. */
export function dispatchArchiveChat(raw:string,ports:{account:(bytes:number)=>void;receive:(raw:string)=>void;bufferCapability:(raw:string)=>void;hasTransport:()=>boolean}):boolean{
 let value:any;try{value=JSON.parse(raw)}catch{return false}
 if(!value||typeof value!=='object'||Array.isArray(value)||typeof value.type!=='string')return false;
 if(!value.type.startsWith('live-audio-archive-')&&value.type!=='audio-archive-proof-available')return false;
 ports.account(new TextEncoder().encode(raw).length);
 if(ports.hasTransport())ports.receive(raw);
 else if(value.type==='live-audio-archive-cap'&&value.version===1&&value.supported===true&&Object.keys(value).length===3)ports.bufferCapability(raw);
 return true;
}
/** An old asynchronous import never completes or disposes a replacement owner. */
export async function guardedArchiveImport<T>(ports:{current:()=>boolean;eligible:()=>boolean;create:()=>T;owns:(value:T)=>boolean;load:(value:T)=>Promise<void>;commit:(value:T)=>void;dispose:(value:T)=>Promise<void>}):Promise<'restored'|'stale'|'failed'>{
 if(!ports.current()||!ports.eligible())return 'stale';
 let value:T|undefined;
 try{
  value=ports.create();
  if(!ports.current()||!ports.owns(value))throw Error('Archive import superseded');
  await ports.load(value);
  if(!ports.current()||!ports.owns(value)){if(ports.owns(value))await ports.dispose(value);return 'stale'}
  ports.commit(value);return 'restored';
 }catch{
  if(value!==undefined&&ports.owns(value))await ports.dispose(value);
  return ports.current()?'failed':'stale';
 }
}
/** Only a verified empty result authorises automatic selection of fresh sound. */
export function archiveRestoreDisposition(status:string):'restore'|'fresh'|'wait'{return status==='ready'?'restore':status==='none'?'fresh':'wait'}
/** Subsumed per-peer revisions are ignored; malformed or capacity overflow retires authority. */
export function validateArchiveMembershipDelta(id:unknown,revision:unknown,floor:number,revisions:Map<string,number>,limit:number,invalidate:()=>void):'apply'|'ignore'|'invalid'{
 if(typeof id!=='string'||!/^[A-Za-z0-9_-]{16}$/.test(id)||!Number.isSafeInteger(revision)||(revision as number)<0){invalidate();return 'invalid'}
 if((revision as number)<=floor||(revision as number)<=(revisions.get(id)||0))return 'ignore';
 if(!revisions.has(id)&&revisions.size>=limit){invalidate();return 'invalid'}
 revisions.set(id,revision as number);return 'apply';
}
/** Each invocation has a fixed deadline; a later eligible peer can start a new invocation. */
export async function runBoundedArchiveRepair(ports:{current:()=>boolean;eligible:()=>boolean;now:()=>number;deadline:number;peers:()=>readonly string[];attempt:(peer:string)=>Promise<boolean>;wait:()=>Promise<void>}):Promise<'repaired'|'timed-out'|'stale'>{
 while(ports.current()&&ports.eligible()&&ports.now()<ports.deadline){
  for(const peer of ports.peers()){
   if(!ports.current()||!ports.eligible()||ports.now()>=ports.deadline)break;
   if(await ports.attempt(peer))return ports.current()&&ports.now()<ports.deadline?'repaired':'stale';
  }
  if(ports.current()&&ports.eligible()&&ports.now()<ports.deadline)await ports.wait();
 }
 return ports.current()&&ports.eligible()&&ports.now()>=ports.deadline?'timed-out':'stale';
}
/** Before welcome, an older revision is covered by its authenticated roster. */
export function validateStagedArchiveMembership(message:{type?:unknown;revision?:unknown;id?:unknown;peer?:{id?:unknown}},floor:number,invalidate:()=>void):'ignore'|'other'|'invalid'{
 if(message.type!=='peer-joined'&&message.type!=='peer-left')return 'other';
 const id=message.type==='peer-joined'?message.peer?.id:message.id,revision=message.revision;
 if(typeof id!=='string'||!/^[A-Za-z0-9_-]{16}$/.test(id)||!Number.isSafeInteger(revision)||(revision as number)<0||(revision as number)>floor){invalidate();return 'invalid'}
 return 'ignore';
}

/** A test-only observer takes one snapshot at the first gap for this controller. */
export function createArchiveFirstGapObserver<T>(copy:(value:T)=>T){
 let seen=false,value:T|null=null;
 return {
  observe(gap:boolean,read:()=>T|null){if(!gap||seen)return;seen=true;try{const next=read();value=next===null?null:copy(next)}catch{value=null}},
  snapshot(){try{return value===null?null:copy(value)}catch{return null}}
 };
}
