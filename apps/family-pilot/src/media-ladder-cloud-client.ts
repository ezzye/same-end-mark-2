import {validateClipCard,validateClipManifest,type ClipCard,CLIP_MAX_BYTES} from './clip-contract';
import {verifyObjectBytes} from './object-integrity';
import {importLadderVideo,type VideoLadderProfile} from './media-ladder-import';
export type LadderRequest=(operation:'create'|'complete'|'poll',body:Record<string,unknown>,signal:AbortSignal)=>Promise<any>;
const sha=async(bytes:Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes as BufferSource)),b=>b.toString(16).padStart(2,'0')).join('');
/** URLs are issued solely to the publisher and constrained by a trusted config
 * origin. This client is never called by a viewer download path. */
export function createMediaLadderCloudClient(options:{request:LadderRequest;storageOrigin:string;fetch?:typeof fetch;now?:()=>number}){
 const origin=new URL(options.storageOrigin);if(origin.protocol!=='https:'||origin.origin!==options.storageOrigin||origin.username||origin.password)throw Error('Invalid smaller-video storage origin');
 const fetcher=options.fetch??fetch,now=options.now??(()=>performance.now());
 const url=(raw:string)=>{const u=new URL(raw);if(u.origin!==origin.origin||u.username||u.password||u.hash)throw Error('Untrusted smaller-video URL');return u.href};
 async function read(response:Response,limit:number,signal:AbortSignal){if(!response.ok||!response.body)throw Error('Smaller-video download failed');const length=Number(response.headers.get('content-length'));if(Number.isFinite(length)&&length>limit)throw Error('Smaller-video download limit');const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;try{while(true){if(signal.aborted)throw new DOMException('Cancelled','AbortError');const next=await reader.read();if(next.done)break;size+=next.value.length;if(size>limit)throw Error('Smaller-video download limit');chunks.push(next.value)}const bytes=new Uint8Array(size);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length}return bytes}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}}
 return {async prepare(input:{parent:ClipCard;parts:readonly Uint8Array[];manifestBytes:Uint8Array;signal:AbortSignal;current:()=>boolean},profiles:VideoLadderProfile['name'][]=['tiny','small'],onReady?:(result:Awaited<ReturnType<typeof importLadderVideo>>)=>Promise<void>){
  const started=now(),parent=validateClipCard(structuredClone(input.parent),input.parent.roomId,input.parent.sourceKey),signal=AbortSignal.any([input.signal,AbortSignal.timeout(90000)]);
  const check=()=>{if(signal.aborted||!input.current()||parent.expiresAtMs<=Date.now())throw new DOMException('Cancelled','AbortError')};check();
  const manifestBytes=input.manifestBytes.slice();if(!await verifyObjectBytes(manifestBytes,parent.manifest))throw Error('Original manifest is unverified');
  const manifest=validateClipManifest(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(manifestBytes)),parent);if(input.parts.length!==manifest.objects.length)throw Error('Original is incomplete');
  if(!/^video\/mp4; codecs="avc1\.[a-f0-9]{6}, mp4a\.40\.2"$/i.test(manifest.objects[0]?.mime??''))throw Error('Cloud preparation requires AVC and AAC');
  const parts:Uint8Array[]=[];let total=0;for(let i=0;i<input.parts.length;i++){check();const p=input.parts[i].slice();if(!await verifyObjectBytes(p,manifest.objects[i]))throw Error('Original media is unverified');total+=p.length;if(total>CLIP_MAX_BYTES)throw Error('Original too large');parts.push(p)}
  const all=new Uint8Array(total);let at=0;for(const p of parts){all.set(p,at);at+=p.length}const inputSha256=await sha(all),audio=/mp4a\.40\.2/.test(manifest.objects[0].mime);
  const renditions=[];for(const profile of [...new Set(profiles)].slice(0,3)){
   check();const ticket=await options.request('create',{signedParent:parent,manifest:new TextDecoder('utf-8',{fatal:true}).decode(manifestBytes),profile,inputSha256,inputBytes:total,idempotencyKey:parent.clipId+':'+parent.manifest.sha256+':'+profile},signal);check();
   if(typeof ticket.jobId!=='string'||typeof ticket.token!=='string'||ticket.status==='created'&&typeof ticket.uploadUrl!=='string')throw Error('Invalid smaller-video ticket');
   const allowedHeaders=new Set(['content-type','x-amz-checksum-sha256','if-none-match']);if(ticket.uploadHeaders&&Object.entries(ticket.uploadHeaders).some(([k,v])=>!allowedHeaders.has(k.toLowerCase())||typeof v!=='string'||v.length>256||k.toLowerCase()==='if-none-match'&&v!=='*'))throw Error('Invalid upload headers');
   const uploadStarted=now();const uploaded=ticket.status==='created'?await fetcher(url(ticket.uploadUrl),{method:'PUT',body:all as BodyInit,headers:{'content-type':'video/mp4',...(ticket.uploadHeaders??{})},credentials:'omit',redirect:'error',signal}):undefined;if(uploaded&&!uploaded.ok&&uploaded.status!==412)throw Error('Smaller-video upload failed');const uploadMs=now()-uploadStarted;
   const identity={jobId:ticket.jobId,token:ticket.token};await options.request('complete',identity,signal);let result:any;
   while(true){check();result=await options.request('poll',identity,signal);if(result.status==='ready'||result.status==='not-beneficial')break;if(result.status==='failed')throw Error('Smaller-video conversion failed');await new Promise<void>((resolve,reject)=>{const finish=()=>{signal.removeEventListener('abort',cancel);resolve()},timer=setTimeout(finish,350),cancel=()=>{clearTimeout(timer);reject(new DOMException('Cancelled','AbortError'))};signal.addEventListener('abort',cancel,{once:true})})}
   if(result.status==='not-beneficial')continue;check();
   if(typeof result.downloadUrl!=='string'||!Number.isSafeInteger(result.bytes)||result.bytes<1||result.bytes>=total||typeof result.sha256!=='string'||!/^[a-f0-9]{64}$/.test(result.sha256))throw Error('Invalid smaller-video result');
   const returned=await read(await fetcher(url(result.downloadUrl),{credentials:'omit',redirect:'error',signal}),result.bytes,signal);if(returned.length!==result.bytes||await sha(returned)!==result.sha256)throw Error('Smaller-video integrity rejected');check();
   const imported=await importLadderVideo(returned,{durationMs:parent.durationMs,originalBytes:total,audio,profile},signal);check();if(onReady)await onReady(imported);check();renditions.push({...imported,timing:{uploadMs,totalMs:now()-started}});
  }
  return {available:true as const,renditions:onReady?[]:renditions};
 }};
}
