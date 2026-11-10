import canonicalize from 'canonicalize';
import {b64,verifySourceSignature} from './authority';
import {LIVE_AUDIO_CONFIG,LIVE_AUDIO_MIME} from './live-audio-contract';
import type {AudioTimebase} from './audio-mp4-timing';
import type {ObjectDescriptorV2} from './contracts-v2';

/** Profile names are nominal encoder requests, not evidence of cost, quality or actual configuration. */
export type AudioRenditionProfile='aac96'|'aac48mono';
export const LIVE_AUDIO_RENDITION_WINDOW=16;
export const LIVE_AUDIO_MONO_CONFIG='same-end-live-aac/2-mono48';
export type AudioInitTuple=[lengthBytes:number,infoHash:string,sha256:string];
export type AudioMediaTuple=[sequence:number,startTicks:number,durationTicks:number,lengthBytes:number,infoHash:string,sha256:string];
export type AudioRenditionHead={type:'live-audio-rendition-head';version:2;roomId:string;sourceKey:string;recordingId:string;epochId:string;profile:AudioRenditionProfile;sequence:number;issuedAtMs:number;expiresAtMs:number;state:'running'|'ended'|'error';map:AudioTimebase;init:AudioInitTuple;media:AudioMediaTuple[];signature:string};
export type UnsignedAudioRenditionHead=Omit<AudioRenditionHead,'signature'>;
const keys=['type','version','roomId','sourceKey','recordingId','epochId','profile','sequence','issuedAtMs','expiresAtMs','state','map','init','media','signature'];
const mapKeys=['timescale','movieTimescale','editMediaTimeTicks','firstPtsTicks','firstCommonTicks','commonTimescale'];
const descriptorKeys=['kind','track','sequence','mediaStartMs','durationMs','startTicks','durationTicks','mime','codecConfigId','lengthBytes','infoHash','sha256'];
const integer=(n:unknown,min:number,max=Number.MAX_SAFE_INTEGER):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=min&&n<=max;
const exact=(v:unknown,ks:string[]):boolean=>!!v&&typeof v==='object'&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null)&&Reflect.ownKeys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const dense=(v:unknown,n?:number):v is unknown[]=>Array.isArray(v)&&(n===undefined||v.length===n)&&Reflect.ownKeys(v).length===v.length+1&&Array.from({length:v.length},(_,i)=>Object.hasOwn(v,i)).every(Boolean);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const hashes=(i:unknown,s:unknown)=>typeof i==='string'&&/^[a-f0-9]{40}$/.test(i)&&typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const config=(p:AudioRenditionProfile)=>p==='aac96'?LIVE_AUDIO_CONFIG:LIVE_AUDIO_MONO_CONFIG;
const payload=(body:UnsignedAudioRenditionHead)=>new TextEncoder().encode(canonicalize({domain:'same-end.live-audio-rendition-head.v2',head:body})||'');
/** Capture only bounded own data properties. Proxies cannot be universally identified by JavaScript. */
function snapshotData(value:unknown):any {
 let nodes=0,budget=0;const visiting=new Set<object>();
 const visit=(v:unknown,depth:number):any=>{
  if(++nodes>256||depth>8)throw Error('Audio data complexity exceeded');
  if(v===null||typeof v==='boolean')return v;
  if(typeof v==='number'){if(!Number.isFinite(v))throw Error('Invalid audio number');return v}
  if(typeof v==='string'){if(v.length>4096)throw Error('Audio string too large');budget+=new TextEncoder().encode(v).length;if(budget>4096)throw Error('Audio data too large');return v}
  if(typeof v!=='object'||!v)throw Error('Unsupported audio data');
  if(visiting.has(v))throw Error('Cyclic audio data');visiting.add(v);
  try{
   const array=Array.isArray(v),proto=Object.getPrototypeOf(v);if(array?proto!==Array.prototype:proto!==Object.prototype&&proto!==null)throw Error('Nonplain audio data');
   const length=array?Object.getOwnPropertyDescriptor(v,'length')?.value:undefined;if(array&&(!Number.isSafeInteger(length)||length<0||length>LIVE_AUDIO_RENDITION_WINDOW))throw Error('Audio array too large');
   const names=Reflect.ownKeys(v);if(names.some(k=>typeof k!=='string')||names.length>(array?length+1:32))throw Error('Invalid audio properties');
   if(array&&(names.length!==length+1||!names.includes('length')))throw Error('Sparse audio array');
   const out:any=array?[]:{};for(const k of names){if(k==='length'&&array)continue;if(typeof k!=='string'||k.length>128||(array&&!/^(0|[1-9][0-9]*)$/.test(k)))throw Error('Invalid audio property');budget+=k.length;if(budget>4096)throw Error('Audio data too large');const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!('value'in d)||!d.enumerable)throw Error('Audio accessors unsupported');Object.defineProperty(out,k,{value:visit(d.value,depth+1),enumerable:true,writable:true,configurable:true});}
   if(array&&out.length!==length)throw Error('Sparse audio array');return out;
  }finally{visiting.delete(v)}
 };return visit(value,0);
}
/** Milliseconds must preserve both neighboring source ticks; no timing tolerance or fitted correction. */
function preciseMs(ticks:number,scale:number){
 if(!Number.isSafeInteger(ticks)||!Number.isSafeInteger(ticks-1)||!Number.isSafeInteger(ticks+1))throw Error('Audio timing precision exceeded');
 const ms=ticks*1000/scale,previous=(ticks-1)*1000/scale,next=(ticks+1)*1000/scale;
 if(!Number.isFinite(ms)||Math.abs(ms)>Number.MAX_SAFE_INTEGER||!(previous<ms&&ms<next))throw Error('Audio millisecond precision exceeded');return ms;
}
function checkMap(m:AudioTimebase){if(!exact(m,mapKeys)||!integer(m.timescale,1,1000000)||!integer(m.movieTimescale,1,1000000)||!integer(m.commonTimescale,1,1000000)||!integer(m.editMediaTimeTicks,0)||!integer(m.firstPtsTicks,Number.MIN_SAFE_INTEGER)||!integer(m.firstCommonTicks,Number.MIN_SAFE_INTEGER))throw Error('Invalid audio rendition mapping');if(!Number.isSafeInteger(m.firstPtsTicks-m.editMediaTimeTicks))throw Error('Audio edit timing overflow');preciseMs(m.firstPtsTicks,m.timescale);preciseMs(m.editMediaTimeTicks,m.timescale);preciseMs(m.firstPtsTicks-m.editMediaTimeTicks,m.timescale);preciseMs(m.firstCommonTicks,m.commonTimescale);}
function checkInit(t:unknown):asserts t is AudioInitTuple{if(!dense(t,3)||!integer(t[0],1,256*1024)||!hashes(t[1],t[2]))throw Error('Invalid audio init tuple');}
function checkMedia(t:unknown):asserts t is AudioMediaTuple{if(!dense(t,6)||!integer(t[0],1)||!integer(t[1],Number.MIN_SAFE_INTEGER)||!integer(t[2],1)||!integer(t[3],1,512*1024)||!hashes(t[4],t[5])||!Number.isSafeInteger(t[1]+t[2]))throw Error('Invalid audio media tuple');}
function checkSourceTime(ticks:number,m:AudioTimebase){const numerator=BigInt(m.firstCommonTicks)*BigInt(m.timescale)+(BigInt(ticks)-BigInt(m.firstPtsTicks))*BigInt(m.commonTimescale);const limit=BigInt(Number.MAX_SAFE_INTEGER)*BigInt(m.timescale);if(numerator>limit||numerator< -limit||!Number.isSafeInteger(ticks-m.firstPtsTicks))throw Error('Audio source time overflow');const v=Number(numerator)/m.timescale*1000/m.commonTimescale;const prev=Number(numerator-BigInt(m.commonTimescale))/m.timescale*1000/m.commonTimescale;const next=Number(numerator+BigInt(m.commonTimescale))/m.timescale*1000/m.commonTimescale;if(!Number.isFinite(v)||Math.abs(v)>Number.MAX_SAFE_INTEGER||!(prev<v&&v<next))throw Error('Audio source millisecond precision exceeded');}
/** Exact expansion for existing peer-engine descriptors. Structure alone does not authenticate. */
export function expandAudioRenditionDescriptor(tuple:AudioInitTuple|AudioMediaTuple,kind:'init'|'media',profile:AudioRenditionProfile,map:AudioTimebase):ObjectDescriptorV2{
 tuple=snapshotData(tuple);map=snapshotData(map);if(profile!=='aac96'&&profile!=='aac48mono')throw Error('Invalid audio profile');checkMap(map);
 if(kind==='init'){checkInit(tuple);return {kind,track:'audio',sequence:0,mediaStartMs:0,durationMs:0,startTicks:0,durationTicks:0,mime:LIVE_AUDIO_MIME,codecConfigId:config(profile),lengthBytes:tuple[0],infoHash:tuple[1],sha256:tuple[2]};}
 if(kind!=='media')throw Error('Invalid audio kind');checkMedia(tuple);const [sequence,startTicks,durationTicks,lengthBytes,infoHash,sha256]=tuple;if(startTicks<map.firstPtsTicks)throw Error('Audio media before source origin');checkSourceTime(startTicks,map);checkSourceTime(startTicks+durationTicks,map);preciseMs(startTicks,map.timescale);preciseMs(startTicks+durationTicks,map.timescale);preciseMs(durationTicks,map.timescale);
 return {kind,track:'audio',sequence,mediaStartMs:startTicks*1000/map.timescale,durationMs:durationTicks*1000/map.timescale,startTicks,durationTicks,mime:LIVE_AUDIO_MIME,codecConfigId:config(profile),lengthBytes,infoHash,sha256};
}
/** Rejects mismatched redundant fields rather than silently changing a cached descriptor. */
export function packAudioRenditionDescriptor(d:ObjectDescriptorV2,profile:AudioRenditionProfile,map:AudioTimebase):AudioInitTuple|AudioMediaTuple{
 d=snapshotData(d);map=snapshotData(map);if(!exact(d,descriptorKeys))throw Error('Invalid audio descriptor');const tuple:AudioInitTuple|AudioMediaTuple=d.kind==='init'?[d.lengthBytes,d.infoHash,d.sha256]:[d.sequence,d.startTicks,d.durationTicks,d.lengthBytes,d.infoHash,d.sha256];
 const expanded=expandAudioRenditionDescriptor(tuple,d.kind,profile,map);if(descriptorKeys.some(k=>(d as any)[k]!== (expanded as any)[k]))throw Error('Audio descriptor mismatch');return tuple;
}
/** Structural validation is not signature verification: verify before using any peer data. */
export function validateAudioRenditionHead(input:unknown,roomId:string,sourceKey:string,now=Date.now()):AudioRenditionHead{
 input=snapshotData(input);if(!integer(now,0))throw Error('Invalid clock');let serialized:string|undefined;try{serialized=JSON.stringify(input)}catch{throw Error('Invalid audio rendition head')};if(!serialized||new TextEncoder().encode(serialized).length>4096)throw Error('Audio rendition head too large');
 const h=input as AudioRenditionHead;
 if(!exact(h,keys)||h.type!=='live-audio-rendition-head'||h.version!==2||typeof h.roomId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(h.roomId)||h.roomId!==roomId||!id(h.sourceKey)||h.sourceKey!==sourceKey||!id(h.recordingId)||!id(h.epochId)||!['aac96','aac48mono'].includes(h.profile)||!integer(h.sequence,1)||!integer(h.issuedAtMs,0)||!integer(h.expiresAtMs,1)||BigInt(h.issuedAtMs)>BigInt(now)+60000n||h.expiresAtMs<=now||h.expiresAtMs<=h.issuedAtMs||h.expiresAtMs-h.issuedAtMs>30000||!['running','ended','error'].includes(h.state)||typeof h.signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(h.signature))throw Error('Invalid audio rendition head');
 checkMap(h.map);checkInit(h.init);if(!dense(h.media)||!h.media.length||h.media.length>LIVE_AUDIO_RENDITION_WINDOW)throw Error('Invalid audio rendition window');
 let bytes=h.init[0];const used=new Set<string>();used.add(h.init[1]);const usedSha=new Set<string>([h.init[2]]);let first=0,end=0;
 for(let i=0;i<h.media.length;i++){const d=h.media[i];checkMedia(d);expandAudioRenditionDescriptor(d,'media',h.profile,h.map);if(used.has(d[4])||usedSha.has(d[5]))throw Error('Audio object hash reused');used.add(d[4]);usedSha.add(d[5]);bytes+=d[3];if(bytes>3*1024*1024)throw Error('Audio rendition byte budget exceeded');if(i&&(d[0]!==h.media[i-1][0]+1||d[1]!==end))throw Error('Discontinuous audio rendition window');if(!i)first=d[1];end=d[1]+d[2];}
 if(BigInt(end)-BigInt(first)>30n*BigInt(h.map.timescale))throw Error('Audio rendition window too long');return h;
}
export async function signAudioRenditionHead(unsigned:UnsignedAudioRenditionHead,key:CryptoKey):Promise<AudioRenditionHead>{
 unsigned=snapshotData(unsigned);if(!exact(unsigned,keys.filter(k=>k!=='signature')))throw Error('Invalid audio rendition body');const candidate={...unsigned,signature:'A'.repeat(86)};const h=validateAudioRenditionHead(candidate,candidate.roomId,candidate.sourceKey,candidate.issuedAtMs);const {signature:_,...body}=h;h.signature=b64(new Uint8Array(await crypto.subtle.sign('Ed25519',key,payload(body))));validateAudioRenditionHead(h,h.roomId,h.sourceKey,h.issuedAtMs);return h;
}
export function verifyAudioRenditionHead(input:unknown,roomId:string,sourceKey:string,now=Date.now()):AudioRenditionHead{const h=validateAudioRenditionHead(input,roomId,sourceKey,now);const {signature,...body}=h;if(!verifySourceSignature(signature,payload(body),sourceKey))throw Error('Audio rendition signature rejected');return h;}
