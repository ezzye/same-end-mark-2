import {
 currentPageConnection,onPageConnection,keeperShell,keptHere,keepHere,listKeptHere,stopKeepingHere,updateKeptTitle,
 rememberKeeperAttachment,type LocalRoom,type PageConnection
} from './persistent-page-entry';
import {shortPageLink} from './public-room-link';
import {deviceName,pairingKey,parsePairing,pairingUrl,type DeviceKey,type PairLink} from './device-pairing';
import {pairedDevices,type DeviceRequest} from './paired-devices';
import {completeCopy,copyStatus,type RoomCopy} from './room-copy';
import {keeperConnection} from './keeper-connection';

type Options={
 request:DeviceRequest;title:()=>string;allow:()=>boolean;permitted:()=>boolean;
 socket:()=>WebSocket|undefined;silent:(socket:WebSocket)=>void;
 visitors:()=>string[];probe:(peer:string,head:string,id:string)=>boolean;receipt:(copy:RoomCopy)=>void;
 wakeFailed:()=>boolean;peer:(id:string)=>boolean;measure:()=>Promise<RoomCopy|undefined>|undefined;changed:()=>Promise<void>|undefined;
 run:(work:()=>Promise<void>)=>void;join:(href:string,device?:DeviceKey)=>Promise<void>;owner:(roomId:string)=>Promise<unknown>;
 leave:()=>Promise<void>;notice:(words:string)=>void;
};
const tabKey='same-end.kept-tab/1';
const expired=(error:unknown)=>['link-unavailable','page-deleted','invitation-used','invitation-gone'].includes((error as {code?:string})?.code??'');
const problem=(error:unknown)=>expired(error)?'This pairing has ended. Get a new code.':
 error instanceof Error&&error.name==='Error'?error.message:'Could not use this device. Check browser storage.';
const persist=()=>{void navigator.storage?.persist?.().catch(()=>false);};

