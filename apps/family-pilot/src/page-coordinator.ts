import {pageProof,pageChallengeBytes,pageDeleteBytes,signPageBytes,verifyPageManifest,type PageManifest,type PageHead} from '../page-manifest.mjs';
import {CHAT_ROOM_PROFILE} from '../room-profile.mjs';
import {readControlOrigin,roomRequestUrl} from './control-origin';
export type PageOptions={controlOrigin?:string; createKey?:string; registration?:string; signal?:AbortSignal; fetch?:typeof fetch};
type PublicHead=PageHead & {roomId:string;sourceKey:string};
type ViewerEpoch={roomId:string;sourceKey:string;expiresAtMs:number;profile:typeof CHAT_ROOM_PROFILE;viewerToken:string;ownerInvite?:true;deviceId?:string};
type OwnerEpoch=ViewerEpoch & {hostToken:string;registration:string};
async function request<T>(body:Record<string,unknown>,options:PageOptions={},missing=false):Promise<T> {
  const endpoint=roomRequestUrl('/api/page',readControlOrigin(options.controlOrigin??''));
  const response=await (options.fetch??fetch)(endpoint,{method:'POST',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',
    signal:options.signal,headers:{'Content-Type':'application/json',...(options.createKey?{'X-Create-Key':options.createKey}:{})},body:JSON.stringify(body)});
  if (missing && response.status===404) return null as T;
  if (!response.ok) {
    const data=await response.json().catch(()=>null);
    throw Object.assign(Error(data?.error||'Page coordinator unavailable'),{status:response.status,code:data?.code,...(data?.room?{room:data.room}:{})});
  }
  return await response.json() as T;
}
export const readPageHead=(roomId:string,options?:PageOptions)=>request<PublicHead|null>({action:'head',roomId},options,true);
export const readPageEpoch=(roomId:string,viewerToken:string,options?:PageOptions,viewerSessionKey?:string)=>
 request<ViewerEpoch>({action:'viewer',roomId,viewerToken,...(viewerSessionKey?{viewerSessionKey}:{})},options);
export const publishPageHead=(manifest:PageManifest,options?:PageOptions)=>request<PublicHead>({action:'publish',roomId:manifest.roomId,proof:pageProof(manifest)},options);
export async function openPageEpoch(sourceKey:string,privateKey:CryptoKey,manifest:PageManifest,options?:PageOptions):Promise<OwnerEpoch> {
  if (!await verifyPageManifest(manifest,sourceKey)) throw Error('Page signature or content is invalid');
  const roomId=manifest.roomId,proof=pageProof(manifest);
  const registered=options?.registration?{registration:options.registration}:{};
  const {challenge}=await request<{challenge:string}>({action:'challenge',roomId,...registered},options);
  const signature=await signPageBytes(privateKey,pageChallengeBytes(challenge,proof));
  return request<OwnerEpoch>({action:'open',roomId,sourceKey,proof,challenge,signature,...registered},options);
}
/** Asks the coordinator to forget a page. Only the page's own key can sign the request. */
export async function deletePage(roomId:string,sourceKey:string,privateKey:CryptoKey,options?:PageOptions):Promise<void> {
  const registered=options?.registration?{registration:options.registration}:{};
  for(let attempt=0;;attempt++){
    try{
      const {challenge}=await request<{challenge:string}>({action:'challenge',roomId,...registered},options);
      const signature=await signPageBytes(privateKey,pageDeleteBytes(challenge,roomId));
      const answer=await request<{deleted?:boolean}>({action:'delete',roomId,sourceKey,challenge,signature,...registered},options);
      if(answer.deleted!==true)throw Error('The page was not deleted.');
      return;
    }catch(error){
      const {status,code}=error as {status?:number;code?:string};
      if(status===410&&code==='page-deleted')return;
      if(status===403&&!options?.registration&&!await readPageHead(roomId,options))return;
      if(status!==409||attempt>=2)throw error;
    }
  }
}
