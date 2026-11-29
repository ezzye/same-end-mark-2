import type {PageManifest} from '../page-manifest.mjs';
export type ArchiveRoom={page:PageManifest|null;source:string;sizes:Record<string,number>;deleted?:true;ownerDeleted?:true};
type Settings={budget:number;used:number};
type Edit={put(h:string,b:Uint8Array):void;drop(h:string):void;save(r:ArchiveRoom):void};
type Change<T>=(room:ArchiveRoom,settings:Settings,io:Edit)=>T;
export interface ArchiveBackend {
  room(id:string):Promise<ArchiveRoom|undefined>;bytes(id:string,h:string):Promise<Uint8Array|undefined>;
  list():Promise<Settings&{rooms:ArchiveRoom[]}>;budget(n:number):Promise<void>;
  change<T>(id:string,fn:Change<T>,resumeGuest?:()=>boolean):Promise<T>;
  purge(id:string,guest?:boolean):Promise<void>;
}
const empty=():ArchiveRoom=>({source:'',page:null,sizes:{}});
const size=(r:ArchiveRoom)=>Object.values(r.sizes).reduce((a,b)=>a+b,0);
const initial=():Settings=>({used:0,budget:5_000_000_000});
function request<T>(r:IDBRequest<T>){return new Promise<T>((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});}
function completed(tx:IDBTransaction){return new Promise<void>((ok,no)=>{tx.oncomplete=()=>ok();tx.onabort=tx.onerror=()=>no(tx.error??Error('Archive write failed'));});}

let current:Promise<ArchiveBackend>|undefined;
export function openKeptPageBackend():Promise<ArchiveBackend>{
  return current??=connect().catch(error=>{current=undefined;throw error;});
}
async function connect():Promise<ArchiveBackend>{
  const op=indexedDB.open('same-end-kept-pages',1);
  op.onupgradeneeded=()=>{for(const store of ['rooms','bytes','settings'])op.result.createObjectStore(store);};
  const db=await request(op);
  db.onversionchange=()=>{db.close();current=undefined;};
  const read=<T>(store:string,key:IDBValidKey)=>request<T>(db.transaction(store).objectStore(store).get(key));
  return {
    room:id=>read<ArchiveRoom|undefined>('rooms',id),bytes:(id,h)=>read<Uint8Array|undefined>('bytes',[id,h]),
    async list(){
      const tx=db.transaction(['settings','rooms']);
      const [s,rooms]=await Promise.all([request<Settings|undefined>(tx.objectStore('settings').get(1)),request<ArchiveRoom[]>(tx.objectStore('rooms').getAll())]);
      return {...(s??initial()),rooms};
    },
    async budget(n){
      const tx=db.transaction('settings','readwrite'),done=completed(tx),st=tx.objectStore('settings');
      const get=st.get(1);get.onsuccess=()=>st.put({...get.result??initial(),budget:n},1);await done;
    },
    async purge(id,guest=false){
      const tx=db.transaction(['rooms','bytes','settings'],'readwrite'),done=completed(tx);
      const rooms=tx.objectStore('rooms'),settings=tx.objectStore('settings'),bytes=tx.objectStore('bytes');
      const room=rooms.get(id),config=settings.get(1);
      config.onsuccess=()=>{
        const s:Settings=config.result??initial();
        const old:ArchiveRoom=room.result??empty();
        bytes.delete(IDBKeyRange.bound([id],[id,[]]));
        rooms.put({...empty(),deleted:true,...(!guest||old.ownerDeleted?{ownerDeleted:true}:{})},id);
        settings.put({...s,used:s.used-size(old)},1);
      };
      await done;
    },
    async change<T>(id:string,fn:Change<T>,resumeGuest?:()=>boolean){
      const tx=db.transaction(['rooms','bytes','settings'],'readwrite'),done=completed(tx);
      const rooms=tx.objectStore('rooms'),bytes=tx.objectStore('bytes'),settings=tx.objectStore('settings');
      const roomRequest=rooms.get(id),settingsRequest=settings.get(1);
      let result:T,error:unknown;
      // Both reads are queued in order. All writes share the same transaction, also across tabs.
      settingsRequest.onsuccess=()=>{
        try{
          const room:ArchiveRoom=roomRequest.result??empty(),s:Settings=settingsRequest.result??initial();
          if(room.deleted&&(room.ownerDeleted||!resumeGuest?.()))throw Error('This room has been deleted.');
          result=fn(room,s,{put:(h,b)=>{bytes.put(b,[id,h]);},drop:h=>{bytes.delete([id,h]);},
            save:r=>{rooms.put(r,id);settings.put({...s,used:s.used+size(r)-size(room)},1);}});
        }catch(e){error=e;tx.abort();}
      };
      try{await done;}catch(e){throw error??e;}return result!;
    },
  };
}
export function memoryKeptPageBackend():ArchiveBackend {
  const rooms=new Map<string,ArchiveRoom>(),objects=new Map<string,Uint8Array>();
  let settings={used:0,budget:64*1024*1024};
  return {async room(id){return structuredClone(rooms.get(id));},async bytes(id,h){return objects.get(id+h)?.slice();},
    async list(){return {...settings,rooms:[...rooms.values()].map(r=>structuredClone(r))};},async budget(n){settings.budget=n;},
    async purge(id,guest=false){
      const r=rooms.get(id);
      if(r){for(const h of Object.keys(r.sizes))objects.delete(id+h);settings.used-=size(r);}
      rooms.set(id,{...empty(),deleted:true,...(!guest||r?.ownerDeleted?{ownerDeleted:true}:{})});
    },
    async change(id,fn,resumeGuest){
      const old=rooms.get(id)??empty();
      if(old.deleted&&(old.ownerDeleted||!resumeGuest?.()))throw Error('This room has been deleted.');
      return fn(old,settings,{put:(h,b)=>{objects.set(id+h,b.slice());},drop:h=>{objects.delete(id+h);},
        save:r=>{settings={...settings,used:settings.used+size(r)-size(old)};rooms.set(id,structuredClone(r));}});
    }};
}
