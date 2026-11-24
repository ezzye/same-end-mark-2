import {parseShortPageLink} from './public-room-link';
import {SAVED_POST,validSharedPost} from './shared-post-reference';
import {pageContentHash,type PageEntry} from '../page-manifest.mjs';
import type {PageStory} from './kept-page-post';
import {safeOutboundCaption} from './outbound-safe';

export const savedReference=(roomId:string,id:string)=>pageContentHash(['same-end-saved-post/1',roomId,id]).then(hash=>'saved:'+hash);
/** Convert an already validated live selection while the originating post identity is known. */
export async function savedReferenceForLive(room:string,ref:string){
  if(!validSharedPost(ref))throw Error('Invalid post reference');
  if(ref.startsWith('saved:'))return ref;
  const [type,id]=ref.split(':');
  const prefix=type==='clip'||type==='clip2'?'clip':type==='ai'?'commentary':type==='still'?'photo':null;
  return savedReference(room,prefix?prefix+':'+id:ref);
}
export async function findSavedPost(room:string,entries:readonly PageEntry[],ref:string,current:()=>boolean){
  if(!SAVED_POST.test(ref))return;
  let match:string|undefined;
  for(let end=entries.length;end>0&&current();end-=64){
    const batch=entries.slice(Math.max(0,end-64),end);
    const refs=await Promise.all(batch.map(e=>savedReference(room,e.id)));
    for(const [index,full] of refs.entries()){
      if(!full.startsWith(ref))continue;
      if(full===ref)return current()?batch[index].id:undefined;
      if(match!==undefined)return;
      match=batch[index].id;
    }
  }
  return current()?match:undefined;
}
export function savedCaption(entry:PageEntry,story:PageStory,ownWords:boolean){
  if(['text','chat','reply'].includes(entry.kind)&&!ownWords)return 'Open this post on Same End.';
  const text=[story.title,story.text].filter(Boolean).join('\n\n').trim();
  if(!text||!safeOutboundCaption(text))return 'Open this post on Same End.';
  for(const [link] of text.matchAll(/https?:\/\/[^\s<>]+/gi)){
    try{
      const url=new URL(link);
      if(url.username||url.password)return 'Open this post on Same End.';
    }catch{/* Leave ordinary text unchanged when it is not a URL. */}
  }
  return Array.from(text).slice(0,1400).join('');
}
/** Accept only the link made by the room's ordinary sharing service, with the intended room and exact post. */
export function checkedSavedLink(raw:string,origin:string,room:string,ref:string){
  const url=new URL(raw),short=parseShortPageLink(url.hash);
  if(url.origin!==origin||url.pathname!=='/'||url.search||url.username||url.password||!['https:','http:'].includes(url.protocol)||
    short?.roomId!==room||!short.post||!ref.startsWith(short.post))
    throw Error('The share link does not match this saved post.');
  return url.href;
}
/** The post's file, rebuilt from parts that each match the signed list. `current` stops a read for a post that has gone. */
export async function savedFile(entry:PageEntry,story:PageStory,read:(hash:string)=>Promise<Uint8Array|null>,permitted:()=>boolean){
  if(!story.mime||!entry.assets?.length)throw Error('This post has no file.');
  const parts:ArrayBuffer[]=[];let total=0;
  for(const hash of entry.assets){
    if(!permitted())throw Error('File sharing is unavailable for this post.');
    const bytes=await read(hash);
    if(!bytes||await pageContentHash(bytes)!==hash)throw Error('A verified copy of the file is unavailable.');
    total+=bytes.length;if(total>32*1024*1024)throw Error('The file is too large.');
    parts.push(new Uint8Array(bytes).buffer);
  }
  if(!permitted())throw Error('File sharing is unavailable for this post.');
  const ext=story.mime==='video/mp4'?'mp4':story.mime==='image/jpeg'?'jpg':'m4a';
  return new File(parts,'same-end-post.'+ext,{type:story.mime});
}
