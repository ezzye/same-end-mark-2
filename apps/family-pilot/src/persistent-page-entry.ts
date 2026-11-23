import {openKeptPageStore,recoverKeptPageHead} from './kept-page-store';
import {createSourceIdentity} from './authority';
import {pageRoomId,signPageManifest,verifyPageManifest,type PageManifest} from '../page-manifest.mjs';
import {readPageHead,openPageEpoch,publishPageHead,readPageEpoch,deletePage,type PageOptions} from './page-coordinator';

export type PageConnection={roomId:string;sourceKey:string;privateKey?:CryptoKey;viewerToken:string;hostToken?:string;manifest?:PageManifest};
type SavedOwner={roomId:string;sourceKey:string;privateKey:CryptoKey;manifest:PageManifest;name:string;registration?:string};
type Attachment={role:'owner';roomId:string}|{role:'viewer';invitation:string};
type Keeper={readPage(roomId:string):Promise<PageManifest|null>};
export function keeperBridge():Keeper|undefined {return (globalThis as typeof globalThis & {sameEndKeeper?:Keeper}).sameEndKeeper;}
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
async function transaction<T>(storeName:'owners'|'settings',mode:IDBTransactionMode,act:(store:IDBObjectStore,done:(value:T)=>void)=>void):Promise<T> {
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const open=indexedDB.open('same-end-lasting-pages',1);
    open.onupgradeneeded=()=>{open.result.createObjectStore('owners',{keyPath:'roomId'});open.result.createObjectStore('settings');};
    open.onsuccess=()=>resolve(open.result);
    open.onerror=()=>reject(open.error);
  });
  try{return await new Promise<T>((resolve,reject)=>{
    const tx=db.transaction(storeName,mode);let value:T;
    tx.oncomplete=()=>resolve(value);
    tx.onabort=tx.onerror=()=>reject(tx.error??Error('Page storage unavailable'));
    act(tx.objectStore(storeName),result=>{value=result;});
  });}finally{db.close();}
}
export const listOwnerPages=()=>transaction<Pick<SavedOwner,'roomId'|'name'>[]>('owners','readonly',(store,done)=>{
  const all=store.getAll();all.onsuccess=()=>done((all.result as SavedOwner[]).map(({roomId,name})=>({roomId,name})));
});
function readOwner(roomId:string) {
  return transaction<SavedOwner|undefined>('owners','readonly',(store,done)=>{const get=store.get(roomId);get.onsuccess=()=>done(get.result);});
}
export async function createPageOwner(name:string) {
  const {publicKey:sourceKey,privateKey}=await createSourceIdentity(false),roomId=await pageRoomId(sourceKey);
  const manifest=await signPageManifest({roomId,revision:1,previousHash:null,entries:[]},privateKey);
  const owner:SavedOwner={name:name.trim().slice(0,80)||'My page',roomId,sourceKey,privateKey,manifest};
  await transaction<void>('owners','readwrite',store=>{store.add(owner);});
  return roomId;
}
export async function rememberOwnerPageManifest(roomId:string,manifest:PageManifest) {
  const owner=await readOwner(roomId);
  if(!owner) return;
  if(manifest.roomId!==roomId || !await verifyPageManifest(manifest,owner.sourceKey)) throw Error('Invalid signed page update.');
  await transaction<void>('owners','readwrite',store=>{
    const get=store.get(roomId);get.onsuccess=()=>{
      const latest=get.result as SavedOwner|undefined;
      if(latest && manifest.revision>latest.manifest.revision)store.put({...latest,manifest});
    };
  });
}
/**
 * Deletes a page this browser owns. The coordinator forgets it first, so its links stop working and it leaves Home;
 * then the posts and the owner key are removed from this device. There is no undo.
 */
export async function deleteOwnerPage(roomId:string,options:PageOptions={}) {
  const owner=await readOwner(roomId);
  if(!owner)throw Error('This browser does not hold the owner key for that page.');
  try{await deletePage(roomId,owner.privateKey,options);}
  catch(error){if((error as {status?:number}).status!==403||await readPageHead(roomId,options))throw error;}
  const attached=await keeperAttachment().catch(()=>undefined);
  if(attached?.role==='owner'&&attached.roomId===roomId)await clearKeeperAttachment();
  let kept='';
  try{await (await openKeptPageStore()).purgeRoom(roomId);}catch(error){kept=(error as Error).message;}
  await transaction<void>('owners','readwrite',store=>{store.delete(roomId);});
  return kept;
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
    const get=store.get(roomId);get.onsuccess=()=>{if(get.result)store.put({...get.result,registration:epoch.registration});};
  });
  const connection:PageConnection={roomId,sourceKey:owner.sourceKey,privateKey:owner.privateKey,viewerToken:epoch.viewerToken,hostToken:epoch.hostToken,manifest};
  return {connection,epoch,name:owner.name};
}
export async function openInvitedPage(roomId:string,sourceKey:string,viewerToken:string,options:PageOptions) {
  if(await pageRoomId(sourceKey)!==roomId)throw Error('The invitation does not match this page.');
  const epoch=await readPageEpoch(roomId,viewerToken,options);
  if(epoch.roomId!==roomId||epoch.sourceKey!==sourceKey||epoch.viewerToken!==viewerToken)throw Error('The invitation does not match this page.');
  return {connection:{roomId,sourceKey,viewerToken} as PageConnection,epoch};
}
export const rememberKeeperAttachment=(attachment:Attachment)=>transaction<void>('settings','readwrite',store=>{store.put(attachment,'startup');});
export const keeperAttachment=()=>transaction<Attachment|undefined>('settings','readonly',(store,done)=>{const get=store.get('startup');get.onsuccess=()=>done(get.result);});
export const clearKeeperAttachment=()=>transaction<void>('settings','readwrite',store=>{store.delete('startup');});
