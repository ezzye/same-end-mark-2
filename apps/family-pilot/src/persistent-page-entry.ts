import {openKeptPageStore,recoverKeptPageHead} from './kept-page-store';
import {createSourceIdentity} from './authority';
import {pageRoomId,signPageManifest,verifyPageManifest,type PageManifest} from '../page-manifest.mjs';
import {readPageHead,openPageEpoch,publishPageHead,readPageEpoch,deletePage,type PageOptions} from './page-coordinator';
import {parseShortPageLink} from './public-room-link';
import {androidShell} from './keeper-shell';

export type PageConnection={roomId:string;sourceKey:string;privateKey?:CryptoKey;viewerToken:string;deviceId?:string;keeping?:boolean;hostToken?:string;manifest?:PageManifest};
type SavedOwner={roomId:string;sourceKey:string;privateKey:CryptoKey;manifest:PageManifest;name:string;registration?:string};
type PendingDeletion=Pick<SavedOwner,'roomId'|'sourceKey'|'name'>&{cleanupPending:true};
type OwnerRecord=SavedOwner|PendingDeletion;
type Attachment={role:'owner';roomId:string}|{role:'viewer';invitation:string};
type Keeper={readPage(roomId:string):Promise<PageManifest|null>};
export function keeperBridge():Keeper|undefined {return (globalThis as typeof globalThis & {sameEndKeeper?:Keeper}).sameEndKeeper;}
/** True in either app made for keeping a room: the one for a computer, which has its own disk store, or the one for an Android phone. */
export const keeperShell=()=>!!keeperBridge()||!!androidShell();
let current:PageConnection|null=null;
const subscribers=new Set<(page:PageConnection|null)=>void>();
export function onPageConnection(subscriber:(page:PageConnection|null)=>void) {
  subscribers.add(subscriber);
  subscriber(current);
  return ()=>{subscribers.delete(subscriber);};
}
export const currentPageConnection=()=>current;
export function setPageConnection(page:PageConnection|null) {
  if (current===page) return;
  current=page;
  for(const subscriber of subscribers) subscriber(page);
}
async function transaction<T>(storeName:'owners'|'settings',mode:IDBTransactionMode,act:(store:IDBObjectStore,done:(value:T)=>void,tx:IDBTransaction)=>void,both=false):Promise<T> {
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const open=indexedDB.open('same-end-lasting-pages',1);
    open.onupgradeneeded=()=>{open.result.createObjectStore('owners',{keyPath:'roomId'});open.result.createObjectStore('settings');};
    open.onsuccess=()=>resolve(open.result);
    open.onerror=()=>reject(open.error);
  });
  try{return await new Promise<T>((resolve,reject)=>{
    const tx=db.transaction(both?['owners','settings']:storeName,mode);let value:T;
    tx.oncomplete=()=>resolve(value);
    tx.onabort=tx.onerror=()=>reject(tx.error??Error('Page storage unavailable'));
    act(tx.objectStore(storeName),result=>{value=result;},tx);
  });}finally{db.close();}
}
export const listOwnerPages=()=>transaction<{roomId:string;name:string;cleanupPending?:true}[]>('owners','readonly',(store,done)=>{
  const all=store.getAll();all.onsuccess=()=>done((all.result as OwnerRecord[]).map(owner=>({roomId:owner.roomId,name:owner.name,...('cleanupPending' in owner?{cleanupPending:true as const}:{})})));
});
function readOwnerRecord(roomId:string) {
  return transaction<OwnerRecord|undefined>('owners','readonly',(store,done)=>{const get=store.get(roomId);get.onsuccess=()=>done(get.result);});
}
async function readOwner(roomId:string) {const record=await readOwnerRecord(roomId);return record&&'privateKey' in record?record:undefined;}
export async function createPageOwner(name:string) {
  const {publicKey:sourceKey,privateKey}=await createSourceIdentity(false),roomId=await pageRoomId(sourceKey);
  const manifest=await signPageManifest({roomId,revision:1,previousHash:null,entries:[]},privateKey);
  const owner:SavedOwner={name:name.trim().slice(0,80)||'My page',roomId,sourceKey,privateKey,manifest};
  await transaction<void>('owners','readwrite',store=>{store.add(owner);});
  return roomId;
}
/** A room's owner renames it. Only this browser profile's list of rooms holds the name. */
export async function renameOwnerPage(roomId:string,name:string) {
  const next=name.trim().slice(0,80);
  if(!next)return;
  await transaction<void>('owners','readwrite',store=>{
    const get=store.get(roomId);get.onsuccess=()=>{
      const latest=get.result as OwnerRecord|undefined;
      if(!latest||!('privateKey' in latest)){store.transaction.abort();return;}
      if(latest.name!==next)store.put({...latest,name:next});
    };
  });
}
export async function rememberOwnerPageManifest(roomId:string,manifest:PageManifest) {
  const owner=await readOwner(roomId);
  if(!owner) return;
  if(manifest.roomId!==roomId || !await verifyPageManifest(manifest,owner.sourceKey)) throw Error('Invalid signed page update.');
  await transaction<void>('owners','readwrite',store=>{
    const get=store.get(roomId);get.onsuccess=()=>{
      const latest=get.result as OwnerRecord|undefined;
      if(latest && 'privateKey' in latest && manifest.revision>latest.manifest.revision)store.put({...latest,manifest});
    };
  });
}
function attachmentRoom(attachment:Attachment|undefined) {
  if(!attachment)return;
  if(attachment.role==='owner')return attachment.roomId;
  try{
    const {hash}=new URL(attachment.invitation);
    return parseShortPageLink(hash.replace(/^#pair=/,'#go='))?.roomId??new URLSearchParams(hash.slice(1)).get('room');
  }catch{return;}
}

/** Keep an installation-local reminder until all local stores confirm cleanup. */
export async function deleteOwnerPage(roomId:string,options:PageOptions={},cleanup?:(roomId:string,sourceKey:string)=>Promise<unknown>) {
  if(current?.roomId===roomId)throw Error('Leave the room before deleting it.');
  const owner=await readOwnerRecord(roomId);
  if(!owner)throw Error('This browser does not hold the owner key for that page.');
  if('privateKey' in owner){
    await deletePage(roomId,owner.sourceKey,owner.privateKey,{...options,registration:owner.registration});
    const pending:PendingDeletion={roomId,sourceKey:owner.sourceKey,name:owner.name,cleanupPending:true};
    await transaction<void>('owners','readwrite',(store,_done,tx)=>{
      const saved=store.get(roomId);
      saved.onsuccess=()=>{if(saved.result)store.put(pending);};
      const settings=tx.objectStore('settings'),attachment=settings.get('startup');
      settings.delete(keepKey(roomId));
      attachment.onsuccess=()=>{if(attachmentRoom(attachment.result)===roomId)settings.delete('startup');};
    },true);
  }
  const outcomes=await Promise.allSettled([(async()=>{await (await openKeptPageStore()).purgeRoom(roomId);})(),cleanup?.(roomId,owner.sourceKey)]);
  const failed=outcomes.find(result=>result.status==='rejected');
  if(failed)throw Error('The room is deleted online. '+(failed.reason instanceof Error&&failed.reason.message.startsWith('Update the Same End app')?failed.reason.message+' Then choose Finish deleting.':'Choose Finish deleting to retry clearing its local copies.'));
  await transaction<void>('owners','readwrite',store=>{store.delete(roomId);});
}
export {privatePageLink} from './public-room-link';
export async function openOwnerPage(roomId:string,options:PageOptions={}) {
  const owner=await readOwner(roomId);
  if(!owner)throw Error('This browser does not hold the owner key for that page.');
  const store=await openKeptPageStore(), disk=await store.readPage(roomId);
  const manifest=disk??owner.manifest;
  if(!await verifyPageManifest(manifest,owner.sourceKey))throw Error('The signed page on this device could not be verified.');
  const head=disk?await recoverKeptPageHead(store,roomId,owner.sourceKey,()=>readPageHead(roomId,options),page=>publishPageHead(page,options)):await readPageHead(roomId,options);
  if(head && head.revision+1===manifest.revision && head.hash===manifest.previousHash)await publishPageHead(manifest,options);
  else if(head && !await verifyPageManifest(manifest,owner.sourceKey,head))throw Error('Another copy has a different page revision. Reopen the device with the current page.');
  const epoch=await openPageEpoch(owner.sourceKey,owner.privateKey,manifest,{...options,registration:owner.registration});
  if(epoch.registration!==owner.registration)await transaction<void>('owners','readwrite',store=>{
    const get=store.get(roomId);get.onsuccess=()=>{if(get.result&&'privateKey' in get.result)store.put({...get.result,registration:epoch.registration});};
  });
  const connection:PageConnection={roomId,sourceKey:owner.sourceKey,privateKey:owner.privateKey,viewerToken:epoch.viewerToken,hostToken:epoch.hostToken,manifest};
  if((await keptHere(roomId).catch(()=>undefined))?.sourceKey===owner.sourceKey)connection.keeping=true;
  return {connection,epoch,name:owner.name};
}
export async function openInvitedPage(roomId:string,sourceKey:string|null,viewerToken:string,options:PageOptions,viewerSessionKey?:string) {
  if(sourceKey!==null&&await pageRoomId(sourceKey)!==roomId)throw Error('The invitation does not match this page.');
  const epoch=await readPageEpoch(roomId,viewerToken,options,viewerSessionKey);
  if(epoch.roomId!==roomId||epoch.viewerToken!==viewerToken||
    (sourceKey===null?await pageRoomId(epoch.sourceKey)!==roomId:epoch.sourceKey!==sourceKey))throw Error('The invitation does not match this page.');
  if(epoch.deviceId!==undefined&&!/^[a-f0-9]{24}$/.test(epoch.deviceId))throw Error('Invalid paired device.');
  const connection:PageConnection={roomId,sourceKey:epoch.sourceKey,viewerToken,...(epoch.deviceId?{deviceId:epoch.deviceId}:{})};
  const saved=await keptHere(roomId).catch(()=>undefined);
  if(saved&&saved.sourceKey===epoch.sourceKey&&saved.viewerToken===viewerToken&&saved.deviceId===epoch.deviceId)connection.keeping=true;
  return {connection,epoch};
}
export const rememberKeeperAttachment=(attachment:Attachment)=>transaction<void>('settings','readwrite',store=>{store.put(attachment,'startup');});
export const keeperAttachment=()=>transaction<Attachment|undefined>('settings','readonly',(store,done)=>{const get=store.get('startup');get.onsuccess=()=>done(get.result);});
export const clearKeeperAttachment=()=>transaction<void>('settings','readwrite',store=>{store.delete('startup');});

// Pins are private to this profile. An owner pin is only a pointer to the
// existing owner record. A paired browser retains its own viewer grant.
export type LocalRoom={roomId:string;sourceKey:string;name:string;viewerToken?:string;deviceId?:string;sessionKey?:string};
const keepKey=(id:string)=>'kept-room/'+id;
const validKey=(key:unknown)=>typeof key==='string'&&/^[A-Za-z0-9_-]{43}$/.test(key);
function validRoom(value:LocalRoom|undefined):value is LocalRoom{
  return !!value&&typeof value.roomId==='string'&&/^[A-Za-z0-9_-]{21}[AQgw]$/.test(value.roomId)&&
    validKey(value.sourceKey)&&typeof value.name==='string'&&value.name.length<=80&&
    (value.viewerToken===undefined||validKey(value.viewerToken))&&
    (value.deviceId===undefined?value.sessionKey===undefined:
     typeof value.deviceId==='string'&&/^[a-f0-9]{24}$/.test(value.deviceId)&&validKey(value.sessionKey)&&validKey(value.viewerToken));
}
export const keptHere=(id:string)=>transaction<LocalRoom|undefined>('settings','readonly',(store,done)=>{
  const read=store.get(keepKey(id));read.onsuccess=()=>done(validRoom(read.result)&&read.result.roomId===id?read.result:undefined);
});
export const listKeptHere=()=>transaction<LocalRoom[]>('settings','readonly',(store,done)=>{
  const read=store.getAll(IDBKeyRange.bound(keepKey(''),keepKey('\uffff')));
  read.onsuccess=()=>done(read.result.filter(validRoom));
});
export function keepHere(record:LocalRoom){
  if(!validRoom(record))throw Error('This room cannot be kept here.');
  return transaction<void>('settings','readwrite',(store,_done,tx)=>{
    const key=keepKey(record.roomId),old=store.get(key),owner=tx.objectStore('owners').get(record.roomId);
    // Never replace a host with a guest, or quietly switch paired identities.
    owner.onsuccess=()=>{
      if(!!record.viewerToken===!!owner.result||owner.result?.cleanupPending||
         owner.result&&owner.result.sourceKey!==record.sourceKey||
         old.result&&(old.result.sourceKey!==record.sourceKey||old.result.deviceId!==record.deviceId||
           old.result.sessionKey!==record.sessionKey||old.result.viewerToken!==record.viewerToken)){
        tx.abort();return;
      }
      store.put(record,key);
    };
  },true);
}
// Update labels within the same transaction. A delayed title change must
// never bring a removed room back or overwrite a replacement device key.
export const updateKeptTitle=(page:PageConnection,name:string)=>transaction<void>('settings','readwrite',store=>{
  const key=keepKey(page.roomId),get=store.get(key);
  get.onsuccess=()=>{
    const row=get.result;
    if(!validRoom(row)||row.roomId!==page.roomId||row.sourceKey!==page.sourceKey||
       row.deviceId!==page.deviceId||row.viewerToken!==(page.privateKey?undefined:page.viewerToken))return;
    if(row.name!==name&&name.length<=80)store.put({...row,name},key);
  };
});
export const stopKeepingHere=(roomId:string,deviceId?:string)=>transaction<void>('settings','readwrite',(store)=>{
  const get=store.get(keepKey(roomId));
  get.onsuccess=()=>{
    if(get.result?.deviceId!==deviceId)return;
    store.delete(keepKey(roomId));
    if(deviceId){
      const saved=store.get('startup');
      saved.onsuccess=()=>{if(saved.result?.role==='viewer'&&attachmentRoom(saved.result)===roomId)store.delete('startup');};
    }
  };
});
