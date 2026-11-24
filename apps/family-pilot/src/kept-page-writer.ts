import {PAGE_ENTRY_LIMIT,PAGE_REFERENCE_LIMIT,PAGE_MANIFEST_LIMIT_BYTES,pageContentHash,signPageManifest,type PageEntry,type PageHead,type PageManifest} from '../page-manifest.mjs';
import type {PageStore} from './kept-page-store';
import {encodeStory,type SourcePost} from './kept-page-post';

type Mutation={id:string;kind:'remove'|'keep'|'unkeep'|'session'};
type Context={
  roomId:string;sourceKey:string;privateKey:CryptoKey;signal:AbortSignal;store:PageStore;
  readHead:()=>Promise<PageHead|null>;publish:(m:PageManifest)=>Promise<PageHead>;
  remember:(m:PageManifest)=>Promise<void>;published:(m:PageManifest)=>void;
  groom:{prepare:(ids:string[],m:PageManifest)=>Promise<void>;refresh:(m:PageManifest|null)=>Promise<void>;has:(id:string)=>boolean};
  mediaFailed:(message:string)=>void;now?:()=>number;
};
type Observation={post:SourcePost;sessionId:string;sessionName:string};
const PART_BYTES=256*1024;
const MAX_CLIP_BYTES=32*1024*1024;
function sameHead(a:PageHead|null,b:PageHead){return a?.revision===b.revision&&a.hash===b.hash;}

// Entries already have their canonical timeline order. Drop the oldest unkept
// entries before signing, including when small text posts fill the index first.
export function trimPageIndex(entries:PageEntry[]){
  let count=entries.length,references=0,bytes=0;
  const encoder=new TextEncoder();
  // A proof with the largest supported revision, keys and signature fits in 512 bytes.
  const sizes=entries.map(entry=>{
    references+=entry.assets?.length??0;
    const n=encoder.encode(JSON.stringify(entry)).length+1;bytes+=n;return n;
  });
  const fits=()=>count<=PAGE_ENTRY_LIMIT&&references<=PAGE_REFERENCE_LIMIT&&bytes+512<=PAGE_MANIFEST_LIMIT_BYTES;
  if(fits())return new Set<string>();
  const evict=new Set<string>();
  for(let i=0;i<entries.length&&!fits();i++){
    const e=entries[i];if(e.kept)continue;
    evict.add(e.id);count--;references-=e.assets?.length??0;bytes-=sizes[i];
  }
  if(!fits()||evict.size&&evict.size===entries.filter(e=>!e.kept).length)
    throw Error('Kept posts fill the page index. Unkeep a post to make room.');
  return evict;
}

