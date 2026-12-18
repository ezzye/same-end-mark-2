import {readControlOrigin,roomRequestUrl} from './control-origin';
import {roomStateCopy} from './home-people';
import {listingRoute,matchingListings,publicListings,type Listing} from './listed-rooms';
import {roomEmblem} from './room-name';

// This entry point has no app bootstrap, account, history of invitations or saved room store.
const byId=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const input=byId<HTMLInputElement>('search'),status=byId('status'),results=byId('results');
const heading=byId('heading'),form=byId('filter'),back=byId('back'),clear=byId('clear'),retry=byId<HTMLButtonElement>('retry');
const sample=byId('try');
const directoryTitle=document.title;
const robots=document.querySelector<HTMLMetaElement>('meta[name="robots"]')!;
const canonical=document.createElement('link');
canonical.rel='canonical';
const directory=roomRequestUrl('/api/directory?includeAway=1',readControlOrigin(document.querySelector<HTMLMetaElement>('meta[name="same-end-control-origin"]')!.content));
const listingPath=(id:string)=>'/rooms/?publicRoom='+id;
let route=listingRoute(location.search,location.hash);
let active:AbortController|undefined;
let listings:Listing[]|undefined;
let expiry:number|undefined;
let lastView:string|undefined;

function node<K extends keyof HTMLElementTagNameMap>(tag:K,content:string,className=''){
 const el=document.createElement(tag);
 el.textContent=content;
 if(className)el.className=className;
 return el;
}

function card(room:Listing){
 const article=document.createElement('article');
 article.dataset.state=room.state;
 const emblem=roomEmblem(room.title);
 const tile=node('span',emblem.symbol,'tile');
 tile.setAttribute('aria-hidden','true');
 const label=node('span',roomStateCopy[room.state],'presence');
 const top=node('div','','top');
 top.append(tile,label);
 article.append(top);
 if(route.kind==='none'){
  const title=node('h2','');
  const link=node('a',room.title);
  link.href=listingPath(room.roomId);
  title.append(link);
  article.append(title);
 }
 const host=node('p','','host');
 host.append('Hosted by ',node('bdi',room.host));
 article.append(host);
 if(room.description)article.append(node('p',room.description));
 const open=node('a','Open room','open');
 open.href='/?publicRoom='+room.roomId;
 open.setAttribute('aria-label','Open room '+room.title);
 article.append(open);
 return article;
}

function metadata(room?:Listing){
 document.title=room?room.title+' · Same End':directoryTitle;
 heading.textContent=room?.title??'Listed rooms';
 const indexable=route.kind==='none'||!!room;
 robots.content=indexable?'index, follow':'noindex, nofollow';
 if(indexable){
  canonical.href=new URL(room?listingPath(room.roomId):'/rooms/',location.origin).href;
  if(!canonical.isConnected)document.head.append(canonical);
 }else canonical.remove();
 form.hidden=route.kind!=='none';
 back.hidden=route.kind==='none';
}

function display(){
 clear.hidden=!input.value;
 if(!listings)return;
 const now=Date.now();
 const shown=matchingListings(listings,route.kind==='none'?input.value:'',now);
 const key=JSON.stringify(shown);
 sample.hidden=route.kind!=='none'||shown.length>0||!!input.value.trim();
 let message='';
 if(route.kind==='target'){
  metadata(shown[0]);
  if(!shown.length)message='Room not listed.';
 }else{
  metadata();
  message=shown.length?shown.length+' '+(shown.length===1?'room':'rooms'):
   input.value.trim()?'No matching rooms.':'No rooms listed right now.';
 }
 if(status.textContent!==message)status.textContent=message;
 if(lastView!==key){
  lastView=key;
  const focus=document.activeElement;
  const link=focus instanceof HTMLAnchorElement&&results.contains(focus)?focus.href:null;
  results.replaceChildren(...shown.map(card));
  if(link){
   const match=[...results.querySelectorAll('a')].find(a=>a.href===link);
   (match??(route.kind==='none'?input:back)).focus({preventScroll:true});
  }
 }
 window.clearTimeout(expiry);
 const earliest=listings.reduce((t,r)=>r.expiresAtMs&&r.expiresAtMs>now?Math.min(t,r.expiresAtMs):t,Infinity);
 if(Number.isFinite(earliest))expiry=window.setTimeout(display,Math.min(earliest-now,2147483647));
}

function reset(message:string){
 active?.abort();
 active=undefined;
 listings=undefined;
 lastView=undefined;
 window.clearTimeout(expiry);
 results.replaceChildren();
 clear.hidden=!input.value;
 sample.hidden=true;
 metadata();
 status.textContent=message;
 retry.disabled=false;
}

async function refresh(){
 if(active||route.kind==='invalid')return;
 const request=active=new AbortController();
 const timeout=window.setTimeout(()=>request.abort(),8000);
 retry.disabled=true;
 try{
  // The request never contains a query typed by the visitor or an ID from the page address.
  const response=await fetch(directory,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store',signal:request.signal});
  if(response.status!==200)throw Error('Directory unavailable');
  const rooms=publicListings(await response.json(),Date.now());
  if(active!==request)return;
  if(request.signal.aborted)throw Error('Directory timed out');
  const target=route;
  listings=target.kind==='target'?rooms.filter(room=>room.roomId===target.roomId):rooms;
  display();
 }catch{
  if(active===request)reset('Couldn’t load rooms. Try refreshing.');
 }finally{
  window.clearTimeout(timeout);
  if(active===request){active=undefined;retry.disabled=false}
 }
}

function start(){
 route=listingRoute(location.search,location.hash);
 retry.hidden=route.kind==='invalid';
 reset(route.kind==='invalid'?'Room not listed.':'Loading rooms…');
 void refresh();
}

input.addEventListener('input',display);
clear.onclick=()=>{input.value='';display();input.focus()};
retry.onclick=()=>void refresh();
window.addEventListener('offline',()=>reset('Offline'));
window.addEventListener('online',start);
window.addEventListener('hashchange',start);
window.addEventListener('pagehide',()=>reset(''));
window.addEventListener('pageshow',event=>{if(event.persisted)start()});
document.addEventListener('visibilitychange',()=>{if(document.hidden)reset('');else start()});
window.setInterval(()=>{if(!document.hidden)void refresh()},15000);
start();
