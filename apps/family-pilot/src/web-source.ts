// A web source for the live stream. The host uploads requested fragments to storage behind a CDN; a viewer who is short
// of peers fetches it from there by its hash and checks it like any other copy. Peers stay the first choice: the
// web source is asked only when a viewer is short, so a room with good relays uses none of it.
//
// Fragments are removed from the store a few minutes after they are made (infra/web-source.mjs), so this is no
// archive. Someone who obtains a fragment's hash can read it until the storage and edge copies expire.
import type {ObjectDescriptor} from './contracts';

/** Stands in the list of suppliers for the store. Never a real peer's name: those are random keys. */
export const WEB_SOURCE_PEER='web-source';
export const WEB_PUT_TIMEOUT_MS=10_000;
export type WebSourcePlace={pullBase:string;prefix:string;lifetimeSeconds:number};
export type WebSourceSettings={askAfterMs:number;waitMs:number;retryMs:number;uploadQueue:number};
export const WEB_SOURCE_DEFAULTS:WebSourceSettings={askAfterMs:1500,waitMs:1200,retryMs:400,uploadQueue:3};

/** A bench on this computer stands in for the store. */
const LOOPBACK=/^http:\/\/(127\.0\.0\.1|localhost):\d+$/;
/** Where a fragment lives. The same rule is in infra/web-source.mjs. */
export const webSourceUrl=(place:WebSourcePlace,sha256:string)=>`${place.pullBase}/${place.prefix}/${sha256}.m4s`;

export function validWebSourcePlace(value:unknown):value is WebSourcePlace{
  const v=value as WebSourcePlace;
  return !!v&&typeof v==='object'&&typeof v.pullBase==='string'&&(/^https:\/\/[a-z0-9.-]+$/i.test(v.pullBase)||LOOPBACK.test(v.pullBase))&&
    typeof v.prefix==='string'&&/^[a-z0-9-]{1,32}$/.test(v.prefix)&&Number.isFinite(v.lifetimeSeconds)&&v.lifetimeSeconds>=30&&v.lifetimeSeconds<=900;
}

// Bound a helper response even if a provider sends no Content-Length or an inaccurate one.
const MAX_FRAGMENT_BYTES=2*1024*1024;
async function readFragment(response:Response,expected:number,signal:AbortSignal,flowing?:()=>void){
  const size=response.headers.get('Content-Length');
  if(!response.body||size!==null&&Number(size)!==expected){
    await response.body?.cancel();throw Error('Web source returned other bytes');
  }
  const reader=response.body.getReader(),bytes=new Uint8Array(expected);
  let length=0;
  const stop=()=>{void reader.cancel().catch(()=>{});};
  signal.addEventListener('abort',stop,{once:true});
  try{
    while(!signal.aborted){
      const {done,value}=await reader.read();
      if(done)break;
      if(value.length>expected-length){stop();throw Error('Web source returned other bytes');}
      bytes.set(value,length);length+=value.length;
      if(value.length)flowing?.();
    }
    if(signal.aborted)throw Error('Web source request withdrawn');
    if(length!==expected)throw Error('Web source returned other bytes');
    return bytes;
  }finally{signal.removeEventListener('abort',stop);reader.releaseLock();}
}

const hex=(bytes:ArrayBuffer)=>[...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,'0')).join('');
const defaultDigest=async(bytes:Uint8Array)=>hex(await crypto.subtle.digest('SHA-256',bytes as BufferSource));

export type WebSourceFetcher={
  /** Resolves with bytes whose SHA-256 is the descriptor's. Rejects when the store does not have it in time. */
  get(descriptor:Pick<ObjectDescriptor,'sha256'|'lengthBytes'>&{kind?:ObjectDescriptor['kind']},signal:AbortSignal,flowing?:()=>void,max404Retries?:number):Promise<Uint8Array>;
  stats():{asked:number;fetched:number;missing:number;rejected:number;bytes:number};
};
/**
 * A viewer's side. "Not found" is expected for a moment after a fragment is made, while the host's upload is on
 * its way, so the fetch asks again for a short while before giving up and leaving the fragment to the peers.
 */
