import type {FeedEntry} from './room-feed';
type Store={saveMember:(entry:FeedEntry,until:number)=>Promise<void>};
/** Bounded live observations awaiting local commit; never transfers room authority. */
export function createMemberPostWrites(failed:()=>void) {
 let epoch=0, failure=false, running:Promise<void>|undefined, runningStore:Store|undefined, runningUntil=0;
 const pending=new Map<string,FeedEntry>();
 return {
  add(entry:FeedEntry){const key=JSON.stringify([entry.author,entry.id]);pending.delete(key);pending.set(key,entry);while(pending.size>200)pending.delete(pending.keys().next().value!);},
  get failed(){return failure},
  async flush(store:Store,until:number,current:()=>boolean):Promise<void>{
   if(running){const same=runningStore===store&&runningUntil===until;await running;if(!same&&current())return this.flush(store,until,current);return}
   const v=epoch;
   const task=(async()=>{try{for(const [key,entry] of pending){if(v!==epoch||!current())return;await store.saveMember(entry,until);if(v!==epoch||!current())return;if(pending.get(key)===entry)pending.delete(key)}if(v===epoch&&current())failure=false}catch{if(v===epoch&&current()){failure=true;failed()}}})();
   running=task;runningStore=store;runningUntil=until;try{await task}finally{if(running===task){running=undefined;runningStore=undefined;if(pending.size&&!failure&&v===epoch&&current())queueMicrotask(()=>{void this.flush(store,until,current)})}}
  },
  reset(){epoch++;pending.clear();failure=false;running=undefined;runningStore=undefined},
 };
}
