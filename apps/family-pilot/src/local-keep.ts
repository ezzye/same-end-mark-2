/** A reader's Keep and Remove choices stay in this browser and are never sent to a peer. */
type Choice='k'|'h';
type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'|'length'|'key'>;
type Rooms=Map<string,Map<string,Choice>>;
const LEGACY='same-end.local-keep.v1',PREFIX='same-end.local-keep.v2:';
const browserStore=()=>{try{return globalThis.localStorage}catch{return undefined}};
const keyFor=(room:string,id:string)=>PREFIX+JSON.stringify([room,id]);
function entryFor(key:string):[string,string]|undefined{
  try{
    const item=JSON.parse(key.slice(PREFIX.length));
    if(Array.isArray(item)&&item.length===2&&item.every(s=>typeof s==='string'))return item as [string,string];
  }catch{/* Ignore an unreadable key. */}
}
function readLegacy(store:Store|undefined):Rooms{
  const rooms:Rooms=new Map();
  try{
    const saved=JSON.parse(store?.getItem(LEGACY)??'null');
    if(saved?.rooms&&typeof saved.rooms==='object')for(const [room,value] of Object.entries(saved.rooms)){
      const row=value as {k?:unknown;h?:unknown}|null;
      const choices=new Map<string,Choice>();
      for(const kind of ['k','h'] as const){
        const ids=row?.[kind];
        if(Array.isArray(ids))for(const id of ids)if(typeof id==='string'&&id.length<=200)choices.set(id,kind);
      }
      if(choices.size)rooms.set(room,choices);
    }
  }catch{/* Ignore damaged legacy data. */}
  return rooms;
}

export function createLocalKeep(getStore:()=>Store|undefined=browserStore){
  let legacy:Rooms=new Map(),saved:Rooms=new Map();
  const listeners=new Set<(external:boolean,room?:string)=>void>();
  function apply(room:string,id:string,choice:Choice|undefined){
    let row=saved.get(room);
    if(choice){
      if(!row){row=new Map();saved.set(room,row);}
      row.set(id,choice);
    }else if(row?.delete(id)&&!row.size)saved.delete(room);
  }
  function fromStore(store:Store,room:string,id:string,key=keyFor(room,id)){
    const value=store.getItem(key);
    if(value==='k'||value==='h')return value;
    if(value!=='-')return legacy.get(room)?.get(id);
  }
  function read(){
    const store=getStore();
    legacy=readLegacy(store);
    saved=new Map([...legacy].map(([room,row])=>[room,new Map(row)]));
    if(!store)return;
    try{
      for(let i=0;i<store.length;i++){
        const key=store.key(i);
        if(!key?.startsWith(PREFIX))continue;
        const entry=entryFor(key);
        if(entry)apply(...entry,fromStore(store,...entry,key));
      }
    }catch{/* The saved choices may be unavailable until storage is accessible again. */}
  }
  read();
  function notify(external:boolean,room?:string){for(const listener of listeners)listener(external,room);}
  function storageChanged(event:StorageEvent){
    const store=getStore(),key=event.key;
    if(!store||event.storageArea!==store)return;
    if(key===LEGACY||key===null){read();notify(true);return;}
    if(!key.startsWith(PREFIX))return;
    const entry=entryFor(key);
    if(!entry)return;
    try{
      // The latest write can already be newer than the queued event.
      apply(...entry,fromStore(store,...entry,key));notify(true,entry[0]);
    }catch{/* Leave the last readable choice in place. */}
  }
  function change(room:string,ids:Iterable<string>,choose:(old:Choice|undefined)=>Choice|undefined){
    let updated=false;
    try{
      const store=getStore();
      if(!store)throw Error('Browser storage is unavailable');
      for(const id of ids){
        const key=keyFor(room,id),old=fromStore(store,room,id,key),next=choose(old);
        if(next!==old){
          // One key per post means writes to different posts cannot overwrite one another.
          if(next)store.setItem(key,next);
          else if(legacy.get(room)?.has(id))store.setItem(key,'-');
          else store.removeItem(key);
        }
        if(saved.get(room)?.get(id)!==next){apply(room,id,next);updated=true;}
      }
    }catch{
      throw Error('This browser could not save the change. Check its storage and try again.');
    }finally{if(updated)notify(false,room);}
  }
  const matching=(room:string,choice:Choice)=>[...saved.get(room)??[]].filter(([,value])=>value===choice).map(([id])=>id);
  return {
    kept:(room:string,id:string)=>saved.get(room)?.get(id)==='k',
    hidden:(room:string,id:string)=>saved.get(room)?.get(id)==='h',
    keptIds:(room:string):readonly string[]=>matching(room,'k'),
    hiddenCount:(room:string)=>matching(room,'h').length,
    keep(room:string,id:string,on:boolean){change(room,[id],old=>old==='h'?old:on?'k':undefined)},
    hide(room:string,id:string){change(room,[id],()=> 'h')},
    restore(room:string){change(room,matching(room,'h'),old=>old==='h'?undefined:old)},
    prune(room:string,onPage:ReadonlySet<string>){
      const removed=[...saved.get(room)?.keys()??[]].filter(id=>!onPage.has(id));
      if(removed.length)change(room,removed,()=>undefined);
    },
    forget(room:string){const ids=saved.get(room)?.keys();if(ids)change(room,[...ids],()=>undefined)},
    onChange(listener:(external:boolean,room?:string)=>void){
      if(!listeners.size)globalThis.addEventListener?.('storage',storageChanged);
      listeners.add(listener);
      return ()=>{listeners.delete(listener);if(!listeners.size)globalThis.removeEventListener?.('storage',storageChanged);};
    },
  };
}
export type LocalKeep=ReturnType<typeof createLocalKeep>;
