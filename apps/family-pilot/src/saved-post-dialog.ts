import type {PageEntry} from '../page-manifest.mjs';
import type {PageStory} from './kept-page-post';
import {checkedSavedLink,savedCaption,savedFile,savedReference} from './kept-page-share';
import {privateVideoHandoff} from './private-video-share';
import {startShareDownload} from './share-download';
import {attachSocialShare} from './social-share';

type Media='image'|'audio'|'video';
export type SavedShareHooks={
  postLink:(roomId:string,ref:string,signal:AbortSignal)=>Promise<string>;
  archiveOwnWords:(entry:PageEntry)=>boolean;
  archiveSharedTarget:()=>{reference?:string;canScroll:()=>boolean};
};
type Context=SavedShareHooks & {roomId:string;read:(hash:string)=>Promise<Uint8Array|null>;current:(entry:PageEntry)=>boolean;
  /** The row of sites for a laptop, and the sound-to-video step. Both have working defaults; a test supplies its own. */
  sites?:typeof attachSocialShare;soundVideo?:(sound:File,signal:AbortSignal)=>Promise<File>;
};
const makeSoundVideo=async(sound:File,signal:AbortSignal)=>(await import('./audio-share-video')).createAudioShareVideo(sound,signal);

export const savedShareCopy={
  title:'Share post',titleVideo:'Send video',
  noun:{image:'picture',audio:'sound',video:'video'},
  getting:(media:Media)=>`Getting the ${savedShareCopy.noun[media]}…`,
  converting:'Making a video of the sound, so more apps accept it…',
  share:{image:'Share picture',audio:'Share sound',video:'Send video'},
  shareSoundFile:'Share sound file',
  shareLink:'Share',
  download:(media:Media)=>`Download ${savedShareCopy.noun[media]}`,
  copy:'Copy words and link',copied:'Copied.',copyFailed:'Select the words above and copy them.',
  readyShare:(media:Media)=>media==='video'
    ?'Ready. Send video hands it to the app and person you choose. It goes on its own, with no link.'
    :`Ready. Share ${savedShareCopy.noun[media]} opens your apps with the ${savedShareCopy.noun[media]} and the words attached.`,
  readyDownload:(media:Media)=>`Ready. Download the ${savedShareCopy.noun[media]}, then attach it in the app you choose.`,
  readyWords:'Anyone with this link can open the shared page.',
  noLink:'The room link is not available, so this goes without one.',
  noFile:(media:Media,why:string)=>`The ${savedShareCopy.noun[media]} is not on this device yet. ${why}`,
  handed:'Choose the app. If it leaves the words out, use Copy words and link and paste them.',
  shareFailed:(media:Media)=>`This device could not share the ${savedShareCopy.noun[media]}. Download it and attach it in your app.`,
  downloadFailed:'The file could not be downloaded.',
  gone:'This post is no longer on the page.',
} as const;

const mediaOf=(entry:PageEntry,story:PageStory):Media|undefined=>!entry.assets?.length?undefined:
  story.mime==='image/jpeg'?'image':story.mime==='audio/mp4'?'audio':story.mime==='video/mp4'?'video':undefined;
const el=<T extends keyof HTMLElementTagNameMap>(tag:T,words='')=>{const node=document.createElement(tag);node.textContent=words;return node;};

/**
 * The share dialog for a post on a lasting page, for the owner and for readers alike.
 *
 * It prepares everything before offering anything, so each button works on the press: the words and link, and the
 * post's picture or sound. On a phone the first button opens the device's share sheet with the file attached. On a
 * laptop the file downloads and the sites open with the words. A video is only ever sent on its own (ADR-090):
 * Share on a video post carries words and link, and Send video carries the file alone.
 */
