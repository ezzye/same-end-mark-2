import {sameContinuityHead} from './saved-clip-continuity';
import {createFeedDisplay,createHeldRows,savedCovers,type PageNews} from './feed-display';
import {openPruningJournal} from './kept-page-pruning';
import {currentPageConnection,onPageConnection,rememberOwnerPageManifest,keeperShell,type PageConnection} from './persistent-page-entry';
import {readPageHead,publishPageHead} from './page-coordinator';
import {createKeptPageReplica,type PageReplica} from './kept-page-replica';
import {openKeptPageStore,createMemoryKeptPageStore,purgeKeptGuestCopy} from './kept-page-store';
import type {SavedShareHooks} from './saved-post-dialog';
import {createPageView} from './kept-page-view';
import type {GridView} from './grid-view';
import {currentEngine} from './current-engine';
import type {PostMedia} from './post-media';
import {createPageContributions,type PageAnswer,type PageAsk} from './page-contribution';
import {createKeptPageChat} from './kept-page-chat';
import {textPost,timelinePost,shouldCapturePageText,type StoryAccess,type SourcePost} from './kept-page-post';
import {createPageWriter,type PageWriter} from './kept-page-writer';
import {pageContentHash,type PageEntry,type PageManifest} from '../page-manifest.mjs';
import type {TimelineItem} from './room-timeline';
import type {FeedEntry} from './room-feed';
import type {PeerEngine} from './contracts';
import {checkRoomCopy,type RoomCopy} from './room-copy';
import {createLocalKeep,type LocalKeep} from './local-keep';