export function createWebSourceFetcher(o:{place:WebSourcePlace;settings?:Partial<WebSourceSettings>;fetchImpl?:typeof fetch;
  onVerified?:(sha256:string)=>void;
  digest?:(bytes:Uint8Array)=>Promise<string>;now?:()=>number;sleep?:(ms:number,signal:AbortSignal)=>Promise<void>}):WebSourceFetcher{
  const settings={...WEB_SOURCE_DEFAULTS,...o.settings},fetchImpl=o.fetchImpl??fetch,digest=o.digest??defaultDigest,now=o.now??(()=>performance.now());
  const sleep=o.sleep??((ms,signal)=>new Promise<void>((resolve,reject)=>{
    const timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve();},ms);
    const stop=()=>{clearTimeout(timer);reject(Error('Web source request withdrawn'));};
    signal.addEventListener('abort',stop,{once:true});if(signal.aborted)stop();}));
  let asked=0,fetched=0,missing=0,rejected=0,bytes=0;
  return {
    async get(d,signal,flowing,max404Retries=Infinity){
      if(!/^[0-9a-f]{64}$/.test(d.sha256)||!Number.isSafeInteger(d.lengthBytes)||d.lengthBytes<1||d.lengthBytes>MAX_FRAGMENT_BYTES)throw Error('Invalid web source descriptor');
      asked++;
      const url=webSourceUrl(o.place,d.sha256),deadline=now()+settings.waitMs;
      const request=new AbortController(),stop=()=>request.abort();
      const timer=setTimeout(stop,settings.waitMs);
      signal.addEventListener('abort',stop,{once:true});
      if(signal.aborted)stop();
      try{
        while(!request.signal.aborted){
          let response:Response|undefined;
          try{response=await fetchImpl(url,{signal:request.signal,cache:'no-store',credentials:'omit',mode:'cors',referrerPolicy:'no-referrer',redirect:'error'});}
          catch(error){
            if(request.signal.aborted)throw error;
            // A confirmed media PUT has already finished. A failed connection should free the peer immediately;
            // a received 404 may still clear as the new object reaches this edge.
            if(d.kind==='media')break;
          }
          if(response?.ok){
            let body:Uint8Array;
            try{
              body=await readFragment(response,d.lengthBytes,request.signal,flowing);
              if(await digest(body)!==d.sha256)throw Error('Web source returned other bytes');
            }catch(error){if(!request.signal.aborted)rejected++;throw error;}
            if(request.signal.aborted)break;
            fetched++;bytes+=body.length;
            if(o.onVerified)try{o.onVerified(d.sha256);}catch{/* An optional lab observation cannot affect playback. */}
            return body;
          }
          await response?.body?.cancel();
          if(request.signal.aborted||response&&response.status!==404||now()+settings.retryMs>deadline)break;
          if(response?.status===404&&max404Retries--<=0)break;
          await sleep(settings.retryMs,request.signal);
        }
      }catch(error){
        if(!request.signal.aborted)throw error;
      }finally{
        clearTimeout(timer);signal.removeEventListener('abort',stop);
      }
      if(signal.aborted)throw Error('Web source request withdrawn');
      missing++;throw Error('Web source does not have the fragment');
    },
    stats:()=>({asked,fetched,missing,rejected,bytes}),
  };
}

export type WebSourceUploader={
  /** Hand over a fragment the host has just made. Returns at once; the upload happens in turn. */
  offer(descriptor:Pick<ObjectDescriptor,'sha256'|'lengthBytes'|'sequence'|'kind'>,bytes:Uint8Array,again?:boolean,permitted?:()=>boolean,onUploaded?:()=>void,onSending?:()=>void,onFailed?:()=>void):void;
  lastUpload(sha256:string):number|undefined;
  reset():void;
  close():void;
  stats():{offered:number;uploaded:number;skipped:number;failed:number;bytes:number;waiting:number;lastMs:number|null};
};
/**
 * The host's side. One upload at a time, newest work kept: a live fragment that has waited behind others is
 * worth less than the one just made, so when the queue is full the oldest waiting media fragment is let go.
 * The init fragment is never let go, since nothing plays without it. `mayUpload` lets the room hold uploads
 * back while the host is short of upload, when every byte is owed to the peers.
 */
