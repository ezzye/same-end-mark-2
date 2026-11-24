import type {PageAsk} from './page-contribution';
import {postMediaCopy,postMediaKind,preparePostMedia,POST_MEDIA_LIMIT,type PostMedia} from './post-media';

const NOUN={photo:'a picture',audio:'a sound clip',clip:'a video'} as const;
const size=(bytes:number)=>bytes<1024*1024?`${Math.max(1,Math.round(bytes/1024))} KB`:`${(bytes/1024/1024).toFixed(1)} MB`;

type Elements={add:HTMLButtonElement;file:HTMLInputElement;status:HTMLElement;asks:HTMLElement};
type Hooks={
  /** Posts the file with its words. 'owner' when it went straight onto the page, 'asked' when it went to the owner. */
  post:(words:string,media:PostMedia)=>'owner'|'asked'|false;
  decide:(key:string,add:boolean)=>Promise<boolean>;
};

/** The composer's file control: choose a picture, sound or video, post it, and (for the owner) answer other people's. */
export function composerAttachment(el:Elements,hooks:Hooks){
  let chosen:File|undefined,busy=false;
  const say=(words:string)=>{el.status.textContent=words;el.status.hidden=!words;};
  function clear(){chosen=undefined;el.file.value='';el.add.textContent=postMediaCopy.add;}
  el.add.textContent=postMediaCopy.add;
  el.add.onclick=()=>{if(chosen){clear();say('');}else el.file.click();};
  el.file.onchange=()=>{
    const file=el.file.files?.[0];if(!file)return;
    if(!postMediaKind(file.type)){clear();say(postMediaCopy.wrongKind);return;}
    if(file.size>POST_MEDIA_LIMIT&&!file.type.startsWith('image/')){clear();say(postMediaCopy.tooLarge);return;}
    chosen=file;el.add.textContent=postMediaCopy.remove;say(postMediaCopy.chosen(file.name));
  };
  /** True when a file was attached, so the caller must not also send the words as an ordinary message. */
  function send(words:string,done:()=>void){
    const file=chosen;if(!file)return false;
    if(busy)return true;
    busy=true;say(postMediaCopy.preparing);
    void preparePostMedia(file).then(media=>{
      const sent=hooks.post(words,media);
      if(!sent){say(postMediaCopy.notSent);return;}
      clear();done();say(sent==='owner'?postMediaCopy.posted:postMediaCopy.asked);
    },e=>say((e as Error).message)).finally(()=>{busy=false;});
    return true;
  }
  function asks(waiting:readonly PageAsk[]){
    el.asks.replaceChildren(...waiting.map(a=>{
      const row=document.createElement('p'),words=document.createElement('span');
      words.textContent=`${a.by} would like to add ${NOUN[a.kind]} (${size(a.size)})${a.text?`: “${a.text}”`:'.'}`;
      const button=(label:string,add:boolean)=>{
        const b=document.createElement('button');b.type='button';b.textContent=label;if(!add)b.className='secondary';
        b.onclick=()=>{
          row.querySelectorAll('button').forEach(x=>{x.disabled=true;});if(add)words.textContent=`Fetching ${NOUN[a.kind]} from ${a.by}…`;
          void hooks.decide(a.key,add).then(added=>{if(add)say(added?postMediaCopy.added(a.by):postMediaCopy.notFetched(a.by));},e=>say((e as Error).message));
        };
        return b;
      };
      row.append(words,button('Add to my page',true),button('Not this one',false));return row;
    }));
    el.asks.hidden=!waiting.length;
  }
  return {send,asks,answered:(added:boolean)=>say(added?postMediaCopy.accepted:postMediaCopy.declined),
    show(allowed:boolean){el.add.hidden=!allowed;if(!allowed&&chosen){clear();say('');}}};
}
