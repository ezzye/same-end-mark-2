import {joinRequestCards,joinRequestCopy,waitingRequests,type JoinDecision,type JoinRequest} from './join-requests';
import {roomPeopleLabel} from './room-presence';
import {roomTimeLeft} from './room-home';
import {parsePublicRoomRoute,privatePageLink} from './public-room-link';
import {directoryJoinLink, directoryAvailabilityLabel, type DirectoryAvailability} from './room-access';

type Host={roomId:string;hostToken:string};
type ListedRoom = {
 roomId: string;
 title: string;
 description: string;
 host: string;
 participants: number;
 expiresAtMs?: number;
 share?: string;
 pageSource?:string;
 availability?: DirectoryAvailability;
 coverRevision?: string;
};
type VisibleRoom = {
 card:HTMLElement; metadata:HTMLElement; title:HTMLElement; description:HTMLElement; visual:HTMLElement;
 badge:HTMLElement; room:ListedRoom; updated:number; present:boolean; near:boolean;
 coverRevision?:string; coverUrl?:string; coverRequest?:AbortController;
};
const REFRESH_MS = 10_000;
const COUNT_FRESHNESS_MS = 3 * REFRESH_MS;
function roomRank(room: ListedRoom, target?: ListedRoom) {
 if (target?.roomId === room.roomId) return -1;
 return room.availability==='host-away' ? 2 : room.availability==='waiting-for-share' ? 1 : 0;
}
function showDescription(node:HTMLElement, room:ListedRoom) {
 node.textContent=room.description;
 node.hidden=room.description.trim()==='Join the conversation.';
}
function roomBadge(room: ListedRoom) {
 if(room.pageSource)return room.availability?'Page offline':'Page open';
 return room.availability === 'host-away' ? 'Host away' : room.availability === 'waiting-for-share' ? 'Waiting for sharing' : 'Live room';
}
function roomMetadata(room: ListedRoom) {
 const expiry = room.expiresAtMs ? roomTimeLeft(room.expiresAtMs) : '';
 return ['Hosted by ' + room.host, roomPeopleLabel(room.participants), expiry].filter(Boolean).join(' · ');
}

