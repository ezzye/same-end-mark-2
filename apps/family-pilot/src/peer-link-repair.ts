/** Optional SDP-only link repair. No coordinator schema or legacy ICE changes. */
export interface PeerLinkSignal {
 description?: RTCSessionDescriptionInit;
 candidate?: RTCIceCandidateInit;
}
export interface PeerLinkRepairOptions {
 selfId: string;
 /** Must check current membership, session ownership and signalling availability. */
 allowed?: (peerId:string)=>boolean;
 /** Retire only previousToken if still current/unready, then connect as initiator. */
 onRepair: (peerId:string,previousToken?:object)=>void;
 /** Attempt timeout: retire only this exact, still unready link. */
 onRetire?: (peerId:string,token:object)=>void;
 random?: ()=>number;
 nonce?: ()=>string;
 schedule?: (callback:()=>void,ms:number)=>unknown;
 cancel?: (timer:unknown)=>void;
 maxAttempts?: number;
 maxSessionAttempts?: number;
 attemptTimeoutMs?: number;
}
interface Marker {generation:number; nonce:string; previous:string}
interface Edge {
 token?:object; terminal:boolean; actualReady:boolean;
 attempt?:Marker; anchor?:Marker; sent:boolean; received:boolean;
 maxGeneration:number; attempts:number; sessionAttempts:number; legacy:boolean; timer?:unknown; remoteUfrags:Set<string>;
}
const ATTRIBUTE='a=x-same-end-link:';
const MAX_GENERATION=0x7fffffff;
// Match the deployed coordinator limit; optional metadata must not evict a room member.
const MAX_SDP=24576;
const same=(a:Marker|undefined,b:Marker)=>!!a&&a.generation===b.generation&&a.nonce===b.nonce&&a.previous===b.previous;
const validNonce=(s:string)=>/^[A-Za-z0-9_-]{8,80}$/.test(s);
function readDescription(description:RTCSessionDescriptionInit):{description:RTCSessionDescriptionInit;marker?:Marker}|null {
 if(!['offer','answer'].includes(description.type)||typeof description.sdp!=='string'||description.sdp.length>MAX_SDP)return null;
 const lines=description.sdp.split(/\r?\n/), markers=lines.filter(line=>line.startsWith(ATTRIBUTE));
 if(!markers.length)return {description};
 if(markers.length!==1)return null;
 const line=markers[0],index=lines.indexOf(line),media=lines.findIndex(value=>value.startsWith('m='));
 if(media!==-1&&index>media)return null;
 const parts=line.slice(ATTRIBUTE.length).split(' ');
 if(parts.length!==4||parts[0]!=='1'||!/^\d{1,10}$/.test(parts[1]))return null;
 const generation=Number(parts[1]),nonce=parts[2],previous=parts[3];
 if(!Number.isSafeInteger(generation)||generation>MAX_GENERATION||!validNonce(nonce)||(generation===0?previous!=='-':!validNonce(previous)))return null;
 return {description:{type:description.type,sdp:lines.filter(value=>value!==line).join('\r\n')},marker:{generation,nonce,previous}};
}
function markDescription(description:RTCSessionDescriptionInit,marker:Marker):RTCSessionDescriptionInit {
 const lines=(description.sdp??'').split(/\r?\n/).filter(line=>!line.startsWith(ATTRIBUTE));
 const media=lines.findIndex(line=>line.startsWith('m='));
 const line=`${ATTRIBUTE}1 ${marker.generation} ${marker.nonce} ${marker.previous}`;
 if(media<0){while(lines.at(-1)==='')lines.pop();lines.push(line,'');}else lines.splice(media,0,line);
 return {type:description.type,sdp:lines.join('\r\n')};
}
const ufrags=(sdp:string|undefined)=>new Set([...sdp?.matchAll(/^a=ice-ufrag:([^\r\n]+)\r?$/gm)??[]].map(match=>match[1]));
const candidateUfrag=(candidate:RTCIceCandidateInit)=>candidate.usernameFragment??/(?:^|\s)ufrag ([A-Za-z0-9+/]+)(?:\s|$)/.exec(candidate.candidate??'')?.[1];

/**
 * One instance per independently negotiated engine/lane. Call inbound BEFORE the
 * engine can create a PC. created binds that accepted attempt to its exact PC;
 * callbacks from superseded PCs must retain their original token.
 */
