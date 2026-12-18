import {pageContentHash,verifyPageManifest,type PageManifest,type PageHead} from '../page-manifest.mjs';
import {openKeptPageBackend,memoryKeptPageBackend,type ArchiveBackend,type ArchiveRoom} from './kept-page-replica-backend';

export type PostBytes={id:string;bytes:Uint8Array};
export type ArchiveStatus={budgetBytes:number;usedBytes:number;freeBytes:number;rooms:{roomId:string;sourceKey:string;revision:number;manifestHash:string}[]};
export interface KeptPageStore {
  status():Promise<ArchiveStatus>; setBudget(bytes:number):Promise<ArchiveStatus>;
  readPage(roomId:string):Promise<PageManifest|null>; readPost(roomId:string,id:string):Promise<Uint8Array|null>;
  readAsset(roomId:string,hash:string):Promise<Uint8Array|null>; putAsset(roomId:string,hash:string,bytes:Uint8Array):Promise<unknown>;
  prepareReplica(source:string,page:PageManifest,head:PageHead):Promise<unknown>;
  hasContent(roomId:string,hash:string):Promise<boolean>;
  /** Read a part already named by a verified page and check its content hash. */
  verifyPart?(roomId:string,hash:string):Promise<boolean>;
  /** The hashes of the current page's posts and files that this device holds. */
  heldContent(roomId:string,hashes?:readonly string[]):Promise<Set<string>>;
  putReplicaContent(roomId:string,headHash:string,hash:string,bytes:Uint8Array,preserveExisting?:boolean,requestedKeep?:boolean):Promise<unknown>;
  discardStaged(roomId:string):Promise<unknown>;
  /** Removes a page and everything held for it from this device. */
  purgeRoom(roomId:string):Promise<unknown>;
  /** A browser reader's current pins and removed hashes. Other copies do not opt in to eviction or local removal. */
  protect?(roomId:string,hashes:readonly string[],removed?:readonly string[],current?:()=>boolean):void;
  /** Takes the named files off this device. The page is unchanged, and other people keep their copies. Browser copies only. */
  dropContent?(roomId:string,hashes:readonly string[]):Promise<unknown>;
  /** After the limit is lowered: drops the oldest files nobody asked to keep here until this device is within it. Browser copies only. */
  fit?(roomId:string):Promise<unknown>;
  commitPage(source:string,page:PageManifest,posts?:PostBytes[],expected?:PageHead):Promise<unknown>;
  planPage(source:string,page:PageManifest,posts?:PostBytes[]):Promise<{removeIds:string[];fits:boolean}>;
}
const assetLimit=32*1024*1024, metaLimit=16*1024*1024;
const roomValid=(s:string)=>typeof s==='string' && /^[A-Za-z0-9_-]{21}[AQgw]$/.test(s);
const empty=():ArchiveRoom=>({source:'',page:null,sizes:{}});
const refs=(e:PageManifest['entries'][number])=>[e.hash,...(e.assets??[])];
const size=(room:ArchiveRoom)=>Object.values(room.sizes).reduce((a,b)=>a+b,0);
function plan(entries:PageManifest['entries'],sizes:Record<string,number>,limit:number) {
  const counts=new Map<string,number>();
  for(const e of entries)for(const h of refs(e))counts.set(h,(counts.get(h)??0)+1);
  let total=0;
  for(const h of counts.keys()){if(!sizes[h])throw Error('Content named by the page is missing');total+=sizes[h];}
  const removeIds:string[]=[], unkept=entries.filter(e=>!e.kept);
  const media=(e:typeof entries[number])=>Boolean(e.assets?.length)||/(?:clip|photo|still|video|audio|picture|image)/.test(e.kind);
  for(const e of [...unkept.filter(media),...unkept.filter(e=>!media(e))]) {
    if(total<=limit)break;
    removeIds.push(e.id);
    for(const h of refs(e)){const n=counts.get(h)!-1;counts.set(h,n);if(!n)total-=sizes[h];}
  }
  return {removeIds,fits:total<=limit};
}
/**
 * The files a reader's device gives up to make room, in order: files of the oldest posts first, posts the
 * owner marked Keep after the rest, words last, and never a file this person asked to keep here.
 */
