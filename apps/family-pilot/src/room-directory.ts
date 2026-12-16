import {createHostReviewTimer} from './host-review-timer';
import {requestReceipts,type RequestReceipt} from './room-request-receipts';
import {followQuestionCopy,showFollowQuestion} from './follow-question';
import {UNNAMED_GUEST} from './invited-follow';
import {ticketHash} from './plan-invite';
import {joinRequestCards,joinRequestCopy,waitingRequests,type FollowDecision,type JoinRequest} from './join-requests';
import {roomPeopleLabel} from './room-presence';
import {cleanNickname,NICKNAME_LIMIT} from './nickname';
import {roomTimeLeft} from './room-home';
import {parsePublicRoomRoute,privatePageLink} from './public-room-link';
import {isPlaceholderName,roomEmblem} from './room-name';
import {directoryJoinLink, directoryAvailabilityLabel, type DirectoryAvailability} from './room-access';
import {provedOwner,verifyFollowAcceptance,type SealedFollow,type FollowReview} from './follow-proof';
import type {KnownPerson,PeopleList} from './follow-store';
import {createHomePeople,homePeople,homePeopleCopy,roomOrder,roomState,roomStateCopy} from './home-people';
import type {InvitationHandoff} from './room-invitations';

/** The lists kept in this browser: who follows this person, whom they follow, whom they have blocked. */
type Follows={
 load():Promise<boolean>;
 has(list:PeopleList,key:unknown):boolean;
 list?(list:PeopleList):KnownPerson[];
 add(list:PeopleList,key:unknown,nickname:unknown,seal?:unknown):Promise<boolean>;
 acceptInvited?(roomId:string, invitationHash:string, tokenHash:string, key:string, nickname:string, seal?:unknown):Promise<'approved'|'declined'|'retry'>;
 setSeal?(list:PeopleList,key:unknown,seal:unknown):Promise<boolean>;
 rememberFollowing(key:string,nickname:string,receiptId:string,expiresAtMs:number,seal?:unknown):Promise<boolean>;
};

type Host={roomId:string;hostToken:string};
type ListedRoom = {
 roomId: string;
 /** The sharer's question to anyone asking to follow them. */
 followQuestion?: string;
 title: string;
 description: string;
 host: string;
 participants: number;
 expiresAtMs?: number;
 share?: string;
 pageSource?:string;
 availability?: DirectoryAvailability;
 /** The owner has gone and others who hold the page keep it readable. */
 held?: boolean;
 coverRevision?: string;
 /** The owner's person key, the key to seal requests to, and their signature over both and this room (ADR-118, ADR-119). */
 person?: string;
 personSeal?: string;
 personProof?: string;
 /** A room kept off Home that its owner shows their followers, and this follower's handle for it (ADR-122). */
 forFollowers?: true;
 handle?: string;
 /** A room this person opened a member or post link to. The link lets them ask its sharer; it does not let them in (ADR-128). */
 link?: string;
};
type VisibleRoom = {
 card:HTMLElement; metadata:HTMLElement; title:HTMLElement; description:HTMLElement; visual:HTMLElement;
 badge:HTMLElement; room:ListedRoom; updated:number; present:boolean; near:boolean;
 ownerVerified:boolean;
 coverRevision?:string; coverUrl?:string; coverRequest?:AbortController;
};
const REFRESH_MS = 10_000;
const COUNT_FRESHNESS_MS = 3 * REFRESH_MS;
function roomRank(room: ListedRoom, target: ListedRoom|undefined, followed: boolean, reminded: boolean) {
 // A room this person asked to be reminded of goes to the top once it is live.
 return target?.roomId === room.roomId ? -2 : reminded && roomState(room) === 'live' ? -1 : roomOrder(room, followed);
}
function showDescription(node:HTMLElement, room:ListedRoom) {
 node.textContent=room.description;
 node.hidden=room.description.trim()==='Join the conversation.';
}
const roomBadge = (room: ListedRoom) => roomStateCopy[roomState(room)];
function roomMetadata(room: ListedRoom, followed = false, reminded = false) {
 const expiry = room.expiresAtMs ? roomTimeLeft(room.expiresAtMs) : '';
 return [reminded && roomState(room) === 'live' ? 'You asked for a reminder' : '', (followed ? 'You follow ' : 'Hosted by ') + room.host, room.forFollowers ? 'For followers' : room.link ? 'From a link you opened' : '', roomPeopleLabel(room.participants), expiry].filter(Boolean).join(' · ');
}

const directoryCopy={
 ask:'Ask to join',asked:'Asked to join',send:'Send to the host',
 how:'The host can let you in on this page, or send you the room link by WhatsApp, text or email.',
 follow:'Ask to follow',followAsked:'Asked to follow',join:'Join room',joining:'Joining…',
 followHow:(host:string)=>`If ${host} accepts, you can join their rooms with one press while they’re hosting or someone is keeping their lasting page.`,
 followUnavailable:'The sharer needs to reopen and update this room before you can ask to follow. You can also ask them for an invitation.',
 followed:(host:string)=>`You follow ${host} now.`,
 hosting:'You are hosting a room. Leave it to join this one.',own:'Back to your room',
 name:'Your nickname',note:'A note or how to reach you (optional)',
 waiting:'Sent. Check your join requests here.',
 keepOpen:'Sent. This browser could not save the request. Keep this tab open.',
} as const;
type RequestStatus =
 | {status:'checking'|'pending'|'declined'|'retry'}
 | {status:'approved';sourceKey:string;profile?:string;persistentPage?:boolean;/** The owner's name, when accepting made this person their follower. */followed?:string};