/** One serial writer across capture, grooming and browser tabs. Only a confirmed head is displayed. */
export function createPageWriter(c:Context) {
  let chain:Promise<unknown>=Promise.resolve();
  const revisions=new Map<string,string>();
  const now=c.now??Date.now;
  const current=()=>c.signal.throwIfAborted();
  async function run<T>(work:()=>Promise<T>) {
    const operation=chain.then(async()=>{
      current();
      if(globalThis.navigator?.locks)return navigator.locks.request('same-end:page:'+c.roomId,{signal:c.signal},async()=>{current();return work()});
      return work();
    });
    chain=operation.catch(()=>{});
    return operation;
  }
  async function confirm(m:PageManifest) {
    current();
    const head=await c.readHead();
    if(!sameHead(head,m)){
      if(!head||head.revision!==m.revision-1||head.hash!==m.previousHash)throw Error('A newer page revision must finish syncing first.');
      current();
      const confirmed=await c.publish(m);
      if(!sameHead(confirmed,m)||confirmed.roomId&&confirmed.roomId!==m.roomId||confirmed.sourceKey&&confirmed.sourceKey!==c.sourceKey)throw Error('The coordinator did not confirm this page revision.');
    }
    current();
    await c.remember(m);
    current();
    c.published(m);
  }
  async function present(){
    const m=await c.store.readPage(c.roomId);
    if(!m)throw Error('The local copy of this page is still being prepared.');
    await c.groom.refresh(m);await confirm(m);
    return m;
  }
  async function stageMedia(p:SourcePost) {
    const parts=await p.media!.read(c.signal);
    const total=parts.reduce((n,b)=>n+b.byteLength,0);
    if(!total||total>MAX_CLIP_BYTES)throw Error('The media is outside this page’s storage range.');
    const assets:string[]=[];
    for(const part of parts)for(let at=0;at<part.length;at+=PART_BYTES){
      current();
      const bytes=part.subarray(at,at+PART_BYTES),hash=await pageContentHash(bytes);
      await c.store.putAsset(c.roomId,hash,bytes);assets.push(hash);
    }
    return assets;
  }
  async function commit(old:PageManifest,entries:PageEntry[],posts:{id:string;bytes:Uint8Array}[],removed:string[]) {
    const sign=(entries:PageEntry[])=>signPageManifest({roomId:c.roomId,previousHash:old.hash,revision:old.revision+1,entries},c.privateKey);
    const trim=trimPageIndex(entries);
    if(trim.size){
      removed.push(...trim);entries=entries.filter(e=>!trim.has(e.id));posts=posts.filter(p=>!trim.has(p.id));
    }
    let next=await sign(entries);
    const plan=await c.store.planPage(c.sourceKey,next,posts);
    if(!plan.fits)throw Error('Kept posts fill the disk budget. Unkeep a post or raise the budget.');
    if(plan.removeIds.length){
      const evicted=new Set(plan.removeIds);
      next=await sign(entries.filter(e=>!evicted.has(e.id)));
      posts=posts.filter(p=>!evicted.has(p.id));removed.push(...evicted);
    }
    current();
    if(removed.length)await c.groom.prepare(removed,next);
    await c.store.commitPage(c.sourceKey,next,posts);
    if(removed.length)await c.groom.refresh(next);
    await confirm(next);
    return next;
  }
  return {
    sync:()=>run(async()=>{await present()}),
    append:(items:Observation[],attachmentId?:string)=>run(async()=>{
      const candidates=items.filter(({post})=>!c.groom.has(post.id)&&revisions.get(post.id)!==post.revision);
      if(!candidates.length&&!attachmentId)return;
      const old=await present(),entries=new Map(old.entries.map(e=>[e.id,e]));
      // An attachment retried after an ambiguous reply gets the same receipt.
      if(attachmentId&&entries.get(attachmentId)?.assets?.length)return true;
      const payloads:{id:string;bytes:Uint8Array}[]=[],seen:SourcePost[]=[],removed:string[]=[];
      let dirty=false;
      for(const {post,sessionId,sessionName} of candidates){
        current();
        if(c.groom.has(post.id))continue;
        const previous=entries.get(post.id);
        if(post.withdrawn){
          if(previous){entries.delete(post.id);dirty=true}
          // A later signed correction may make this post publishable again.
          seen.push(post);continue;
        }
        let assets=previous?.assets;
        if(post.media&&!assets?.length){
          try{assets=await stageMedia(post)}catch(error){
            current();
            if(attachmentId===post.id)continue;
            c.mediaFailed('A media file could not be saved yet. Its original remains in the live feed.');continue;
          }
        }
        const previousBytes=previous?await c.store.readPost(c.roomId,post.id):null;
        const previousSession=previousBytes?JSON.parse(new TextDecoder().decode(previousBytes)).session:undefined;
        const bytes=encodeStory({...post.story,session:previousSession||sessionName,...(post.media?{mime:post.media.mime}:{})});
        const hash=await pageContentHash(bytes);seen.push(post);
        if(previous?.hash===hash)continue;
        entries.set(post.id,{id:post.id,hash,kind:post.kind,kept:previous?.kept??false,
          sessionId:previous?.sessionId??sessionId,createdAtMs:previous?.createdAtMs??post.at??now(),...(assets?.length?{assets}:{})});
        payloads.push({id:post.id,bytes});dirty=true;
      }
      let confirmed=old;
      try{
        if(dirty)confirmed=await commit(old,[...entries.values()].sort((a,b)=>(a.createdAtMs??0)-(b.createdAtMs??0)||a.id.localeCompare(b.id)),payloads,removed);
      }finally{await c.store.discardStaged(c.roomId);}
      for(const p of seen)revisions.set(p.id,p.revision);
      if(attachmentId)return confirmed.entries.some(entry=>entry.id===attachmentId&&!!entry.assets?.length);
    }),
    change:(change:Mutation)=>run(async()=>{
      const old=await present(),selected=old.entries.find(e=>e.id===change.id);
      if(!selected)throw Error('This post has already been removed.');
      const removed:string[]=[];
      const entries=old.entries.flatMap(e=>{
        if(change.kind==='session'?selected.sessionId!==null&&e.sessionId===selected.sessionId:change.kind==='remove'&&e.id===change.id){removed.push(e.id);return []}
        return [e.id===change.id&&(change.kind==='keep'||change.kind==='unkeep')?{...e,kept:change.kind==='keep'}:e];
      });
      await commit(old,entries,[],removed);
    }),
    enforceBudget:()=>run(async()=>{const old=await present();const result=await c.store.planPage(c.sourceKey,old,[]);if(result.removeIds.length||!result.fits)await commit(old,old.entries,[],[])}),
  };
}
export type PageWriter=ReturnType<typeof createPageWriter>;