export function savedPostShare(c:Context){
  let stop:(()=>void)|undefined;
  function open(entry:PageEntry,story:PageStory,videoOnly=false){
    stop?.();
    const held=mediaOf(entry,story);
    if(!c.current(entry)||videoOnly&&held!=='video')return;
    const media=videoOnly?'video':held==='video'?undefined:held;
    const abort=new AbortController(),current=()=>!abort.signal.aborted&&c.current(entry);

    const dialog=el('dialog'),title=el('h2',videoOnly?savedShareCopy.titleVideo:savedShareCopy.title);
    const words=el('p'),status=el('p',media?savedShareCopy.getting(media):'Preparing…'),actions=el('div'),close=el('button','Close');
    dialog.className='selected-share';dialog.setAttribute('aria-label',title.textContent!);
    words.dataset.shareCaption='';status.setAttribute('role','status');actions.className='share-actions';close.type='button';
    dialog.append(title,words,status,actions,close);document.body.append(dialog);
    let file:File|undefined;
    const sites=(c.sites??attachSocialShare)({dialog,full:words,status,manualOpen:false,file:()=>file,fileKey:()=>entry.hash,mediaKind:()=>media,valid:current,before:close});
    const dispose=()=>{abort.abort();sites.clear();dialog.remove();if(stop===dispose)stop=undefined;};
    stop=dispose;
    close.onclick=()=>dialog.close();
    dialog.addEventListener('close',dispose,{once:true});
    dialog.showModal();

    function action(label:string,run:()=>void,primary=false){
      const button=el('button',label);
      button.type='button';
      if(primary)button.className='share-primary';
      button.onclick=()=>{if(current())run();else status.textContent=savedShareCopy.gone;};
      actions.append(button);
    }
    function handOver(payload:ShareData,kind:Media){
      void navigator.share(payload).then(()=>{status.textContent=savedShareCopy.handed;},
        error=>{if(error.name!=='AbortError')status.textContent=savedShareCopy.shareFailed(kind);});
    }
    async function wordsAndLink(){
      const text=savedCaption(entry,story,c.archiveOwnWords(entry));
      try{
        const ref=await savedReference(c.roomId,entry.id);
        const link=checkedSavedLink(await c.postLink(c.roomId,ref,abort.signal),location.origin,c.roomId,ref);
        return {text,link};
      }catch{return {text};}
    }
    /** Sound goes to the share sheet as a short video where the device can make one: far more apps take video. */
    async function forSharing(sound:File){
      status.textContent=savedShareCopy.converting;
      try{return await (c.soundVideo??makeSoundVideo)(sound,abort.signal);}
      catch{return undefined;}
    }
    async function prepare(){
      const said=videoOnly?undefined:await wordsAndLink();
      if(!current())return;
      const full=said?[said.text,said.link].filter(Boolean).join('\n\n'):'';
      words.textContent=full;
      let problem='',soundVideo:File|undefined;
      if(media){
        try{file=await savedFile(entry,story,c.read,current);}catch(error){problem=(error as Error).message;}
        if(file&&media==='audio')soundVideo=await forSharing(file);
        if(!current())return;
      }
      const canShare=(payload:ShareData)=>{try{return navigator.canShare?.(payload)===true;}catch{return false;}};
      let sheet=false;
      if(file&&media){
        const first=privateVideoHandoff(media,soundVideo??file,full);
        if(canShare(first)){sheet=true;action(savedShareCopy.share[media],()=>handOver(first,media),true);}
        const plain=privateVideoHandoff(media,file,full);
        if(soundVideo&&canShare(plain))action(savedShareCopy.shareSoundFile,()=>handOver(plain,media));
        const kept=file;
        action(savedShareCopy.download(media),()=>{if(!startShareDownload(kept))status.textContent=savedShareCopy.downloadFailed;},!sheet);
      }else if(said?.link&&typeof navigator.share==='function'){
        const link={text:said.text,url:said.link};
        action(savedShareCopy.shareLink,()=>handOver(link,'image'),true);
      }
      if(full)action(savedShareCopy.copy,()=>{
        void navigator.clipboard.writeText(full).then(()=>{status.textContent=savedShareCopy.copied;},()=>{status.textContent=savedShareCopy.copyFailed;});
      });
      status.textContent=[
        media&&!file?savedShareCopy.noFile(media,problem):media?(sheet?savedShareCopy.readyShare(media):savedShareCopy.readyDownload(media)):savedShareCopy.readyWords,
        said&&!said.link?savedShareCopy.noLink:'',
      ].filter(Boolean).join(' ');
      if(said?.link)sites.show();
    }
    void prepare().catch(error=>{if(current())status.textContent=error.message||'Could not prepare this post.';});
  }
  return {open,close:()=>stop?.()};
}
