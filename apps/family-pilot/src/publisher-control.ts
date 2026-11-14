import {validateArchiveMembershipDelta} from './app-audio-archive-lifecycle';
import {createPublisherRegistry} from '../publisher-client-registry.mjs';
import {b64,createSourceIdentity} from './authority';

type Source={member:string;sourceKey:string;generation:number};
type Request={member:string;sourceKey:string;peerId:string};
export type PublisherIdentityState={identity?:Awaited<ReturnType<typeof createSourceIdentity>>;member?:string};
type Options={identityState?:PublisherIdentityState;roomId:string;ownerKey:string;expiresAtMs:number;selfId:string;sessionGeneration:number;viewerKey:string;ownerPrivate?:CryptoKey;
 current:()=>boolean;peerCurrent:(peer:string)=>boolean;send:(message:unknown)=>void;
 changed:()=>void; onSources:(sources:Source[],local?:{source:Source;privateKey:CryptoKey})=>void; onRevoked:()=>void};

/** Owns one authenticated coordinator connection. A send is never a grant. */
export function createPublisherControl(o:Options){
 let closed=false,snapshot:any,bindings=new Map<string,string>(),requests=new Map<string,Request>(),identity:Awaited<ReturnType<typeof createSourceIdentity>>|undefined=o.identityState?.identity,member=o.identityState?.member??'',pendingSync:{nonce:string;resolve:()=>void;reject:(e:Error)=>void;timer:ReturnType<typeof setTimeout>}|undefined;
 let chain=Promise.resolve(),requesting=false,lastRequest=-Infinity,lastSync=-Infinity,refreshTimer:ReturnType<typeof setTimeout>|undefined,waiters=new Set<()=>void>();
 const live=()=>!closed&&o.current();
 const registry=createPublisherRegistry({roomId:o.roomId,ownerKey:o.ownerKey,roomExpiresAtMs:o.expiresAtMs,
  isPeerCurrent:(peer:string,m:string,g:number)=>live()&&g===o.sessionGeneration&&o.peerCurrent(peer)&&bindings.get(peer)===m,
  isSelfCurrent:(peer:string,m:string,g:number)=>live()&&g===o.sessionGeneration&&peer===o.selfId&&m===member});
 function signal(){for(const f of [...waiters])f();o.changed()}
 function schedule(ms=20000){if(refreshTimer!==undefined)clearTimeout(refreshTimer);if(live())refreshTimer=setTimeout(()=>{refreshTimer=undefined;void sync().catch(()=>{}).finally(()=>schedule())},ms)}
 function sync(){
  if(!live())return Promise.reject(Error('Publisher connection unavailable'));
  if(pendingSync)return new Promise<void>((resolve,reject)=>{const deadline=Date.now()+5000;const check=()=>{if(!live()||Date.now()>=deadline){waiters.delete(check);reject(Error('Publisher sync timed out'))}else if(!pendingSync){waiters.delete(check);resolve()}};waiters.add(check);setTimeout(check,5000)});
  // The coordinator bounds syncs to one per second.
  const delay=Math.max(0,1100-(performance.now()-lastSync));
  if(delay)return new Promise<void>((resolve,reject)=>setTimeout(()=>{void sync().then(resolve,reject)},delay));
  const m=registry.beginSync();lastSync=performance.now();
  return new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>{if(pendingSync?.nonce===m.nonce){pendingSync=undefined;signal();reject(Error('Publisher sync timed out'))}},5000);pendingSync={nonce:m.nonce,resolve,reject,timer};try{o.send(m)}catch{clearTimeout(timer);pendingSync=undefined;reject(Error('Publisher sync unavailable'))}});
 }
 function update(value:any){
  if(!registry.reconcile(value))return;
  snapshot=value;bindings=new Map(value.active.map((x:any)=>[x.peerId,x.member]));
  const sources:Source[]=value.records.filter((r:any)=>r.action==='grant'&&value.active.some((a:any)=>a.member===r.member)).map((r:any)=>({member:r.member,sourceKey:r.sourceKey,generation:r.generation}));
  const own=sources.find(s=>s.member===member&&s.sourceKey===identity?.publicKey);
  o.onSources(sources,own&&identity?{source:own,privateKey:identity.privateKey}:undefined);
  if(!own)o.onRevoked();
  if(value.syncNonce&&pendingSync&&pendingSync.nonce===value.syncNonce){const p=pendingSync;pendingSync=undefined;clearTimeout(p.timer);p.resolve()}
  signal();
 }
 function receive(message:any){
  if(!live())return false;
  if(message?.type==='publisher-snapshot'){update(message);return true}
  if(message?.type==='publisher-stale'){update(message.snapshot);return true}
  if(message?.type==='publisher-request'&&o.ownerPrivate){
   const r=message as Request;if(/^[a-f0-9]{64}$/.test(r.member)&&/^[A-Za-z0-9_-]{43}$/.test(r.sourceKey)&&typeof r.peerId==='string'&&o.peerCurrent(r.peerId)&&requests.size<8){requests.set(r.member,{member:r.member,sourceKey:r.sourceKey,peerId:r.peerId});bindings.set(r.peerId,r.member);signal()}return true;
  }return false;
 }
 async function request(){
  if(!live()||!o.viewerKey)throw Error('Publisher identity unavailable');
  if(requesting||performance.now()-lastRequest<1100)throw Error('Please wait before requesting again');requesting=true;
  try{const generation=o.sessionGeneration;const own=identity??await createSourceIdentity();const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(o.viewerKey));
  if(!live()||generation!==o.sessionGeneration)throw Error('Publisher request cancelled');
  identity=own;member=[...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');if(o.identityState){o.identityState.identity=identity;o.identityState.member=member}
  o.send({type:'publisher-request',sourceKey:own.publicKey});lastRequest=performance.now();signal();
  }finally{requesting=false}
 }
 function decide(request:Request,action:'grant'|'revoke'='grant'){
  const operation=chain.then(async()=>{
   if(!o.ownerPrivate||!live())throw Error('Owner unavailable');
   await sync();if(!live()||action==='grant'&&(!o.peerCurrent(request.peerId)||requests.get(request.member)?.sourceKey!==request.sourceKey))throw Error('Member no longer available');
   // A fresh coordinator request binds this member to the live peer session.
   if(action==='grant')bindings.set(request.peerId,request.member);
   let submitted:any;
   await registry.submitOwnerRecord({member:request.member,sourceKey:request.sourceKey,action,durationMs:4*3600000,ownerGeneration:o.sessionGeneration,isOwnerCurrent:(g:number)=>live()&&g===o.sessionGeneration,targetPeerId:request.peerId,targetPeerGeneration:o.sessionGeneration,
    sign:async(bytes:Uint8Array)=>b64(new Uint8Array(await crypto.subtle.sign('Ed25519',o.ownerPrivate!,new Uint8Array(bytes)))),submit:(m:any)=>{submitted=m.record;o.send(m)}});
   await new Promise<void>((resolve,reject)=>{const deadline=Date.now()+6000;let timer:ReturnType<typeof setTimeout>;const check=()=>{const record=snapshot?.records?.find((r:any)=>r.member===submitted.member);if(record&&record.generation>=submitted.generation){cleanup();if(record.generation===submitted.generation&&record.signature===submitted.signature)resolve();else reject(Error('Publisher decision became stale'));return}if(!live()||Date.now()>=deadline){cleanup();reject(Error('Publisher decision was not confirmed'))}};const cleanup=()=>{waiters.delete(check);clearTimeout(timer)};waiters.add(check);timer=setTimeout(check,6000);check()});
   requests.delete(request.member);signal();
  });chain=operation.catch(()=>{});return operation;
 }
 function mayPublish(source:Source,peer:string,local:boolean){if(!live())return false;const q={...source,peerId:local?o.selfId:peer};return local?registry.mayPublishSelf({...q,sessionGeneration:o.sessionGeneration}):registry.mayPublish({...q,peerGeneration:o.sessionGeneration})}
 function membership(revision:number,departed?:string){if(!live())return;if(departed){registry.peerLeft(departed,revision);bindings.delete(departed);for(const [m,r] of requests)if(r.peerId===departed)requests.delete(m)}else registry.membershipChanged(revision);schedule(1200);signal()}
 const watchdog=setInterval(()=>{if(!live())return;const record=snapshot?.records?.find((r:any)=>r.member===member&&r.sourceKey===identity?.publicKey&&r.action==='grant');if(record&&!mayPublish({member,sourceKey:record.sourceKey,generation:record.generation},'',true))o.onRevoked()},1000);
 function close(){closed=true;clearInterval(watchdog);if(refreshTimer!==undefined)clearTimeout(refreshTimer);if(pendingSync){clearTimeout(pendingSync.timer);pendingSync.reject(Error('Publisher connection closed'));pendingSync=undefined}registry.clear();signal()}
 schedule(0);
 return {receive,request,decide,mayPublish,membership,close,peerFor:(source:Source)=>{const peer=snapshot?.active?.find((x:any)=>x.member===source.member)?.peerId;return typeof peer==='string'&&mayPublish(source,peer,false)?peer:undefined},requests:()=>[...requests.values()],grants:()=>snapshot?.records?.filter((r:any)=>r.action==='grant').map((r:any)=>({member:r.member,sourceKey:r.sourceKey,peerId:snapshot.active.find((a:any)=>a.member===r.member)?.peerId??''}))??[],self:()=>{const r=snapshot?.records?.find((r:any)=>r.member===member&&r.sourceKey===identity?.publicKey&&r.action==='grant');return r?{member,sourceKey:r.sourceKey,generation:r.generation}:undefined}};
}

/** Reject duplicate or reordered deltas before they can fence publisher leases. */
export function applyPublisherMembershipDelta(message:{type:string;id?:string;peer?:{id?:string};revision:number},floor:number,revisions:Map<string,number>,invalidate:()=>void,notify:(revision:number,departed?:string)=>void){
 const id=message.type==='peer-joined'?message.peer?.id:message.id;
 const result=validateArchiveMembershipDelta(id,message.revision,floor,revisions,256,invalidate);
 if(result==='apply')notify(message.revision,message.type==='peer-left'?message.id:undefined);
 return result;
}
