import {validateArchiveMembershipDelta} from './app-audio-archive-lifecycle';
import {createPublisherRegistry} from '../publisher-client-registry.mjs';
import {b64,createSourceIdentity,randomKey} from './authority';
import {createPublisherPostRegistry} from '../publisher-post-client.mjs';
import {publisherPostPayload,publisherCaptionPayload,publisherRenditionPayload,publisherAudioPayload,publisherStillPayload} from '../publisher-post-contract.mjs';
import {publisherPostCardDigest,publisherCaptionDigest,publisherRenditionDigest,publisherAudioDigest,publisherStillDigest,type CommittedPublisherPost} from './publisher-post-card';
import {validateClipCard,type ClipCard} from './clip-contract';
import {validateClipRenditionCard,type ClipRenditionCard} from './clip-rendition-contract';
import {validateClipAudioAssetCard,type ClipAudioAssetCard} from './clip-audio-asset-contract';
import {validateClipStillCard,type ClipStillCard} from './clip-still-contract';
import {validateClipCaptionEntry,type ClipCaptionEntry} from './clip-caption-room';

type Source={member:string;sourceKey:string;generation:number};
type Request={member:string;sourceKey:string;peerId:string};
export type PublisherIdentityState={identity?:Awaited<ReturnType<typeof createSourceIdentity>>;member?:string};
type Options={identityState?:PublisherIdentityState;roomId:string;ownerKey:string;expiresAtMs:number;selfId:string;sessionGeneration:number;viewerKey:string;ownerPrivate?:CryptoKey;
 current:()=>boolean;peerCurrent:(peer:string)=>boolean;send:(message:unknown)=>void;
 postIndex?:boolean;postPerSource?:32;captionIndex?:boolean;renditionIndex?:boolean;ladderIndex?:boolean;audioIndex?:boolean;stillIndex?:boolean;onPostIndex?:(entries:CommittedPublisherPost[])=>void;changed:()=>void; onSources:(sources:Source[],local?:{source:Source;privateKey:CryptoKey})=>void; onRevoked:()=>void};