export function createPeerLinkRepair(options:PeerLinkRepairOptions) {
 const edges=new Map<string,Edge>();let disposed=false;
 const schedule=options.schedule??((callback,ms)=>setTimeout(callback,ms));
 const cancel=options.cancel??(timer=>clearTimeout(timer as ReturnType<typeof setTimeout>));
 const random=options.random??Math.random,nonce=options.nonce??(()=>crypto.randomUUID().replaceAll('-',''));
 const maxAttempts=options.maxAttempts??4,maxSessionAttempts=options.maxSessionAttempts??12,timeout=options.attemptTimeoutMs??12000;
 if(!Number.isInteger(maxAttempts)||maxAttempts<1||maxAttempts>8||!Number.isInteger(maxSessionAttempts)||maxSessionAttempts<1||maxSessionAttempts>32||!Number.isFinite(timeout)||timeout<100||timeout>60000)throw Error('invalid peer repair limits');
 const allowed=(id:string)=>!disposed&&!!id&&id!==options.selfId&&id.length<=256&&(options.allowed?.(id)??true);
 const get=(id:string)=>{let edge=edges.get(id);if(!edge){edge={terminal:true,actualReady:false,sent:false,received:false,maxGeneration:0,attempts:0,sessionAttempts:0,legacy:false,remoteUfrags:new Set()};edges.set(id,edge);}return edge};
 const clear=(edge:Edge)=>{if(edge.timer!==undefined){cancel(edge.timer);edge.timer=undefined;}};
 const nextNonce=()=>{const value=nonce();if(!validNonce(value))throw Error('invalid peer repair nonce');return value};
 const promote=(edge:Edge)=>{if(!edge.terminal&&edge.actualReady&&edge.sent&&edge.received&&edge.attempt){edge.anchor=edge.attempt;edge.attempts=0;clear(edge);}};
 function armExpiry(id:string,edge:Edge) {
  clear(edge);const attempt=edge.attempt;
  edge.timer=schedule(()=>{
   edge.timer=undefined;
   if(!allowed(id)||edges.get(id)!==edge||edge.attempt!==attempt||edge.actualReady||edge.terminal)return;
   const token=edge.token;edge.terminal=true;
   // Even the final capped attempt must release its unready PC and channels.
   if(token)try{options.onRetire?.(id,token);}catch{/* Retirement observers cannot escape a timer. */}
   if(options.selfId<id&&edges.get(id)===edge)armRetry(id,edge);
  },timeout);
 }
 function armRetry(id:string,edge:Edge,minDelayMs=0) {
  clear(edge);
  if(!allowed(id)||!edge.anchor||!edge.terminal||options.selfId>=id||edge.attempts>=maxAttempts||edge.sessionAttempts>=maxSessionAttempts||edge.maxGeneration>=MAX_GENERATION)return;
  const delay=Math.max(minDelayMs,Math.round(Math.min(4000,500*2**edge.attempts)*(0.8+0.4*Math.min(1,Math.max(0,random())))));
  edge.timer=schedule(()=>{
   edge.timer=undefined;
   if(!allowed(id)||edges.get(id)!==edge||!edge.anchor||!edge.terminal||edge.actualReady)return;
   const previousToken=edge.token;
   edge.attempt={generation:++edge.maxGeneration,nonce:nextNonce(),previous:edge.anchor.nonce};
   edge.attempts++;edge.sessionAttempts++;edge.sent=false;edge.received=false;edge.actualReady=false;edge.remoteUfrags.clear();
   // Remain terminal until created binds a replacement. Old close callbacks are inert.
   try{options.onRepair(id,previousToken);}catch{/* A failed attempt remains bounded by this controller. */}
   finally{if(edges.get(id)===edge){if(!edge.terminal)armExpiry(id,edge);else armRetry(id,edge);}}
  },delay);
 }
 return {
  created(id:string,token:object) {
   if(!allowed(id))return;
   const edge=get(id);
   if(edge.token===token)return;
   if(!edge.terminal)return;
   edge.token=token;edge.terminal=false;edge.actualReady=false;
   if(edge.attempt?.generation)armExpiry(id,edge);
  },
  canRepair(id:string,token:object) {const edge=edges.get(id);return !!edge&&allowed(id)&&edge.token===token&&!edge.terminal&&!edge.legacy&&edge.actualReady&&!!edge.attempt&&same(edge.anchor,edge.attempt);},
  isRepair(id:string,token?:object) {const edge=edges.get(id);return !!edge&&(!token||edge.token===token)&&!!edge.attempt?.generation;},
  outbound(id:string,data:unknown,token?:object):PeerLinkSignal|null {
   if(!allowed(id)||!data||typeof data!=='object')return null;
   const edge=get(id),signal=data as PeerLinkSignal;
   if(edge.terminal||(token&&edge.token!==token))return null;
   if(signal.description&&typeof signal.description.sdp==='string'&&signal.description.sdp.length>MAX_SDP)return null;
   if(edge.legacy)return signal;
   if(signal.description){
    if(!['offer','answer'].includes(signal.description.type)||typeof signal.description.sdp!=='string')return null;
    if(signal.description.type==='offer'){
     if(options.selfId>=id||edge.actualReady)return null;
     if(!edge.attempt){edge.attempt={generation:0,nonce:nextNonce(),previous:'-'};edge.sent=false;edge.received=false;}
    }else if(!edge.attempt){return edge.anchor?null:signal;}
    if(!edge.attempt)return null;
    const description=markDescription(signal.description,edge.attempt);
    if(description.sdp!.length>MAX_SDP){
     if(edge.attempt.generation)return null;
     // Either initial direction can downgrade before capability is established.
     edge.legacy=true;edge.attempt=undefined;edge.sent=false;edge.received=false;
     return signal;
    }
    edge.sent=true;promote(edge);
    return {description};
   }
   if(signal.candidate)return edge.attempt?.generation?null:signal;
   return null;
  },
  inbound(id:string,data:unknown):PeerLinkSignal|null {
   if(!allowed(id)||!data||typeof data!=='object')return null;
   const signal=data as PeerLinkSignal,edge=get(id);
   if(signal.description){
    const parsed=readDescription(signal.description);if(!parsed)return null;
    const marker=parsed.marker;
    if(!marker){
     if(edge.anchor||edge.attempt?.generation||edge.attempt&&edge.sent&&edge.received)return null;
     // Legacy endpoints remain usable, but can never authorize link repair.
     edge.legacy=true;edge.received=false;edge.attempt=undefined;edge.remoteUfrags=ufrags(parsed.description.sdp);
     return {description:parsed.description};
    }
    if(edge.legacy)return null;
    if(parsed.description.type==='offer'){
     if(options.selfId<=id)return null;
     if(marker.generation===0){
      if(edge.anchor||edge.received||edge.actualReady||edge.attempt?.generation)return null;
     }else{
      if(!edge.anchor||!edge.terminal||marker.previous!==edge.anchor.nonce||marker.generation<=edge.maxGeneration||edge.sessionAttempts>=maxSessionAttempts)return null;
      edge.maxGeneration=marker.generation;edge.sessionAttempts++;edge.actualReady=false;edge.sent=false;clear(edge);
     }
     edge.attempt=marker;edge.received=true;
    }else{
     if(edge.terminal||edge.actualReady||edge.received||!edge.sent||!same(edge.attempt,marker))return null;
     edge.received=true;
    }
    edge.remoteUfrags=ufrags(parsed.description.sdp);promote(edge);
    return {description:parsed.description};
   }
   if(signal.candidate){
    if(edge.legacy)return signal;
    if(edge.attempt?.generation||edge.terminal&&!!edge.anchor)return null;
    const fragment=candidateUfrag(signal.candidate);
    if(edge.remoteUfrags.size&&(fragment?!edge.remoteUfrags.has(fragment):!!edge.anchor))return null;
    return signal;
   }
   return null;
  },
  ready(id:string,token:object) {const edge=edges.get(id);if(!allowed(id)||!edge||edge.token!==token||edge.terminal)return;edge.actualReady=true;promote(edge);},
  closed(id:string,token:object,minDelayMs=0) {const edge=edges.get(id);if(!edge||edge.token!==token||edge.terminal)return;edge.terminal=true;edge.actualReady=false;clear(edge);const delay=Number.isFinite(minDelayMs)&&minDelayMs>=0&&minDelayMs<=60000?minDelayMs:60000;armRetry(id,edge,delay);},
  forget(id:string) {const edge=edges.get(id);if(edge)clear(edge);edges.delete(id);},
  close() {disposed=true;for(const edge of edges.values())clear(edge);edges.clear();},
 };
}
