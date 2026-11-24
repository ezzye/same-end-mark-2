import {pageMembership} from './kept-page-membership';
import {openPruningJournal} from './kept-page-pruning';
import {currentPageConnection,onPageConnection,rememberOwnerPageManifest,keeperBridge,type PageConnection} from './persistent-page-entry';
import {readPageHead,publishPageHead} from './page-coordinator';
import {createKeptPageReplica,type PageReplica} from './kept-page-replica';
import {openKeptPageStore,createMemoryKeptPageStore,purgeKeptGuestCopy} from './kept-page-store';
import type {SavedShareHooks} from './saved-post-dialog';
import {createPageView} from './kept-page-view';
import {currentEngine} from './current-engine';
import type {PostMedia} from './post-media';
import {createPageContributions,type PageAnswer,type PageAsk} from './page-contribution';
import {textPost,timelinePost,type StoryAccess,type SourcePost} from './kept-page-post';
import {createPageWriter,type PageWriter} from './kept-page-writer';
import type {PageEntry,PageManifest} from '../page-manifest.mjs';
import type {TimelineItem} from './room-timeline';
import type {FeedEntry} from './room-feed';
import type {PeerEngine} from './contracts';

type Options=StoryAccess & SavedShareHooks & {
  controlOrigin:string; engine:()=>PeerEngine|undefined;peers:()=>string[];ownerPeer:()=>string|undefined;send:(id:string,raw:string)=>boolean;
  forwarding:()=>boolean;storage:()=>boolean;valid:()=>boolean;render:()=>void;preserveReading?:(change:()=>void)=>void;
  automaticAsset?:(entry:PageEntry)=>boolean;
  target:(key:string)=>HTMLElement|undefined|null;capture:()=>{id?:string;name:string};
  /** Files other people offer for the owner's page, and the answer to this person's own offer. */
  composerChanged:()=>void;asked:(waiting:readonly PageAsk[])=>void;answered:(answer:PageAnswer)=>void;
  timeline:HTMLElement;controls:HTMLElement;sound:(player:HTMLMediaElement|null)=>void;muted:()=>boolean;liveMedia:(id:string)=>boolean;
};
export function mountKeptPage(o:Options){
  let contributions:ReturnType<typeof createPageContributions>|undefined;
  let replica:PageReplica|undefined,writer:PageWriter|undefined,view:ReturnType<typeof createPageView>|undefined;
  let controller:AbortController|undefined,ctx:PageConnection|null=null,manifest:PageManifest|null=null;
  let membership=pageMembership(),joinedAt=0,liveKeys=new Map<string,string>();
  let journal:Awaited<ReturnType<typeof openPruningJournal>>|undefined;
  let buffer=new Map<string,{post:SourcePost;sessionId:string;sessionName:string}>();
  let alarm:ReturnType<typeof setTimeout>|undefined,writing=false;
  let sessionId='',lastCapture='';
  let lastGuestCopyRoom='';
  const purging=new Map<string,Promise<void>>();
  function stop(keepMembership=false){
    const hadComposer=!!contributions;
    controller?.abort();controller=undefined;contributions?.stop();contributions=undefined;o.asked([]);replica?.close();replica=undefined;writer=undefined;view?.close();view=undefined;
    if(alarm)clearTimeout(alarm);alarm=undefined;writing=false;buffer=new Map();if(keepMembership)membership.update(null);else membership=pageMembership();journal?.close();journal=undefined;manifest=null;liveKeys=new Map();ctx=null;
    if(hadComposer)o.composerChanged();
  }
  function report(error:unknown){view?.say(error instanceof Error?error.message:'The saved page could not be updated.');}
  function schedule(delay=180){
    if(!writer||!buffer.size||writing||alarm)return;
    const active=controller,author=writer;
    alarm=setTimeout(async()=>{
      alarm=undefined;if(active!==controller)return;
      const batch=buffer;buffer=new Map();writing=true;
      try{await author.append([...batch.values()]);}
      catch(e){if(active===controller){report(e);for(const [id,value] of batch)if(!buffer.has(id))buffer.set(id,value);}}
      finally{if(active===controller){writing=false;schedule(buffer.size?1500:180);}}
    },delay);
  }
  function refreshLiveNodes(){
    if(!view)return;
    const nodes=new Map<string,HTMLElement>();
    for(const [id,key] of liveKeys){const node=o.target(key);if(node&&node.parentElement===o.timeline)nodes.set(id,node);}
    view.live(nodes);
  }
  function visible(m:PageManifest|null){
    const changed=manifest?.hash!==m?.hash;
    if(!membership.update(m))return;
    manifest=m;
    void view?.update(m).catch(report);if(changed)o.render();
  }
  async function activate(page:PageConnection){
    if(!o.engine())throw Error('The page connection is not ready.');
    const engine=currentEngine(o.engine);
    ctx=page;joinedAt=Date.now();controller=new AbortController();const signal=controller.signal;
    const active=()=>!signal.aborted&&currentPageConnection()===page&&o.valid();
    sessionId=crypto.randomUUID();lastCapture='';
    const keeper=!!keeperBridge();
    const persist=!!page.privateKey||keeper||o.storage();
    const store=persist?await openKeptPageStore():createMemoryKeptPageStore();
    if(!active())return;
    if(persist&&!page.privateKey&&!keeper)lastGuestCopyRoom=page.roomId;
    const privateKey=page.privateKey,head=()=>readPageHead(page.roomId,{controlOrigin:o.controlOrigin,signal});
    const publish=(m:PageManifest)=>publishPageHead(m,{controlOrigin:o.controlOrigin,signal});
    const isOwner=!!privateKey;
    const currentDisplay=()=>active()&&(isOwner||replica?.isCurrentHead(manifest)===true);
    async function readDisplayed<T>(read:()=>Promise<T|null>,stillIncluded:(before:PageManifest,after:PageManifest)=>boolean){
      if(!currentDisplay())return null;
      const before=manifest;
      const bytes=await read();
      if(!currentDisplay()||!before||!manifest)return null;
      return before.hash===manifest.hash||stillIncluded(before,manifest)?bytes:null;
    }
    const storage=async()=>{const s=await store.status();if(active())view?.storage(s.usedBytes,s.budgetBytes);};
    view=createPageView({preserveReading:o.preserveReading,roomId:page.roomId,postLink:o.postLink,archiveOwnWords:o.archiveOwnWords,archiveSharedTarget:o.archiveSharedTarget,list:o.timeline,controls:o.controls,owner:isOwner,currentDisplay,
      readPost:(id,requested)=>readDisplayed(async()=>await store.readPost(page.roomId,id)??(requested?await replica?.requestPost(id):null)??null,
        (before,after)=>after.entries.some(e=>e.id===id&&e.hash===before.entries.find(old=>old.id===id)?.hash)),
      asset:(h,localOnly)=>readDisplayed(async()=>await store.readAsset(page.roomId,h)??(localOnly?null:await replica?.requestAsset(h))??null,
        (_before,after)=>after.entries.some(e=>e.assets?.includes(h))),
      assets:isOwner?undefined:(entry,signal)=>readDisplayed(
        async()=>await replica?.requestAssets(entry.assets??[],signal)??null,
        (_before,after)=>after.entries.some(e=>e.id===entry.id&&e.hash===entry.hash&&
          (e.assets??[]).join(',')===(entry.assets??[]).join(','))),
      held:hashes=>store.heldContent(page.roomId,hashes),reachable:()=>!!replica?.reachable(),
      async change(id,kind){await writer?.change({id,kind});await storage();},
      async budget(bytes){await store.setBudget(bytes);try{await writer?.enforceBudget();}finally{await storage();}},
      sound:o.sound,muted:o.muted,liveMedia:o.liveMedia});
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
    replica=createKeptPageReplica({roomId:page.roomId,sourceKey:page.sourceKey,engine,store,readHead:head,
      current:active,send:o.send,canServe:()=>active()&&(isOwner||o.forwarding()),canReceive:()=>active(),
      automaticAsset:o.automaticAsset,fullReplica:()=>isOwner||(keeper&&o.forwarding()),
      changed:visible,availabilityChanged:()=>view?.availability()});
    contributions=createPageContributions({roomId:page.roomId,engine,live:active,owner:()=>isOwner&&!!writer,ownerPeer:o.ownerPeer,send:o.send,asked:o.asked,answered:o.answered,add:post});
    o.composerChanged();
    for(const peer of o.peers())replica.ready(peer);
    if(writer&&await store.readPage(page.roomId))await writer.sync();else await replica.refresh();
    if(active()){await storage();o.render();}
  }
  onPageConnection(page=>{stop(!!page&&ctx?.roomId===page.roomId&&ctx.sourceKey===page.sourceKey);if(page)void activate(page).catch(e=>{if(ctx===page){report(e);if(!view){o.controls.hidden=false;o.controls.textContent=(e as Error).message;}}});});
  function currentChat(e:FeedEntry){
    const id=textPost(e).id;
    if(!membership.newChat(id))return false;
    // Signed history keeps its original issue time across peer replays. A new
    // conversation does not depend on an owner being online to curate it.
    return e.own||(e.issuedAtMs??e.arrivedAtMs??0)>=joinedAt;
  }
  function record(rows:readonly TimelineItem[],replies:readonly FeedEntry[]){
    if(!ctx)return rows;
    const capture=o.capture();
    if(capture.id&&capture.id!==lastCapture){sessionId=crypto.randomUUID();lastCapture=capture.id;}
    const sessionName=capture.name.trim().slice(0,100)||'Room conversation';
    const observe=(post:SourcePost)=>{
      if(writer&&!journal?.has(post.id))buffer.set(post.id,{post,sessionId,sessionName});
      return writer?!journal?.has(post.id):membership.includes(post.id);
    };
    for(const e of replies)if(e.parent&&e.author)observe(textPost(e));
    liveKeys.clear();
    const selected=rows.filter(row=>{
      const post=timelinePost(row,o);if(!post)return true;
      if(!observe(post)&&!(row.type==='text'&&currentChat(row.value)))return false;
      if(!post.withdrawn)liveKeys.set(post.id,row.key);return true;
    });
    schedule();return selected;
  }
  function purgeGuest(roomId:string){
    const existing=purging.get(roomId);if(existing)return existing;
    const task=removeGuest(roomId).finally(()=>purging.delete(roomId));
    purging.set(roomId,task);return task;
  }
  async function removeGuest(roomId:string){
    if(keeperBridge()||ctx?.roomId===roomId&&ctx.privateKey)return;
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
  return {get replica(){return peers;},get pictureShare(){return view?.pictureShare;},offers,purgeGuest,record,share,
    canSendContribution:(peer:string,frame:Parameters<NonNullable<typeof contributions>['canSend']>[1])=>contributions?.canSend(peer,frame)??false,
    attachmentScope:()=>contributions&&ctx&&o.valid()?ctx:undefined,
    accepts:()=>!!ctx&&!!contributions&&o.valid()&&(!!writer||!!o.ownerPeer()),
    decide:(key:string,add:boolean)=>contributions?.decide(key,add)??Promise.resolve(false),layout:refreshLiveNodes,stop,
    allowsLegacyMedia:(roomId:string,id:string)=>ctx?.roomId===roomId&&o.valid()&&
      (ctx.privateKey?!!journal&&!journal.has(id):replica?.isCurrentHead(manifest)===true&&membership.includes(id)),
    visibleReply:(e:FeedEntry)=>!ctx||!e.parent||(ctx.privateKey?!journal?.has(textPost(e).id):membership.includes(textPost(e).id)||currentChat(e)),
    pause:()=>view?.pause(),syncSound:()=>view?.syncSound(),refresh:()=>replica?.refresh().catch(report),
    preferenceChanged(){const p=currentPageConnection();if(!p||p.privateKey||keeperBridge())return;if(!o.storage()){void purgeGuest(p.roomId).catch(report);return;}stop();void activate(p).catch(report);}};
}
