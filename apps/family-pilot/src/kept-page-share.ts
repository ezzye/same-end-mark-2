import {parseShortPageLink} from './public-room-link';
import {SAVED_POST,validSharedPost} from './shared-post-reference';
import {pageContentHash,type PageEntry} from '../page-manifest.mjs';
import type {PageStory} from './kept-page-post';
import {safeOutboundCaption} from './outbound-safe';
import {privateVideoCopy,privateVideoHandoff} from './private-video-share';
import {attachSocialShare} from './social-share';
import {startShareDownload} from './share-download';

export type SavedShareHooks={
  postLink:(roomId:string,ref:string,signal:AbortSignal)=>Promise<string>;
  archiveExportAllowed:(entry:PageEntry)=>boolean;
  /** The owner sends their own video privately without the outside-sharing switch: pressing Send video is the choice. */
  archiveSendAllowed:(entry:PageEntry)=>boolean;
  archiveOwnWords:(entry:PageEntry)=>boolean;
  archiveSharedTarget:()=>{reference?:string;canScroll:()=>boolean};
};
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
type Context=SavedShareHooks & {roomId:string;read:(hash:string)=>Promise<Uint8Array|null>;current:(entry:PageEntry)=>boolean};
const el=<T extends keyof HTMLElementTagNameMap>(tag:T,text='')=>{const n=document.createElement(tag);n.textContent=text;return n;};
export function savedPostShare(c:Context){
  let stop:(()=>void)|undefined;
  function open(entry:PageEntry,story:PageStory,fileOnly=false){
    stop?.();
    if(!c.current(entry)||fileOnly&&(!c.archiveSendAllowed(entry)||story.mime!=='video/mp4'))return;
    const abort=new AbortController(),dialog=el('dialog');dialog.className='selected-share';
    const title=el('h2',fileOnly?'Send video privately':'Share saved post');dialog.setAttribute('aria-label',title.textContent!);
    const full=el('p'),status=el('p','Preparing…'),controls=el('div'),close=el('button','Close');close.type='button';status.setAttribute('role','status');
    dialog.append(title,full,status,controls,close);document.body.append(dialog);
    let file:File|undefined;
    const current=()=>!abort.signal.aborted&&c.current(entry);
    const permission=()=>current()&&(fileOnly?c.archiveSendAllowed(entry):c.archiveExportAllowed(entry));
    const canUse=()=>current()&&(!file||permission());
    const kind=()=>fileOnly?'video':story.mime==='image/jpeg'?'image':story.mime==='audio/mp4'?'audio':undefined;
    const social=attachSocialShare({dialog,full,status,manualOpen:false,file:()=>file,fileKey:()=>entry.hash,mediaKind:kind,valid:canUse,before:close});
    const dispose=()=>{abort.abort();social.clear();dialog.remove();if(stop===dispose)stop=undefined;};stop=dispose;
    close.onclick=()=>dialog.close();dialog.addEventListener('close',dispose,{once:true});dialog.showModal();
    function button(label:string,act:()=>void){const b=el('button',label);b.type='button';b.onclick=()=>{if(canUse())act();else status.textContent='Sharing is unavailable for this post.';};controls.append(b);}
    function fileControls(){
      if(!file)return;
      const payload=fileOnly?privateVideoHandoff('video',file,''):{files:[file],text:full.textContent??''};
      if(navigator.canShare?.(payload))button('Share file',()=>{void navigator.share(payload).catch(e=>{if(e.name!=='AbortError')status.textContent='Download the file and attach it in your app.';});});
      button(fileOnly?'Download video':'Download media',()=>{if(!startShareDownload(file!))status.textContent='The file could not be downloaded.';});
    }
    async function prepare(){
      if(fileOnly){
        file=await savedFile(entry,story,c.read,permission);if(!permission())return;
        status.textContent=privateVideoCopy.ready;fileControls();social.show();return;
      }
      const ref=await savedReference(c.roomId,entry.id);
      if(!current())return;
      const link=checkedSavedLink(await c.postLink(c.roomId,ref,abort.signal),location.origin,c.roomId,ref);
      if(!current())return;
      const words=savedCaption(entry,story,c.archiveOwnWords(entry));full.textContent=words+'\n\n'+link;
      status.textContent='Anyone with this link can open the shared page.';
      button('Copy post link',()=>{void navigator.clipboard.writeText(link).then(()=>status.textContent='Post link copied.',()=>status.textContent='Select and copy the link above.');});
      if(navigator.share)button('Share post link',()=>{void navigator.share({text:words,url:link}).catch(e=>{if(e.name!=='AbortError')status.textContent='Copy the post link above.';});});
      if(story.mime&&story.mime!=='video/mp4'&&entry.assets?.length&&permission()){
        const prepareFile=el('button',story.mime==='image/jpeg'?'Include photo':'Include audio');prepareFile.type='button';
        prepareFile.onclick=async()=>{prepareFile.disabled=true;try{file=await savedFile(entry,story,c.read,permission);if(!permission())return;prepareFile.remove();fileControls();social.show();}
          catch(e){status.textContent=(e as Error).message;prepareFile.disabled=false;}};
        controls.append(prepareFile);
      }
      social.show();
    }
    void prepare().catch(e=>{if(current())status.textContent=e.message||'Could not prepare this post.';});
  }
  return {open,close:()=>stop?.()};
}