export function createWebSourceUploader(o:{sign:(sha256:string,bytes:number,signal:AbortSignal)=>Promise<{url:string;contentType:string;checksumSha256:string}>;
  mayUpload?:()=>boolean;settings?:Partial<WebSourceSettings>;fetchImpl?:typeof fetch;now?:()=>number}):WebSourceUploader{
  const settings={...WEB_SOURCE_DEFAULTS,...o.settings},fetchImpl=o.fetchImpl??fetch,now=o.now??(()=>performance.now());
  type Item={sha256:string;kind:'init'|'media';bytes:Uint8Array;offeredAt:number;permitted?:()=>boolean;onUploaded?:()=>void;onSending?:()=>void;onFailed?:()=>void};
  const queue:Item[]=[],done=new Map<string,number>();
  let active:{item:Item;controller:AbortController}|undefined;
  let busy=false,closed=false,offered=0,uploaded=0,skipped=0,failed=0,sent=0,lastMs:number|null=null;
  async function pump(){
    if(busy||closed)return;busy=true;
    try{
      for(let item=queue.shift();item&&!closed;item=queue.shift()){
        if(item.permitted?.()===false||item.kind==='media'&&(now()-item.offeredAt>=WEB_PUT_TIMEOUT_MS||o.mayUpload?.()===false)){skipped++;continue;}
        const began=now(),controller=new AbortController();
        active={item,controller};
        const timer=setTimeout(()=>controller.abort(),WEB_PUT_TIMEOUT_MS);
        try{
          const {url,contentType,checksumSha256}=await o.sign(item.sha256,item.bytes.length,controller.signal);
          const address=new URL(url);
          const expected=btoa(String.fromCharCode(...item.sha256.match(/../g)!.map(pair=>parseInt(pair,16))));
          if(checksumSha256!==expected||controller.signal.aborted||address.username||address.password||address.hash||
            contentType!=='application/octet-stream'||(address.protocol!=='https:'&&!LOOPBACK.test(address.origin)))throw Error('Invalid web source upload address');
          if(item.permitted?.()===false||item.kind==='media'&&o.mayUpload?.()===false){skipped++;continue;}
          item.onSending?.();
          const response=await fetchImpl(url,{method:'PUT',headers:{'Content-Type':contentType,'x-amz-checksum-sha256':checksumSha256},body:item.bytes as BodyInit,signal:controller.signal,
            credentials:'omit',mode:'cors',referrerPolicy:'no-referrer',redirect:'error'});
          await response.body?.cancel();
          if(controller.signal.aborted||!response.ok)throw Error('Web source refused the upload: '+response.status);
          uploaded++;sent+=item.bytes.length;lastMs=now()-began;done.delete(item.sha256);done.set(item.sha256,now());
          if(done.size>512)done.delete(done.keys().next().value as string);
          item.onUploaded?.();
        }catch{if(!closed&&active?.controller===controller){failed++;item.onFailed?.();}}
        finally{clearTimeout(timer);active=undefined;}
      }
    }finally{busy=false;}
  }
  return {
    offer(d,bytes,again=false,permitted,onUploaded,onSending,onFailed){
      // `again` sends a fragment the store already had, so that the store's clock for it starts afresh.
      if(closed||!(/^[0-9a-f]{64}$/).test(d.sha256)||bytes.length!==d.lengthBytes||!bytes.length||bytes.length>MAX_FRAGMENT_BYTES||(!again&&done.has(d.sha256))||active?.item.sha256===d.sha256||queue.some(item=>item.sha256===d.sha256))return;
      offered++;const item={sha256:d.sha256,kind:d.kind,bytes,offeredAt:now(),permitted,onUploaded,onSending,onFailed};
      if(d.kind==='init')queue.unshift(item);else queue.push(item);
      while(queue.length>settings.uploadQueue){
        const stale=queue.findIndex(item=>item.kind==='media');
        queue.splice(stale<0?queue.length-1:stale,1);skipped++;
      }
      void pump();
    },
    lastUpload:sha256=>done.get(sha256),
    reset(){queue.length=0;done.clear();active?.controller.abort();active=undefined;},
    close(){closed=true;queue.length=0;done.clear();active?.controller.abort();},
    stats:()=>({offered,uploaded,skipped,failed,bytes:sent,waiting:queue.length,lastMs}),
  };
}
