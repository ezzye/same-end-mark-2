import type {PageManifest} from '../page-manifest.mjs';

/** A write-ahead record keeps old live-room history from republishing a removed post after a crash. */
export async function openPruningJournal(room:string) {
  const db=await new Promise<IDBDatabase>((ok,no)=>{
    const open=indexedDB.open('same-end-page-grooming',1);
    open.onupgradeneeded=()=>{open.result.createObjectStore('removed');open.result.createObjectStore('pending');};
    open.onsuccess=()=>ok(open.result);open.onerror=()=>no(open.error);
  });
  db.onversionchange=()=>db.close();
  let blocked=new Set<string>();
  async function transaction<T>(mode:IDBTransactionMode,act:(tx:IDBTransaction,done:(value:T)=>void)=>void){
    return new Promise<T>((ok,no)=>{const tx=db.transaction(['removed','pending'],mode);let value:T;
      tx.oncomplete=()=>ok(value);tx.onabort=tx.onerror=()=>no(tx.error??Error('Could not save page changes.'));
      act(tx,v=>{value=v});
    });
  }
  const prepare=(ids:string[],next:PageManifest)=>transaction<void>('readwrite',tx=>{tx.objectStore('pending').put({ids,hash:next.hash,revision:next.revision},room);});
  async function refresh(local:PageManifest|null){
    blocked=await transaction<Set<string>>('readwrite',(tx,done)=>{
      const pending=tx.objectStore('pending'),removed=tx.objectStore('removed');
      const read=pending.get(room);
      read.onsuccess=()=>{
        const p=read.result;
        if(p&&local&&(local.hash===p.hash||local.revision>p.revision)){
          const live=new Set(local.entries.map(e=>e.id));
          for(const id of p.ids)if(!live.has(id))removed.put(true,[room,id]);
          pending.delete(room);
        }
        const keys=removed.getAllKeys(IDBKeyRange.bound([room,''],[room,'\uffff']));
        keys.onsuccess=()=>done(new Set(keys.result.map(k=>String((k as IDBValidKey[])[1]))));
      };
    });
  }
  const clear=()=>transaction<void>('readwrite',tx=>{
    tx.objectStore('pending').delete(room);
    tx.objectStore('removed').delete(IDBKeyRange.bound([room],[room,[]]));
  });
  return {prepare,refresh,clear,has:(id:string)=>blocked.has(id),close:()=>db.close()};
}
