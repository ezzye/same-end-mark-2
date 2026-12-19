import type {PageManifest} from '../page-manifest.mjs';
import {pageContentHash} from '../page-manifest.mjs';
import type {PageStore} from './kept-page-store';

export type RoomCopy={head:string;total:number;saved:number;paused?:true};
export function readReceipt(m:RoomCopy):RoomCopy|undefined{
 if(typeof m.head!=='string'||!/^[0-9a-f]{64}$/.test(m.head)||!Number.isSafeInteger(m.total)||m.total<0||
    !Number.isSafeInteger(m.saved)||m.saved<0||m.saved>m.total||m.paused!==undefined&&m.paused!==true)return;
 return {head:m.head,total:m.total,saved:m.saved,...(m.paused?{paused:true}:{})};
}
export const completeCopy=(copy:RoomCopy|undefined)=>!!copy&&!copy.paused&&copy.saved===copy.total;

export const copyStatus=(copy:RoomCopy,visitor=false)=>copy.paused?'Sharing paused':completeCopy(copy)?
 (copy.total?(visitor?'Ready':'Online')+' · '+copy.total+' saved':'Online · No posts yet'):'Saving '+copy.saved+' of '+copy.total;

// A signed list alone is not a complete copy. Check each post and all of its
// files against the stored hashes. Reuse checks only for immutable content
// still present on this connection. Never acknowledge an older page.
export function checkRoomCopy(store:PageStore){
 const verified=new Set<string>();
 return async (page:PageManifest,current:()=>boolean,hidden:(id:string)=>boolean):Promise<RoomCopy|undefined>=>{
  const {roomId,entries,hash:head}=page;
  if(!current())return;
  const local=await store.readPage(roomId);
  if(!current()||local?.hash!==head)return;
  const held=await store.heldContent(roomId);
  for(const hash of verified)if(!held.has(hash))verified.delete(hash);
  let saved=0;
  for(const entry of entries){
   if(!current())return;
   if(hidden(entry.id))continue;
   const hashes=[entry.hash,...(entry.assets??[])];
   if(!hashes.every(h=>held.has(h)))continue;
   for(const h of hashes){
    if(verified.has(h))continue;
    if(!current())return;
    if(store.verifyPart){
     if(!await store.verifyPart(roomId,h))throw Error('A saved file is missing.');
    }else{
     const data=h===entry.hash?await store.readPost(roomId,entry.id):await store.readAsset(roomId,h);
     if(!data||await pageContentHash(data)!==h)throw Error('Check the saved files on this device.');
    }
    verified.add(h);
   }
   saved++;
  }
  if(!current())return;
  return {head,total:entries.length,saved};
 };
}
