import type {PageEntry,PageManifest} from '../page-manifest.mjs';
import {decodeStory,isKeptReportReservation,reportingKeptStory,type PageStory} from './kept-page-post';
import {findSavedPost} from './kept-page-share';
import {savedPostShare,type SavedShareHooks} from './saved-post-dialog';
import {showPostText} from './post-text';
import {updateReportFold} from './report-fold';
import {LIMIT} from './kept-page-replica-wire';
import {STALE_LIMIT_MS} from './feed-display';
import {SAVED_POST} from './shared-post-reference';
import type {GridView} from './grid-view';

type Action='keep'|'unkeep'|'remove'|'session';
type Options=SavedShareHooks & {roomId:string;
 list:HTMLElement; controls:HTMLElement; owner:boolean; grid:GridView;
 /** Whether to show what this device holds against its limit. A reader whose browser keeps nothing has no use for it. */
 panel?:boolean; storageEnabled?:boolean; preserveReading?:(change:()=>void)=>void;currentDisplay?:()=>boolean;
 readPost:(id:string,requested:boolean)=>Promise<Uint8Array|null>;asset:(hash:string,localOnly?:boolean)=>Promise<Uint8Array|null>;
 /** All the parts of one file, in order, or null when some part cannot be had. */
 assets?:(entry:PageEntry,signal:AbortSignal)=>Promise<Uint8Array[]|null>;
 /** A current-page offer does not identify the files a peer holds. */
 held:(hashes:readonly string[])=>Promise<Set<string>>;reachable:()=>boolean;
 change:(id:string,action:Action)=>Promise<void>;budget:(value:number)=>Promise<void>;
 sound:(player:HTMLMediaElement|null)=>void;muted:()=>boolean;liveMedia:(id:string)=>boolean;
 /** A reader's own choices for this device. The owner's page is not changed by them. */
 local?:{kept:(id:string)=>boolean;hidden:(id:string)=>boolean;hiddenCount:()=>number;
  keep:(entry:PageEntry,on:boolean)=>Promise<void>;remove:(entry:PageEntry)=>Promise<void>;restore:()=>void};
};
const el=<T extends keyof HTMLElementTagNameMap>(tag:T,words='')=>{const e=document.createElement(tag);e.textContent=words;return e;};
function button(words:string,run:()=>void){const b=el('button',words);b.type='button';b.className='secondary';b.onclick=run;return b;}
function tool(run:()=>void){const b=el('button');b.type='button';b.className='post-tool';b.onclick=run;return b;}
function label(b:Element,words:string,pressed?:boolean){
 if(b.textContent!==words)b.textContent=words;
 if(pressed!==undefined&&b.getAttribute('aria-pressed')!==String(pressed))b.setAttribute('aria-pressed',String(pressed));
}
type Card={el:HTMLLIElement;media:HTMLElement;entry:PageEntry;story:PageStory;url?:string;loading?:boolean;waitingSince?:number;dispose:()=>void};
type PlaybackRequest={card:Card;abort:AbortController;player?:HTMLMediaElement;resumeWhenVerified?:boolean};
export function createPageView(o:Options) {
 const preserveReading=o.preserveReading??(change=>change());
 let version=0,closed=false,page:PageManifest|null=null,playing:HTMLMediaElement|null=null;
 let entriesById=new Map<string,PageEntry>();
 const suppressedStories=new Map<string,string>();
 // The viewer's choice owns the row, including the wait for its verified bytes.
 let selection:PlaybackRequest|undefined;
 let continuity:PlaybackRequest|undefined,continuityUntil=0,continuityTimer:ReturnType<typeof setTimeout>|undefined;
 const cancelContinuity=()=>{continuity=undefined;continuityUntil=0;clearTimeout(continuityTimer);continuityTimer=undefined;};
 const continuing=()=>!!continuity&&continuity===selection&&Date.now()<continuityUntil&&globalThis.navigator?.onLine!==false&&!!continuity.player&&!continuity.player.paused;
 const clipLinks=new Map<string,HTMLButtonElement>();
 let replacementTimer:ReturnType<typeof setTimeout>|undefined;
 const cards=new Map<string,Card>(), cached=new Map<string,PageStory>(), tools=new Map<string,HTMLElement>();
 let localStale=false;
 let live=new Map<string,HTMLElement>(),inactiveLive=new Set<HTMLElement>();
 let held=new Set<string>(),inventoryScope='',readingInventory=false,inventoryDirty=false;
 let selectedId:string|undefined,selectedRef='',scrolled=false,searchEpoch=0,searchKey='';
 let marked:HTMLElement|undefined;
 const files=(e:PageEntry)=>(e.assets??[]).join(',');
 const displayCurrent=()=>!closed&&o.currentDisplay?.()!==false;
 const currentEntry=(entry:PageEntry)=>displayCurrent()&&!!page?.entries.some(e=>
   e.id===entry.id&&e.hash===entry.hash&&files(e)===files(entry));
 const sharing=savedPostShare({...o,read:o.asset,current:currentEntry});
 function windowEntries(m:PageManifest|null){
   if(!m)return [];
   const visible=o.grid.shownIds().flatMap(id=>{const entry=entriesById.get(id);return entry?[entry]:[]});
   const pinned=[selectedId,selection?.card.entry.id].flatMap(id=>{
     const entry=id&&entriesById.get(id);
     return entry&&!visible.some(item=>item.id===id)?[entry]:[];
   });
   return pinned.concat(visible);
 }
 function sharedEntry(m:PageManifest|null){
   const ref=o.archiveSharedTarget().reference??'';
   const key=(m?.hash??'')+' '+ref;
   if(searchKey===key)return;
   searchKey=key;const epoch=++searchEpoch;
   if(ref!==selectedRef){selectedRef=ref;selectedId=undefined;scrolled=false;}
   if(!m||!SAVED_POST.test(ref))return;
   if(selectedId&&m.entries.some(e=>e.id===selectedId))return;
   selectedId=undefined;
   void findSavedPost(o.roomId,m.entries.filter(entry=>entry.kind!=='transcript'),ref,()=>!closed&&epoch===searchEpoch).then(id=>{
     if(closed||epoch!==searchEpoch)return;
     if(id){selectedId=id;void update(page);}
     else say('This shared post is no longer on the page.');
   }).catch(()=>{if(!closed&&epoch===searchEpoch)say('Could not open the shared post.');});
 }
 function mark(element?:HTMLElement){
   if(marked!==element){if(marked){delete marked.dataset.sharedPost;marked.removeAttribute('aria-current');}marked=element;}
   if(!element)return;
   element.dataset.sharedPost=selectedRef;element.setAttribute('aria-current','true');
   if(!scrolled){
     scrolled=true;
     if(o.archiveSharedTarget().canScroll()){
       if(selectedId)o.grid.reveal(selectedId);
       element.scrollIntoView({block:'center'});
     }
   }
 }
 const status=el('p');status.setAttribute('role','status');status.className='small';
 o.grid.onPageChange(()=>void update(page));
 const settings=el('details'),summary=el('summary','Storage on this device'), usage=el('p');
 const limit=el('label','Limit in GB '),input=el('input');input.type='number';input.min='0.001';input.max='1000';input.step='any';input.value='5';limit.append(input);
 const save=button('Save limit',()=>{const value=input.valueAsNumber;if(!input.reportValidity()||!Number.isFinite(value))return;execute(()=>o.budget(Math.round(value*1e9)));});
 const about=el('p',o.owner?'When the limit is reached, the oldest posts you have not kept make way, pictures and clips first. Kept posts are never taken.'
   :o.local?'When the limit is reached, the oldest posts you have not kept here make way. This changes your device only.'
   :'When the limit is reached, the app pauses copying new posts until there is space.');about.className='small';
 const restore=button('',()=>o.local?.restore());restore.hidden=true;
 settings.append(summary,...(o.storageEnabled===false?[el('p','Temporary browser copies are off. Use Keep on a post to turn them on.'),restore]:[usage,limit,save,about,restore]));o.controls.replaceChildren(...(o.panel??o.owner?[settings]:[]),status);o.controls.hidden=false;
 if(o.owner||o.local)o.list.setAttribute?.('data-post-tools','');
 function removedHere(){
   const count=o.local?.hiddenCount()??0;
   restore.hidden=!count;
   label(restore,count===1?'Show the post I removed from this device':`Show the ${count} posts I removed from this device`);
 }
 removedHere();
 let waitingForPage=false;
 function say(words:string){if(!closed){waitingForPage=false;status.textContent=words;}}
 function pageDelayed(){
   if(closed||status.textContent)return;
   say('Waiting for saved posts. The live picture can still play.');
   waitingForPage=true;
 }
 function execute(action:()=>Promise<void>){void action().catch(error=>say(error.message||'The page could not be updated.'));}
 function storage(bytes:number,capacity:number){usage.textContent=`${(bytes/1e6).toFixed(1)} MB used of a ${+(capacity/1e9).toFixed(3)} GB limit.`;if(document.activeElement!==input)input.value=String(capacity/1e9);}
 function releasePlayback(){
   if(!selection)return;
   cancelContinuity();
   const {card,player,abort}=selection;
   selection=undefined;
   abort.abort();
   player?.pause();
   if(player && playing===player){playing=null;o.sound(null);}
   if(card.url){URL.revokeObjectURL(card.url);card.url=undefined;}
   showPlay(card);
   if(!closed&&page?.entries.some(entry=>entry.id===card.entry.id&&changed(card,entry))){
     queueMicrotask(()=>{if(!closed&&cards.get(card.entry.id)===card)void update(page);});
   }
   if(!windowEntries(page).some(entry=>entry.id===card.entry.id)){
     card.el.hidden=true;
     live.get(card.entry.id)?.removeAttribute('data-kept-replaced');
   }
 }
 function pause(){if(selection){releasePlayback();arrange();}}
 function syncSound(){if(playing)playing.muted=o.muted();}
 /** Keep and Remove on a post. The owner's change the page for everyone; a reader's change that reader's device. */
 function actions(e:PageEntry){
   let menu=tools.get(e.id);
   const now=()=>page?.entries.find(x=>x.id===e.id);
   if(!menu){
     menu=el('div');menu.className=o.owner?'kept-actions':'kept-here';
     if(o.owner){
       const keep=tool(()=>{const current=now();if(current)execute(()=>o.change(e.id,current.kept?'unkeep':'keep'));});
       const remove=tool(()=>{if(confirm('Remove this post from your page? It goes from every device in the room.'))execute(()=>o.change(e.id,'remove'));});
       const session=tool(()=>{if(confirm('Remove all posts from this session, including kept posts?'))execute(()=>o.change(e.id,'session'));});
       label(remove,'Remove');label(session,'Remove session');
       keep.title='The limit on your disk never takes a kept post';
       // Clearing a whole session is rarer and bigger, so it sits one press further away.
       const more=el('details'),dots=el('summary','\u22ef');more.className='kept-more';dots.setAttribute('aria-label','More for this post');
       more.append(dots,session);
       menu.append(keep,remove,more);
     }else{
       const keep=tool(()=>{const current=now();if(current)execute(()=>o.local!.keep(current,!o.local!.kept(e.id)));});
       const remove=tool(()=>{const current=now();if(current&&confirm('Take this post off this device? It stays in the room for everyone else.'))execute(()=>o.local!.remove(current));});
       label(remove,'Remove');
       keep.title='Keep a copy on this device';remove.title='Take this post off this device only';
       menu.append(keep,remove);
     }
     tools.set(e.id,menu);
   }
   if(o.owner){
     label(menu.children[0],e.kept?'Kept':'Keep',!!e.kept);
     (menu.children[2] as HTMLElement).hidden=!e.sessionId;
   }else{
     const kept=!!o.local?.kept(e.id);
     label(menu.children[0],kept?'Kept here':'Keep',kept);
   }
   return menu;
 }
 const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(items=>{
   if(!o.grid.autoPictures())return;
    for(const item of items)if(item.isIntersecting&&item.intersectionRect.width>0){
      const card=cards.get((item.target as HTMLElement).dataset.savedPost!);if(card)void loadPicture(card);
    }
 },{rootMargin:'160px'}):undefined;
 const updating='The page is updating. Try again shortly.';
 function pictureEntry(id:string){
   if(!displayCurrent())return;
   return page?.entries.find(entry=>entry.id===id&&(entry.kind==='photo'||entry.kind==='image')&&entry.assets?.length);
 }
 const pictureShare={
   canOpen:(id:string)=>!!pictureEntry(id),
   open(id:string){
     const entry=pictureEntry(id);
     if(!entry)return false;
     void (async()=>{
       try{
         const words=cached.get(entry.hash);
         const bytes=words?null:await o.readPost(id,true);
         if(!currentEntry(entry))return;
         const original=words??(bytes?decodeStory(bytes):undefined);
         const story=original&&reportingKeptStory(entry.kind,original);
         if(story?.mime==='image/jpeg'){sharing.open(entry,story);return;}
       }catch{/* Keep the current page and invite a retry. */}
       if(pictureEntry(id)?.hash===entry.hash)say('The saved picture is still preparing. Try Share again shortly.');
     })();
     return true;
   },
 };
 async function mediaUrl(card:Card,current:()=>boolean,localOnly=false,signal?:AbortSignal){
   if(!currentEntry(card.entry))throw Error(updating);
   if(card.url)return card.url;
   const missing='This file is waiting for a peer. Try again when someone with a copy is here.';
   const parts:ArrayBuffer[]=[];
   let size=0;
   function append(bytes:Uint8Array){
     size+=bytes.byteLength;
     if(size>LIMIT)throw Error('Saved media is too large to play here.');
     parts.push(new Uint8Array(bytes).buffer);
   }
   if(signal&&o.assets){
     const received=await o.assets(card.entry,signal);
     if(!current())return;
     if(!received)throw Error(missing);
     for(const bytes of received)append(bytes);
   }else for(const hash of card.entry.assets??[]){
     const bytes=await o.asset(hash,localOnly);
     if(!current())return;
     if(!bytes)throw Error(missing);
     append(bytes);
   }
   if(!currentEntry(card.entry))throw Error(updating);
   card.url=URL.createObjectURL(new Blob(parts,{type:card.story.mime}));
   return card.url;
 }
 async function loadPicture(card:Card,localOnly=true){
   if(card.loading||card.url||!card.entry.assets?.length||card.story.mime!=='image/jpeg')return;
   if(localOnly&&!allHeld(card))return;
   card.loading=true;
   const current=()=>!closed&&cards.get(card.entry.id)===card;
   try{
     const url=await mediaUrl(card,current,localOnly);
     if(!url||!current())return;
     const img=el('img');img.alt=card.story.text||'Photo from the programme';img.src=url;
     card.media.replaceChildren(img);
   }catch(error){if(!localOnly&&current())say((error as Error).message);}
   finally{card.loading=false;}
 }
 function showPlay(card:Card){
   const play=button('',()=>void playSaved(card)),detail=el('small');
   play.dataset.savedPlay='';detail.className='kept-media-status';
   card.media.replaceChildren(play,detail);
   readiness(card);
 }
 const allHeld=(card:Card)=>!!card.entry.assets?.length&&card.entry.assets.every(hash=>held.has(hash));
 function readiness(card:Card){
   const play=card.media.querySelector<HTMLButtonElement>(':scope > button[data-saved-play]');
   if(!play)return;
   const video=card.story.mime==='video/mp4',current=currentEntry(card.entry);
   const ready=current&&allHeld(card),reachable=current&&o.reachable();
   const words=ready?'':!current?'Page updating':reachable?'Copy not confirmed. Press to check.':'Waiting for someone with a copy';
   const detail=card.media.querySelector<HTMLElement>(':scope > .kept-media-status');
   const state=ready?'ready':reachable?'checking':'waiting';
   if(play.dataset.savedPlay!==state){
     play.className=ready?'kept-ready':'secondary';
     play.dataset.savedPlay=state;
   }
   const label=ready?(video?'Play video':'Listen'):video?'Get video':'Get audio';
   if(play.textContent!==label)play.textContent=label;
   if(detail&&detail.textContent!==words)detail.textContent=words;
 }
 function paintAvailability(retryPictures=false){
   preserveReading(()=>{
     for(const card of cards.values()){
       readiness(card);
       if(retryPictures&&allHeld(card)&&card.story.mime==='image/jpeg'&&card.el.isConnected&&!card.el.hidden&&!card.url){
         const box=card.el.getBoundingClientRect();
         if(o.grid.autoPictures()&&box.height>0&&box.bottom>=-160&&box.top<=innerHeight+160)void loadPicture(card);
       }
     }
   });
 }
 function authorityChanged(){
   if(closed)return;
   if(!displayCurrent()){
     if(selection?.player){
       const player=selection.player;
       if(continuing()){
         // Only this already-playing verified blob may finish the handover.
         // Other reads, sharing and new play remain fenced by displayCurrent().
         selection.resumeWhenVerified=false;
       }else{
         cancelContinuity();selection.resumeWhenVerified ||= !player.paused;
         player.inert=true;player.pause();
         if(playing===player){playing=null;o.sound(null);}
       }
     }else releasePlayback();
     sharing.close();
   }else if(selection){
     const {card:{entry:old},player,resumeWhenVerified}=selection;
     if(!page?.entries.some(entry=>entry.id===old.id&&files(entry)===files(old)))releasePlayback();
     else if(player?.inert){
       player.inert=false;selection.resumeWhenVerified=false;
       if(resumeWhenVerified)void player.play().catch(()=>{});
     }
   }
   liveAuthority();
   paintAvailability();
 }
 function liveAuthority(){
   const inactive=new Set(displayCurrent()?[]:live.values());
   for(const row of inactiveLive)if(!inactive.has(row)&&!('heldRow' in row.dataset))row.inert=false;
   for(const row of inactive)row.inert=true;
   inactiveLive=inactive;
 }
 function availability(){
   if(closed)return;
   authorityChanged();
   inventoryDirty=true;
   if(readingInventory)return;
   readingInventory=true;
   void (async()=>{
     try{
       while(inventoryDirty&&!closed){
         inventoryDirty=false;
         const scope=inventoryScope;
         const hashes=[...new Set(windowEntries(page).flatMap(entry=>entry.assets??[]))];
         const next=hashes.length?await o.held(hashes).catch(()=>new Set<string>()):new Set<string>();
         if(!closed&&scope===inventoryScope){held=next;paintAvailability(true);}
       }
     }finally{readingInventory=false;}
   })();
 }
 async function playSaved(card:Card){
   if(!currentEntry(card.entry)){say(updating);return;}
   releasePlayback();
   const request:PlaybackRequest={card,abort:new AbortController()};
   selection=request;
   const current=()=>selection===request&&!closed&&cards.get(card.entry.id)===card;
   const isVideo=card.story.mime==='video/mp4';
   const progress=el('span',isVideo?'Preparing video…':'Preparing audio…');
   progress.setAttribute('role','status');
   card.media.replaceChildren(progress,button('Cancel',pause));
   arrange();
   try{
     const url=await mediaUrl(card,current,false,request.abort.signal);
     if(!url||!current())return;
     if(!currentEntry(card.entry))throw Error(updating);
     const player=isVideo?el('video'):el('audio');
     request.player=player;
     player.controls=true;player.setAttribute('playsinline','');player.setAttribute('controlsList','nodownload');
     player.preload='metadata';player.muted=o.muted();
     player.addEventListener('play',()=>{
       if(!current()||!displayCurrent()||!page?.entries.some(entry=>entry.id===card.entry.id&&files(entry)===files(card.entry))){player.pause();return;}
       if(player.paused)return;
       playing=player;o.sound(player);player.muted=o.muted();
     });
     player.addEventListener('pause',()=>{
       if(continuity===request)cancelContinuity();
       if(playing===player){playing=null;o.sound(null);}
     });
     player.addEventListener('ended',()=>{if(current())pause();});
     player.addEventListener('error',()=>{
       if(!current())return;
       pause();say('This saved file could not be played.');
     });
     player.src=url;card.media.replaceChildren(player);
     try{await player.play();}
     catch(error){
       if(!current())return;
       if(error instanceof DOMException&&error.name==='AbortError'&&player.paused)return;
       if(error instanceof DOMException&&error.name==='NotAllowedError'){
         say('Press play on the saved clip.');return;
       }
       throw error;
     }
   }catch(error){
     if(current()){pause();say((error as Error).message);}
   }
 }
 function make(e:PageEntry,s:PageStory){
   const row=el('li');row.className='story-card kept-story';row.dataset.savedPost=e.id;row.dataset.reportKind=e.kind;
   const meta=el('div');meta.className='kept-byline';
   const by=el('strong',s.by);meta.append(by);
   if(e.createdAtMs){const t=el('time',new Date(e.createdAtMs).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}));t.dateTime=new Date(e.createdAtMs).toISOString();row.dataset.reportTime=t.textContent||'';meta.append(t);}
   row.append(meta);if(s.title)row.append(el('h3',s.title));
   if(s.parent){const reply=el('small',s.by==='Replay'?'Earlier in this page':'Reply');row.append(reply);}
   if(s.text){
     const body=el('p');showPostText(body,s.text);body.className='kept-text';row.append(body);
     updateReportFold(row,body,e.kind==='commentary');
   }
   const slot=el('div');slot.className='kept-media';row.append(slot);
   const share=button(s.mime==='video/mp4'?'Share post link':'Share post',()=>sharing.open(e,s));
   share.dataset.action='share-saved-post';
   row.append(share);
   if(s.mime==='video/mp4'&&e.assets?.length){const send=button('Send video',()=>sharing.open(e,s,true));send.dataset.action='send-video';row.append(send)}
   const card:Card={el:row,media:slot,entry:e,story:s,dispose:()=>{observer?.unobserve(row);if(selection?.card===card)releasePlayback();if(card.url)URL.revokeObjectURL(card.url);row.remove();}};
   if(e.assets?.length&&s.mime){
     if(s.mime==='image/jpeg'){
       const waiting=el('span','Waiting for a picture copy');waiting.className='kept-waiting';
       slot.append(waiting,button('Load picture',()=>void loadPicture(card,false)));
       if(observer)observer.observe(row);else queueMicrotask(()=>void loadPicture(card));
     }
     else showPlay(card);
   }
   return card;
 }
 const changed=(card:Card,e:PageEntry)=>card.entry.hash!==e.hash||files(card.entry)!==files(e);
 // Swap a changed post for its new version in one step, so the reader never sees a gap.
 function replace(old:Card,e:PageEntry,s:PageStory){
   const sameFile=files(old.entry)===files(e)&&old.story.mime===s.mime;
   if(sameFile&&selection?.card===old)return;
   const next=make(e,s);
   if(sameFile&&old.url&&s.mime==='image/jpeg'){
     next.url=old.url;old.url=undefined;
     const img=el('img');img.alt=s.text||'Photo from the programme';img.src=next.url;next.media.replaceChildren(img);
   }
   next.el.hidden=old.el.hidden;
   if(old.el.isConnected)old.el.replaceWith(next.el);
   cards.set(e.id,next);old.dispose();
 }
 function savedVideo(id:string){
   const card=cards.get(id);
   return card?.story.mime==='video/mp4'&&card.entry.assets?.length&&currentEntry(card.entry)?card:undefined;
 }
 function arrange(){
   if(!page||closed)return;
   let previousSession:string|null=null,sessionLabel='';const pageTitles=new Map<number,string>();
   const entries=windowEntries(page);
   let target:HTMLElement|undefined;
   for(let i=0;i<entries.length;i++){
     const e=entries[i],normal=live.get(e.id);
     const saved=cards.get(e.id);
     o.grid.claim(e.id,saved?.story.mime?.split('/')[0]??e.kind,[normal,saved?.el].filter(x=>!!x));
     const visiblePoster=normal&&!normal.hidden&&normal.querySelector('figure:not([hidden]) img[data-video-poster][src]');
     const preferFile=!!saved?.story.mime&&(selection?.card===saved||!o.liveMedia(e.id)&&!visiblePoster);
     if(normal)normal.toggleAttribute('data-kept-replaced',preferFile);
     const display=normal&&!normal.hidden&&!preferFile?normal:saved?.el;
     if(saved&&display!==saved.el)saved.el.hidden=true;
     if(!display)continue;
     if(saved&&display===saved.el)saved.el.hidden=false;
     // The grid puts every row in its place.
     if(display.parentElement!==o.list)o.list.append(display);
     if(e.kind==='clip'&&saved&&normal&&display===normal){
       let link=clipLinks.get(e.id);
       if(!link){link=button('Share post link',()=>{
         const now=page?.entries.find(x=>x.id===e.id),story=now&&cached.get(now.hash);
         if(now&&story)sharing.open(now,story);
       });link.dataset.action='share-saved-post-link';clipLinks.set(e.id,link);}
       if(link.parentElement!==normal)normal.append(link);
     }else clipLinks.get(e.id)?.remove();
     if(e.sessionId===null||e.sessionId!==previousSession)sessionLabel='';
     sessionLabel=cached.get(e.hash)?.session||sessionLabel;
     // The session is named in the page heading, where its arrival moves nothing.
     if(sessionLabel){const at=o.grid.where(e.id);if(at)pageTitles.set(at.page,sessionLabel);}
     previousSession=e.sessionId;
     if(e.id===selectedId)target=display;
     if(o.owner||o.local){const menu=actions(e);if(menu.parentElement!==display)display.append(menu);}
   }
   o.grid.titles(pageTitles);
   o.grid.sync([]);
   mark(target);
 }
 function checkReplacements(){
   clearTimeout(replacementTimer);replacementTimer=undefined;
   const now=Date.now();
   let next=Infinity;
   preserveReading(()=>{
     for(const [id,card] of cards){
       if(card.waitingSince===undefined)continue;
       const left=card.waitingSince+STALE_LIMIT_MS-now;
       if(left>0){next=Math.min(next,left);continue;}
       card.dispose();cards.delete(id);
     }
   });
   if(next<Infinity)replacementTimer=setTimeout(checkReplacements,next);
 }
 async function update(next:PageManifest|null){
   if(next&&waitingForPage&&displayCurrent())say('');
   const generation=++version;
   if(page?.hash!==next?.hash||localStale){
     localStale=false;removedHere();
     const entries=next?.entries??[];
     const hashes=new Map(entries.map(entry=>[entry.id,entry.hash]));
     for(const [id,hash] of suppressedStories)if(hashes.get(id)!==hash)suppressedStories.delete(id);
     entriesById=new Map(entries.filter(entry=>entry.kind!=='transcript'&&!suppressedStories.has(entry.id)&&!o.local?.hidden(entry.id))
       .map(entry=>[entry.id,entry]));
   }
   page=next;sharedEntry(next);if(!next)mark();
   preserveReading(()=>o.grid.setEntries([...entriesById.values()],live));
   const entries=windowEntries(next),wanted=new Map(entries.map(e=>[e.id,e]));
   const scope=(next?.hash??'')+' '+entries.map(e=>e.id).join(' ');
   if(scope!==inventoryScope){inventoryScope=scope;availability();}else authorityChanged();
   preserveReading(()=>{
    // A post that changed stays on screen until its new words are in hand (see replace).
    for(const [id,card] of cards){
      const entry=wanted.get(id);
      if(!entry){card.dispose();cards.delete(id);}
      else if(changed(card,entry))card.waitingSince??=Date.now();
      else card.waitingSince=undefined;
    }
    for(const [id,link] of clipLinks)if(!wanted.has(id)){link.remove();clipLinks.delete(id);}
    for(const [id,menu] of tools)if(!wanted.has(id)){menu.remove();tools.delete(id);}
    const hashes=new Set(entries.map(e=>e.hash));for(const hash of cached.keys())if(!hashes.has(hash))cached.delete(hash);
    o.grid.sync([]);
   });
   checkReplacements();
   for(const e of [...entries].reverse()){
     let original=cached.get(e.hash);
     if(!original){
       try{
         const bytes=await o.readPost(e.id,e.id===selectedId);
         if(closed||generation!==version)return;
         if(!bytes)continue;
         original=decodeStory(bytes);cached.set(e.hash,original);
       }catch{continue}
     }
     // The manifest reserves the grid place until the live or saved report fills it.
     // The signed live placeholder can use the place while the saved copy stays blank.
     if(isKeptReportReservation(e.kind,original))continue;
     const story=reportingKeptStory(e.kind,original);
     if(!story){
       const visiblePage=o.grid.state().shown;
       preserveReading(()=>{
         suppressedStories.set(e.id,e.hash);
         entriesById.delete(e.id);
         cards.get(e.id)?.dispose();
         cards.delete(e.id);
         o.grid.release(e.id);
         o.grid.sync([]);
       });
       if(o.grid.state().shown!==visiblePage&&generation===version){void update(next);return;}
       continue;
     }
     const shown=cards.get(e.id);
     if(!shown)cards.set(e.id,make(e,story));
     else if(changed(shown,e)){const next=story;preserveReading(()=>replace(shown,e,next));}
     const card=cards.get(e.id)!;
     if(story.mime==='image/jpeg'&&card.el.isConnected&&!card.el.hidden&&!card.url){
       const box=card.el.getBoundingClientRect();if(o.grid.autoPictures()&&box.height>0&&box.bottom>=-160&&box.top<=innerHeight+160)void loadPicture(card);
     }
     // Publish readable content as it arrives, independently of older clips.
     const native=live.get(e.id);
     if(!card.el.isConnected&&(!native||(native.hidden||native.hasAttribute('data-kept-replaced'))))preserveReading(arrange);
   }
   if(generation===version)preserveReading(arrange);
 }
 return {update,availability,authorityChanged,say,pageDelayed,storage,pause,syncSound,pictureShare,
   continuityCandidate(){
     const request=selection,player=request?.player,entry=request?.card.entry;
     if(!request||!player||!entry||request.card.story.mime!=='video/mp4'||!request.card.url||player.paused||!currentEntry(entry))return undefined;
     return {entry,request};
   },
   allowContinuity(candidate:{entry:PageEntry;request:PlaybackRequest},until:number){
     if(selection!==candidate.request||!candidate.request.player||candidate.request.player.paused||!currentEntry(candidate.entry))return false;
     if(until<=Date.now())return false;
     cancelContinuity();continuity=candidate.request;continuityUntil=until;
     continuityTimer=setTimeout(()=>{cancelContinuity();authorityChanged();},Math.max(0,until-Date.now()));return true;
   },
   cancelContinuity(){cancelContinuity();authorityChanged();},
   /** This person kept, removed or restored something on their own device. */
   localChanged(){localStale=true;return update(page);},
   videoState(id:string){const card=savedVideo(id);return card?{local:allHeld(card),available:o.reachable()}:undefined;},
   playVideo(id:string){const card=savedVideo(id);if(!card||!allHeld(card)&&!o.reachable())return false;void playSaved(card);return true;},
   words(id:string){const card=cards.get(id);return card?[card.story.title,card.story.text].filter(Boolean).join(' '):undefined;},
   live(nodes:Map<string,HTMLElement>){
     live=nodes;liveAuthority();
     for(const [id,node] of live){const entry=entriesById.get(id);if(entry)o.grid.claim(id,entry.kind,[node]);}
     arrange();
   },
   close(){o.grid.onPageChange();clearTimeout(replacementTimer);for(const row of inactiveLive)if(!('heldRow' in row.dataset))row.inert=false;inactiveLive.clear();closed=true;version++;searchEpoch++;sharing.close();mark();observer?.disconnect();pause();for(const c of cards.values())c.dispose();for(const menu of tools.values())menu.remove();for(const link of clipLinks.values())link.remove();for(const e of live.values()){e.removeAttribute('data-kept-replaced');e.querySelector(':scope > .kept-session')?.remove();}o.controls.replaceChildren();o.controls.hidden=true;o.list.removeAttribute?.('data-post-tools');}};
}
