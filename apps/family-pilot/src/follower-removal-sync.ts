/** Remember unacknowledged follower removals, without storing names or keys. */
type PendingStorage = Pick<Storage,'getItem'|'setItem'|'removeItem'>;
type Options = {storage:()=>PendingStorage|null; room:()=>string|undefined; publish:()=>Promise<boolean>; changed:(pending:boolean,confirmed:boolean)=>void; now?:()=>number};
const KEY='same-end-follower-removal-pending-v1', MAX_AGE=2*86400000;
export function createFollowerRemovalSync(o:Options){
 const now=o.now??Date.now;let generation=0,running=false,closed=false;
 const pending=new Map<string,number>();
 try{const raw=JSON.parse(o.storage()?.getItem(KEY)||'[]');if(Array.isArray(raw))for(const item of raw)if(Array.isArray(item)&&typeof item[0]==='string'&&/^(\*|[A-Za-z0-9_-]{22})$/.test(item[0])&&Number.isSafeInteger(item[1])&&item[1]>now()&&item[1]<=now()+MAX_AGE)pending.set(item[0],item[1])}catch{}
 function save(){try{const store=o.storage();if(!store)return;if(pending.size)store.setItem(KEY,JSON.stringify([...pending]));else store.removeItem(KEY)}catch{}}
 function prune(){for(const [id,until] of pending)if(until<=now())pending.delete(id)}
 function notify(confirmed=false){prune();save();o.changed(pending.size>0,confirmed)}
 async function flush(){
  if(closed||running)return;prune();const id=o.room();if(!id||!pending.has(id)){notify();return}
  running=true;const revision=generation;let confirmed=false;
  try{const ok=await o.publish();if(ok&&!closed&&revision===generation&&o.room()===id)confirmed=pending.delete(id)}catch{}
  finally{running=false;notify(confirmed);if(!closed&&revision!==generation)void flush()}
 }
 function removed(){
  generation++;const id=o.room()??'*';pending.set(id,now()+MAX_AGE);notify();void flush();
 }
 // Unknown previously opened rooms cannot all be acknowledged at once. Keep
 // their notice until old handles expire; each room still republishes on return.
 notify();
 return {removed,flush,close(){closed=true}};
}
