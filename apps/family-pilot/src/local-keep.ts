/**
 * What one person chose for their own device: posts to keep a copy of here, and posts taken off this device.
 * It stays in this browser and is never sent anywhere. The page itself belongs to its owner and is not changed.
 */
type Choices={k:string[];h:string[];at:number};
type Saved={rooms:Record<string,Choices>};
type Store=Pick<Storage,'getItem'|'setItem'>;
const KEY='same-end.local-keep.v1',POSTS=400,ROOMS=40;
const ids=(value:unknown)=>Array.isArray(value)?value.filter(id=>typeof id==='string'&&id.length<=200).slice(-POSTS):[];

export function createLocalKeep(getStore:()=>Store|undefined=()=>{try{return globalThis.localStorage}catch{return undefined}},now:()=>number=Date.now){
  let saved:Saved={rooms:{}};
  try{
    const parsed=JSON.parse(getStore()?.getItem(KEY)??'null');
    if(parsed&&typeof parsed.rooms==='object'&&parsed.rooms)for(const [room,row] of Object.entries(parsed.rooms as Record<string,Choices>).slice(0,ROOMS))
      saved.rooms[room]={k:ids(row?.k),h:ids(row?.h),at:Number(row?.at)||0};
  }catch{saved={rooms:{}}}
  const listeners=new Set<()=>void>();
  function write(){
    const rooms=Object.entries(saved.rooms).filter(([,row])=>row.k.length||row.h.length).sort((a,b)=>b[1].at-a[1].at).slice(0,ROOMS);
    saved={rooms:Object.fromEntries(rooms)};
    try{getStore()?.setItem(KEY,JSON.stringify(saved))}catch{/* The choice lasts while this page is open. */}
    for(const listener of listeners)listener();
  }
  const row=(room:string)=>saved.rooms[room]??={k:[],h:[],at:now()};
  const without=(list:string[],id:string)=>list.filter(item=>item!==id);
  return {
    kept:(room:string,id:string)=>!!saved.rooms[room]?.k.includes(id),
    hidden:(room:string,id:string)=>!!saved.rooms[room]?.h.includes(id),
    keptIds:(room:string):readonly string[]=>saved.rooms[room]?.k??[],
    hiddenCount:(room:string)=>saved.rooms[room]?.h.length??0,
    /** Keep, or stop keeping, a copy of one post on this device. */
    keep(room:string,id:string,on:boolean){const r=row(room);r.k=without(r.k,id);if(on)r.k=[...r.k,id].slice(-POSTS);r.at=now();write()},
    /** Take one post off this device. It is no longer kept here either. */
    hide(room:string,id:string){const r=row(room);r.k=without(r.k,id);r.h=[...without(r.h,id),id].slice(-POSTS);r.at=now();write()},
    /** Show again every post this person took off this device. */
    restore(room:string){if(!saved.rooms[room]?.h.length)return;saved.rooms[room].h=[];write()},
    /** The owner's list is the page. A post the owner removed needs no note here. */
    prune(room:string,onPage:ReadonlySet<string>){
      const r=saved.rooms[room];if(!r)return;
      const k=r.k.filter(id=>onPage.has(id)),h=r.h.filter(id=>onPage.has(id));
      if(k.length===r.k.length&&h.length===r.h.length)return;
      r.k=k;r.h=h;write();
    },
    forget(room:string){if(saved.rooms[room]){delete saved.rooms[room];write()}},
    onChange(listener:()=>void){listeners.add(listener);return ()=>{listeners.delete(listener)}},
  };
}
export type LocalKeep=ReturnType<typeof createLocalKeep>;
