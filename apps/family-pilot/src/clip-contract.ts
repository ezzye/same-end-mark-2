import {ROOM_LIFETIME_MS} from '../room-lifetime.mjs';
import canonicalize from 'canonicalize';
import {b64,verifySourceSignature,validateDescriptor} from './authority';
import type {ObjectDescriptor} from './contracts';

export const CLIP_MAX_BYTES=32*1024*1024, CLIP_MAX_OBJECTS=96;
export const LEGACY_CLIP_LIFETIME_MS = 30 * 60 * 1000;
export const CLIP_MANIFEST_MIME='application/vnd.same-end.clip+json';
export type ClipCard={type:'clip-card';version:'semk2-clip/1';roomId:string;sourceKey:string;clipId:string;caption:string;issuedAtMs:number;expiresAtMs:number;durationMs:number;totalBytes:number;objectCount:number;manifest:ObjectDescriptor;signature:string};
export type ClipManifest={version:'semk2-clip-manifest/1';roomId:string;sourceKey:string;clipId:string;objects:ObjectDescriptor[]};
const bytes=(v:unknown)=>new TextEncoder().encode(canonicalize(v)||'');
const exact=(v:any,keys:string[])=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const integer=(n:unknown,min:number,max:number)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=min&&n<=max;
const key=(s:unknown)=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s)&&'AEIMQUYcgkosw048'.includes(s[42]);
const payload=(card:Omit<ClipCard,'signature'>)=>bytes({domain:'same-end.clip-card.v1',card});
// Cache only successful cryptographic checks of exact signed bytes, never card validity.
// Schema, room, source and time are checked afresh before every lookup.
const verifiedSignatures=new Map<string,true>();
const SIGNATURE_CACHE_LIMIT=64, SIGNED_PAYLOAD_CACHE_BYTES=1024;
function verifyClipSignature(signature:unknown,card:Omit<ClipCard,'signature'>,sourceKey:string):boolean {
 const canonical=canonicalize({domain:'same-end.clip-card.v1',card})||'';
 const signedBytes=new TextEncoder().encode(canonical);
 const candidate=typeof signature==='string'&&signature.length<=128&&signedBytes.length<=SIGNED_PAYLOAD_CACHE_BYTES
  ? JSON.stringify([sourceKey,signature,canonical]) : undefined;
 const cacheKey=candidate&&candidate.length<=SIGNED_PAYLOAD_CACHE_BYTES?candidate:undefined;
 if(cacheKey&&verifiedSignatures.has(cacheKey)){
  verifiedSignatures.delete(cacheKey);verifiedSignatures.set(cacheKey,true);return true;
 }
 if(!verifySourceSignature(signature,signedBytes,sourceKey))return false;
 if(cacheKey){
  if(verifiedSignatures.size>=SIGNATURE_CACHE_LIMIT)verifiedSignatures.delete(verifiedSignatures.keys().next().value!);
  verifiedSignatures.set(cacheKey,true);
 }
 return true;
}
export async function signClipCard(card:Omit<ClipCard,'signature'>,privateKey:CryptoKey):Promise<ClipCard>{return {...card,signature:b64(new Uint8Array(await crypto.subtle.sign('Ed25519',privateKey,payload(card))))}}
export function validateClipCard(card:unknown,roomId:string,sourceKey:string,now=Date.now()):ClipCard{
 const c=card as ClipCard;
 if(!exact(c,['type','version','roomId','sourceKey','clipId','caption','issuedAtMs','expiresAtMs','durationMs','totalBytes','objectCount','manifest','signature'])||c.type!=='clip-card'||c.version!=='semk2-clip/1'||c.roomId!==roomId||c.sourceKey!==sourceKey||!key(sourceKey)||!key(c.clipId)||typeof c.caption!=='string'||!c.caption.trim()||c.caption.length>120||!integer(c.issuedAtMs,0,Number.MAX_SAFE_INTEGER)||!integer(c.expiresAtMs,c.issuedAtMs,Number.MAX_SAFE_INTEGER)||c.expiresAtMs-c.issuedAtMs>ROOM_LIFETIME_MS||c.expiresAtMs<=now||c.issuedAtMs>now+60000||!integer(c.durationMs,1,180000)||!integer(c.totalBytes,1,CLIP_MAX_BYTES)||!integer(c.objectCount,2,CLIP_MAX_OBJECTS))throw Error('Invalid clip card');
 const d=c.manifest;if(!exact(d,['kind','track','sequence','mediaStartMs','durationMs','mime','codecConfigId','lengthBytes','infoHash','sha256'])||d.kind!=='init'||d.track!=='muxed'||d.sequence!==0||d.mediaStartMs!==0||d.durationMs!==0||d.mime!==CLIP_MANIFEST_MIME||d.codecConfigId!=='clip-manifest/1'||!integer(d.lengthBytes,1,65536)||typeof d.infoHash!=='string'||!/^[a-f0-9]{40}$/.test(d.infoHash)||typeof d.sha256!=='string'||!/^[a-f0-9]{64}$/.test(d.sha256)||c.totalBytes+d.lengthBytes>CLIP_MAX_BYTES)throw Error('Invalid clip manifest reference');
 const {signature,...unsigned}=c;if(!verifyClipSignature(signature,unsigned,sourceKey))throw Error('Clip signature rejected');return c;
}
export function validateClipManifest(value:unknown,card:ClipCard):ClipManifest{
 const m=value as ClipManifest;if(!exact(m,['version','roomId','sourceKey','clipId','objects'])||m.version!=='semk2-clip-manifest/1'||m.roomId!==card.roomId||m.sourceKey!==card.sourceKey||m.clipId!==card.clipId||!Array.isArray(m.objects)||m.objects.length!==card.objectCount)throw Error('Invalid clip manifest');
 let total=0,previous=0,lastEnd=0;const hashes=new Set<string>();let mime='',config='';for(let i=0;i<m.objects.length;i++){const d=m.objects[i];validateDescriptor(d);if(i===0){if(d.kind!=='init'||d.sequence!==0||d.mediaStartMs!==0||!/^video\/mp4;\s*codecs="avc1\.[0-9a-fA-F]{6}(?:,\s*mp4a\.40\.2)?"$/.test(d.mime))throw Error('Missing or unsupported clip init');mime=d.mime;config=d.codecConfigId}else{if(d.kind!=='media'||d.sequence!==previous+1||d.mime!==mime||d.codecConfigId!==config)throw Error('Invalid clip sequence');if(Math.abs(d.mediaStartMs-lastEnd)>100||d.mediaStartMs+d.durationMs>card.durationMs+100)throw Error('Invalid clip timing');lastEnd=d.mediaStartMs+d.durationMs;previous=d.sequence}if(hashes.has(d.infoHash))throw Error('Duplicate clip object');hashes.add(d.infoHash);total+=d.lengthBytes;if(total>CLIP_MAX_BYTES)throw Error('Clip too large')}
 if(Math.abs(lastEnd-card.durationMs)>100||total!==card.totalBytes||total+card.manifest.lengthBytes>CLIP_MAX_BYTES)throw Error('Invalid clip size');return m;
}