const directoryCopy={
 ask:'Ask to join',asked:'Asked to join',send:'Send to the host',
 how:'The host can let you in on this page, or send you the room link by WhatsApp, text or email.',
 name:'Your name',note:'A note or how to reach you (optional)',
 waiting:'Sent. Keep this page open, or look out for a message from the host with the link.',
} as const;
type RequestRecord={roomId:string;id:string;token:string;title:string};
export function mountRoomDirectory({request,host,join,ready=()=>true,canEnter=()=>true,canBrowse=canEnter,browsingFromRoom=()=>false,canAutoJoin,invitation=()=>'',requestsChanged=()=>{},controlOrigin=location.origin}:{/** Told how many people are waiting for the owner's answer, whenever that changes. */requestsChanged?:(waiting:number)=>void;request:(body?:object)=>Promise<any>;host:()=>Host|null;join:(url:string,title?:string)=>Promise<void>;ready?:()=>boolean;canEnter?:()=>boolean;canBrowse?:()=>boolean;browsingFromRoom?:()=>boolean;canAutoJoin?:(roomId:string)=>Promise<boolean>;invitation?:()=>string;controlOrigin?:string}){
 const el=(id:string)=>document.getElementById(id)!;
 const pending=new Map<string,RequestRecord>();let refreshing=false,checking=false,openedTarget='',entryGeneration=0;
 // Consented listings use a separate admission capability; the visible link names the room only.
 // Legacy listings and rooms with shared links disabled keep the request form.
 const roomHref=(room:{roomId:string;share?:unknown})=>directoryJoinLink(location.origin,room);
 function roomIsOpen(room:ListedRoom) {
  const visible = visibleRooms.get(room.roomId);
  return !!visible && visible.present && !visible.room.availability && visible.room.share === room.share;
 }
 async function enter(room:ListedRoom,href:string,status:HTMLElement,automatic=false){const generation=++entryGeneration,route=location.href;status.textContent='Opening the room…';try{
  // The list can arrive before the room service settings; entering waits for them, briefly.
  for(let waited=0;!ready()&&waited<15000;waited+=250)await new Promise(resolve=>setTimeout(resolve,250));
  if(!ready())throw Error('The room service is not ready. Try again.');
  const allowed=!automatic||!canAutoJoin||await canAutoJoin(room.roomId);
  if(generation!==entryGeneration||location.href!==route||!canEnter()||!roomIsOpen(room))return;
  if(!allowed){el('directory-status').textContent='Join this room below.';status.textContent='';return}
  await join(href,room.title);status.textContent=''}catch(e){status.textContent=(e as Error).message||'This room could not be opened.'}}
 let lastReview='',reviewRevision=0,reviewEpoch=0;
 let reviewHost:Host|null=null,lastWaiting=0;
 const notifyWaiting=(waiting:number)=>{if(waiting!==lastWaiting){lastWaiting=waiting;requestsChanged(waiting);}};
 let decisionQueue=Promise.resolve();
 let reviewedRequests:readonly JoinRequest[]=[];
 const pendingAnswers=new Set<string>();
 const answerKey=(h:Host,id:string)=>JSON.stringify([reviewEpoch,h,id]);
 const sameHost=(expected:Host)=>{const active=host();return active?.roomId===expected.roomId&&active.hostToken===expected.hostToken;};
 function clearReview(){
  lastReview='';reviewHost=null;reviewRevision++;reviewEpoch++;reviewedRequests=[];
  el('directory-requests').replaceChildren();
  el('directory-request-status').textContent='';
  notifyWaiting(0);
 }
 function syncReviewHost(){if(reviewHost&&!sameHost(reviewHost))clearReview();}
 function renderRequests(h:Host,requests:readonly JoinRequest[]){
  if(!sameHost(h))return;
  const busy=(id:string)=>pendingAnswers.has(answerKey(h,id));
  const review=JSON.stringify([h,requests,requests.map(q=>q.status==='pending'&&busy(q.id))]);
  if(review===lastReview)return;
  reviewHost=h;lastReview=review;reviewedRequests=requests;
  const epoch=reviewEpoch,isCurrent=()=>epoch===reviewEpoch&&sameHost(h);
  const say=(words:string)=>{if(isCurrent())el('directory-request-status').textContent=words};
  const decide=(id:string,decision:JoinDecision)=>{
   if(!isCurrent())return Promise.resolve();
   const key=answerKey(h,id);
   pendingAnswers.add(key);
   renderRequests(h,reviewedRequests);
   // Keep answers ordered, and apply the coordinator's accepted state before reporting success.
   const operation=decisionQueue.then(async()=>{
    if(!isCurrent())return;
    const data=await request({...h,action:'review',id,decision});
    if(!isCurrent())return;
    reviewRevision++;
    renderRequests(h,data.requests);
   }).finally(()=>{pendingAnswers.delete(key);if(isCurrent())renderRequests(h,reviewedRequests);});
   decisionQueue=operation.catch(()=>{});
   return operation;
  };
  el('directory-requests').replaceChildren(...joinRequestCards(requests,{decide,say,busy,invitation:()=>isCurrent()?invitation():''}));
  if(!requests.length)el('directory-requests').textContent=joinRequestCopy.none;
  notifyWaiting(waitingRequests(requests));
 }
 const currentRoute=()=>browsingFromRoom()?{kind:'none' as const}:parsePublicRoomRoute(location.search||'',location.hash||'');
 const node=(tag:string,text?:string)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
 const button=(label:string,action:()=>Promise<void>)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=()=>{b.disabled=true;void action().catch(e=>{el(host()?'directory-request-status':'directory-status').textContent=e.message;}).finally(()=>{b.disabled=false;});};return b;};
 // A viewer already in a room has no use for a fresh homepage directory.
 // Protect a visitor's form even if they move focus before a slow poll returns.
 const browsing = () => !host() && canBrowse();
 const visibleRooms = new Map<string,VisibleRoom>();
 const observed = new WeakMap<Element,VisibleRoom>();
 const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries=>{
  for (const entry of entries) {
   const visible = observed.get(entry.target);
   if (!visible || visibleRooms.get(visible.room.roomId)!==visible) continue;
   visible.near = entry.isIntersecting;
   if (visible.near) updateCover(visible);
  }
 },{rootMargin:'180px'}) : undefined;
 function disposeCover(visible:VisibleRoom) {
  visible.coverRequest?.abort();
  visible.coverRequest = undefined;
  if (visible.coverUrl) URL.revokeObjectURL(visible.coverUrl);
  visible.coverUrl = undefined;
  visible.visual.querySelector('img')?.remove();
 }
 function stopCard(visible:VisibleRoom) {
  observer?.unobserve(visible.visual);
  disposeCover(visible);
 }
 function clearRooms() {
  for (const visible of visibleRooms.values()) stopCard(visible);
  el('directory-rooms').replaceChildren();
  visibleRooms.clear();
 }
 function expireCounts() {
  const now = Date.now();
  for (const visible of visibleRooms.values()) {
   const {metadata, room, updated} = visible;
   if (now - updated >= COUNT_FRESHNESS_MS || (room.expiresAtMs && now >= room.expiresAtMs)) {
    visible.present = false;
    disposeCover(visible);
    metadata.textContent = roomMetadata({...room, participants: NaN});
   }
  }
 }
 function updateVisibleRooms(rooms: ListedRoom[], target?: ListedRoom, failed = false) {
  const currentRooms = new Map(rooms.map(room => [room.roomId, room]));
  for (const [id, visible] of visibleRooms) {
   const next = currentRooms.get(id);
   if (!next && !failed) {
    const focused = document.activeElement?.closest('.directory-room-card') === visible.card;
    stopCard(visible);
    visible.card.remove();
    visibleRooms.delete(id);
    if (focused) el('directory-heading').focus();
    continue;
   }
   if (next && (next.availability !== visible.room.availability || next.share !== visible.room.share)) {
    const focused = document.activeElement?.closest('.directory-room-card') === visible.card;
    stopCard(visible);
    const replacement = renderRoom(next,target?.roomId===id);
    visible.card.replaceWith(replacement);
    if (focused) (replacement.querySelector<HTMLElement>('a.directory-join, input, button') || replacement.querySelector<HTMLElement>('h3'))?.focus();
    continue;
   }
   visible.present = !!next;
   visible.room = next ?? {...visible.room, participants: NaN};
   visible.updated = Date.now();
   visible.metadata.textContent = roomMetadata(visible.room);
   visible.title.textContent = visible.room.title;
   showDescription(visible.description,visible.room);
   visible.badge.textContent = roomBadge(visible.room);
   updateCover(visible);
  }
  const list = el('directory-rooms');
  for (const room of rooms) if (!visibleRooms.has(room.roomId))
   list.append(renderRoom(room,target?.roomId===room.roomId));
  if (!failed && !visitorIsEditing()) rooms.forEach((room,index)=>{
   const card = visibleRooms.get(room.roomId)?.card;
   if (card && list.children[index]!==card) list.insertBefore(card,list.children[index]??null);
  });
 }
 function updateCover(visible:VisibleRoom) {
  const room = visible.room;
  const revision = visible.present && (!room.expiresAtMs || room.expiresAtMs>Date.now()) &&
   typeof room.coverRevision === 'string' && /^[A-Za-z0-9_-]{22}$/.test(room.coverRevision) ? room.coverRevision : undefined;
  if (revision !== visible.coverRevision) {
   disposeCover(visible);
   visible.coverRevision = revision;
  }
  if (!revision || !visible.near || visible.coverRequest || visible.coverUrl) return;
  const request = new AbortController();
  visible.coverRequest = request;
  // A failed image retries on the next directory poll; text and links stay usable.
  const url = new URL('/api/directory-cover',controlOrigin);
  url.searchParams.set('roomId',room.roomId);
  url.searchParams.set('revision',revision);
  void fetch(url,{signal:request.signal,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'}).then(async response=>{
   if (!response.ok || !/^image\/jpeg(?:;|$)/i.test(response.headers.get('content-type') || '')) return;
   const blob = await response.blob();
   if (!blob.size || blob.size>32768 || request.signal.aborted || visible.coverRequest!==request) return;
   const objectUrl = URL.createObjectURL(blob);
   const image = document.createElement('img');
   image.alt = '';
   image.decoding = 'async';
   image.onerror = () => { if (visible.coverUrl===objectUrl) disposeCover(visible); };
   visible.coverUrl = objectUrl;
   image.src = objectUrl;
   visible.visual.append(image);
  }).catch(()=>{}).finally(()=>{ if (visible.coverRequest===request) visible.coverRequest=undefined; });
 }
 function visitorIsEditing() {
  const list = el('directory-rooms');
  return !!document.activeElement?.closest('#directory-rooms') ||
   Array.from(list.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('form input, form textarea')).some(field => field.value !== '');
 }
 let navigationVersion = 0;
 async function refresh(background = false) {
  if (refreshing || !browsing()) return;
  refreshing = true;
  const version = navigationVersion;
  const stillNeeded = () => browsing() && version === navigationVersion &&
   (!background || !document.hidden);
  try {
   const data = await request();
   if (!stillNeeded()) return;
   const route=currentRoute();
   const listed: ListedRoom[] = data.rooms;
   const target=route.kind==='target'?listed.find(room=>room.roomId===route.roomId):undefined;
   const rooms=route.kind==='invalid'?[]:target&&!target.availability?[target]:
    [...listed].sort((a,b)=>roomRank(a,target)-roomRank(b,target));
   const status=el('directory-status');
   if(route.kind==='invalid')status.textContent='This room link is invalid.';
   else if(route.kind==='target'&&!target)status.textContent=rooms.length
     ?'This room is no longer listed. Choose another room.':'This room is no longer listed. No rooms are listed right now.';
   else if(target?.availability)status.textContent=directoryAvailabilityLabel(target.availability)+'.';
   else if(target)status.textContent=roomHref(target)
     ?openedTarget===target.roomId?'Join this room below.':'Opening this room…'
     :'Request an invitation below. The host of this room approves each visitor.';
   else status.textContent=rooms.length
     ?rooms.length+' room'+(rooms.length===1?'':'s')+' listed.'
     :'No rooms listed right now. Have a room link? Open it below.';
   if (visibleRooms.size) {
    updateVisibleRooms(rooms,target);
    return;
   }
   clearRooms();
   for(const room of rooms)el('directory-rooms').append(renderRoom(room,target?.roomId===room.roomId));
  } catch {
   if (stillNeeded()) {
    if (background && (pending.size || visitorIsEditing())) updateVisibleRooms([],undefined,true);
    else clearRooms();
    el('directory-status').textContent = currentRoute().kind === 'none'
     ? 'Could not load rooms. Use Refresh rooms to try again.'
     : 'Could not check this room. Use Refresh rooms to try again.';
   }
  } finally {
   refreshing = false;
   if (version !== navigationVersion) void refresh();
  }
 }
 function renderRoom(room: ListedRoom, isTarget = false) {
  const card=node('article');
  card.className='directory-card directory-room-card';
  const metadata=node('p',roomMetadata(room));
  metadata.className='directory-room-presence';
  const title=node('h3',room.title), description=node('p',room.description);
  title.tabIndex=-1;
  description.className='directory-room-description';
  showDescription(description,room);
  const visual=node('div');visual.className='directory-room-visual';
  const palette = [...room.roomId].reduce((hash,ch)=>(hash*31+ch.charCodeAt(0))>>>0,0)%4;
  visual.setAttribute('data-palette',String(palette));
  visual.setAttribute('data-live',String(!room.availability));
  const mark=node('span');mark.className='directory-room-mark';mark.setAttribute('aria-hidden','true');const badge=node('span',roomBadge(room));badge.className='directory-room-badge';visual.append(mark,badge);
  const visible:VisibleRoom = {card,metadata,title,description,visual,badge,room,updated:Date.now(),present:true,near:!observer};
  visibleRooms.set(room.roomId,visible);
  observed.set(visual,visible);
  observer?.observe(visual);
  card.append(title,metadata,description,visual);
  updateCover(visibleRooms.get(room.roomId)!);
  if (room.availability && isTarget) openedTarget='';
  const href=room.availability?undefined:roomHref(room);
  if(href){const link=document.createElement('a'),status=node('p');link.className='directory-join';status.setAttribute('role','status');
   link.textContent='Join room';const publicUrl=new URL('/',location.origin);publicUrl.searchParams.set('publicRoom',room.roomId);link.href=publicUrl.href;link.onclick=e=>{if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button)return;e.preventDefault();void enter(room,href,status)};
   card.append(link,status);
   // A link to one listed room goes straight in, once per page.
   if(!browsingFromRoom()&&isTarget&&!host()&&openedTarget!==room.roomId){openedTarget=room.roomId;void enter(room,href,status,true)}
   return card}
  if(room.pageSource&&room.availability){const note=node('p');note.textContent='The host can review your request when they return.';card.append(note);}
  card.append(requestToJoin(room));
  return card;
 }
 /** A room that is not open to walk in: one button, then a short note to the host. */
 function requestToJoin(room: ListedRoom) {
  const box=node('div'),ask=document.createElement('button'),form=document.createElement('form');
  const name=document.createElement('input'),message=document.createElement('textarea'),submit=document.createElement('button');
  const status=node('p'),sent=pending.has(room.roomId);
  box.className='directory-ask';
  ask.type='button';ask.className='directory-join';ask.textContent=sent?directoryCopy.asked:directoryCopy.ask;ask.disabled=sent;
  ask.onclick=()=>{form.hidden=false;ask.hidden=true;name.focus()};
  form.hidden=true;
  name.name='name';name.required=true;name.maxLength=60;
  message.name='message';message.maxLength=300;
  const nameLabel=node('label',directoryCopy.name),messageLabel=node('label',directoryCopy.note);
  nameLabel.append(name);messageLabel.append(message);
  submit.textContent=directoryCopy.send;
  status.setAttribute('role','status');
  form.append(node('p',directoryCopy.how),nameLabel,messageLabel,submit);
  form.onsubmit=async e=>{
   e.preventDefault();
   if(!visibleRooms.get(room.roomId)?.present){status.textContent='This room is unavailable.';return}
   submit.disabled=true;
   try{
    const result=await request({action:'request',roomId:room.roomId,name:name.value,message:message.value});
    pending.set(room.roomId,{roomId:room.roomId,id:result.id,token:result.token,title:room.title});
    form.hidden=true;ask.hidden=false;ask.disabled=true;ask.textContent=directoryCopy.asked;
    status.textContent=directoryCopy.waiting;
   }catch(e){status.textContent=(e as Error).message;submit.disabled=false}
  };
  box.append(ask,form,status);
  return box;
 }
 async function check(){syncReviewHost();if(checking||document.hidden)return;checking=true;const h=host(),revision=reviewRevision;try{
 if(h){
  const data=await request({...h,action:'review'});
  if(!sameHost(h))return;
  if(revision===reviewRevision)renderRequests(h,data.requests);
 }
 el('directory-pending').replaceChildren();
 for(const [id,q] of pending){
  try{
   const result=await request({...q,action:'status'}), box=node('article');
   box.className='directory-card';
   box.append(node('h3',q.title),node('p',result.status==='pending'?'Waiting for the host. Keep this page open.':result.status==='approved'?'Your invitation is approved.':'The host declined this request.'));
   if(result.status==='approved')box.append(button('Join room',async()=>{
    if(result.persistentPage===true)await join(privatePageLink(location.origin,q.roomId,result.sourceKey,q.token),q.title);
    else{
     const url=new URL(location.origin+'/');
     url.hash=new URLSearchParams({room:q.roomId,join:q.token,source:result.sourceKey,...(result.profile?{mode:result.profile}:{})}).toString();
     await join(url.href,q.title);
    }
    pending.delete(id);el('directory-pending').replaceChildren();
   }));
   el('directory-pending').append(box);
  }catch(error){
   if(![400,403,404,410].includes((error as {status?:number}).status??0)){
    el('directory-status').textContent='Could not check your request. This page will try again.';continue;
   }
   pending.delete(id);
   const ask=visibleRooms.get(id)?.card.querySelector<HTMLButtonElement>('.directory-ask > button');
   if(ask){ask.disabled=false;ask.textContent=directoryCopy.ask}
   el('directory-status').textContent='A requested room is no longer available.';
  }
 }
 }catch(error){if(h&&sameHost(h)&&revision===reviewRevision){if([400,403,404,410].includes((error as {status?:number}).status??0))clearReview();el('directory-request-status').textContent='Could not check people asking to join. Try again.';}}finally{checking=false;}}
 el('directory-refresh').onclick=()=>void refresh();el('directory-review').onclick=()=>void check();
 function navigate() {
  navigationVersion++;
  reviewRevision++;
  syncReviewHost();
  entryGeneration++;
  openedTarget = '';
  clearRooms();
  if (browsing()) {
   el('directory-status').textContent = 'Loading rooms…';
   void refresh();
  }
 }
 window.addEventListener('hashchange', navigate);
 window.addEventListener('popstate', navigate);
 document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  expireCounts();
  void check();
  void refresh(true);
 });
 void refresh();
 setInterval(() => {
  if (document.hidden) return;
  expireCounts();
  if (host() || pending.size || lastReview) void check();
  void refresh(true);
 }, REFRESH_MS);
 return {navigate,clearHostReview:clearReview};
}