export function mountRoomDevices(o:Options){
 const find=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
 const panel=find<HTMLDialogElement>('device-panel'),area=find('device-area'),start=find<HTMLButtonElement>('keep-local');
 if(!area||!start||!panel?.showModal||!find<HTMLDialogElement>('pair-sheet')?.showModal)return;
 const more=find<HTMLButtonElement>('room-devices'),done=find<HTMLButtonElement>('device-close');
 const status=find('keep-state'),warning=find('keep-warning'),chip=find<HTMLButtonElement>('device-chip');
 const accept=find<HTMLDialogElement>('accept-pair'),confirmKeep=find<HTMLButtonElement>('accept-keep'),cancel=find<HTMLButtonElement>('accept-close');
 const issue=find('accept-issue'),home=find('kept-home'),list=find('kept-list'),message=find('kept-message');
 const stay=find<HTMLInputElement>('stay-awake'),awake=find<HTMLInputElement>('keep-awake'),awakeRow=find('keep-awake-row');
 const hint=find('keep-hint'),awakeIssue=find('keep-awake-issue');
 const roomChanges=(()=>{try{return new BroadcastChannel('same-end.kept-changes/1');}catch{return undefined;}})();
 const changed=()=>roomChanges?.postMessage('refresh');
 const connection=keeperConnection({visitors:o.visitors,send:o.probe,silent:o.silent});
 const connected=()=>connection.online(o.socket());
 const host=pairedDevices({request:o.request,peer:o.peer,connected,warning:text=>{warning.textContent=text;}});
 let active:PageConnection|null=null,pair:PairLink|undefined,homeVersion=0,timer:ReturnType<typeof setTimeout>|undefined;
 let revision=0,busy=false,lastCheck=0,last:RoomCopy|undefined,checking=false,problemAt=0,lastName='';
 const name=()=>o.title().trim().slice(0,80)||'Room';
 function markTab(room:string){
  try{sessionStorage.setItem(tabKey,room);history.replaceState(null,'','/#keeping');}catch{/* Home still has a Resume button. */}
 }
 function unmark(){
  try{sessionStorage.removeItem(tabKey);if(location.hash==='#keeping')history.replaceState(null,'','/');}catch{}
 }
 function redraw(){
  const p=active;
  area.hidden=more.hidden=chip.hidden=!p;
  if(!p){if(panel.open)panel.close();return;}
  start.setAttribute('aria-checked',String(!!p.keeping));start.disabled=busy;
  awakeRow.hidden=!p.keeping||find('stay-awake-row').hidden;awake.checked=stay.checked;
  const expired=Date.now()<lastCheck||Date.now()-lastCheck>=20_000;
  const paused=!p.privateKey&&!o.permitted();
  const verified=p.keeping&&!paused&&!problemAt&&!expired&&last?.total&&completeCopy(last);
  const visitor=connection.visitor(o.socket(),verified?last?.head:undefined);
  const words=!p.keeping?'':!o.socket()?'Offline':!connected()?'Checking connection':paused?'Sharing paused':
   problemAt?'Check saved files':!last||expired?'Checking copy':copyStatus(last,visitor);
  const full=(p.deviceId?deviceName(p.deviceId)+' · ':'')+words;
  const state=!p.keeping?'off':words.startsWith('Ready')?'ready':words.startsWith('Online')?'online':'waiting';
  status.dataset.state=chip.dataset.state=state;
  const advice=p.keeping&&!keeperShell()?'Keep this tab open and awake.':'';
  if(hint.textContent!==advice)hint.textContent=advice;
  if(status.textContent!==full)status.textContent=full;
  const awakeText=!awakeRow.hidden&&stay.checked&&o.wakeFailed()?'Screen may turn off. Check battery settings.':'';
  if(awakeIssue.textContent!==awakeText)awakeIssue.textContent=awakeText;
  const caption=full||'Keep room';
  if(chip.textContent!==caption)chip.textContent=caption;
 }
 const view=()=>panel.open||host.opening();
 let wasOnline=false,suspended=false;
 function invalidate(){
  revision++;last=undefined;lastCheck=0;wasOnline=false;
  connection.clearVisitor();host.interrupted();
 }
 function tick(){
  clearTimeout(timer);
  const page=active;if(!page)return;
  const expanded=view();
  const wanted=!!page.keeping||expanded&&!!page.hostToken;
  connection.tick(wanted&&!suspended?o.socket():undefined);
  const online=connected();
  if(!online&&wasOnline)invalidate();
  wasOnline=online;
  const gap=expanded&&!!page.hostToken||!completeCopy(last)?1100:8500;
  if(wanted&&online&&!checking&&(Date.now()<lastCheck||Date.now()-lastCheck>=gap)){
   const version=revision;checking=true;
   void (async()=>{
    try{
     const copy=await o.measure();
     if(active!==page||version!==revision||!connected())return;
     problemAt=0;last=copy;
     if(copy&&page.deviceId&&page.keeping)o.receipt(copy);
    }catch{if(active===page&&version===revision){problemAt=Date.now();last=undefined;}}
    finally{
     if(active===page){
      checking=false;
      if(version===revision){lastCheck=Date.now();redraw();host.tick(last,view());}
      else checkNow();
     }
    }
   })();
  }
  if(page.keeping&&lastName!==name()){
   lastName=name();
   void updateKeptTitle(page,lastName).catch(()=>{});
  }
  host.tick(last,expanded);redraw();
  if(wanted||expanded)timer=setTimeout(tick,1000);
 }
 function checkNow(){lastCheck=0;tick();}
 function showPanel(){
  if(!active||panel.open)return;
  panel.showModal();checkNow();void host.refresh();
 }
 panel.addEventListener('close',checkNow);
 done.onclick=()=>panel.close();
 async function refreshPin(){
  const page=active;
  if(!page){void refreshHome();return;}
  if(busy)return;
  const pin=await keptHere(page.roomId);
  if(active!==page||busy)return;
  const selected=pin?.sourceKey===page.sourceKey&&pin.deviceId===page.deviceId&&
   pin.viewerToken===(page.privateKey?undefined:page.viewerToken);
  if(!!page.keeping===selected)return;
  if(page.deviceId&&!selected){unmark();await o.leave();return;}
  page.keeping=selected;
  last=undefined;checkNow();await o.changed();
 }
 const refresh=()=>{void refreshPin().catch(()=>{});};
 roomChanges?.addEventListener('message',refresh);
 function interrupt(){
  connection.reset();invalidate();checkNow();
 }
 function wake(){suspended=false;interrupt();refresh();}
 document.addEventListener('freeze',()=>{suspended=true;interrupt();});
 document.addEventListener('resume',wake);
 document.addEventListener('visibilitychange',()=>{checkNow();if(!document.hidden)refresh();});
 globalThis.addEventListener('pageshow',wake);
 globalThis.addEventListener('online',interrupt);
 globalThis.addEventListener('offline',interrupt);
 chip.onclick=more.onclick=showPanel;
 awake.onchange=()=>{stay.checked=awake.checked;stay.dispatchEvent(new Event('change'));};
 stay.addEventListener('change',redraw);
 onPageConnection(page=>{
  if(active?.deviceId&&!page)unmark();
  connection.reset();wasOnline=false;revision++;
  active=page;last=undefined;lastName='';lastCheck=problemAt=0;checking=busy=false;warning.textContent='';
  if(page?.deviceId)markTab(page.roomId);
  host.change(page);redraw();tick();
 });
 function resume(item:LocalRoom){
  const {viewerToken,deviceId,sessionKey,roomId}=item;
  if(viewerToken&&!o.allow())return;
  o.run(async()=>{
   try{
    if(!viewerToken)await o.owner(roomId);
    else await o.join(shortPageLink(location.origin,roomId,viewerToken),deviceId&&sessionKey?{id:deviceId,key:sessionKey}:undefined);
   }catch(error){
    if(expired(error)){
     await stopKeepingHere(roomId,deviceId);unmark();changed();void refreshHome();
     o.notice(deviceId?'Pairing ended. Get a new code.':'This room is no longer available.');
    }else throw error;
   }
  });
 }
 async function stop(record:LocalRoom){
  const {deviceId,viewerToken,sessionKey,roomId}=record;
  if(deviceId){
   if(!confirm('Unpair this device? Visitors will need another connected copy.'))return false;
   try{await o.request({action:'pair-stop',roomId,token:viewerToken,viewerSessionKey:sessionKey});}
   catch(error){if(!expired(error)&&!confirm('Could not reach the room. Forget here anyway? You can remove this device from the owner’s room.'))return false;}
   unmark();
  }
  await stopKeepingHere(roomId,deviceId);changed();
  if(deviceId&&currentPageConnection()?.deviceId===deviceId)await o.leave();
  return true;
 }
 async function refreshHome(){
  const version=++homeVersion;
  if(active)return;
  const records=await listKeptHere().catch(()=>[]);
  if(active||version!==homeVersion)return;
  // Pinned owners already have a primary action. Keep the separate room
  // chooser and deletion one step away without showing two return buttons.
  const manage=find('manage-rooms'),controls=find<HTMLDetailsElement>('page-return-controls');
  const pinnedOwner=records.some(record=>!record.viewerToken);
  if(manage&&controls&&manage.hidden===pinnedOwner){manage.hidden=!pinnedOwner;controls.open=!pinnedOwner;}
  home.hidden=!records.length;list.replaceChildren();
  for(const item of records){
   const row=document.createElement('div'),label=document.createElement('strong'),open=document.createElement('button'),forget=document.createElement('button');
   row.className='device-line';label.textContent=item.name+(item.deviceId?' · '+deviceName(item.deviceId):'');
   open.type=forget.type='button';open.textContent='Resume';open.className='kept-resume';forget.className='secondary';
   open.setAttribute('aria-label','Resume '+item.name);forget.textContent=item.deviceId?'Unpair':'Stop keeping';
   forget.setAttribute('aria-label',forget.textContent+' '+item.name);
   open.onclick=()=>resume(item);
   forget.onclick=async()=>{
    open.disabled=forget.disabled=true;
    try{if(await stop(item))await refreshHome();}catch(error){message.textContent=problem(error);}
    finally{open.disabled=forget.disabled=false;}
   };
   row.append(label,open,forget);list.append(row);
  }
 }
 start.onclick=async()=>{
  const page=active;
  if(!page||busy)return;
  busy=true;warning.textContent='';redraw();
  try{
   if(!page.keeping){
    if(!page.privateKey&&!o.allow())return;
    persist();
    const {roomId,sourceKey,viewerToken}=page;
    await keepHere({roomId,sourceKey,name:name(),...(!page.privateKey?{viewerToken}:{})});
    if(active!==page)return;
    page.keeping=true;changed();
   }else{
    const saved=await keptHere(page.roomId);
    if(page!==active||saved&&!await stop(saved)||page!==active)return;
    page.keeping=false;
   }
   await o.changed();
  }catch(error){if(page===active)warning.textContent=problem(error);}
  finally{if(page===active){busy=false;last=undefined;checkNow();}}
 };
 function open(href:string,nativeStartup=false){
  const target=parsePairing(href,location.origin);
  if(!target)return false;
  if(location.href===href)history.replaceState(null,'','/');
  if(active||busy||accept.open)return true;
  if(nativeStartup){
   void keptHere(target.roomId).then(record=>{
    if(record?.viewerToken===target.viewerToken&&record.deviceId)resume(record);
   }).catch(()=>o.notice('Could not open the saved room.'));
   return true;
  }
  pair=target;issue.textContent='';confirmKeep.disabled=cancel.disabled=false;accept.showModal();return true;
 }
 cancel.onclick=()=>accept.close();
 accept.addEventListener('cancel',event=>{if(confirmKeep.disabled)event.preventDefault();});
 accept.addEventListener('close',()=>{pair=undefined;});
 confirmKeep.onclick=()=>{
  const link=pair;if(!link||!o.allow())return;
  confirmKeep.disabled=cancel.disabled=true;issue.textContent='Connecting…';persist();
  o.run(async()=>{
   try{
    const keys=await pairingKey(link);
    await o.join(shortPageLink(location.origin,link.roomId,link.viewerToken),keys);
    const page=currentPageConnection();
    if(!page?.deviceId||page.roomId!==link.roomId)throw Error('Device did not connect.');
    accept.close();issue.textContent='';changed();showPanel();
    if(keeperShell())await rememberKeeperAttachment({role:'viewer',invitation:pairingUrl(location.origin,link.roomId,link.viewerToken)});
    checkNow();
   }catch(error){
    issue.textContent=problem(error);
    if(expired(error)){
     const saved=await keptHere(link.roomId).catch(()=>undefined);
     if(saved?.deviceId&&saved.viewerToken===link.viewerToken)await stopKeepingHere(link.roomId,saved.deviceId);
    }
   }finally{confirmKeep.disabled=cancel.disabled=false;}
  });
 };
 return {refreshHome,open,receipt:host.receipt,checkNow,interrupt,
  pong(socket:WebSocket){if(o.socket()===socket&&connection.pong(socket))tick();},
  visitorReply(peer:string,head:string,id:string){
   if(connection.reply(o.socket(),peer,head,id))redraw();
  },
  forget(peer:string){connection.forget(peer);host.forget(peer);if(active?.keeping)redraw();},
  invalidate(){
   if(!active||!last&&!checking)return;
   revision++;last=undefined;connection.clearVisitor();checkNow();
  },
  restore(){
   if(location.hash!=='#keeping'||location.search||location.pathname!=='/')return false;
   let id='';try{id=sessionStorage.getItem(tabKey)||'';}catch{}
   if(!id){unmark();return false;}
   void keptHere(id).then(item=>{if(item?.deviceId&&!active&&location.hash==='#keeping')resume(item);else unmark();}).catch(unmark);
   return true;
  },
  async removed(page:PageConnection){
   if(!page.deviceId)return;
   unmark();await stopKeepingHere(page.roomId,page.deviceId);changed();
  }
 };
}