/** Owns one authenticated coordinator connection. A send is never a grant. */
export function createPublisherControl(o:Options){
 let closed=false,snapshot:any,bindings=new Map<string,string>(),requests=new Map<string,Request>(),identity:Awaited<ReturnType<typeof createSourceIdentity>>|undefined=o.identityState?.identity,member=o.identityState?.member??'',pendingSync:{nonce:string;resolve:()=>void;reject:(e:Error)=>void;timer:ReturnType<typeof setTimeout>}|undefined;
 let postPending:{nonce:string;promise:Promise<void>;resolve:()=>void;reject:(e:Error)=>void;timer:ReturnType<typeof setTimeout>;registry:ReturnType<typeof createPublisherPostRegistry>}|undefined,postTimer:ReturnType<typeof setTimeout>|undefined,lastPostSync=-Infinity,postChangeVersion=0,postHandledVersion=0,postRetryVersion=0,postRetryCount=0,postRefreshRunning=false;const postCommits=new Map<string,{resolve:()=>void;reject:(e:Error)=>void;timer:ReturnType<typeof setTimeout>}>();
 let lastCommitSent=-Infinity;
 const postRegistry=o.postIndex?createPublisherPostRegistry({roomExpiresAtMs:o.expiresAtMs,maxPerSource:o.captionIndex||o.renditionIndex||o.audioIndex||o.stillIndex?32:o.postPerSource??8,includeCaptions:o.captionIndex===true}):undefined;
 const renditionRegistry=o.postIndex&&o.renditionIndex?createPublisherPostRegistry({roomExpiresAtMs:o.expiresAtMs,maxPerSource:32,includeRenditions:true}):undefined;
 const ladderRegistries=o.postIndex&&o.renditionIndex&&o.ladderIndex?Object.fromEntries((['tiny','small','medium'] as const).map(name=>[name,createPublisherPostRegistry({roomExpiresAtMs:o.expiresAtMs,maxPerSource:32,includeRenditions:name as any})])) as Record<'tiny'|'small'|'medium',ReturnType<typeof createPublisherPostRegistry>>:undefined;
 const audioRegistry=o.postIndex&&o.audioIndex?createPublisherPostRegistry({roomExpiresAtMs:o.expiresAtMs,maxPerSource:32,includeAudio:true}):undefined;
 const primaryStillRegistry=o.postIndex&&o.stillIndex?createPublisherPostRegistry({roomExpiresAtMs:o.expiresAtMs,maxPerSource:32,includeStills:'primary'}):undefined;
 const extraStillRegistry=o.postIndex&&o.stillIndex?createPublisherPostRegistry({roomExpiresAtMs:o.expiresAtMs,maxPerSource:32,includeStills:'extra'}):undefined;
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
 function schedulePost(ms=20000){
  if(postTimer!==undefined)clearTimeout(postTimer);
  if(!live()||!postRegistry||postRefreshRunning)return;
  postTimer=setTimeout(()=>{
   postTimer=undefined;postRefreshRunning=true;const seen=postChangeVersion;
   void (async()=>{
    const prior=postPending?.promise;
    if(prior)await prior.catch(()=>{});
    if(!live())return;
    await syncPosts();
    postHandledVersion=seen;postRetryCount=0;
   })().catch(()=>{
    if(seen<=postHandledVersion)return;
    if(postRetryVersion!==seen){postRetryVersion=seen;postRetryCount=0}
    postRetryCount++;
   }).finally(()=>{
    postRefreshRunning=false;
    if(!live())return;
    const newer=postChangeVersion!==seen;
    const retry=seen>postHandledVersion&&postRetryVersion===seen&&postRetryCount<=2;
    schedulePost(newer?0:retry?1100:20000);
   });
  },ms);
 }
 let postSyncRun:Promise<void>|undefined;
 function syncPosts():Promise<void>{
  if(!live()||!postRegistry)return Promise.reject(Error('Post index unavailable'));if(postSyncRun)return postSyncRun;
  postSyncRun=syncIndex(postRegistry,'post').then(()=>renditionRegistry?syncIndex(renditionRegistry,'rendition'):undefined).then(()=>ladderRegistries?syncIndex(ladderRegistries.tiny,'tiny'):undefined).then(()=>ladderRegistries?syncIndex(ladderRegistries.small,'small'):undefined).then(()=>ladderRegistries?syncIndex(ladderRegistries.medium,'medium'):undefined).then(()=>audioRegistry?syncIndex(audioRegistry,'audio'):undefined).then(()=>primaryStillRegistry?syncIndex(primaryStillRegistry,'primary'):undefined).then(()=>extraStillRegistry?syncIndex(extraStillRegistry,'extra'):undefined).finally(()=>{postSyncRun=undefined});
  return postSyncRun;
 }
 function syncIndex(target:ReturnType<typeof createPublisherPostRegistry>,kind:'post'|'rendition'|'tiny'|'small'|'medium'|'audio'|'primary'|'extra'):Promise<void>{
  if(!live())return Promise.reject(Error('Post index unavailable'));if(postPending)return postPending.promise.then(()=>syncIndex(target,kind));
  const delay=Math.max(0,1100-(performance.now()-lastPostSync));if(delay)return new Promise((resolve,reject)=>setTimeout(()=>{void syncIndex(target,kind).then(resolve,reject)},delay));
  const m=target.beginSync();lastPostSync=performance.now();let resolve!:()=>void,reject!:(e:Error)=>void;const promise=new Promise<void>((ok,no)=>{resolve=ok;reject=no});
  const timer=setTimeout(()=>{if(postPending?.nonce===m.nonce){target.suspend();postPending=undefined;reject(Error('Post index timed out'))}},5000);postPending={nonce:m.nonce,promise,resolve,reject,timer,registry:target};try{o.send(kind==='tiny'||kind==='small'||kind==='medium'?{...m,maxPerSource:32,includeRenditions:`ladder-${kind}/2`}:kind==='primary'||kind==='extra'?{...m,maxPerSource:32,includeStills:kind}:kind==='audio'?{...m,maxPerSource:32,includeAudio:1}:kind==='rendition'?{...m,maxPerSource:32,includeRenditions:1}:o.captionIndex?{...m,maxPerSource:32,includeCaptions:1}:o.postPerSource===32||o.renditionIndex||o.audioIndex||o.stillIndex?{...m,maxPerSource:32}:m)}catch{target.suspend();clearTimeout(timer);postPending=undefined;reject(Error('Post index unavailable'))}return promise;
 }
 /** Commit acknowledgements are nonce-correlated; the serialized caller confirms
  * the resulting signed digest in a fresh authenticated index afterwards. */
 async function sendCommit(type:string,proof:object,label:string):Promise<void>{
  if(postCommits.size)throw Error(`Publisher ${label} busy`);
  const nonce=randomKey();
  await new Promise<void>((resolve,reject)=>{
   const timer=setTimeout(()=>{postCommits.delete(nonce);reject(Error(`Publisher ${label} commit timed out`))},5000);
   postCommits.set(nonce,{resolve,reject,timer});
   try{lastCommitSent=performance.now();o.send({type,nonce,proof})}
   catch{clearTimeout(timer);postCommits.delete(nonce);reject(Error(`Publisher ${label} commit unavailable`))}
  });
 }
 async function signCommit(key:CryptoKey,payload:Uint8Array):Promise<string>{
  return b64(new Uint8Array(await crypto.subtle.sign('Ed25519',key,new Uint8Array(payload))));
 }
 async function commitPostNow(source:Source,card:ClipCard){
  if(!postRegistry||!identity||!live()||postCommits.size>=1||source.member!==member||source.sourceKey!==identity.publicKey||card.roomId!==o.roomId||card.sourceKey!==source.sourceKey||!mayPublish(source,'',true))throw Error('Publisher post authority unavailable');
  const own=identity,original=card;card=validateClipCard(structuredClone(card),o.roomId,source.sourceKey);const cardSha256=await publisherPostCardDigest(card);if(!live()||own!==identity||!mayPublish(source,'',true)||JSON.stringify(original)!==JSON.stringify(card))throw Error('Publisher post cancelled');
  const unsigned={version:'semk2-source-post/1',roomId:o.roomId,...source,clipId:card.clipId,cardSha256,expiresAtMs:card.expiresAtMs};
  const signature=await signCommit(own.privateKey,publisherPostPayload(unsigned));if(!live()||own!==identity||!mayPublish(source,'',true)||JSON.stringify(original)!==JSON.stringify(card))throw Error('Publisher post cancelled');
  await sendCommit('publisher-post-commit',{...unsigned,signature},'post');
  if(!live())throw Error('Publisher post cancelled');await syncPosts();const found=postRegistry.find(card.clipId);if(!found||found.entry.member!==source.member||found.entry.sourceKey!==source.sourceKey||found.entry.generation!==source.generation||found.entry.cardSha256!==cardSha256)throw Error('Publisher post was not confirmed');return found;
 }
 async function commitCaptionNow(source:Source,card:ClipCard,entry:ClipCaptionEntry,stillCurrent:()=>boolean=()=>true){
  if(!o.captionIndex||!postRegistry||!identity||!live()||!stillCurrent()||source.member!==member||source.sourceKey!==identity.publicKey||!mayPublish(source,'',true))throw Error('Publisher caption authority unavailable');
  if(!postRegistry.find(card.clipId))await syncPosts();
  const own=identity,original=entry,parent=validateClipCard(structuredClone(card),o.roomId,source.sourceKey),snapshot=validateClipCaptionEntry(structuredClone(entry),o.roomId,source.sourceKey,parent),cardSha256=await publisherPostCardDigest(parent),captionSha256=await publisherCaptionDigest(snapshot),indexed=postRegistry.find(parent.clipId);
  if(!live()||!stillCurrent()||own!==identity||!mayPublish(source,'',true)||JSON.stringify(original)!==JSON.stringify(snapshot)||!indexed||indexed.entry.cardSha256!==cardSha256||indexed.entry.member!==source.member||indexed.entry.generation!==source.generation)throw Error('Publisher caption cancelled');
  const unsigned={version:'semk2-source-caption/1',roomId:o.roomId,...source,clipId:parent.clipId,cardSha256,captionSha256,expiresAtMs:parent.expiresAtMs};
  const signature=await signCommit(own.privateKey,publisherCaptionPayload(unsigned));if(!live()||!stillCurrent()||own!==identity||!mayPublish(source,'',true)||JSON.stringify(original)!==JSON.stringify(snapshot))throw Error('Publisher caption cancelled');
  await sendCommit('publisher-caption-commit',{...unsigned,signature},'caption');
  if(!live()||!stillCurrent())throw Error('Publisher caption cancelled');await syncPosts();const found=postRegistry.caption(parent.clipId);if(!found||found.captionSha256!==captionSha256||found.entry.cardSha256!==cardSha256)throw Error('Publisher caption was not confirmed');return found;
 }
 async function commitRenditionNow(source:Source,card:ClipCard,entry:ClipRenditionCard,stillCurrent:()=>boolean=()=>true){
  if(!o.renditionIndex||!postRegistry||!renditionRegistry||!identity||!live()||!stillCurrent()||source.member!==member||source.sourceKey!==identity.publicKey||!mayPublish(source,'',true))throw Error('Publisher rendition authority unavailable');
  if(!postRegistry.find(card.clipId))await syncPosts();
  const own=identity,original=entry,parent=validateClipCard(structuredClone(card),o.roomId,source.sourceKey),snapshot=validateClipRenditionCard(structuredClone(entry),o.roomId,source.sourceKey,parent),cardSha256=await publisherPostCardDigest(parent),renditionSha256=await publisherRenditionDigest(snapshot),indexed=postRegistry.find(parent.clipId);
  if(!live()||!stillCurrent()||own!==identity||!mayPublish(source,'',true)||JSON.stringify(original)!==JSON.stringify(snapshot)||!indexed||indexed.entry.cardSha256!==cardSha256||indexed.entry.member!==source.member||indexed.entry.generation!==source.generation)throw Error('Publisher rendition cancelled');
  const profile=snapshot.version==='semk2-clip-rendition/2'?snapshot.profile.name:undefined;if(profile&&!ladderRegistries)throw Error('Publisher ladder index unavailable');const unsigned={version:profile?'semk2-source-rendition/2':'semk2-source-rendition/1',roomId:o.roomId,...source,clipId:parent.clipId,cardSha256,renditionSha256,expiresAtMs:parent.expiresAtMs,...(profile?{profile}:{})};
  const signature=await signCommit(own.privateKey,publisherRenditionPayload(unsigned));if(!live()||!stillCurrent()||own!==identity||!mayPublish(source,'',true)||JSON.stringify(original)!==JSON.stringify(snapshot))throw Error('Publisher rendition cancelled');
  await sendCommit('publisher-rendition-commit',{...unsigned,signature},'rendition');
  if(!live()||!stillCurrent())throw Error('Publisher rendition cancelled');await syncPosts();const found=(profile?ladderRegistries?.[profile]:renditionRegistry)?.rendition(parent.clipId);if(!found||found.renditionSha256!==renditionSha256||found.entry.cardSha256!==cardSha256)throw Error('Publisher rendition was not confirmed');return found;
 }
 async function commitAudioNow(source:Source,card:ClipCard,entry:ClipAudioAssetCard,stillCurrent:()=>boolean=()=>true){
  if(!o.audioIndex||!postRegistry||!audioRegistry||!identity||!live()||!stillCurrent()||source.member!==member||source.sourceKey!==identity.publicKey||!mayPublish(source,'',true))throw Error('Publisher audio authority unavailable');
  if(!postRegistry.find(card.clipId))await syncPosts();
  const own=identity,original=entry,parent=validateClipCard(structuredClone(card),o.roomId,source.sourceKey),snapshot=validateClipAudioAssetCard(structuredClone(entry),o.roomId,source.sourceKey,parent),cardSha256=await publisherPostCardDigest(parent),audioSha256=await publisherAudioDigest(snapshot),indexed=postRegistry.find(parent.clipId);
  if(!live()||!stillCurrent()||own!==identity||!mayPublish(source,'',true)||JSON.stringify(original)!==JSON.stringify(snapshot)||!indexed||indexed.entry.cardSha256!==cardSha256||indexed.entry.member!==source.member||indexed.entry.generation!==source.generation)throw Error('Publisher audio cancelled');
  const unsigned={version:'semk2-source-audio/1',roomId:o.roomId,...source,clipId:parent.clipId,cardSha256,audioSha256,expiresAtMs:parent.expiresAtMs};
  const signature=await signCommit(own.privateKey,publisherAudioPayload(unsigned));if(!live()||!stillCurrent()||own!==identity||!mayPublish(source,'',true)||JSON.stringify(original)!==JSON.stringify(snapshot))throw Error('Publisher audio cancelled');
  await sendCommit('publisher-audio-commit',{...unsigned,signature},'audio');
  if(!live()||!stillCurrent())throw Error('Publisher audio cancelled');await syncPosts();const found=audioRegistry?.audio(parent.clipId);if(!found||found.audioSha256!==audioSha256||found.entry.cardSha256!==cardSha256)throw Error('Publisher audio was not confirmed');return found;
 }
 async function commitStillNow(source:Source,card:ClipCard,entry:ClipStillCard,stillCurrent:()=>boolean=()=>true){
  if(!o.stillIndex||!postRegistry||!primaryStillRegistry||!extraStillRegistry||!identity||!live()||!stillCurrent()||source.member!==member||source.sourceKey!==identity.publicKey||!mayPublish(source,'',true))throw Error('Publisher still authority unavailable');
  if(!postRegistry.find(card.clipId))await syncPosts();
  const own=identity,original=entry,parent=validateClipCard(structuredClone(card),o.roomId,source.sourceKey),snapshot=validateClipStillCard(structuredClone(entry),o.roomId,source.sourceKey,parent),cardSha256=await publisherPostCardDigest(parent),stillSha256=await publisherStillDigest(snapshot),indexed=postRegistry.find(parent.clipId);
  if(!live()||!stillCurrent()||own!==identity||!mayPublish(source,'',true)||JSON.stringify(original)!==JSON.stringify(snapshot)||!indexed||indexed.entry.cardSha256!==cardSha256||indexed.entry.member!==source.member||indexed.entry.generation!==source.generation)throw Error('Publisher still cancelled');
  const variant=snapshot.version==='semk2-clip-still/2'?'extra':'primary';
  const unsigned={variant,version:'semk2-source-still/1',roomId:o.roomId,...source,clipId:parent.clipId,cardSha256,stillSha256,expiresAtMs:parent.expiresAtMs};
  const signature=await signCommit(own.privateKey,publisherStillPayload(unsigned));if(!live()||!stillCurrent()||own!==identity||!mayPublish(source,'',true)||JSON.stringify(original)!==JSON.stringify(snapshot))throw Error('Publisher still cancelled');
  await sendCommit('publisher-still-commit',{...unsigned,signature},'still');
  if(!live()||!stillCurrent())throw Error('Publisher still cancelled');await syncPosts();const found=(variant==='primary'?primaryStillRegistry:extraStillRegistry)?.still(parent.clipId);if(!live()||!stillCurrent()||own!==identity||!mayPublish(source,'',true)||JSON.stringify(original)!==JSON.stringify(snapshot)||!found||found.stillSha256!==stillSha256||found.entry.cardSha256!==cardSha256)throw Error('Publisher still was not confirmed');return found;
 }
 // Bound and serialize the whole operation, including hashing/signing. The shared
 // coordinator rate limit applies across post, caption and rendition writes.
 let commitTail=Promise.resolve(),queuedCommits=0;
 function enqueueCommit<T>(valid:()=>boolean,work:()=>Promise<T>):Promise<T>{
  if(queuedCommits>=8)return Promise.reject(Error('Publisher commit busy'));if(!live()||!valid())return Promise.reject(Error('Publisher authority unavailable'));
  queuedCommits++;
  const task=commitTail.then(async()=>{
   const delay=Math.max(0,1100-(performance.now()-lastCommitSent));
   if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
   if(!live()||!valid())throw Error('Publisher commit cancelled');
   return work();
  });
  commitTail=task.then(()=>{},()=>{});return task.finally(()=>{queuedCommits--});
 }
 const commitPost=(source:Source,card:ClipCard)=>enqueueCommit(()=>mayPublish(source,'',true),()=>commitPostNow(source,card));
 const commitCaption=(source:Source,card:ClipCard,entry:ClipCaptionEntry,valid:()=>boolean=()=>true)=>enqueueCommit(()=>valid()&&mayPublish(source,'',true),()=>commitCaptionNow(source,card,entry,valid));
 const commitRendition=(source:Source,card:ClipCard,entry:ClipRenditionCard,valid:()=>boolean=()=>true)=>enqueueCommit(()=>valid()&&mayPublish(source,'',true),()=>commitRenditionNow(source,card,entry,valid));
 const commitAudio=(source:Source,card:ClipCard,entry:ClipAudioAssetCard,valid:()=>boolean=()=>true)=>enqueueCommit(()=>valid()&&mayPublish(source,'',true),()=>commitAudioNow(source,card,entry,valid));
 const commitStill=(source:Source,card:ClipCard,entry:ClipStillCard,valid:()=>boolean=()=>true)=>enqueueCommit(()=>valid()&&mayPublish(source,'',true),()=>commitStillNow(source,card,entry,valid));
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
  if(message?.type==='publisher-post-snapshot'&&postRegistry){const p=postPending;if(!p||p.nonce!==message.nonce)return true;try{p.registry.reconcile(message);postPending=undefined;clearTimeout(p.timer);o.onPostIndex?.(postRegistry.entries());p.resolve()}catch{if(p.registry===renditionRegistry||Object.values(ladderRegistries??{}).includes(p.registry)||p.registry===audioRegistry||p.registry===primaryStillRegistry||p.registry===extraStillRegistry)p.registry.suspend();postPending=undefined;clearTimeout(p.timer);p.reject(Error('Post index rejected'))}return true}
  if(message?.type==='publisher-post-changed'&&postRegistry){postChangeVersion++;if(!postRefreshRunning)schedulePost(0);return true}
  if(message?.type==='publisher-post-committed'||message?.type==='publisher-post-error'){const p=postCommits.get(message.nonce);if(p){postCommits.delete(message.nonce);clearTimeout(p.timer);message.type==='publisher-post-committed'?p.resolve():p.reject(Error('Publisher post rejected'))}else if(message.type==='publisher-post-error'){const q=postPending;if(q&&q.nonce===message.nonce){q.registry.suspend();postPending=undefined;clearTimeout(q.timer);q.reject(Error('Post index rejected'))}}return true}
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
 let reportedInvalidGrant='',displayState='';
 const watchdog=setInterval(()=>{
  if(!live())return;
  // Snapshot changes signal separately. Detect grants expiring between them,
  // including a remote sharer whose caption is visible on this device.
  const visible=(snapshot?.records??[]).filter((r:Source)=>registry.mayDisplayAccepted(r)).map((r:Source)=>r.member).join(',');
  if(visible!==displayState){displayState=visible;signal()}
  const record=snapshot?.records?.find((r:any)=>r.member===member&&r.sourceKey===identity?.publicKey&&r.action==='grant');
  if(record&&!mayPublish({member,sourceKey:record.sourceKey,generation:record.generation},'',true)){o.onRevoked();const key=`${record.member}:${record.sourceKey}:${record.generation}`;if(reportedInvalidGrant!==key){reportedInvalidGrant=key;signal()}}
  else reportedInvalidGrant='';
 },1000);
 function close(){closed=true;requests.clear();bindings.clear();snapshot=undefined;clearInterval(watchdog);if(refreshTimer!==undefined)clearTimeout(refreshTimer);if(postTimer!==undefined)clearTimeout(postTimer);postRegistry?.clear();renditionRegistry?.clear();for(const registry of Object.values(ladderRegistries??{}))registry.clear();audioRegistry?.clear();primaryStillRegistry?.clear();extraStillRegistry?.clear();if(postPending){clearTimeout(postPending.timer);postPending.reject(Error('Post index closed'));postPending=undefined}for(const p of postCommits.values()){clearTimeout(p.timer);p.reject(Error('Post commit closed'))}postCommits.clear();if(pendingSync){clearTimeout(pendingSync.timer);pendingSync.reject(Error('Publisher connection closed'));pendingSync=undefined}registry.clear();signal()}
 schedule(0);schedulePost(0);
 return {receive,request,decide,mayPublish,mayDisplayAccepted:(source:Source)=>live()&&registry.mayDisplayAccepted(source),membership,close,isCurrent:live,retentionMs:(source:Source)=>registry.selfGrantRemaining({...source,peerId:o.selfId,sessionGeneration:o.sessionGeneration}),peerFor:(source:Source)=>{const peer=snapshot?.active?.find((x:any)=>x.member===source.member)?.peerId;return typeof peer==='string'&&mayPublish(source,peer,false)?peer:undefined},commitPost,commitCaption,commitRendition,commitAudio,commitStill,still:(id:string,variant:'primary'|'extra'='primary')=>(variant==='primary'?primaryStillRegistry:variant==='extra'?extraStillRegistry:undefined)?.still(id),audio:(id:string)=>audioRegistry?.audio(id),rendition:(id:string,profile?:'tiny'|'small'|'medium')=>(profile?ladderRegistries?.[profile]:renditionRegistry)?.rendition(id),caption:(id:string)=>postRegistry?.caption(id),post:(id:string)=>postRegistry?.find(id),postEntries:()=>postRegistry?.entries()??[],requests:()=>[...requests.values()],grants:()=>snapshot?.records?.filter((r:any)=>r.action==='grant').map((r:any)=>({member:r.member,sourceKey:r.sourceKey,peerId:snapshot.active.find((a:any)=>a.member===r.member)?.peerId??''}))??[],self:()=>{const r=snapshot?.records?.find((r:any)=>r.member===member&&r.sourceKey===identity?.publicKey&&r.action==='grant');return r?{member,sourceKey:r.sourceKey,generation:r.generation}:undefined}};
}

/** Reject duplicate or reordered deltas before they can fence publisher leases. */
export function applyPublisherMembershipDelta(message:{type:string;id?:string;peer?:{id?:string};revision:number},floor:number,revisions:Map<string,number>,invalidate:()=>void,notify:(revision:number,departed?:string)=>void){
 const id=message.type==='peer-joined'?message.peer?.id:message.id;
 const result=validateArchiveMembershipDelta(id,message.revision,floor,revisions,256,invalidate);
 if(result==='apply')notify(message.revision,message.type==='peer-left'?message.id:undefined);
 return result;
}