type Options=StoryAccess & SavedShareHooks & {
  controlOrigin:string; engine:()=>PeerEngine|undefined;peers:()=>string[];ownerPeer:()=>string|undefined;copyIdentity:()=>string;send:(id:string,raw:string)=>boolean;
  forwarding:()=>boolean;storage:()=>boolean;valid:()=>boolean;render:()=>void;preserveReading?:(change:()=>void)=>void;
  receipt?:(peer:string,copy:RoomCopy)=>void;
  visitorReply?:(peer:string,head:string,id:string)=>void;
  automaticAsset?:(entry:PageEntry)=>boolean;
  holdBackgroundMedia?:()=>boolean;
  holdBackgroundVideo?:()=>boolean;
  enableStorage?:()=>boolean;
  /** What this person keeps on, and has taken off, their own device. */
  localKeep?:LocalKeep;
  target:(key:string)=>HTMLElement|undefined|null;capture:()=>{id?:string;name:string};
  /** Files other people offer for the owner's page, and the answer to this person's own offer. */
  composerChanged:()=>void;archiveAuthorityChanged?:()=>void;asked:(waiting:readonly PageAsk[])=>void;answered:(answer:PageAnswer)=>void;
  timeline:HTMLElement;grid:GridView;controls:HTMLElement;sound:(player:HTMLMediaElement|null)=>void;muted:()=>boolean;liveMedia:(id:string)=>boolean;
};
type ViewOptions=Parameters<typeof createPageView>[0];
type PageLink=Pick<ViewOptions,'readPost'|'asset'|'assets'|'held'|'reachable'|'change'|'budget'>&{currentDisplay:()=>boolean};
const screenFor=(p:PageConnection)=>[p.roomId,p.sourceKey,!!p.privateKey].join(' ');
const matches=(a:PageEntry,b:PageEntry)=>a.id===b.id&&a.hash===b.hash&&(a.assets??[]).join(',')===(b.assets??[]).join(',');
export function mountKeptPage(o:Options){
  const localKeep=o.localKeep??createLocalKeep();
  let pageChanged:(()=>void)|undefined,localLink:Parameters<typeof createPageView>[0]['local'];
  let refreshChoices:(()=>Promise<void>)|undefined,choiceAlarm:ReturnType<typeof setTimeout>|undefined;
  localKeep.onChange((external,room)=>{
    if(!external||!choiceRoom||room&&room!==choiceRoom||!refreshChoices)return;
    clearTimeout(choiceAlarm);
    choiceAlarm=setTimeout(()=>{
      choiceAlarm=undefined;
      void refreshChoices?.().catch(report);
    },25);
  });
  /** True for a post this reader took off their own device. An owner's page has no such posts. */
  let choiceRoom='';
  const hiddenHere=(id:string)=>!!choiceRoom&&localKeep.hidden(choiceRoom,id);
  let contributions:ReturnType<typeof createPageContributions>|undefined;
  let replica:PageReplica|undefined,writer:PageWriter|undefined,view:ReturnType<typeof createPageView>|undefined;
  let controller:AbortController|undefined,ctx:PageConnection|null=null,manifest:PageManifest|null=null;
  let display=createFeedDisplay(),shownFor='',ownerScreen=false,expiry:ReturnType<typeof setTimeout>|undefined;
  let joinedAt=0,liveKeys=new Map<string,string>(),link:PageLink|undefined;
  const heldRows=createHeldRows(),lastShown=new Map<string,{id:string;words:string}>();
  let heldCheck:ReturnType<typeof setTimeout>|undefined;
  let journal:Awaited<ReturnType<typeof openPruningJournal>>|undefined;
  let buffer=new Map<string,{post:SourcePost;sessionId:string;sessionName:string}>();
  const observedText=new Set<string>(); // Queued or awaiting confirmation in the current writer batch.
  let alarm:ReturnType<typeof setTimeout>|undefined,writing=false;
  let inFlight:Promise<boolean>|undefined,writingText=false;
  let sessionId='',lastCapture='';
  const retainedChat=createKeptPageChat({read:entry=>link?.readPost(entry.id,false)??Promise.resolve(null),changed:()=>o.render()});
  let lastGuestCopyRoom='';
  let measure:(()=>Promise<RoomCopy|undefined>)|undefined;
  let preparedHead:{page:PageConnection;hash:string;revision:number;until:number;storage:boolean}|undefined;
  const online=()=>globalThis.navigator?.onLine!==false;
  async function prepareContinuity(next:PageConnection,signal:AbortSignal){
    preparedHead=undefined;
    const old=ctx,shown=manifest,candidate=view?.continuityCandidate(),storage=o.storage();
    if(!old||old.privateKey||next.privateKey||old.roomId!==next.roomId||old.sourceKey!==next.sourceKey||old.viewerToken!==next.viewerToken||!shown||!candidate||!link?.currentDisplay()||!online())return;
    const deny=(kind:'waiting'|'gone')=>{if(ctx===old&&currentPageConnection()===old&&manifest===shown){preparedHead=undefined;view?.cancelContinuity();learn({kind});}};
    const timeout=new AbortController(),timer=setTimeout(()=>timeout.abort(),2500);
    const abort=()=>timeout.abort();signal.addEventListener('abort',abort,{once:true});
    try{
      const head=await readPageHead(old.roomId,{controlOrigin:o.controlOrigin,signal:timeout.signal});
      if(signal.aborted||ctx!==old||currentPageConnection()!==old||manifest!==shown)return;
      if(!head){deny('gone');return;}
      if(!sameContinuityHead(old,next,shown,head)||!display.accepts(head)){deny('waiting');return;}
      if(!link?.currentDisplay()||o.storage()!==storage||!online()||!shown.entries.some(entry=>matches(entry,candidate.entry))||hiddenHere(candidate.entry.id))return;
      const provedAt=Date.now();
      // Called synchronously only after the replacement welcome authenticates.
      return ()=>{
        if(Date.now()-provedAt>=2000||signal.aborted||ctx!==old||currentPageConnection()!==old||manifest!==shown||!link?.currentDisplay()||o.storage()!==storage||!online()||hiddenHere(candidate.entry.id))return;
        if(view?.allowContinuity(candidate,provedAt+2000))preparedHead={page:next,hash:head.hash,revision:head.revision,until:provedAt+2000,storage};
      };
    }catch(error){if(!signal.aborted)deny([401,403,404,410].includes((error as {status?:number})?.status??0)?'gone':'waiting');}
    finally{clearTimeout(timer);signal.removeEventListener('abort',abort);}
  }
  const purging=new Map<string,Promise<void>>();
  function stop(keepScreen=false){
    globalThis.document?.defaultView?.removeEventListener('beforeunload',warnPending);
    if(keepScreen)retainedChat.suspend();else retainedChat.reset();
    const hadComposer=!!contributions;
    controller?.abort();controller=undefined;contributions?.stop();contributions=undefined;o.asked([]);
    measure=undefined;
    replica?.close();replica=undefined;writer=undefined;link=undefined;
    if(alarm)clearTimeout(alarm);alarm=undefined;writing=false;inFlight=undefined;writingText=false;buffer=new Map();
    journal?.close();journal=undefined;manifest=null;ctx=null;pageChanged=undefined;localLink=undefined;observedText.clear();
    clearTimeout(choiceAlarm);choiceAlarm=undefined;refreshChoices=undefined;
    if(keepScreen&&view)learn({kind:'waiting'});
    else{
      clearTimeout(expiry);expiry=undefined;clearTimeout(heldCheck);heldCheck=undefined;
      heldRows.clear();lastShown.clear();view?.close();view=undefined;choiceRoom='';
      display=createFeedDisplay();shownFor='';liveKeys=new Map();
    }
    if(hadComposer)o.composerChanged();
  }
  function report(error:unknown){view?.say(error instanceof Error?error.message:'The saved page could not be updated.');}
  const pendingText=()=>writingText||[...buffer.values()].some(item=>item.post.kind==='text');
  function warnPending(event:BeforeUnloadEvent){
    if(!pendingText())return;
    event.preventDefault();event.returnValue='';
  }
  function watchPending(){
    const view=globalThis.document?.defaultView;
    if(pendingText())view?.addEventListener('beforeunload',warnPending);
    else view?.removeEventListener('beforeunload',warnPending);
  }
  function writeBatch():Promise<boolean>{
    if(inFlight)return inFlight;
    if(!writer||!buffer.size)return Promise.resolve(!pendingText());
    const active=controller,author=writer,batch=buffer;
    buffer=new Map();writing=true;writingText=[...batch.values()].some(item=>item.post.kind==='text');
    const task=(async()=>{
      try{
        await author.append([...batch.values()]);
        if(active===controller)for(const id of batch.keys())observedText.delete(id);
        return true;
      }
      catch(e){
        if(active===controller){if(writingText)view?.say('Some chat is not saved to the page yet. Stay in the room and try again.');else report(e);for(const [id,value] of batch)if(!buffer.has(id))buffer.set(id,value);}
        return false;
      }
    })();
    inFlight=task;
    void task.finally(()=>{
      if(inFlight!==task)return;
      inFlight=undefined;writingText=false;watchPending();
      if(active===controller){writing=false;schedule(buffer.size?1500:180);}
    });
    return task;
  }
  function schedule(delay=180){
    if(!writer||!buffer.size||writing||alarm)return;
    const active=controller;
    alarm=setTimeout(()=>{alarm=undefined;if(active===controller)void writeBatch();},delay);
  }
  /** Normal leave can wait for the signed page, without silently discarding a failed save. */
  async function flushPending(){
    if(alarm)clearTimeout(alarm);alarm=undefined;
    while(pendingText()){
      const current=inFlight??writeBatch();
      if(!await current)return false;
      // Let the completion handler release the in-flight slot before another batch.
      await Promise.resolve();
      if(!writer)return false;
      if(alarm)clearTimeout(alarm);alarm=undefined;
    }
    return true;
  }
  const mayKeepLive=(id:string)=>!hiddenHere(id)&&display.mayKeepLive(id)&&(!ownerScreen||!journal?.has(id));
  const refreshHeldLayout=()=>o.preserveReading?o.preserveReading(refreshLiveNodes):refreshLiveNodes();
  function refreshLiveNodes(){
    if(!view)return;
    const page=view;
    const nodes=new Map<string,HTMLElement>();
    for(const [id,key] of liveKeys){const node=o.target(key);if(node&&node.parentElement===o.timeline)nodes.set(id,node);}
    // The timeline can stop drawing a row that is still live, so a held row is judged by what is drawn.
    const held=heldRows.settle((id,words)=>!nodes.has(id)&&mayKeepLive(id)&&!savedCovers(page.words(id),words));
    for(const [id,element] of held)nodes.set(id,element);
    view.live(nodes);
    clearTimeout(heldCheck);const next=heldRows.nextCheckMs();
    heldCheck=next===undefined?undefined:setTimeout(()=>{heldCheck=undefined;refreshHeldLayout();},next+50);
  }
  function expireDisplay(){
    if(!display.expire())return;
    manifest=null;heldRows.clear();o.archiveAuthorityChanged?.();void view?.update(null).catch(report);o.render();
  }
  // A background tab can miss its wall-clock timer. Check before it becomes readable again.
  globalThis.document?.addEventListener('visibilitychange',expireDisplay);
  globalThis.document?.defaultView?.addEventListener('pageshow',expireDisplay);
  globalThis.document?.defaultView?.addEventListener('offline',()=>{if(ctx&&!ctx.privateKey)learn({kind:'waiting'});});
  globalThis.document?.defaultView?.addEventListener('online',()=>{void replica?.refresh().catch(report);});
  function learn(news:PageNews){
    const change=display.accept(news);
    if(change==='rejected')return;
    clearTimeout(expiry);expiry=undefined;
    if(news.kind==='waiting'){
      view?.authorityChanged();o.archiveAuthorityChanged?.();
      const left=display.waitLeftMs();
      if(left!==undefined)expiry=setTimeout(expireDisplay,left);
      return;
    }
    manifest=display.page();
    if(!manifest)heldRows.clear();
    pageChanged?.();
    const updated=view?.update(manifest);
    if(heldRows.size())refreshHeldLayout();
    void updated?.then(()=>{if(heldRows.size())refreshHeldLayout();}).catch(report);
    if(news.kind==='gone'||change==='changed'){o.archiveAuthorityChanged?.();o.render();}
  }
  const visible=(m:PageManifest)=>learn({kind:'list',page:m});
  async function activate(page:PageConnection){
    if(!o.engine())throw Error('The page connection is not ready.');
    const engine=currentEngine(o.engine);
    ctx=page;
    if(screenFor(page)!==shownFor)joinedAt=Date.now();
    controller=new AbortController();const signal=controller.signal;
    const active=()=>!signal.aborted&&currentPageConnection()===page&&o.valid();
    sessionId=crypto.randomUUID();lastCapture='';
    const keeper=keeperShell();
    const reader=!page.privateKey&&!keeper;
    const persist=!reader||o.storage();
    const store=persist?await openKeptPageStore(reader?()=>active()&&o.storage():undefined):createMemoryKeptPageStore();
    if(!active())return;
    if(persist&&!page.privateKey&&!keeper)lastGuestCopyRoom=page.roomId;
    const privateKey=page.privateKey;
    const head=async()=>{
      const next=await readPageHead(page.roomId,{controlOrigin:o.controlOrigin,signal});
      const proof=preparedHead;
      if(proof?.page===page){
        preparedHead=undefined;
        if(!next||next.roomId!==page.roomId||next.sourceKey!==page.sourceKey||next.hash!==proof.hash||next.revision!==proof.revision||proof.until<=Date.now()||proof.storage!==o.storage()||!online())view?.cancelContinuity();
      }
      return next&&active()&&display.accepts(next)?next:null;
    };
    const publish=(m:PageManifest)=>publishPageHead(m,{controlOrigin:o.controlOrigin,signal});
    const isOwner=!!privateKey;
    let boundReplica:PageReplica|undefined;
    const currentDisplay=()=>active()&&(isOwner||!display.waiting()&&globalThis.navigator?.onLine!==false&&boundReplica?.isCurrentHead(manifest)===true);
    async function readDisplayed<T>(read:()=>Promise<T|null>,stillIncluded:(after:PageManifest)=>boolean){
      const before=manifest;
      if(!currentDisplay()||!before||!stillIncluded(before))return null;
      const bytes=await read();
      return currentDisplay()&&manifest&&stillIncluded(manifest)?bytes:null;
    }
    const storage=async()=>{const s=await store.status();if(active())view?.storage(s.usedBytes,s.budgetBytes);};
    link={currentDisplay,
      readPost:(id,requested)=>{
        const wanted=manifest?.entries.find(e=>e.id===id);
        if(!wanted)return Promise.resolve(null);
        return readDisplayed(async()=>{
          const local=await store.readPost(page.roomId,id);
          const bytes=local??(requested&&currentDisplay()?await boundReplica?.requestPost(id):null);
          return bytes&&await pageContentHash(bytes)===wanted.hash?bytes:null;
        },after=>!hiddenHere(id)&&after.entries.some(e=>matches(e,wanted)));
      },
      asset:(h,localOnly)=>readDisplayed(async()=>{
        const local=await store.readAsset(page.roomId,h);
        return local??(localOnly||!currentDisplay()?null:await boundReplica?.requestAsset(h))??null;
      },after=>after.entries.some(e=>!hiddenHere(e.id)&&e.assets?.includes(h))),
      assets:isOwner?undefined:(entry,signal)=>readDisplayed(
        async()=>await boundReplica?.requestAssets(entry.assets??[],signal)??null,
        after=>!hiddenHere(entry.id)&&after.entries.some(e=>matches(e,entry))),
      held:async hashes=>{const contents=await store.heldContent(page.roomId,hashes);return active()?contents:new Set<string>();},
      reachable:()=>!!boundReplica?.reachable(),
      async change(id,kind){await writer?.change({id,kind});await storage();},
      async budget(bytes){await store.setBudget(bytes);try{await writer?.enforceBudget();if(!isOwner)await store.fit?.(page.roomId);}finally{await storage();if(active())view?.availability();}}};
    shownFor=screenFor(page);ownerScreen=isOwner;
    // A reader in a browser chooses what stays on their own device. The apps made for keeping hold the whole page.
    const room=page.roomId,ownChoices=reader&&!!store.protect&&!!store.dropContent;
    choiceRoom=ownChoices?room:'';
    const refs=(e:PageEntry)=>[e.hash,...(e.assets??[])];
    const protect=()=>{
      if(!ownChoices||!manifest)return [];
      const pinned=new Set<string>(),visible=new Set<string>(),removed=new Set<string>();
      for(const e of manifest.entries){
        const hidden=hiddenHere(e.id), kept=localKeep.kept(room,e.id);
        for(const h of refs(e)){
          (hidden?removed:visible).add(h);
          if(persist&&(kept||page.keeping)&&!hidden)pinned.add(h);
        }
      }
      for(const h of visible)removed.delete(h);
      store.protect!(room,[...pinned],[...removed],()=>active()&&!choiceAlarm);
      return [...removed];
    };
    let choiceHead='';
    if(ownChoices)pageChanged=()=>{
      if(!manifest||manifest.hash===choiceHead)return;
      choiceHead=manifest.hash;
      try{localKeep.prune(room,new Set(manifest.entries.map(e=>e.id)));}catch(error){report(error);}
      const removed=protect();
      if(removed.length)void store.dropContent!(room,removed).then(storage).catch(report);
    };
    const syncChoices=async()=>{
      if(!active())return;
      const removed=protect();
      boundReplica?.choicesChanged();
      await Promise.all([view?.localChanged(),removed.length?store.dropContent!(room,removed):undefined]);
      if(!active())return;
      o.render();await storage();view?.availability();
    };
    if(ownChoices)refreshChoices=syncChoices;
    localLink=ownChoices?{
      kept:id=>persist&&localKeep.kept(room,id),hidden:id=>localKeep.hidden(room,id),hiddenCount:()=>localKeep.hiddenCount(room),
      async keep(entry,on){
        if(on&&!persist){
          if(!confirm('Turn on temporary browser copies to keep this post? The browser may also save other posts, clips and audio from the room.'))return;
          if(!active())return;
          const wasKept=localKeep.kept(room,entry.id);
          localKeep.keep(room,entry.id,true);
          if(!o.enableStorage?.()){
            if(!wasKept)localKeep.keep(room,entry.id,false);
            throw Error('Temporary browser copies could not be turned on. Use Viewing and data settings and try again.');
          }
          return;
        }
        localKeep.keep(room,entry.id,on);protect();
        boundReplica?.choicesChanged();
        await view?.localChanged();
        if(!on||!active())return;
        // Give this choice priority now and whenever a peer with a copy returns.
        const hashes=refs(entry),held=await store.heldContent(room,hashes);
        if(!active()||!localKeep.kept(room,entry.id))return;
        if(hashes.some(h=>!held.has(h))){
          view?.say('Marked to keep. Copying needs a device with the post and storage space here.');
        }
      },
      async remove(entry){
        localKeep.hide(room,entry.id);
        await syncChoices();
        if(active())view?.say('Removed from this device. It is still in the room for everyone else.');
      },
      restore(){
        try{localKeep.restore(room);}catch(error){report(error);}
        void syncChoices().catch(report);
      },
    }:undefined;
    view??=createPageView({panel:isOwner||ownChoices||keeper,storageEnabled:persist,preserveReading:o.preserveReading,roomId:page.roomId,postLink:o.postLink,shareAllowed:o.shareAllowed,archiveOwnWords:o.archiveOwnWords,archiveSharedTarget:o.archiveSharedTarget,list:o.timeline,grid:o.grid,controls:o.controls,owner:isOwner,
      currentDisplay:()=>!!link?.currentDisplay(),
      readPost:async(id,requested)=>await link?.readPost(id,requested)??null,
      asset:async(h,localOnly)=>await link?.asset(h,localOnly)??null,
      assets:isOwner?undefined:async(entry,signal)=>await link?.assets?.(entry,signal)??null,
      held:async hashes=>await link?.held(hashes)??new Set<string>(),reachable:()=>!!link?.reachable(),
      change:async(id,kind)=>{await link?.change(id,kind);},budget:async bytes=>{await link?.budget(bytes);},
      sound:o.sound,muted:o.muted,liveMedia:o.liveMedia,
      // The view outlives a reconnection, so it reaches this connection's choices through the name above.
      local:ownChoices?{kept:id=>localLink?.kept(id)??false,hidden:id=>localLink?.hidden(id)??false,hiddenCount:()=>localLink?.hiddenCount()??0,
        keep:async(entry,on)=>{await localLink?.keep(entry,on);},remove:async entry=>{await localLink?.remove(entry);},restore:()=>localLink?.restore()}:undefined});
    if(privateKey){
      if(!await store.readPage(page.roomId)&&page.manifest){
        if(!active())return;
        if(!page.manifest.entries.length)await store.commitPage(page.sourceKey,page.manifest,[]);
        else view.say('Connect a device that holds this page to recover its posts.');
      }
      const grooming=await openPruningJournal(page.roomId);if(!active()){grooming.close();return;}journal=grooming;await grooming.refresh(await store.readPage(page.roomId));
      if(!active())return;
      writer=createPageWriter({roomId:page.roomId,sourceKey:page.sourceKey,privateKey,signal,store,readHead:head,publish,
        remember:m=>rememberOwnerPageManifest(page.roomId,m),groom:grooming,mediaFailed:words=>view?.say(words),published:m=>{if(!active()||manifest?.hash===m.hash)return;visible(m);void replica?.refresh().catch(report);void storage().catch(report);}});
    }
    if(!active())return;
    const check=checkRoomCopy(store);
    measure=async()=>{
      const shown=manifest;
      if(!shown||!persist)return;
      const current=()=>active()&&manifest?.hash===shown.hash&&currentDisplay()&&
        !!boundReplica?.isCurrentHead(shown)&&!writing&&!buffer.size;
      const copy=await check(shown,current,hiddenHere);
      if(!copy||!current())return;
      if(!isOwner&&!o.forwarding())copy.paused=true;
      return copy;
    };
    boundReplica=replica=createKeptPageReplica({roomId:page.roomId,sourceKey:page.sourceKey,engine,store,readHead:head,
      current:active,send:o.send,canServe:()=>active()&&(isOwner||o.forwarding()),canReceive:()=>active(),
      receipt:isOwner?o.receipt:undefined,visitorReply:o.visitorReply,
      channelOpen:peer=>!!o.engine()?.pageChannelOpen?.(peer),
      reading:()=>!isOwner&&!page.deviceId&&!page.keeping,
      isOwnerPeer:peer=>o.ownerPeer()===peer,copyIdentity:o.copyIdentity,
      automaticAsset:o.automaticAsset,holdBackgroundMedia:o.holdBackgroundMedia,holdBackgroundVideo:o.holdBackgroundVideo,fullReplica:()=>isOwner||((keeper||!!page.keeping&&persist)&&o.forwarding()),
      keepEntry:ownChoices&&persist?entry=>localKeep.kept(room,entry.id):undefined,
      skipEntry:ownChoices?entry=>localKeep.hidden(room,entry.id):undefined,
      changed:m=>{if(m&&active()){visible(m);retainedChat.available();if(ownChoices)void storage().catch(report);}},
      unavailable:kind=>{if(active()&&!isOwner){preparedHead=undefined;view?.cancelContinuity();learn({kind});}},
      availabilityChanged:()=>{if(active())view?.availability();}});
    contributions=createPageContributions({roomId:page.roomId,engine,live:active,owner:()=>isOwner&&!!writer,ownerPeer:o.ownerPeer,send:o.send,asked:o.asked,answered:o.answered,add:post});
    o.composerChanged();
    for(const peer of o.peers())replica.ready(peer);
    if(writer&&await store.readPage(page.roomId))await writer.sync();
    else try{await replica.refresh()}catch(error){
      // A temporary coordinator outage does not prevent live viewing. Let
      // the existing replica retry. Only a verified page clears this notice.
      const code=(error as {status?:number})?.status;
      if(isOwner||!active()||!view||!(code!==undefined&&code>=500&&code<600))throw error;
      if(!currentDisplay())view.pageDelayed();
    }
    if(active()){await storage();o.render();}
  }
  onPageConnection(page=>{stop(!!page&&screenFor(page)===shownFor);if(page)void activate(page).catch(e=>{if(ctx===page){report(e);if(!view){o.controls.hidden=false;o.controls.textContent=(e as Error).message;}}});});
  const readerWaiting=()=>!ctx&&!!view&&!ownerScreen;
  function currentChat(e:FeedEntry){
    const id=textPost(e).id;
    if(!display.newChat(id))return false;
    // A peer can replay an old chat at any time. Only signed issue times
    // distinguish it from a new conversation that can appear before the next list.
    return e.own||(e.issuedAtMs!==undefined&&e.issuedAtMs>=joinedAt);
  }
  function record(rows:readonly TimelineItem[],replies:readonly FeedEntry[]){
    // While a reader's page reconnects, the rows stay chosen by the list still on screen.
    if(!ctx&&!readerWaiting())return rows;
    const capture=o.capture();
    if(capture.id&&capture.id!==lastCapture){sessionId=crypto.randomUUID();lastCapture=capture.id;}
    const sessionName=capture.name.trim().slice(0,100)||'Room conversation';
    let newText=false;
    const listedText=new Set(manifest?.entries.filter(e=>e.kind==='text').map(e=>e.id));
    // A participant can speak while the owner's verified page is still opening.
    // The writer rechecks the removal journal before committing these observations.
    if(ctx?.privateKey&&(!writer||!manifest)){
      for(const entry of replies)if(currentChat(entry)){
        const post=textPost(entry);
        if(!observedText.has(post.id)){
          observedText.add(post.id);buffer.set(post.id,{post,sessionId,sessionName});newText=true;
        }
      }
    }
    const observe=(post:SourcePost)=>{
      if(writer&&!journal?.has(post.id)){
        if(post.kind!=='text')buffer.set(post.id,{post,sessionId,sessionName});
        else if(manifest&&shouldCapturePageText(post.id,listedText,observedText,!!journal?.has(post.id))){
          observedText.add(post.id);buffer.set(post.id,{post,sessionId,sessionName});newText=true;
        }
      }
      return writer?!journal?.has(post.id):display.includes(post.id);
    };
    for(const e of replies)if(e.parent&&e.author)observe(textPost(e));
    liveKeys.clear();
    const selected=rows.filter(row=>{
      const post=timelinePost(row,o);if(!post)return true;
      if(hiddenHere(post.id))return false;
      const waiting=o.isWaiting?.(row);
      if(!observe(post)&&!(row.type==='text'&&currentChat(row.value))&&!waiting)return false;
      if(!post.withdrawn){
        liveKeys.set(post.id,row.key);
        if(waiting)lastShown.delete(row.key);else remember(row.key,post);
      }
      return true;
    });
    if(newText){watchPending();if(alarm){clearTimeout(alarm);alarm=undefined;}}
    schedule(newText?0:180);return selected;
  }
  function purgeGuest(roomId:string){
    const existing=purging.get(roomId);if(existing)return existing;
    const task=removeGuest(roomId).finally(()=>purging.delete(roomId));
    purging.set(roomId,task);return task;
  }
  async function removeGuest(roomId:string){
    if(keeperShell()||ctx?.roomId===roomId&&ctx.privateKey)return;
    if(lastGuestCopyRoom!==roomId&&ctx?.roomId!==roomId)return;
    const current=currentPageConnection();
    if(current?.roomId===roomId)stop();
    await purgeKeptGuestCopy(roomId);if(lastGuestCopyRoom===roomId)lastGuestCopyRoom='';
    if(current&&currentPageConnection()===current&&!ctx)await activate(current);
  }
  /** Confirm this particular attachment in the signed page before acknowledging it. */
  async function post(id:string,name:string,words:string,media:PostMedia){
    const author=writer,signal=controller?.signal;
    if(!author||!ctx||!signal||signal.aborted||!o.valid())return false;
    const by=name.trim().slice(0,40)||'Host',text=words.trim().slice(0,280);
    const added=await author.append([{
      post:{id,kind:media.kind,revision:id,at:Date.now(),story:{by,title:'',text},media:{mime:media.mime,read:async()=>[media.bytes]}},
      sessionId,sessionName:o.capture().name.trim().slice(0,100)||'Room conversation',
    }],id);
    return added===true;
  }
  /** A part of a file this person chose to offer. It is served whether or not they pass other people's files on. */
  const offers=(hash:string,peer?:string)=>!!contributions?.canServeHash(hash,peer);
  /** One door for room peers: the page copy and offered files share the connection. */
  const peers={
    ready:(id:string)=>replica?.ready(id),
    forget:(id:string)=>{replica?.forget(id);contributions?.forget(id);},
    receive:(id:string,raw:string)=>!!replica?.receive(id,raw)||!!contributions?.receive(id,raw),
    canServeHash:(hash:string,peer?:string)=>!!replica?.canServeHash(hash,peer)||offers(hash,peer),
    authorizeObject:async(hash:string,peer?:string)=>offers(hash,peer)||!!await replica?.authorizeObject(hash,peer),
    loadObject:async(hash:string,peer?:string)=>contributions?.loadObject(hash,peer)??await replica?.loadObject(hash,peer),
  };
  /** Post a file with words: straight onto the owner's page, or offered to the owner by anyone else. */
  async function share(page:object,id:string,name:string,words:string,media:PostMedia){
    if(page!==ctx||!o.valid())return false;
    if(writer)return await post('post:'+id,name,words,media)?'owner' as const:false;
    return await contributions?.offer(name.trim()||'Guest',words.trim(),media)?'asked' as const:false;
  }
  function remember(key:string,post:SourcePost){
    if(post.kind!=='transcript'&&post.kind!=='text'&&post.kind!=='commentary')return;
    lastShown.delete(key);lastShown.set(key,{id:post.id,words:[post.story.title,post.story.text].filter(Boolean).join(' ')});
    if(lastShown.size>600)for(const old of lastShown.keys()){lastShown.delete(old);if(lastShown.size<=400)break;}
  }
  function keepOnScreen(key:string,element:HTMLElement){
    const shown=lastShown.get(key);lastShown.delete(key);
    if(!view||!shown?.words||element.hidden||element.hasAttribute('data-kept-replaced')||
      !mayKeepLive(shown.id)||savedCovers(view.words(shown.id),shown.words))return false;
    heldRows.hold(shown.id,element,shown.words);return true;
  }
  return {copyStatus:()=>measure?.(),
    receipt:(copy:RoomCopy)=>replica?.receipt(copy),
    probeVisitor:(peer:string,head:string,id:string)=>!!replica?.probeVisitor(peer,head,id),
    async keepChanged(){await refreshChoices?.();await replica?.refresh();},
    get replica(){return peers;},get pictureShare(){return view?.pictureShare;},offers,purgeGuest,record,share,
    canSendContribution:(peer:string,frame:Parameters<NonNullable<typeof contributions>['canSend']>[1])=>contributions?.canSend(peer,frame)??false,
    attachmentScope:()=>contributions&&ctx&&o.valid()?ctx:undefined,
    accepts:()=>!!ctx&&!!contributions&&o.valid()&&(!!writer||!!o.ownerPeer()),
    decide:(key:string,add:boolean)=>contributions?.decide(key,add)??Promise.resolve(false),layout:refreshLiveNodes,stop,keepOnScreen,pendingText,flushPending,
    prepareContinuity,
    videoState:(id:string)=>view?.videoState(id),playVideo:(id:string)=>view?.playVideo(id)??false,
    legacyCurrent:(id:string)=>!hiddenHere(id)&&(display.newChat(id)||!!ctx?.privateKey&&!!journal&&!journal.has(id)||
      link?.currentDisplay()===true&&display.includes(id)),
    allowsLegacyMedia:(roomId:string,id:string)=>ctx?.roomId===roomId&&o.valid()&&!hiddenHere(id)&&
      (ctx.privateKey?!!journal&&!journal.has(id):link?.currentDisplay()===true&&display.includes(id)),
    chatEntries:(live:readonly FeedEntry[])=>{
      if(!ctx&&!readerWaiting())return [...live];
      const eligible=live.filter(e=>{const id=textPost(e).id;return !hiddenHere(id)&&(ctx?.privateKey&&journal?!journal.has(id):display.includes(id)||currentChat(e));});
      const entries=display.page()?.entries.filter(e=>!hiddenHere(e.id))??[];
      return retainedChat.project(entries,eligible,link?.currentDisplay()===true);
    },
    visibleReply:(e:FeedEntry)=>{
      const id=textPost(e).id;
      return !hiddenHere(id)&&((!ctx&&!readerWaiting())||!e.parent||(ctx?.privateKey&&journal?!journal.has(id):display.includes(id)||currentChat(e)));
    },
    pause:()=>view?.pause(),syncSound:()=>view?.syncSound(),refresh:()=>replica?.refresh().catch(report),
    deliveryChanged:()=>replica?.deliveryChanged(),
    automaticAssetChanged:()=>replica?.choicesChanged(),
    preferenceChanged(){const p=currentPageConnection();if(!p||p.privateKey||keeperShell())return;if(!o.storage()){void purgeGuest(p.roomId).catch(report);return;}stop();void activate(p).catch(report);}};
}