const requestStatusCopy = {
 checking:'Checking your request…',
 pending:'Waiting for the host.',
 retry:'Could not check your request. This page will try again.',
 approved:'Your invitation is approved.',
 declined:'The host declined this request.',
} as const;
type FollowRequest=SealedFollow & {requestToken:string};
type DirectoryOptions={
 request:(body?:object)=>Promise<any>;
 host:()=>Host|null;
 join:(url:string,title?:string)=>Promise<boolean>;
 ready?:()=>boolean;
 canEnter?:()=>boolean;
 canBrowse?:()=>boolean;
 browsingFromRoom?:()=>boolean;
 /** Takes an owner looking at Home back to the room they are hosting. */
 resumeOwn?:()=>void;
 /** Opens the report form for a room on Home (ADR-124). */
 report?:(room:{roomId:string;title:string;person?:string;name:string})=>void;
 /** Planned rooms, when this Home shows them (ADR-121). */
 plans?:{show(plans:unknown,guests?:boolean):Promise<void>;reminded(owner:unknown,title:unknown):boolean};
 canAutoJoin?:(roomId:string)=>Promise<boolean>;
 sendInvitation?:InvitationHandoff;
 approvalEntry?:()=>boolean;
 viewerSessionKey?:(roomId:string)=>string;
 requestsChanged?:(waiting:number)=>void;
 nickname?:()=>string;
 nicknameUsed?:(name:string)=>void;
 follows?:Follows;
 sealFollow?:(room:{roomId:string;personSeal?:string},name:string,message:string)=>Promise<FollowRequest|undefined>;
 openFollow?:(request:Partial<FollowReview>,roomId:string)=>Promise<string|{person:string;seal?:string}|undefined>;
 /** Rooms kept off Home that followers still see (ADR-122). */
  /** Tell me (ADR-123): a follower's address goes to owners seen live; an owner collects addresses and announces a room. */
 tell?:{seen(rooms:{key:string;seal:string;roomId:string;handle?:string}[]):unknown;collect(host:Host,active:()=>boolean):Promise<void>;announce(host:Host,active:()=>boolean):Promise<void>};
 followerRooms?:{publication(roomId:string,fallbackHost?:string):Promise<({handles:string[]}&object)|undefined>;
  lookups():Promise<{person:string;handles:string[]}[]>;handlesFor?(owner:{key:string;seal:string}):Promise<string[]>};
 signFollowAcceptance?:(roomId:string,tokenHash:string)=>Promise<string|undefined>;
 controlOrigin?:string;
};
export function mountRoomDirectory({request,host,join,ready=()=>true,canEnter=()=>true,canBrowse=canEnter,browsingFromRoom=()=>false,resumeOwn,report,plans,
 canAutoJoin,sendInvitation=async()=> 'unavailable',approvalEntry=()=>false,viewerSessionKey,requestsChanged=()=>{},nickname,nicknameUsed,follows,sealFollow,openFollow,signFollowAcceptance,followerRooms,tell,
 controlOrigin=location.origin}:DirectoryOptions){
 const el=(id:string)=>document.getElementById(id)!;
 const receipts=requestReceipts();
 const pending=new Map(receipts.load().map(receipt=>[receipt.roomId,receipt]));
 const requestStatuses=new Map<string,RequestStatus>();
 // The directory supplies first contact. The signature checks that the advertised
 // signing key approved this room and sealing key. Future follows match the saved signing key.
 type Owner = {key:string; seal:string; proof:string; claim:string; nickname:string};
 const owners=new Map<string,Owner>();
 async function proveOwners(rooms:readonly ListedRoom[]){
  const listed=new Set(rooms.map(room=>room.roomId));
  for(const id of owners.keys())if(!listed.has(id))owners.delete(id);
  for(const room of rooms){
   const claim=room.person&&room.personSeal&&room.personProof?room.person+room.personSeal+room.personProof:'';
   const previous=owners.get(room.roomId);
   if(!claim){owners.delete(room.roomId);continue}
   if(previous?.claim===claim){previous.nickname=room.host;continue}
   if(await provedOwner(room))owners.set(room.roomId,{claim,key:room.person!,seal:room.personSeal!,proof:room.personProof!,nickname:room.host});
   else owners.delete(room.roomId);
  }
  // An owner this person follows signed their sealing key: keep it, so the two can share rooms kept off Home.
  for(const owner of owners.values())if(follows?.has('following',owner.key))void follows.setSeal?.('following',owner.key,owner.seal);
 }
 const followsOwner=(roomId:string)=>!!follows?.has('following',owners.get(roomId)?.key);
 const remindedOf=(room:ListedRoom)=>!!plans?.reminded(owners.get(room.roomId)?.key,room.title);
 // The people this browser's person follows, across the top of Home. Pressing one goes to their room's card.
 const peopleRow=document.getElementById('home-people');
 const drawPeople=peopleRow?createHomePeople(peopleRow,person=>{
  const title=person.roomId?visibleRooms.get(person.roomId)?.title:undefined;
  if(!title){el('directory-status').textContent=homePeopleCopy.nothing(person.nickname||homePeopleCopy.unnamed);return}
  title.scrollIntoView?.({block:'center'});title.focus({preventScroll:true});
 }):undefined;
 const showPeople=(rooms:readonly ListedRoom[])=>drawPeople?.(homePeople(follows?.list?.('following')??[],
  rooms.map(room=>({roomId:room.roomId,owner:owners.get(room.roomId)?.key,state:roomState(room)}))));
 const askLabel=(roomId:string)=>pending.has(roomId)?(pending.get(roomId)?.followOwner&&!pending.get(roomId)?.followOwner?.joinOnly?directoryCopy.followAsked:directoryCopy.asked)
  :followsOwner(roomId)?directoryCopy.join:owners.has(roomId)?directoryCopy.follow:directoryCopy.ask;
 let autoJoinRoom:string|undefined;
 const sendingRequests=new Set<string>();
 let provedRequests=new Map<string,{claim:string;key:string;seal?:string}>();
 const claimOf=(q:JoinRequest)=>JSON.stringify([q.tokenHash,q.sealed,q.sealKey,q.name,q.message,q.invited,q.invitationHash]);
 function provedRequest(q:JoinRequest){
  const verified=provedRequests.get(q.id);
  return verified?.claim===claimOf(q)?verified.key:undefined;
 }
 const sealOf=(q:JoinRequest)=>provedRequest(q)?provedRequests.get(q.id)?.seal:undefined;
 let renderedPending='',refreshing=false,checking=false,openedTarget='',entryGeneration=0;
 // A room listing never carries authority with an approval-entry coordinator.
 const roomHref=(room:ListedRoom)=>approvalEntry()?undefined:directoryJoinLink(location.origin,room);
 function roomIsOpen(room:ListedRoom) {
  const visible = visibleRooms.get(room.roomId);
  return !!visible && visible.present && !visible.room.availability && visible.room.share === room.share;
 }
 async function enter(room:ListedRoom,href:string,status:HTMLElement,automatic=false){
  // An owner looking at Home is still hosting: their own card goes back to their room, and no other room opens.
  const hosting=host();
  if(hosting){if(hosting.roomId===room.roomId)resumeOwn?.();else status.textContent=directoryCopy.hosting;return}
  autoJoinRoom=undefined;const generation=++entryGeneration,route=location.href;status.textContent='Opening the room…';try{
  // The list can arrive before the room service settings; entering waits for them, briefly.
  for(let waited=0;!ready()&&waited<15000;waited+=250)await new Promise(resolve=>setTimeout(resolve,250));
  if(!ready())throw Error('The room service is not ready. Try again.');
  const allowed=!automatic||!canAutoJoin||await canAutoJoin(room.roomId);
  if(approvalEntry()||generation!==entryGeneration||location.href!==route||!canEnter()||!roomIsOpen(room))return;
  if(!allowed){el('directory-status').textContent='Join this room below.';status.textContent='';return}
  await join(href,room.title);status.textContent=''}catch(e){status.textContent=(e as Error).message||'This room could not be opened.'}}
 let lastReview='',reviewRevision=0,reviewEpoch=0;
 let reviewHost:Host|null=null,lastWaiting=0;
 const notifyWaiting=(waiting:number)=>{if(waiting!==lastWaiting){lastWaiting=waiting;requestsChanged(waiting);}};
 let decisionQueue=Promise.resolve();
 let reviewedRequests:readonly JoinRequest[]=[];
 const pendingAnswers=new Set<string>();
 const manuallyAccepted=new Set<string>();
 const answerKey=(h:Host,id:string)=>JSON.stringify([reviewEpoch,h,id]);
 const sameHost=(expected:Host)=>{const active=host();return active?.roomId===expected.roomId&&active.hostToken===expected.hostToken;};
 function clearReview(){
  publishedFollowers='';lastReview='';reviewHost=null;reviewRevision++;reviewEpoch++;reviewedRequests=[];provedRequests.clear();manuallyAccepted.clear();
  el('directory-requests').replaceChildren();
  el('directory-request-status').textContent='';
  notifyWaiting(0);
 }
 function syncReviewHost(){if(reviewHost&&!sameHost(reviewHost))clearReview();}
 function decideRequest(h:Host,id:string,answer:FollowDecision|'automatic'|'invited'){
  if(!sameHost(h))return Promise.resolve();
  const epoch=reviewEpoch,isCurrent=()=>epoch===reviewEpoch&&sameHost(h);
  const pendingKey=answerKey(h,id);
  if(pendingAnswers.has(pendingKey))return Promise.resolve();
  pendingAnswers.add(pendingKey);
  renderRequests(h,reviewedRequests);
  const operation=decisionQueue.then(async()=>{
   if(!isCurrent())return;
   const q=reviewedRequests.find(row=>row.id===id&&row.status==='pending');
   if(!q)return;
   const key=provedRequest(q);
   if(q.sealed&&!key)throw Error('Could not verify this follow request.');
   if(q.forFollowers&&answer!=='automatic')return;
   // Someone the sharer invited is accepted as if the sharer had pressed Accept: the proof is opened and checked
   // just the same, and a person the sharer blocked stays out.
   if(answer==='invited'&&(q.invited!==true||!q.invitationHash||!key||!follows?.acceptInvited))return;
   let decision:FollowDecision|'automatic'=answer==='invited'?'approved':answer;
   let acceptance:string|undefined;
   if(key&&follows){
    if(!await follows.load())throw Error('Could not read the saved follow list.');
    if(!isCurrent())return;
    const blocked=follows.has('blocked',key);
    if(answer==='invited'){
     if(!q.tokenHash||!q.invitationHash||!follows.acceptInvited)return;
     const result=await follows.acceptInvited(h.roomId,q.invitationHash,q.tokenHash,key,q.name,sealOf(q));
     if(result==='retry'||!isCurrent())return;
     decision=result;
    }
    if(answer==='automatic'){
     if(blocked)decision='declined';
     else if(follows.has('followers',key)){decision='approved';void follows.setSeal?.('followers',key,sealOf(q));}
     else return;
    }
    if(answer==='blocked'){
     if(!await follows.add('blocked',key,q.name))throw Error('Could not save the block.');
     decision='declined';
    }
    if(decision==='approved'){
     if(blocked)throw Error('This browser is blocked.');
     if(!q.tokenHash)throw Error('This request has no admission binding.');
     acceptance=await signFollowAcceptance?.(h.roomId,q.tokenHash);
     if(!acceptance)throw Error('Could not confirm this follow.');
     if(answer==='approved'){
      if(!await follows.add('followers',key,q.name,sealOf(q)))throw Error('Could not save the follower.');
      if(isCurrent())manuallyAccepted.add(pendingKey);
     }
    }
   }
   if((answer==='automatic'||answer==='invited'&&decision==='approved')&&key&&follows){
    if(!await follows.load())return;
    const stillBlocked=follows.has('blocked',key);
    if(decision==='approved'?(stillBlocked||!follows.has('followers',key)):!stillBlocked)return;
   }
   if(!isCurrent()||decision==='automatic'||decision==='blocked')return;
   const data=await request({...h,action:'review',id,decision,...(acceptance?{followAcceptance:acceptance}:{})});
   if(!isCurrent())return;
   reviewRevision++;
   // A follower may need the new handle as soon as the owner closes the room. If publication fails, the next review retries it.
   if(decision==='approved'&&key)await publishFollowers(h).catch(()=>{});
   if(!isCurrent())return;
   manuallyAccepted.delete(pendingKey);
   renderRequests(h,data.requests);
  }).finally(()=>{pendingAnswers.delete(pendingKey);if(isCurrent())renderRequests(h,reviewedRequests);});
  decisionQueue=operation.catch(()=>{});
  return operation;
 }
 function renderRequests(h:Host,requests:readonly JoinRequest[]){
  if(!sameHost(h))return;
  reviewedRequests=requests;
  const busy=(id:string)=>pendingAnswers.has(answerKey(h,id));
  const visible=requests.filter(q=>{
   const key=provedRequest(q);
   return !q.forFollowers&&!(q.invited===true&&q.status==='pending'&&!!key)&&(!q.sealed||!!key)&&(!approvalEntry()||q.status!=='pending'||!!key)&&!follows?.has('blocked',key)&&
    !(q.status==='pending'&&follows?.has('followers',key)&&!manuallyAccepted.has(answerKey(h,q.id)));
  });
  const review=JSON.stringify([h,visible,visible.map(q=>[q.status==='pending'&&busy(q.id),!!provedRequest(q)])]);
  if(review===lastReview)return;
  reviewHost=h;lastReview=review;
  const epoch=reviewEpoch,isCurrent=()=>epoch===reviewEpoch&&sameHost(h);
  const say=(words:string)=>{if(isCurrent())el('directory-request-status').textContent=words};
  const decide=(id:string,decision:FollowDecision)=>isCurrent()?decideRequest(h,id,decision):Promise.resolve();
  el('directory-requests').replaceChildren(...joinRequestCards(visible,{decide,say,busy,
   sendInvitation:deliver=>isCurrent()?sendInvitation(deliver):Promise.resolve('cancelled'),
   follow:follows&&{proved:q=>!!provedRequest(q),decide}}));
  if(!visible.length)el('directory-requests').textContent=joinRequestCopy.none;
  notifyWaiting(waitingRequests(visible));
 }
 async function reviewRequests(h:Host,rows:readonly JoinRequest[],revision:number){
  const saved=await follows?.load();
  const verified=await Promise.all(rows.map(async q=>{
   if(!q.sealed)return undefined;
   const claim=claimOf(q),known=provedRequests.get(q.id);
   if(known?.claim===claim)return [q.id,known] as const;
   const opened=await openFollow?.(q,h.roomId),from=typeof opened==='string'?{person:opened}:opened;
   return from?[q.id,{claim,key:from.person,...(from.seal?{seal:from.seal}:{})}] as const:undefined;
  }));
  if(!sameHost(h)||revision!==reviewRevision)return;
  provedRequests=new Map(verified.filter(row=>row!==undefined));
  renderRequests(h,rows);
  if(rows.some(q=>q.status==='pending'&&q.sealed&&!q.forFollowers&&!provedRequest(q)))
   el('directory-request-status').textContent='Some follow requests can only be verified in the browser that listed the room.';
  if(!saved||!follows)return;
  for(const q of rows){
   const key=provedRequest(q);
   if(q.status==='pending'&&key&&q.invited===true){
    await decideRequest(h,q.id,'invited').catch(()=>{});
   }else if(q.status==='pending'&&key&&(follows.has('blocked',key)||follows.has('followers',key)&&!manuallyAccepted.has(answerKey(h,q.id)))){
    await decideRequest(h,q.id,'automatic').catch(()=>{});
   }
  }
 }
 const currentRoute=()=>browsingFromRoom()?{kind:'none' as const}:parsePublicRoomRoute(location.search||'',location.hash||'');
 const node=(tag:string,text?:string)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
 const button=(label:string,action:()=>Promise<void>)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=()=>{b.disabled=true;void action().catch(e=>{el(host()?'directory-request-status':'directory-status').textContent=e.message;}).finally(()=>{b.disabled=false;});};return b;};
 // A viewer already in a room has no use for a fresh homepage directory.
 // Protect a visitor's form even if they move focus before a slow poll returns.
 // An owner sees Home only from their room, where it opens in front of the room and the room keeps running.
 const browsing = () => (!host() || browsingFromRoom()) && canBrowse();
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
    metadata.textContent = roomMetadata({...room, participants: NaN}, followsOwner(room.roomId), remindedOf(room));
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
   if (next && (next.availability !== visible.room.availability || next.share !== visible.room.share || next.followQuestion !== visible.room.followQuestion ||
    approvalEntry()&&visible.ownerVerified!==owners.has(id))) {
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
   visible.metadata.textContent = roomMetadata(visible.room, followsOwner(id), remindedOf(visible.room));
   visible.visual.setAttribute('data-state',roomState(visible.room));
   visible.title.textContent = visible.room.title;
   showEmblem(visible.visual,visible.room.title);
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
 // The coordinator says whether it takes reports.
 let canReport=false;
 // Rooms kept off Home that owners this person follows show their followers. Asked for less often than the public list.
 let followerOnlyRooms:ListedRoom[]=[],followerOnlyTurn=0;
 // This person's handles for each owner they follow. They let an accepted follower into a lasting page while its owner is away (ADR-128).
 let followedHandles=new Map<string,string[]>();
 // Rooms this person opened a member or post link to, for this visit. Each shows as a card where they can ask its sharer.
 let linkedRooms:ListedRoom[]=[];
 const linkText=(value:unknown,most:number):value is string=>typeof value==='string'&&value.length<=most&&!/[\x00-\x1f\x7f]/.test(value);
 function linked(card:unknown,link:string,expectedRoomId:string){
  const room=card as Partial<ListedRoom>|null;
  if(!room||typeof room!=='object'||!/^[A-Za-z0-9_-]{43}$/.test(link)||room.roomId!==expectedRoomId||!/^[A-Za-z0-9_-]{1,40}$/.test(expectedRoomId)||
     !linkText(room.title,80)||!room.title.trim()||!linkText(room.host,60))return;
  const owner=typeof room.person==='string'&&typeof room.personSeal==='string'&&typeof room.personProof==='string'
   ?{person:room.person,personSeal:room.personSeal,personProof:room.personProof}:{};
  const row={roomId:room.roomId,title:room.title,description:'',host:room.host||'The sharer',
   participants:Number.isSafeInteger(room.participants)&&room.participants!>=0?room.participants:undefined,
   ...owner,...(linkText(room.followQuestion,200)?{followQuestion:room.followQuestion}:{}),...(room.availability==='host-away'?{availability:'host-away' as const}:{}),link} as ListedRoom;
  linkedRooms=[...linkedRooms.filter(other=>other.roomId!==row.roomId),row].slice(-4);
 }
 async function followerOnly(data:{rooms:ListedRoom[];followers?:unknown},background:boolean):Promise<ListedRoom[]>{
  if(!followerRooms||!follows||data.followers!==1){followerOnlyRooms=[];return []}
  if(!background||followerOnlyTurn++%3===0)try{
   await follows.load();
   const asked=await followerRooms.lookups();
   followedHandles=new Map(asked.map(owner=>[owner.person,owner.handles]));
   const ownersByHandle=new Map(asked.flatMap(owner=>owner.handles.map(handle=>[handle,owner.person] as const)));
   const handles=[...ownersByHandle.keys()].sort();
   const found:unknown=handles.length?(await request({action:'followed',handles})).rooms:[];
   followerOnlyRooms=(Array.isArray(found)?found:[]).filter((room:ListedRoom)=>typeof room?.roomId==='string'&&typeof room.title==='string'&&
    typeof room.host==='string'&&typeof room.handle==='string'&&ownersByHandle.get(room.handle)===room.person&&!!room.person).map(({share:_none,...room}:ListedRoom)=>({...room,description:'',forFollowers:true as const}));
  }catch{followerOnlyRooms=[]}
  const shown=new Set(data.rooms.map(room=>room.roomId));
  return followerOnlyRooms.filter(room=>!shown.has(room.roomId));
 }
 // An owner gives the coordinator today's handle for each follower, and again when the followers or the day change.
 let publishedFollowers='',followersUnsupported=false;
 let publicationQueue=Promise.resolve();
 function publishFollowers(h:Host){
  const operation=publicationQueue.then(async()=>{
   if(!sameHost(h)||!followerRooms||!follows||followersUnsupported||!await follows.load())return false;
   const publication=await followerRooms.publication(h.roomId,approvalEntry()?'The sharer':undefined);
   if(!publication||!sameHost(h))return false;
   const signature=JSON.stringify([h,publication]);
   if(signature===publishedFollowers)return true;
   try{const result=await request({...h,action:'followers',...publication});if(result?.saved===true&&sameHost(h)){publishedFollowers=signature;return true}return false}
   catch(error){if(!approvalEntry()&&/Unknown directory action|not available/.test((error as Error).message))followersUnsupported=true;return false}
  });
  publicationQueue=operation.then(()=>{},()=>{});
  return operation;
 }
 function publishCurrentHost(){
  const h=host();
  return h?publishFollowers(h).catch(()=>false):Promise.resolve(false);
 }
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
   canReport=data.report===1;
   const others=await followerOnly(data,background);
   const links=new Map(linkedRooms.map(room=>[room.roomId,room]));
   const everyRoom:ListedRoom[]=[...data.rooms,...others].map(room=>{
    const linked=links.get(room.roomId);
    links.delete(room.roomId);
    return linked?{...linked,...room}:room;
   });
   everyRoom.push(...links.values());
   await Promise.all([proveOwners(everyRoom),follows?.load()]);
   if (!stillNeeded()) return;
   // A room for followers is shown only when its owner proved it and this person follows them.
   const listed=everyRoom.filter(room=>!room.forFollowers||followsOwner(room.roomId));
   // Owners this person follows, whose rooms are live now, can be given this browser's notification address.
   if(tell&&!host())tell.seen(listed.filter(room=>followsOwner(room.roomId)&&roomState(room)==='live').map(room=>{
    const owner=owners.get(room.roomId)!;return {key:owner.key,seal:owner.seal,roomId:room.roomId,...(room.handle?{handle:room.handle}:{})}}));
   await plans?.show(route.kind==='none'?data.plans:undefined,data.guests===1);
   if (!stillNeeded()) return;
   const target=route.kind==='target'?listed.find(room=>room.roomId===route.roomId):undefined;
   const rooms=route.kind==='invalid'?[]:target&&!target.availability?[target]:
    [...listed].sort((a,b)=>roomRank(a,target,followsOwner(a.roomId),remindedOf(a))-roomRank(b,target,followsOwner(b.roomId),remindedOf(b)));
   // Point the people row only at cards available in the current directory view.
   showPeople(rooms);
   const status=el('directory-status');
   if(route.kind==='invalid')status.textContent='This room link is invalid.';
   else if(route.kind==='target'&&!target)status.textContent=rooms.length
     ?'This room is no longer listed. Choose another room.':'This room is no longer listed. No rooms are listed right now.';
   else if(target?.availability&&!approvalEntry())status.textContent=directoryAvailabilityLabel(target.availability)+'.';
   else if(target)status.textContent=roomHref(target)
     ?openedTarget===target.roomId?'Join this room below.':'Opening this room…'
     :followsOwner(target.roomId)?'Join this room below.':owners.has(target.roomId)?'Ask to follow the sharer below.':
      approvalEntry()?'This room needs the sharer’s approval.':'Request an invitation below. The host of this room approves each visitor.';
   else status.textContent=rooms.length
     ?rooms.length+' room'+(rooms.length===1?'':'s')+' listed.'
     :'No rooms listed right now. Have a room link? Open it below.';
   if (visibleRooms.size) {
    updateVisibleRooms(rooms,target);
    for (const room of rooms) updateAsk(room.roomId);
    return;
   }
   clearRooms();
   for(const room of rooms)el('directory-rooms').append(renderRoom(room,target?.roomId===room.roomId));
  } catch {
   if (stillNeeded()) {
    if(linkedRooms.length&&currentRoute().kind==='none'){
     await Promise.all([proveOwners(linkedRooms),follows?.load()]);
     if(!stillNeeded())return;
     updateVisibleRooms(linkedRooms);
     showPeople(linkedRooms);
     el('directory-status').textContent='Your link is below. Use Refresh rooms to try loading the room list again.';
     return;
    }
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
 /** Until a listed room has a photo, its card shows what the room is for (ADR-111). */
 const emblems=new WeakMap<HTMLElement,HTMLElement>();
 function showEmblem(visual:HTMLElement,title:string){
  let emblem=emblems.get(visual);
  if(isPlaceholderName(title)){emblem?.remove();emblems.delete(visual);visual.removeAttribute?.('data-emblem');return;}
  const {symbol,kind}=roomEmblem(title);
  if(!emblem){emblem=node('span');emblem.className='directory-room-emblem';emblem.setAttribute('aria-hidden','true');visual.append(emblem);emblems.set(visual,emblem);}
  if(emblem.textContent!==symbol)emblem.textContent=symbol;
  visual.setAttribute('data-emblem',kind);
 }
 function renderRoom(room: ListedRoom, isTarget = false) {
  const card=node('article');
  card.className='directory-card directory-room-card';
  const metadata=node('p',roomMetadata(room,followsOwner(room.roomId),remindedOf(room)));
  metadata.className='directory-room-presence';
  const title=node('h3',room.title), description=node('p',room.description);
  title.tabIndex=-1;
  description.className='directory-room-description';
  showDescription(description,room);
  const visual=node('div');visual.className='directory-room-visual';
  const palette = [...room.roomId].reduce((hash,ch)=>(hash*31+ch.charCodeAt(0))>>>0,0)%4;
  visual.setAttribute('data-palette',String(palette));
  visual.setAttribute('data-live',String(!room.availability));
  visual.setAttribute('data-state',roomState(room));
  const mark=node('span');mark.className='directory-room-mark';mark.setAttribute('aria-hidden','true');const badge=node('span',roomBadge(room));badge.className='directory-room-badge';visual.append(mark,badge);showEmblem(visual,room.title);
  const visible:VisibleRoom = {card,metadata,title,description,visual,badge,room,updated:Date.now(),present:true,near:!observer,ownerVerified:owners.has(room.roomId)};
  visibleRooms.set(room.roomId,visible);
  observed.set(visual,visible);
  observer?.observe(visual);
  card.append(title,metadata,description,visual);
  if(report&&canReport&&host()?.roomId!==room.roomId){
   const tell=document.createElement('button');tell.type='button';tell.className='directory-report';tell.textContent='Report';
   tell.setAttribute('aria-label','Report '+room.title);
   tell.onclick=()=>report({roomId:room.roomId,title:room.title,name:room.host,...(owners.get(room.roomId)?{person:owners.get(room.roomId)!.key}:{})});
   card.append(tell);
  }
  updateCover(visibleRooms.get(room.roomId)!);
  if (room.availability && isTarget) openedTarget='';
  // The owner's own card, seen from their room, only leads back to it.
  if(host()?.roomId===room.roomId){const back=document.createElement('button');back.type='button';back.className='directory-join';back.textContent=directoryCopy.own;back.onclick=()=>resumeOwn?.();card.append(back);return card}
  const href=room.availability?undefined:roomHref(room);
  if(href){const link=document.createElement('a'),status=node('p');link.className='directory-join';status.setAttribute('role','status');
   link.textContent='Join room';const publicUrl=new URL('/',location.origin);publicUrl.searchParams.set('publicRoom',room.roomId);link.href=publicUrl.href;link.onclick=e=>{if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button)return;e.preventDefault();void enter(room,href,status)};
   card.append(link,status);
   // Preserve the old coordinator's listing behaviour during rollout.
   if(!browsingFromRoom()&&isTarget&&!host()&&openedTarget!==room.roomId){openedTarget=room.roomId;void enter(room,href,status,true)}
   return card}
  if(approvalEntry()&&!visible.ownerVerified){
   card.append(node('p',directoryCopy.followUnavailable));
   return card;
  }
  if(room.availability==='host-away'&&!followsOwner(room.roomId))card.append(node('p','The sharer can review your request when they return.'));
  card.append(requestToJoin(room));
  return card;
 }
 /** A room that is not open to walk in: one button, then a short note to the host. */
 function requestToJoin(room: ListedRoom) {
  const box=node('div'),ask=document.createElement('button'),form=document.createElement('form');
  const name=document.createElement('input'),message=document.createElement('textarea'),submit=document.createElement('button');
  const status=node('p'),sent=pending.has(room.roomId);
  box.className='directory-ask';
  const how=node('p',directoryCopy.how);
  ask.type='button';ask.className='directory-join';ask.textContent=askLabel(room.roomId);ask.disabled=sent;
  ask.onclick=async()=>{
   if(sendingRequests.has(room.roomId))return;
   ask.disabled=true;
   status.textContent='';
   const available=!follows||await follows.load();
   if(!browsing()||!visibleRooms.get(room.roomId)?.present)return;
   const known=cleanNickname(nickname?.());
   if(available&&followsOwner(room.roomId)){
    if(host()){status.textContent=directoryCopy.hosting;ask.disabled=false;return}
    await send(known||UNNAMED_GUEST,'',true);return}
   autoJoinRoom=undefined;
   how.textContent=owners.has(room.roomId)?directoryCopy.followHow(room.host):directoryCopy.how;
   form.hidden=false;ask.hidden=true;ask.disabled=false;if(!name.value)name.value=known;name.focus();
  };
  form.hidden=true;
  name.name='name';name.required=true;name.maxLength=NICKNAME_LIMIT;
  message.name='message';message.maxLength=300;
  const nameLabel=node('label',directoryCopy.name),messageLabel=node('label',directoryCopy.note);
  nameLabel.append(name);messageLabel.append(message);
  submit.textContent=directoryCopy.send;
  status.setAttribute('role','status');
  // The sharer's own question takes the place of the optional note, and has to be answered.
  const question=typeof room.followQuestion==='string'?room.followQuestion.trim():'';
  const asked=node('p');asked.className='directory-question';
  if(question){showFollowQuestion(asked,question);messageLabel.firstChild!.textContent=followQuestionCopy.answer;message.required=true;}
  form.append(how,nameLabel,...(question?[asked]:[]),messageLabel,submit);
  form.onsubmit=e=>{e.preventDefault();return send(name.value,message.value)};
  async function send(asName:string,note:string,automatic=false){
   if(sendingRequests.has(room.roomId))return;
   if(!visibleRooms.get(room.roomId)?.present){status.textContent='This room is unavailable.';return}
   const saved=receipts.read(room.roomId);
   if(pending.has(room.roomId)||saved){
    if(!pending.has(room.roomId)&&saved)pending.set(room.roomId,saved);
    form.hidden=true;ask.hidden=false;ask.disabled=true;ask.textContent=askLabel(room.roomId);
    renderPending();void check();return;
   }
   const requestedName=cleanNickname(asName);
   if(!requestedName){status.textContent='Pick a nickname to ask to join.';name.focus();return}
   sendingRequests.add(room.roomId);
   ask.disabled=true;submit.disabled=true;
   if(automatic)autoJoinRoom=room.roomId;
   try{
    const owner=owners.get(room.roomId),requestNote=note.trim();
    if(approvalEntry()&&!owner)throw Error(directoryCopy.followUnavailable);
    const envelope=owner?await sealFollow?.({roomId:room.roomId,personSeal:owner.seal},requestedName,requestNote):undefined;
    if(owner&&!envelope)throw Error('This browser could not seal a follow request. Ask the host for a room link.');
    const handles=owner&&followsOwner(room.roomId)
     ? await followerRooms?.handlesFor?.(owner)??followedHandles.get(owner.key)
     : undefined;
    if(!visibleRooms.get(room.roomId)?.present||owner?.claim!==owners.get(room.roomId)?.claim)
     throw Error('The listing changed. Refresh rooms and try again.');
    const handle=visibleRooms.get(room.roomId)?.room.handle,link=visibleRooms.get(room.roomId)?.room.link;
    const sessionKey=approvalEntry()?viewerSessionKey?.(room.roomId):undefined;
    if(approvalEntry()&&!sessionKey)throw Error('Could not keep your request in this browser. Try again.');
    const result=await request({action:'request',roomId:room.roomId,name:requestedName,message:requestNote,...(!automatic&&question?{answerTo:await ticketHash(question)}:{}),...envelope,...(handle?{handle}:link?{link}:{}),
     ...(sessionKey?{viewerSessionKey:sessionKey}:{}),
     ...(handles?.length?{followerHandles:handles.slice(0,2)}:{})});
    const followOwner=owner&&envelope?.requestToken===result.token
     ? {key:owner.key,nickname:owner.nickname,seal:owner.seal,sealProof:owner.proof,...(automatic?{joinOnly:true as const}:{})} : undefined;
    const receipt=receipts.from({roomId:room.roomId,id:result.id,token:result.token,title:room.title,...(followOwner?{followOwner}:{})});
    pending.set(room.roomId,receipt);
    requestStatuses.set(room.roomId,{status:'pending'});
    const saved=receipts.remember(receipt);
    renderPending();
    nicknameUsed?.(requestedName);
    name.value='';message.value='';
    form.hidden=true;ask.hidden=false;ask.textContent=askLabel(room.roomId);
    if(automatic&&autoJoinRoom===room.roomId&&!followOwner)autoJoinRoom=undefined;
    status.textContent=autoJoinRoom===room.roomId?directoryCopy.joining:saved?directoryCopy.waiting:directoryCopy.keepOpen;
    // A returning follower can narrowly miss the host's ten-second check.
    // Ask only for this receipt, at most twice, while the click is still current.
    if(followOwner?.joinOnly&&autoJoinRoom===room.roomId){
     for(const delay of [4_000,REFRESH_MS+1_500])setTimeout(()=>{
      if(autoJoinRoom===room.roomId&&pending.get(room.roomId)===receipt&&
        requestStatuses.get(room.roomId)?.status==='pending'&&!document.hidden&&!host()&&browsing()&&ready())void check(receipt);
     },delay);
    }
    void check();
   }catch(e){
    if(autoJoinRoom===room.roomId)autoJoinRoom=undefined;
    status.textContent=(e as Error).message;
    // Someone who thought they were already a follower is shown the question after all.
    if(automatic&&question&&form.hidden){form.hidden=false;ask.hidden=true;if(!name.value)name.value=requestedName;message.focus();}
   }finally{
    sendingRequests.delete(room.roomId);
    ask.disabled=pending.has(room.roomId);submit.disabled=false;
   }
  }
  box.append(ask,form,status);
  return box;
 }
 function updateAsk(roomId:string) {
  const ask=visibleRooms.get(roomId)?.card.querySelector<HTMLButtonElement>('.directory-ask > button');
  if(ask){
   ask.disabled=pending.has(roomId)||sendingRequests.has(roomId);
   const label=askLabel(roomId);
   if(ask.textContent!==label)ask.textContent=label;
  }
 }
 function removePending(receipt:RequestReceipt){
  if(pending.get(receipt.roomId)!==receipt)return;
  receipts.remove(receipt);
  pending.delete(receipt.roomId);
  if(autoJoinRoom===receipt.roomId)autoJoinRoom=undefined;
  requestStatuses.delete(receipt.roomId);
  updateAsk(receipt.roomId);
  renderPending();
 }
 /** Goes into a room whose owner approved this request. False means the join was tried and failed. */
 async function enterApproved(q:RequestReceipt,result:Extract<RequestStatus,{status:'approved'}>){
  if(document.hidden||pending.get(q.roomId)!==q||!canEnter()||!browsing())return;
  let url:string;
  if(result.persistentPage===true)url=privatePageLink(location.origin,q.roomId,result.sourceKey,q.token);
  else{
   const invitation=new URL('/',location.origin);
   invitation.hash=new URLSearchParams({room:q.roomId,join:q.token,source:result.sourceKey,...(result.profile?{mode:result.profile}:{})}).toString();
   url=invitation.href;
  }
  if(!await join(url,q.title))return false;
  removePending(q);
  return true;
 }
 function renderPending(){
  const rows=[...pending.values()].map(receipt=>({receipt,result:requestStatuses.get(receipt.roomId)??{status:'checking'} as RequestStatus}));
  const view=JSON.stringify(rows.map(({receipt,result})=>[receipt.roomId,receipt.id,receipt.title,result]));
  if(view===renderedPending)return;
  renderedPending=view;
  el('directory-request-section').hidden=!rows.length;
  const cards=rows.map(({receipt:q,result})=>{
   const card=node('article'),feedback=node('p');
   card.className='directory-card';
   feedback.setAttribute('role','status');
   card.append(node('h3',q.title),node('p',result.status==='approved'&&result.followed?directoryCopy.followed(result.followed)+' '+requestStatusCopy.approved:requestStatusCopy[result.status]));
   if(result.status==='pending'&&q.followOwner?.joinOnly){
    card.append(node('p','We’ll keep checking while you’re here. If the wait continues, ask the host to wake their device and open Same End.'));
   }
   if(result.status==='approved')card.append(button('Join room',async()=>{
    if(host()){feedback.textContent=directoryCopy.hosting;return}
    if(await enterApproved(q,result)===false)feedback.textContent='Could not join this room. Try again.';
   }));
   if(result.status==='declined')card.append(button('Dismiss',async()=>removePending(q)));
   card.append(feedback);
   return card;
  });
  el('directory-pending').replaceChildren(...cards);
 }
 // The host signs a returning follower's request locally. Watching another
 // tab must not switch off that work. Keep browsing and viewer entry visible-only.
 async function check(only?:RequestReceipt){
 syncReviewHost();
 const h=host(),revision=reviewRevision;
 if(checking||(!h&&document.hidden)||only&&h)return;
 checking=true;
 try{
 if(h){
  await publishFollowers(h);
  if(!sameHost(h))return;
  const data=await request({...h,action:'review'});
  if(!sameHost(h))return;
  await reviewRequests(h,data.requests,revision);
  // Notifications never hold up admissions, and a failure here is tried again at the next check.
  if(tell&&sameHost(h))void (async()=>{if(data.tells)await tell.collect(h,()=>sameHost(h));if(sameHost(h))await tell.announce(h,()=>sameHost(h))})().catch(()=>{});
 }
 if(!document.hidden&&browsing()&&ready()){
  for(const [id,q] of pending){
   if(only&&q!==only)continue;
   try{
    const result=await request({action:'status',roomId:id,id:q.id,token:q.token});
    if(pending.get(id)!==q)continue;
    if(result?.status==='approved'&&typeof result.sourceKey==='string'){
     const owner=q.followOwner;
     const confirmed=!!owner&&await verifyFollowAcceptance(owner.key,id,q.token,result.followAcceptance);
     // With the owner away, a previously accepted follower may use the owner's published handle.
     const granted=result.followerGrant===true&&!!owner?.joinOnly&&!!follows&&await follows.load()&&follows.has('following',owner.key);
     if(pending.get(id)!==q)continue;
     if(approvalEntry()&&owner&&!confirmed&&!granted){
      requestStatuses.set(id,{status:'retry'});
      continue;
     }
     let followed:string|undefined;
     if(owner&&confirmed&&follows){
      const visibleOwner=owners.get(id);
      const seal=visibleOwner?.key===owner.key?visibleOwner.seal:
       !owner.joinOnly&&owner.seal&&owner.sealProof&&await provedOwner({roomId:id,person:owner.key,personSeal:owner.seal,personProof:owner.sealProof})
        ?owner.seal:undefined;
      if(pending.get(id)!==q)continue;
      const known=owner.joinOnly ? await follows.load()&&follows.has('following',owner.key)
       : await follows.rememberFollowing(owner.key,owner.nickname,q.id,q.expiresAtMs,seal);
      if(known)followed=owner.nickname;
     }
     if(pending.get(id)!==q)continue;
     const approved={status:'approved' as const,sourceKey:result.sourceKey as string,profile:result.profile,
      persistentPage:result.persistentPage,...(followed?{followed}:{})};
     requestStatuses.set(id,approved);
     if(!document.hidden&&autoJoinRoom===id){
      autoJoinRoom=undefined;
      if((confirmed&&followed||granted)&&await enterApproved(q,approved))continue;
     }
    }
    else if(result?.status==='pending'||result?.status==='declined'){
     if(result.status==='declined'&&autoJoinRoom===id)autoJoinRoom=undefined;
     requestStatuses.set(id,{status:result.status});
    }
    else requestStatuses.set(id,{status:'retry'});
   }catch(error){
    if(pending.get(id)!==q)continue;
    if([400,403,404,410].includes((error as {status?:number}).status??0)){
     removePending(q);
     el('directory-status').textContent='A requested room is no longer available.';
    }else requestStatuses.set(id,{status:'retry'});
   }
  }
  renderPending();
 }
 }catch(error){if(h&&sameHost(h)&&revision===reviewRevision){if([400,403,404,410].includes((error as {status?:number}).status??0))clearReview();el('directory-request-status').textContent='Could not check people asking to join. Try again.';}}finally{checking=false;}}
 el('directory-refresh').onclick=()=>{void refresh();if(pending.size)void check();};el('directory-review').onclick=()=>void check();
 const backgroundReviews=createHostReviewTimer({
  ms:REFRESH_MS,needed:()=>document.hidden&&!!host(),review:()=>void check()
 });
 function navigate() {
  backgroundReviews.sync();
  navigationVersion++;
  autoJoinRoom=undefined;
  reviewRevision++;
  syncReviewHost();
  entryGeneration++;
  openedTarget = '';
  clearRooms();
  if (browsing()) {
   el('directory-status').textContent = 'Loading rooms…';
   void refresh();
   if(pending.size)void check();
  }
 }
 window.addEventListener('hashchange', navigate);
 window.addEventListener('popstate', navigate);
 window.addEventListener('storage', (event:StorageEvent)=>{
  const id=receipts.changed(event);
  if(!id)return;
  const updated=receipts.read(id),current=pending.get(id);
  if(updated?.id===current?.id&&updated?.token===current?.token)return;
  if(updated)pending.set(id,updated);
  else pending.delete(id);
  requestStatuses.delete(id);
  updateAsk(id);
  renderPending();
  if(updated)void check();
 });
 window.addEventListener('pagehide',backgroundReviews.stop);
 window.addEventListener('pageshow',backgroundReviews.sync);
 document.addEventListener('visibilitychange', () => {
  backgroundReviews.sync();
  if (document.hidden) return;
  expireCounts();
  void check();
  void refresh(true);
 });
 window.addEventListener('online',()=>{if(host()||pending.size)void check()});
 renderPending();
 if(pending.size)void check();
 void refresh();
 backgroundReviews.sync();
 setInterval(() => {
  if (document.hidden){backgroundReviews.tick();return}
  if (host() || pending.size || lastReview) void check();
  expireCounts();
  void refresh(true);
 }, REFRESH_MS);
 return {navigate,clearHostReview:()=>{backgroundReviews.stop();clearReview()},linked,publishCurrentHost};
}
