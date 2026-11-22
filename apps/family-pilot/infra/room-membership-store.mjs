import {isDeepStrictEqual} from 'node:util';

// Overflow records use ordinary table keys and the room's existing CAS. Each
// page holds at most 32 records, including inventories of up to 64 hashes per
// member. The room stores page counts and still carries its inline host for
// consumers that only need to verify host authority.
const PAGE_SIZE=32;
const READ_BATCH=16;
// DynamoDB may hold expired rows after a persistent room starts a new epoch.
// Namespace new overflow records so those rows cannot block a new page write.
const pageKey=(room,kind,page)=>`ROOM-PAGE#${room.roomId}#${kind}#${room.membershipStorageEpoch===undefined?'':`${room.membershipStorageEpoch}#`}${page}`;
const kinds=['members','bindings','requests'];
const view=(room,kind)=>{
 if(kind==='members')return room.members;
 if(kind==='bindings')return room.memberBindings?.records;
 if(room.directoryRequests)return Object.fromEntries(room.directoryRequests.map(request=>[request.id,request]));
};

export function makeRoomMembershipStore(store){
 async function get(key,id){
  for(let attempt=0;attempt<8;attempt++){
   const item=await store.get(key);
   if(item?.data?.roomId!==id)return null;
   const counts=item.data.membershipStorage;
   if(!counts)return item;
   const pages={members:[],bindings:[],requests:[]};
   for(const kind of kinds){
    for(let i=0;i<(counts[kind]??0);i+=READ_BATCH){
     const end=Math.min(counts[kind],i+READ_BATCH);
     const rows=await Promise.all(Array.from({length:end-i},(_,offset)=>store.get(pageKey(item.data,kind,i+offset))));
     pages[kind].push(...rows);
    }
   }
   // Any change to a page transacts with the root. A second strongly
   // consistent root read prevents exposing a mix of membership revisions.
   const current=await store.get(key);
   if(current?.version!==item.version||current.data.roomId!==id)continue;
   if(kinds.some(kind=>pages[kind].some(page=>!page)))throw Error('Room membership storage unavailable');
   for(const kind of kinds){
    if(kind==='requests')for(const page of pages[kind])item.data.directoryRequests.push(...Object.values(page.data));
    else for(const page of pages[kind])Object.assign(view(item.data,kind),page.data);
   }
   return {...item,pages};
  }
  throw Error('Concurrent room read');
 }

 function split(item,room){
  const counts={},writes=[],root={...room,participantCount:Object.values(room.members).filter(m=>m.ready).length};
  for(const kind of kinds){
   const records=view(room,kind);
   if(!records)continue;
   const prior=item?.pages?.[kind]??[],locations=new Map();
   for(const [page,row] of prior.entries())for(const id of Object.keys(row.data))locations.set(id,page);
   const pages=prior.map(()=>({})),inline={};
   const entries=Object.entries(records);
   if(kind==='members')entries.sort(([,a],[,b])=>Number(b.role==='host')-Number(a.role==='host'));
   let inlineSize=0,free=0;
   const perPage=kind==='bindings'?128:PAGE_SIZE;
   // Preserve existing page locations. Empty pages are reused after leaves.
   for(const [id,record] of entries){
    if(record.role==='host'&&kind==='members'){inline[id]=record;inlineSize++;continue;}
    const page=locations.get(id);
    if(page!==undefined)pages[page][id]=record;
   }
   for(const [id,record] of entries){
    if(Object.hasOwn(inline,id)||locations.has(id))continue;
    if(inlineSize<perPage){inline[id]=record;inlineSize++;continue;}
    while(pages[free]&&Object.keys(pages[free]).length>=perPage)free++;
    (pages[free]??={})[id]=record;
   }
   if(kind==='members')root.members=inline;
   else if(kind==='bindings')root.memberBindings={...room.memberBindings,records:inline};
   else root.directoryRequests=Object.values(inline);
   if(!pages.length)continue;
   counts[kind]=pages.length;
   for(const [page,data] of pages.entries()){
    if(isDeepStrictEqual(data,prior[page]?.data))continue;
    writes.push({key:pageKey(room,kind,page),expected:prior[page]?.version,data,expiresAtMs:room.expiresAtMs});
   }
  }
  if(Object.keys(counts).length)root.membershipStorage=counts;
  return {root,writes};
 }
 return {get,split};
}
