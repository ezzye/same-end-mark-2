import {decodeStory} from './kept-page-post';
import {validEditorChat,validParent,type FeedEntry,type ParentRef} from './room-feed';
import type {PageEntry} from '../page-manifest.mjs';

/** Projection only: these records never enter the authenticated room feed. */
export function savedChat(entry:PageEntry,bytes:Uint8Array):FeedEntry|undefined {
 const match=/^text:([A-Za-z0-9_-]{16}):([a-f0-9-]{36})$/.exec(entry.id);
 if(entry.kind!=='text'||!match)return;
 try {
  const story=decodeStory(bytes);
  if(!story.text.trim()||story.text.length>1000||story.by.length>40)return;
  let parent:ParentRef|undefined;
  if(story.parent){
   const parts=story.parent.split(':');
   const candidate=parts[0]==='text'?{kind:parts[0],author:parts[1],id:parts.slice(2).join(':')}:{kind:parts[0],id:parts.slice(1).join(':')};
   if(validParent(candidate))parent=candidate;
  }
  const role=story.role??'viewer';
  const editor=story.role&&validEditorChat(story.editor,role,parent)?story.editor:undefined;
  return {id:match[2],author:match[1],name:story.by,text:story.text,role,own:false,recipients:[],queued:[],accepted:[],
   ...(parent?{parent}:{}),...(editor?{editor}:{}),...(entry.createdAtMs===undefined?{}:{issuedAtMs:entry.createdAtMs,arrivedAtMs:entry.createdAtMs})};
 }catch{return}
}

type Options={read:(entry:PageEntry)=>Promise<Uint8Array|null>;changed:()=>void};
const idOf=(e:FeedEntry)=>'text:'+(e.author||'room')+':'+e.id;
const keyOf=(e:PageEntry)=>e.id+' '+e.hash;
const timeOf=(e:FeedEntry)=>e.issuedAtMs??e.arrivedAtMs??0;

export function createKeptPageChat(o:Options){
 // Undefined records failed local reads; a replica progress notification retries them.
 const cache=new Map<string,FeedEntry|undefined>();
 let generation=0,signature='',running=false,canRead=false;
 let wanted:PageEntry[]=[];
 let retryTimer:ReturnType<typeof setTimeout>|undefined;
 let previous:FeedEntry[]=[],previousInputs:FeedEntry[]=[],previousTimes:number[]=[];
 function pump(){
  if(running||!canRead)return;
  const token=generation,items=wanted.filter(e=>!cache.has(keyOf(e)));
  if(!items.length)return;
  running=true;
  void (async()=>{
   let changed=false;
   for(const entry of items){
    if(token!==generation||!canRead)break;
    let value:FeedEntry|undefined;
    try{const bytes=await o.read(entry);if(bytes)value=savedChat(entry,bytes)}catch{}
    if(token!==generation||!canRead)break;
    cache.set(keyOf(entry),value);
    if(value)changed=true;
   }
   running=false;
   if(token===generation&&changed)o.changed();
   pump();
  })();
 }
 return {
  project(entries:readonly PageEntry[],live:readonly FeedEntry[],allowRead=true){
   const liveById=new Map(live.map(e=>[idOf(e),e]));
   const visible=entries.filter(e=>e.kind==='text').slice(-200);
   // Live messages already supply the words, so do not read or request a second copy.
   wanted=visible.filter(e=>!liveById.has(e.id));
   const next=visible.map(keyOf).join('|')+';'+wanted.map(e=>e.id).join('|')+';'+allowRead;
   if(next!==signature){
    signature=next;generation++;
    const keys=new Set(visible.map(keyOf));
    for(const k of cache.keys())if(!keys.has(k))cache.delete(k);
   }
   canRead=allowRead;
   pump();
   const merged=new Map<string,FeedEntry>();
   for(const e of visible){const saved=cache.get(keyOf(e));if(saved)merged.set(e.id,saved)}
   for(const [id,e] of liveById)merged.set(id,e);
   const inputs=[...merged.values()],times=inputs.map(timeOf);
   if(inputs.length===previousInputs.length&&inputs.every((e,i)=>e===previousInputs[i]&&times[i]===previousTimes[i]))return previous;
   previousInputs=inputs;previousTimes=times;
   previous=[...inputs].sort((a,b)=>timeOf(a)-timeOf(b)).slice(-200);
   return previous;
  },
  // Replica sends progress for the same head as posts arrive. Debounce a burst,
  // then retry missing local copies once; a render alone never retries a miss.
  available(){
   clearTimeout(retryTimer);
   retryTimer=setTimeout(()=>{
    retryTimer=undefined;
    for(const [k,v] of cache)if(!v)cache.delete(k);
    pump();
   },250);
  },
  suspend(){generation++;canRead=false;signature='';clearTimeout(retryTimer);retryTimer=undefined},
  reset(){generation++;canRead=false;signature='';wanted=[];cache.clear();previous=[];previousInputs=[];previousTimes=[];clearTimeout(retryTimer);retryTimer=undefined},
 };
}
