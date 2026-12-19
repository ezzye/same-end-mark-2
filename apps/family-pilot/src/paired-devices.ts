import type {PageConnection} from './persistent-page-entry';
import {drawPairing,deviceName,pairingUrl} from './device-pairing';
import {copyStatus,type RoomCopy} from './room-copy';

type Device={deviceId:string;untilMs?:number;peerId?:string};
type Offer={deviceId:string;untilMs:number;href:string};
export type DeviceRequest=(body:object,signal?:AbortSignal)=>Promise<any>;
const validId=(id:unknown):id is string=>typeof id==='string'&&/^[a-f0-9]{24}$/.test(id);
export function pairedDevices(o:{request:DeviceRequest;connected:()=>boolean;warning:(words:string)=>void;peer:(id:string)=>boolean}){
 const find=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
 const start=find<HTMLButtonElement>('pair-device'),sheet=find<HTMLDialogElement>('pair-sheet'),title=find('pair-title');
 const qr=find<HTMLCanvasElement>('pair-qr'),copy=find<HTMLButtonElement>('pair-copy'),share=find<HTMLButtonElement>('pair-share');
 const state=find('pair-state'),warning=find('pair-warning'),close=find('pair-close'),handoff=find('pair-handoff'),list=find('devices-list');
 const mark=sheet.querySelector<SVGElement>('.device-check');
 const fallback=find<HTMLInputElement>('pair-fallback');
 const receipts=new Map<string,{copy:RoomCopy;time:number}>();
 let page:PageConnection|null=null,devices:Device[]=[],offer:Offer|undefined,latest:RoomCopy|undefined;
 let version=0,reading=false,checkedAt=0,failed=false,requesting=false;
 const hostBody=(p:PageConnection,action:string)=>({action,roomId:p.roomId,hostToken:p.hostToken});
 function resetLink(){
  qr.hidden=handoff.hidden=fallback.hidden=true;
  qr.width=qr.height=1;fallback.value='';copy.textContent='Copy pairing link';
 }
 const revoke=(host:PageConnection,deviceId:string,pendingOnly=false)=>o.request({...hostBody(host,'pair-revoke'),deviceId,...(pendingOnly?{pendingOnly:true}:{})});
 function finish(){
  const host=page,unused=offer;
  offer=undefined;resetLink();version++;reading=requesting=false;
  if(host&&unused)void revoke(host,unused.deviceId,true).catch(()=>{if(page===host)o.warning('Could not cancel. The code expires in ten minutes.');});
  if(sheet.open)sheet.close();
 }
 sheet.addEventListener('cancel',event=>{event.preventDefault();finish();});
 close.onclick=finish;
 globalThis.addEventListener('pagehide',()=>{if(sheet.open)finish();});
 const fresh=()=>offer&&offer.untilMs>Date.now()&&!handoff.hidden?offer.href:'';
 copy.onclick=async()=>{
  const href=fresh();if(!href)return;
  try{await navigator.clipboard.writeText(href);if(fresh()===href)copy.textContent='Copied';}
  catch{if(fresh()===href){fallback.hidden=false;fallback.value=href;fallback.focus();fallback.select();}}
 };
 share.onclick=async()=>{
  const url=fresh();if(!url)return;
  try{await navigator.share({title:'Pair with Same End',url});}
  catch(error){if(fresh()===url&&(error as Error).name!=='AbortError')warning.textContent='Use Copy pairing link.';}
 };
 function status(device:Device){
  const id=device.peerId,heard=id?receipts.get(id):undefined;
  if(!o.connected()||failed)return 'Checking connection';
  if(!id)return 'Offline';
  if(!o.peer(id)||!heard||Date.now()<heard.time||Date.now()-heard.time>=18_000)return 'Connecting';
  if(!latest||heard.copy.head!==latest.head||heard.copy.total!==latest.total)return 'Updating';
  return copyStatus(heard.copy);
 }
 function render(){
  const host=page;
  if(!host?.hostToken)return;
  const active=devices.filter(d=>!d.untilMs);
  // Preserve keyboard focus when a status changes.
  for(const row of Array.from(list.children))if(!active.some(d=>d.deviceId===(row as HTMLElement).dataset.device))row.remove();
  for(const d of active){
   let row=list.querySelector<HTMLElement>('[data-device="'+d.deviceId+'"]');
   if(!row){
    row=document.createElement('div');row.className='device-line';row.dataset.device=d.deviceId;
    const name=deviceName(d.deviceId),info=document.createElement('span'),remove=document.createElement('button');
    info.className='device-info';info.textContent=name;info.append(document.createElement('small'));
    remove.type='button';remove.className='secondary';remove.textContent='Remove';remove.setAttribute('aria-label','Remove '+name);
    remove.onclick=async()=>{
     if(page!==host||!confirm('Remove '+name+'? It will lose room access. Copies already saved can remain on it.'))return;
     remove.disabled=true;
     try{
      await revoke(host,d.deviceId);
      if(page!==host)return;
      devices=devices.filter(device=>device.deviceId!==d.deviceId);
      if(offer?.deviceId===d.deviceId)finish();
      o.warning('');render();start.focus();await refresh(true);
     }catch{if(page===host){o.warning('Could not remove this device. Try again.');remove.disabled=false;}}
    };
    row.append(info,remove);list.append(row);
   }
   const sub=row.querySelector('small')!,words=status(d);
   sub.dataset.state=words.startsWith('Online')?'online':'waiting';
   if(sub.textContent!==words)sub.textContent=words;
  }
  if(!sheet.open||!offer)return;
  const paired=active.find(d=>d.deviceId===offer!.deviceId);
  if(paired){
   const words=status(paired),online=words.startsWith('Online');
   resetLink();title.textContent=deviceName(paired.deviceId)+' paired';
   if(online)mark?.removeAttribute('hidden');else mark?.setAttribute('hidden','');
   close.textContent='Done';
   const description=online?words+' · Keep that device awake.':words;
   state.dataset.state=online?'online':'waiting';
   if(state.textContent!==description)state.textContent=description;
  }else if(Date.now()>=offer.untilMs||!failed&&checkedAt&&!devices.some(d=>d.deviceId===offer!.deviceId)){
   resetLink();title.textContent='Code expired';state.textContent='Start again for a new code.';close.textContent='Close';
  }
 }
 async function refresh(force=false){
  const host=page,at=version;
  if(!host?.hostToken||!o.connected()||reading||requesting||!force&&Date.now()-checkedAt<(sheet.open?1600:15000))return;
  reading=true;
  try{
   const response=await o.request(hostBody(host,'pair-list'));
   if(at!==version||page!==host)return;
   if(!Array.isArray(response?.devices)||response.devices.some((d:Device)=>!validId(d?.deviceId)))throw Error();
   devices=response.devices;failed=false;
  }catch{if(at===version)failed=true;}
  finally{if(at===version){checkedAt=Date.now();reading=false;render();}}
 }
 start.onclick=async()=>{
  const host=page;if(!host?.hostToken||sheet.open||requesting)return;
  const at=++version;reading=false;requesting=true;offer=undefined;checkedAt=0;
  title.textContent='Pair another device';close.textContent='Cancel';mark?.setAttribute('hidden','');
  warning.textContent='';state.dataset.state='waiting';state.textContent='Getting a code…';resetLink();sheet.showModal();
  try{
   const link=await o.request(hostBody(host,'pair-create'));
   if(at!==version||page!==host||!sheet.open){if(validId(link?.deviceId))await revoke(host,link.deviceId,true);return;}
   if(!validId(link?.deviceId)||!Number.isSafeInteger(link.untilMs)||typeof link.token!=='string')throw Error();
   offer={deviceId:link.deviceId,untilMs:link.untilMs,href:pairingUrl(location.origin,host.roomId,link.token)};
   handoff.hidden=false;share.hidden=typeof navigator.share!=='function';
   state.textContent='Scan on your other device · One use · 10 min';
   try{drawPairing(qr,offer.href);qr.hidden=false;}catch{state.textContent='Open the link on your other device · 10 min';}
  }catch{if(at===version){state.textContent='Could not get a code. Try again.';close.textContent='Close';}}
  finally{if(at===version)requesting=false;}
 };
 return {
  change(next:PageConnection|null){
   finish();page=next;latest=undefined;devices=[];receipts.clear();checkedAt=0;failed=false;
   list.replaceChildren();start.hidden=!next?.hostToken;
  },
  interrupted(){
   receipts.clear();checkedAt=0;latest=undefined;
   if(page?.hostToken)render();
  },
  forget(id:string){if(receipts.delete(id))render();},
  receipt(id:string,copy:RoomCopy){
   if(!page?.hostToken||!o.connected()||!o.peer(id))return;
   receipts.set(id,{time:Date.now(),copy});render();
  },
  tick(local:RoomCopy|undefined,expanded:boolean){
   latest=local;
   if(!page?.hostToken)return;
   for(const [id,receipt] of receipts)if(!o.peer(id)||Date.now()<receipt.time||Date.now()-receipt.time>=18_000)receipts.delete(id);
   if(sheet.open||expanded){render();void refresh();}
  },
  opening:()=>sheet.open,
  refresh:()=>refresh(true)
 };
}
