import {verifyPageManifest,type PageHead,type PageManifest} from '../page-manifest.mjs';
import {openKeptPageBackend} from './kept-page-replica-backend';
import type {KeptPageStore} from './kept-page-replica-store';
export {openKeptPageStore,createMemoryKeptPageStore} from './kept-page-replica-store';
export type {KeptPageStore as PageStore,PostBytes,ArchiveStatus} from './kept-page-replica-store';

/** Resume a committed local successor after a failed coordinator CAS. A lost registration needs an owner challenge. */
export async function recoverKeptPageHead(store:KeptPageStore,roomId:string,sourceKey:string,
  readHead:()=>Promise<PageHead|null>,publish:(page:PageManifest)=>Promise<PageHead>) {
  const page=await store.readPage(roomId);
  if(!page||!await verifyPageManifest(page,sourceKey))throw Error('A verified local page is required');
  const head=await readHead();
  if(!head)return null;
  if((head.roomId&&head.roomId!==roomId)||(head.sourceKey&&head.sourceKey!==sourceKey))throw Error('Coordinator room identity differs');
  if(page.revision===head.revision && page.hash===head.hash)return head;
  if(page.revision!==head.revision+1||page.previousHash!==head.hash)throw Error('Local and coordinator revisions differ');
  const accepted=await publish(page);
  if(!await verifyPageManifest(page,sourceKey,accepted))throw Error('Coordinator did not confirm the pending page');
  return accepted;
}

/** Browser viewer opt-out. The caller distinguishes this viewer from an owner or attached native keeper. */
export async function purgeKeptGuestCopy(roomId:string){
  if(!/^[A-Za-z0-9_-]{21}[AQgw]$/.test(roomId))throw Error('Invalid room');
  await (await openKeptPageBackend()).purge(roomId,true);
}