export function readerVictims(page:PageManifest,sizes:Record<string,number>,kept:ReadonlySet<string>){
  const words=new Set(page.entries.map(e=>e.hash)),seen=new Set<string>(),order:string[]=[];
  const ownerKept=new Set(page.entries.filter(e=>e.kept).flatMap(e=>e.assets??[]));
  const take=(hashes:readonly string[])=>{for(const h of hashes)if(sizes[h]&&!kept.has(h)&&!seen.has(h)){seen.add(h);order.push(h);}};
  for(const e of page.entries)if(!e.kept)take((e.assets??[]).filter(h=>!words.has(h)&&!ownerKept.has(h)));
  for(const e of page.entries)if(e.kept)take((e.assets??[]).filter(h=>!words.has(h)));
  take(Object.keys(sizes).filter(h=>!words.has(h)));
  for(const e of page.entries)take([e.hash]);
  return order;
}
function browserArchive(back:ArchiveBackend,transient=false,resumeGuest?:()=>boolean):KeptPageStore {
  const readerChoices=new Map<string,{kept:Set<string>;removed:Set<string>;current:()=>boolean}>();
  const check=async(bytes:Uint8Array,hash:string,limit:number)=>{
    if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>limit||await pageContentHash(bytes)!==hash)throw Error('Page content hash mismatch');
  };
  async function readPage(room:string){
    const record=await back.room(room);
    if(!record?.page)return null;
    if(record.page.roomId!==room||!await verifyPageManifest(record.page,record.source))throw Error('Local page signature is invalid');
    return record.page;
  }
  async function read(room:string,hash:string) {
    const bytes=await back.bytes(room,hash);
    if(!bytes)return null;
    await check(bytes,hash,assetLimit);
    return bytes;
  }
  async function candidate(source:string,page:PageManifest,posts:PostBytes[],commit:boolean,expected?:PageHead){
    if(!await verifyPageManifest(page,source,expected))throw Error('Invalid signed page');
    const entries=new Map(page.entries.map(e=>[e.id,e])), supplied=new Map<string,Uint8Array>();
    let batch=0;
    for(const post of posts){
      const e=entries.get(post.id);
      if(!e)throw Error('Post is absent from the page');
      await check(post.bytes,e.hash,metaLimit);
      batch+=post.bytes.length;
      if(batch>metaLimit)throw Error('Post batch too large');
      supplied.set(e.hash,post.bytes);
    }
    return back.change(page.roomId,(room,settings,io)=>{
      const old=room.page;
      if(old && (room.source!==source || (old.hash!==page.hash &&
        (page.revision<=old.revision || (page.revision===old.revision+1 ? page.previousHash!==old.hash : !expected)))))throw Error('This page would replace a different or newer revision');
      const sizes={...room.sizes};
      for(const [h,b] of supplied)sizes[h]=b.length;
      const result=plan(page.entries,sizes,settings.budget-(settings.used-size(room)));
      if(!commit)return result;
      if(!result.fits||result.removeIds.length)throw Error('The signed page exceeds the disk budget');
      const wanted=new Set(page.entries.flatMap(refs)), next=empty();next.source=source;next.page=page;
      for(const h of wanted)next.sizes[h]=sizes[h];
      for(const h of Object.keys(room.sizes))if(!wanted.has(h))io.drop(h);
      for(const [h,b] of supplied)io.put(h,b);
      io.save(next);return result;
    });
  }
  const status=async()=>{
    const {rooms,budget,used}=await back.list();
    return {budgetBytes:budget,usedBytes:used,freeBytes:Math.max(0,budget-used),rooms:rooms.flatMap(r=>r.page?[{
      roomId:r.page.roomId,sourceKey:r.source,revision:r.page.revision,manifestHash:r.page.hash}]:[])};
  };
  return {status,async setBudget(n){if(!Number.isSafeInteger(n)||n<1||n>1e15)throw Error('Invalid budget');await back.budget(n);return status();},
    readPage,async readPost(room,id){const page=await readPage(room),e=page?.entries.find(e=>e.id===id);return e?read(room,e.hash):null;},
    async readAsset(room,h){const page=await readPage(room);return page?.entries.some(e=>e.assets?.includes(h))?read(room,h):null;},
    async putAsset(room,h,bytes){
      if(!roomValid(room))throw Error('Invalid room');
      await check(bytes,h,assetLimit);
      return back.change(room,(r,s,io)=>{
        if(r.sizes[h])return;
        if(s.used+bytes.length>s.budget+assetLimit)throw Error('Archive staging space is full');
        io.put(h,bytes);io.save({...r,sizes:{...r.sizes,[h]:bytes.length}});
      });
    },
    async prepareReplica(source,page,head){
      if(!head||!await verifyPageManifest(page,source,head))throw Error('Unconfirmed page');
      const wanted=new Set(page.entries.flatMap(refs));
      return back.change(page.roomId,(r,_settings,io)=>{
        const old=r.page;
        if(old?.hash===page.hash)return;
        if(old&&(r.source!==source||page.revision<=old.revision||(page.revision===old.revision+1&&old.hash!==page.previousHash)))throw Error('Conflicting page revision');
        const sizes={...r.sizes};
        for(const hash of Object.keys(sizes))if(!wanted.has(hash)){io.drop(hash);delete sizes[hash];}
        io.save({source,page,sizes});
      },resumeGuest);
    },
    async heldContent(room,hashes){
      const record=await back.room(room),held=new Set<string>();
      if(!record?.page)return held;
      const requested=hashes&&new Set(hashes);
      for(const entry of record.page.entries)for(const hash of refs(entry)){
        if(record.sizes[hash]&&(!requested||requested.has(hash)))held.add(hash);
      }
      return held;
    },
    async verifyPart(room,hash){return !!await read(room,hash);},
    async hasContent(room,hash){
      const r=await back.room(room);
      return !!r?.sizes[hash] && !!r.page?.entries.some(e=>e.hash===hash||e.assets?.includes(hash));
    },
    async putReplicaContent(room,headHash,h,bytes,preserveExisting=false,requestedKeep=false){
      await check(bytes,h,assetLimit);
      return back.change(room,(r,s,io)=>{
        if(!r.page||r.page.hash!==headHash||!r.page.entries.some(e=>e.hash===h||e.assets?.includes(h)))throw Error('Page membership changed');
        const reader=readerChoices.get(room);
        if((requestedKeep&&!reader?.kept.has(h))||(reader&&(!reader.current()||reader.removed.has(h))))throw Error('The reader no longer wants this content');
        if(r.sizes[h])return;
        const sizes={...r.sizes}, victims:string[]=[];
        let need=s.used+bytes.length-s.budget;
        if(need>0&&!preserveExisting){
          const metadata=new Set(r.page.entries.map(e=>e.hash));
          const keys=Object.keys(sizes);
          const candidates=reader?readerVictims(r.page,sizes,reader.kept)
            :transient?[...keys.filter(k=>!metadata.has(k)),...keys.filter(k=>metadata.has(k))]:[];
          for(const victim of candidates){
            victims.push(victim);need-=sizes[victim];if(need<=0)break;
          }
        }
        if(need>0)throw Error('Replica budget is full');
        for(const victim of victims){io.drop(victim);delete sizes[victim];}
        io.put(h,bytes);io.save({...r,sizes:{...sizes,[h]:bytes.length}});
      });
    },
    purgeRoom:room=>{if(!roomValid(room))throw Error('Invalid room');readerChoices.delete(room);return back.purge(room);},
    protect(room,hashes,removed=[],current=()=>true){
      if(!roomValid(room))throw Error('Invalid room');
      readerChoices.set(room,{kept:new Set(hashes),removed:new Set(removed),current});
    },
    async dropContent(room,hashes){
      if(!roomValid(room))throw Error('Invalid room');
      return back.change(room,(r,_s,io)=>{
        const reader=readerChoices.get(room);
        if(!reader?.current())return;
        const sizes={...r.sizes};let changed=false;
        for(const h of new Set(hashes))if(sizes[h]&&reader.removed.has(h)&&!reader.kept.has(h)){io.drop(h);delete sizes[h];changed=true;}
        if(changed)io.save({...r,sizes});
      });
    },
    async fit(room){
      if(!roomValid(room))throw Error('Invalid room');
      return back.change(room,(r,s,io)=>{
        let over=s.used-s.budget;
        const reader=readerChoices.get(room);
        if(over<=0||!r.page||!reader?.current())return;
        const sizes={...r.sizes};
        for(const victim of readerVictims(r.page,sizes,reader.kept)){
          io.drop(victim);over-=sizes[victim];delete sizes[victim];if(over<=0)break;
        }
        io.save({...r,sizes});
      });
    },
    async discardStaged(room) {
      return back.change(room,(r,_s,io)=>{
        const keep=new Set(r.page?.entries.flatMap(refs)),sizes={...r.sizes};
        for(const h of Object.keys(sizes))if(!keep.has(h)){io.drop(h);delete sizes[h];}
        io.save({...r,sizes});
      });
    },
    planPage:(s,p,b=[])=>candidate(s,p,b,false),commitPage:(s,p,b=[],head)=>candidate(s,p,b,true,head)};
}
export async function openKeptPageStore(resumeGuest?:()=>boolean):Promise<KeptPageStore>{
  type NativeStore=Omit<KeptPageStore,'heldContent'|'purgeRoom'>&{purgeRoom?:(room:string)=>Promise<unknown>;heldContent?:(room:string,hashes?:readonly string[])=>Promise<string[]>};
  const native=(globalThis as typeof globalThis & {sameEndKeeper?:NativeStore}).sameEndKeeper;
  if(!native)return browserArchive(await openKeptPageBackend(),false,resumeGuest);
  return {...native,
    purgeRoom:room=>native.purgeRoom?native.purgeRoom(room):Promise.reject(Error('Update the Same End app to clear this page from its disk.')),
    async heldContent(room,hashes){
    if(native.heldContent)return new Set(await native.heldContent(room,hashes));
    // Older installed keepers expose only a single-hash index lookup.
    const requested=new Set(hashes??(await native.readPage(room))?.entries.flatMap(refs));
    const held=new Set<string>();
    for(const hash of requested)if(await native.hasContent(room,hash))held.add(hash);
    return held;
  }};
}
export function createMemoryKeptPageStore():KeptPageStore{return browserArchive(memoryKeptPageBackend(),true);}
