import type {PageAnswer,PageAsk} from './page-contribution';
import {postMediaCopy,postMediaKind,preparePostMedia,POST_MEDIA_LIMIT,type PostMedia} from './post-media';

const NOUN={photo:'a picture',audio:'a sound clip',clip:'a video'} as const;
const size=(bytes:number)=>bytes<1024*1024?`${Math.max(1,Math.round(bytes/1024))} KB`:`${(bytes/1024/1024).toFixed(1)} MB`;

type Elements={add:HTMLButtonElement;file:HTMLInputElement;status:HTMLElement;asks:HTMLElement};
type Hooks={
  scope:()=>object|undefined;
  post:(scope:object,id:string,words:string,media:PostMedia)=>Promise<'owner'|'asked'|false>;
  decide:(key:string,add:boolean)=>Promise<boolean>;
};

export function composerAttachment(el:Elements,hooks:Hooks){
  let chosen:{file:File;scope:object;id:string}|undefined,pickerScope:object|undefined,busy=false,allowed=false;
  let room=hooks.scope();
  const say=(words:string)=>{el.status.textContent=words;el.status.hidden=!words;};
  function clear(){chosen=undefined;el.file.value='';el.add.textContent=postMediaCopy.add;}
  el.add.textContent=postMediaCopy.add;
  el.add.onclick=()=>{
    if(busy||!allowed)return;
    if(chosen){clear();say('');return;}
    pickerScope=hooks.scope();if(pickerScope)el.file.click();
  };
  el.file.onchange=()=>{
    const file=el.file.files?.[0],scope=pickerScope;pickerScope=undefined;
    if(!file||!scope||scope!==hooks.scope()||!allowed){el.file.value='';return;}
    if(!postMediaKind(file.type)){clear();say(postMediaCopy.wrongKind);return;}
    if(file.size>POST_MEDIA_LIMIT){clear();say(postMediaCopy.tooLarge);return;}
    chosen={file,scope,id:crypto.randomUUID()};el.add.textContent=postMediaCopy.remove;say(postMediaCopy.chosen(file.name));
  };
  /** True when a file was attached, so the caller must not send its words separately. */
  function send(words:string,done:()=>void){
    const item=chosen;if(!item)return false;
    if(busy||!allowed||item.scope!==hooks.scope())return true;
    busy=true;el.add.disabled=true;say(postMediaCopy.preparing);
    const current=()=>item===chosen&&item.scope===hooks.scope();
    void (async()=>{
      try{
        const media=await preparePostMedia(item.file);
        if(!current()||!allowed)return;
        const sent=await hooks.post(item.scope,item.id,words,media);
        if(!current())return;
        if(!sent){say(postMediaCopy.notSent);return;}
        clear();done();say(sent==='owner'?postMediaCopy.posted:postMediaCopy.asked);
      }catch(error){if(current())say(error instanceof Error?error.message:postMediaCopy.notSent);}
      finally{busy=false;el.add.disabled=false;}
    })();
    return true;
  }
  function asks(waiting:readonly PageAsk[]){
    const scope=hooks.scope();
    el.asks.replaceChildren(...waiting.map(a=>{
      const row=document.createElement('p'),words=document.createElement('span');
      words.textContent=a.fetching?`Adding ${NOUN[a.kind]} from ${a.by}…`:`${a.by} would like to add ${NOUN[a.kind]} (${size(a.size)})${a.text?`: “${a.text}”`:'.'}`;
      if(a.fetching){row.append(words);return row;}
      const button=(label:string,add:boolean)=>{
        const b=document.createElement('button');b.type='button';b.textContent=label;if(!add)b.className='secondary';
        if(add)b.disabled=waiting.some(ask=>ask.fetching);
        b.onclick=()=>{
          void hooks.decide(a.key,add).then(added=>{
            if(add&&scope===hooks.scope())say(added?postMediaCopy.added(a.by):postMediaCopy.notFetched(a.by));
          },error=>{if(scope===hooks.scope())say(error instanceof Error?error.message:postMediaCopy.notFetched(a.by));});
        };
        return b;
      };
      row.append(words,button('Add to my page',true),button('Not this one',false));return row;
    }));
    el.asks.hidden=!waiting.length;
  }
  return {send,asks,answered:(answer:PageAnswer)=>say(answer==='added'?postMediaCopy.accepted:postMediaCopy[answer]),
    show(next:boolean){
      allowed=next;el.add.hidden=!allowed;
      const scope=hooks.scope();
      if(room!==scope){room=scope;pickerScope=undefined;clear();say('');}
    }};
}
