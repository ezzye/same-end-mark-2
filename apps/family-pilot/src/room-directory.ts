import {roomPeopleLabel} from './room-presence';
import {roomTimeLeft} from './room-home';
import {parsePublicRoomRoute} from './public-room-link';
import {directoryJoinLink} from './room-access';

type Host={roomId:string;hostToken:string};
type ListedRoom = {
 roomId: string;
 title: string;
 description: string;
 host: string;
 participants: number;
 expiresAtMs?: number;
 share?: string;
};
const REFRESH_MS = 10_000;
const COUNT_FRESHNESS_MS = 3 * REFRESH_MS;
function roomMetadata(room: ListedRoom) {
 const expiry = room.expiresAtMs ? roomTimeLeft(room.expiresAtMs) : '';
 return ['Hosted by ' + room.host, roomPeopleLabel(room.participants), expiry].filter(Boolean).join(' · ');
}

type RequestRecord={roomId:string;id:string;token:string;title:string};
export function mountRoomDirectory({request,host,join,ready=()=>true,canEnter=()=>true,canBrowse=canEnter,browsingFromRoom=()=>false}:{request:(body?:object)=>Promise<any>;host:()=>Host|null;join:(url:string,title?:string)=>Promise<void>;ready?:()=>boolean;canEnter?:()=>boolean;canBrowse?:()=>boolean;browsingFromRoom?:()=>boolean}){
 const el=(id:string)=>document.getElementById(id)!;
 const pending=new Map<string,RequestRecord>();let refreshing=false,checking=false,openedTarget='',entryGeneration=0;
 // Consented listings use a separate admission capability; the visible link names the room only.
 // Legacy listings and rooms with shared links disabled keep the request form.
 const roomHref=(room:{roomId:string;share?:unknown})=>directoryJoinLink(location.origin,room);
 async function enter(href:string,title:string,status:HTMLElement){const generation=++entryGeneration,route=location.href;status.textContent='Opening the room…';try{
  // The list can arrive before the room service settings; entering waits for them, briefly.
  for(let waited=0;!ready()&&waited<15000;waited+=250)await new Promise(resolve=>setTimeout(resolve,250));
  if(!ready())throw Error('The room service is not ready. Try again.');
  if(generation!==entryGeneration||location.href!==route||!canEnter())return;
  await join(href,title);status.textContent=''}catch(e){status.textContent=(e as Error).message||'This room could not be opened.'}}
 const sameHost=(expected:Host)=>{const active=host();return active?.roomId===expected.roomId&&active.hostToken===expected.hostToken;};
 const currentRoute=()=>browsingFromRoom()?{kind:'none' as const}:parsePublicRoomRoute(location.search||'',location.hash||'');
 const node=(tag:string,text?:string)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
 const button=(label:string,action:()=>Promise<void>)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=()=>{b.disabled=true;void action().catch(e=>{el(host()?'directory-request-status':'directory-status').textContent=e.message;}).finally(()=>{b.disabled=false;});};return b;};
 // A viewer already in a room has no use for a fresh homepage directory.
 // Protect a visitor's form even if they move focus before a slow poll returns.
 const browsing = () => !host() && canBrowse();
 const visibleCounts = new Map<string, {element: HTMLElement; room: ListedRoom; updated: number}>();
 function clearRooms() {
  el('directory-rooms').replaceChildren();
  visibleCounts.clear();
 }
 function expireCounts() {
  const now = Date.now();
  for (const {element, room, updated} of visibleCounts.values()) {
   if (now - updated >= COUNT_FRESHNESS_MS || (room.expiresAtMs && now >= room.expiresAtMs))
    element.textContent = roomMetadata({...room, participants: NaN});
  }
 }
 function updateVisibleCounts(rooms: ListedRoom[]) {
  const currentRooms = new Map(rooms.map(room => [room.roomId, room]));
  for (const [id, count] of visibleCounts) {
   const next = currentRooms.get(id);
   count.room = next ?? {...count.room, participants: NaN};
   count.updated = Date.now();
   count.element.textContent = roomMetadata(count.room);
  }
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
   const rooms=route.kind==='invalid'?[]:target?[target]:listed;
   const status=el('directory-status');
   if(route.kind==='invalid')status.textContent='This room link is invalid.';
   else if(route.kind==='target'&&!target)status.textContent=rooms.length
     ?'This room is no longer listed. Choose another room.':'This room is no longer listed. No rooms are listed right now.';
   else if(target)status.textContent=roomHref(target)
     ?openedTarget===target.roomId?'Join this room below.':'Opening this room…'
     :'Request an invitation below. The host of this room approves each visitor.';
   else status.textContent=rooms.length
     ?rooms.length+' room'+(rooms.length===1?'':'s')+' listed. Choose a room to join or request an invitation.'
     :'No rooms listed right now. Have a room link? Open it below.';
   if (background && (pending.size || visitorIsEditing())) {
    updateVisibleCounts(rooms);
    return;
   }
   clearRooms();
 for(const room of rooms){
  const card=node('article');
  card.className='directory-card';
  const metadata=node('p',roomMetadata(room));
  metadata.className='directory-room-presence';
  visibleCounts.set(room.roomId,{element:metadata,room,updated:Date.now()});
  card.append(node('h3',room.title),metadata,node('p',room.description));
  const href=roomHref(room);
  if(href){const link=document.createElement('a'),status=node('p');link.className='directory-join';status.setAttribute('role','status');
   link.textContent='Join room';const publicUrl=new URL('/',location.origin);publicUrl.searchParams.set('publicRoom',room.roomId);link.href=publicUrl.href;link.onclick=e=>{if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button)return;e.preventDefault();void enter(href,room.title,status)};
   card.append(link,status);el('directory-rooms').append(card);
   // A link to one listed room goes straight in, once per page.
   if(!browsingFromRoom()&&target?.roomId===room.roomId&&!host()&&openedTarget!==room.roomId){openedTarget=room.roomId;void enter(href,room.title,status)}
   continue}
  card.append(node('p','This room requires an invitation request. The host approves each visitor.'));
  const form=document.createElement('form');const name=document.createElement('input'),message=document.createElement('textarea');name.name='name';name.required=true;name.maxLength=60;message.name='message';message.maxLength=300;const nameLabel=node('label','Your display name');nameLabel.append(name);const messageLabel=node('label','Message to the host (optional)');messageLabel.append(message);const submit=document.createElement('button');submit.textContent=pending.has(room.roomId)?'Request sent':'Request invitation';submit.disabled=pending.has(room.roomId);const status=node('p');status.setAttribute('role','status');form.append(nameLabel,messageLabel,submit,status);form.onsubmit=async e=>{e.preventDefault();const current=currentRoute();if(current.kind==='invalid'||current.kind==='target'&&current.roomId!==room.roomId&&(!!target||route.kind!=='target'||current.roomId!==route.roomId)){status.textContent='This room is unavailable.';return}submit.disabled=true;try{const result=await request({action:'request',roomId:room.roomId,name:name.value,message:message.value});pending.set(room.roomId,{roomId:room.roomId,id:result.id,token:result.token,title:room.title});status.textContent='Request sent. Keep this page open for the host’s reply.';submit.textContent='Request sent';}catch(e){status.textContent=(e as Error).message;submit.disabled=false;}};card.append(form);el('directory-rooms').append(card);}
 } catch {
  if (stillNeeded()) {
   if (background && (pending.size || visitorIsEditing())) updateVisibleCounts([]);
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
 async function check(){if(checking||document.hidden)return;checking=true;const h=host();try{
 if(h){const data=await request({...h,action:'review'});if(!sameHost(h))return;el('directory-requests').replaceChildren();for(const q of data.requests){const card=node('article');card.className='directory-card';card.append(node('h3',q.name),node('p',q.message||'No message'),node('p',q.status));if(q.status==='pending')for(const [label,decision] of [['Approve','approved'],['Decline','declined']])card.append(button(label,async()=>{if(!sameHost(h))return;try{await request({...h,action:'review',id:q.id,decision});if(sameHost(h))el('directory-request-status').textContent=decision==='approved'?'Invitation approved. The visitor can try joining now.':'Request declined.';}catch{if(sameHost(h))el('directory-request-status').textContent='Could not update this request. Try again.';}}));el('directory-requests').append(card);}if(!data.requests.length)el('directory-requests').textContent='No invitation requests yet.';}
 el('directory-pending').replaceChildren();for(const [id,q] of pending){try{const result=await request({...q,action:'status'});const box=node('article');box.className='directory-card';box.append(node('h3',q.title),node('p',result.status==='pending'?'Waiting for the host. Keep this page open.':result.status==='approved'?'Your invitation is approved.':'The host declined this request.'));if(result.status==='approved')box.append(button('Join room',async()=>{const url=new URL(location.origin+'/');url.hash=new URLSearchParams({room:q.roomId,join:q.token,source:result.sourceKey,...(result.profile?{mode:result.profile}:{})}).toString();await join(url.href,q.title);pending.delete(id);el('directory-pending').replaceChildren();}));el('directory-pending').append(box);}catch{pending.delete(id);el('directory-status').textContent='A requested room is no longer available.';}}
 }catch{if(h&&sameHost(h))el('directory-request-status').textContent='Could not check invitation requests. Try again.';}finally{checking=false;}}
 el('directory-refresh').onclick=()=>void refresh();el('directory-review').onclick=()=>void check();
 function navigate() {
  navigationVersion++;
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
  void refresh(true);
 });
 void refresh();
 setInterval(() => {
  if (document.hidden) return;
  expireCounts();
  if (host() || pending.size) void check();
  void refresh(true);
 }, REFRESH_MS);
 return {navigate};
}
