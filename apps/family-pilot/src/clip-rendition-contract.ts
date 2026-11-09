import canonicalize from 'canonicalize';
import {b64,verifySourceSignature} from './authority';
import {validateClipCard,validateClipManifest,type ClipCard,type ClipManifest} from './clip-contract';
import {verifyObjectBytes} from './object-integrity';

/** A signed declaration, not evidence that the media depicts the same event. */
export type ClipRenditionCard={
  type:'clip-rendition-card';version:'semk2-clip-rendition/1';roomId:string;sourceKey:string;
  parentClipId:string;parentSignature:string;parentManifestSha256:string;rendition:'small-video/1';
  issuedAtMs:number;expiresAtMs:number;child:ClipCard;signature:string;
};
type Unsigned=Omit<ClipRenditionCard,'signature'>;
export const CLIP_RENDITION_MAX_BYTES=2*1024*1024;
const CARD_KEYS=['type','version','roomId','sourceKey','clipId','caption','issuedAtMs','expiresAtMs','durationMs','totalBytes','objectCount','manifest','signature'];
const DESCRIPTOR_KEYS=['kind','track','sequence','mediaStartMs','durationMs','mime','codecConfigId','lengthBytes','infoHash','sha256'];
const ENVELOPE_KEYS=['type','version','roomId','sourceKey','parentClipId','parentSignature','parentManifestSha256','rendition','issuedAtMs','expiresAtMs','child'];
const encode=(value:unknown)=>new TextEncoder().encode(canonicalize(value)||'');
const payload=(card:Unsigned)=>encode({domain:'same-end.clip-rendition-card.v1',card});
const typedArrayPrototype=Object.getPrototypeOf(Uint8Array.prototype);
const typedArrayLength=Object.getOwnPropertyDescriptor(typedArrayPrototype,'length')!.get!;
const typedArrayBuffer=Object.getOwnPropertyDescriptor(typedArrayPrototype,'buffer')!.get!;
const arrayBufferLength=Object.getOwnPropertyDescriptor(ArrayBuffer.prototype,'byteLength')!.get!;

function manifestSnapshot(value:Uint8Array,expected:number):Uint8Array {
  if(!(value instanceof Uint8Array)||typedArrayLength.call(value)!==expected)throw Error('Invalid rendition manifest bytes');
  // Intrinsic accessors reject proxies and shared-backed views. Neither caller
  // copy methods, iterators nor species constructors may own the verified copy.
  arrayBufferLength.call(typedArrayBuffer.call(value));
  const copy=new Uint8Array(expected);
  Uint8Array.prototype.set.call(copy,value);
  return copy;
}

// Copy data properties once; do not invoke accessors or retain caller-owned objects.
function record(value:unknown,keys:string[]):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid rendition shape');
  const proto=Object.getPrototypeOf(value);
  if(proto!==Object.prototype&&proto!==null)throw Error('Invalid rendition shape');
  const d=Object.getOwnPropertyDescriptors(value);
  if(Reflect.ownKeys(d).length!==keys.length||keys.some(k=>!Object.hasOwn(d,k)||!Object.hasOwn(d[k],'value')||!d[k].enumerable))throw Error('Invalid rendition shape');
  return Object.fromEntries(keys.map(k=>[k,d[k].value]));
}
function snapshotCard(value:unknown):ClipCard{
  const card=record(value,CARD_KEYS),descriptor=record(card.manifest,DESCRIPTOR_KEYS);
  // All remaining values must be primitives; nested objects cannot change while signing.
  if(Object.values(descriptor).some(v=>v!==null&&typeof v==='object'||typeof v==='function')||
     Object.entries(card).some(([k,v])=>k!=='manifest'&&(v!==null&&typeof v==='object'||typeof v==='function')))throw Error('Invalid rendition shape');
  return Object.freeze({...card,manifest:Object.freeze(descriptor)}) as unknown as ClipCard;
}
function snapshotEnvelope(value:unknown,signed:boolean):Unsigned|ClipRenditionCard{
  const card=record(value,signed?[...ENVELOPE_KEYS,'signature']:ENVELOPE_KEYS);
  if(Object.entries(card).some(([k,v])=>k!=='child'&&(v!==null&&typeof v==='object'||typeof v==='function')))throw Error('Invalid rendition shape');
  return Object.freeze({...card,child:snapshotCard(card.child)}) as unknown as Unsigned|ClipRenditionCard;
}
function checked(unsigned:Unsigned,parent:ClipCard,roomId:string,sourceKey:string,now:number){
  if(!Number.isSafeInteger(now)||now<0)throw Error('Invalid rendition time');
  validateClipCard(parent,roomId,sourceKey,now);
  const child=validateClipCard(unsigned.child,roomId,sourceKey,now);
  if(unsigned.type!=='clip-rendition-card'||unsigned.version!=='semk2-clip-rendition/1'||unsigned.roomId!==roomId||unsigned.sourceKey!==sourceKey||
    unsigned.parentClipId!==parent.clipId||unsigned.parentSignature!==parent.signature||unsigned.parentManifestSha256!==parent.manifest.sha256||unsigned.rendition!=='small-video/1'||
    child.clipId===parent.clipId||child.caption!==parent.caption||child.expiresAtMs!==parent.expiresAtMs||child.issuedAtMs<parent.issuedAtMs||
    Math.abs(child.durationMs-parent.durationMs)>250||!Number.isSafeInteger(unsigned.issuedAtMs)||unsigned.issuedAtMs<child.issuedAtMs||unsigned.issuedAtMs>now+60000||
    unsigned.expiresAtMs!==parent.expiresAtMs||unsigned.issuedAtMs>=unsigned.expiresAtMs||
    child.totalBytes+child.manifest.lengthBytes>CLIP_RENDITION_MAX_BYTES||child.totalBytes+child.manifest.lengthBytes>=parent.totalBytes+parent.manifest.lengthBytes)
    throw Error('Invalid rendition binding');
}
/** Snapshot and validate both signed cards before the asynchronous signing operation. */
export async function signClipRenditionCard(value:Unsigned,key:CryptoKey,parent:ClipCard,now=Date.now()):Promise<ClipRenditionCard>{
  const copy=snapshotEnvelope(value,false) as Unsigned,original=snapshotCard(parent);
  checked(copy,original,original.roomId,original.sourceKey,now);
  // Include a fixed-length signature when applying the public envelope size limit.
  if(encode({...copy,signature:'A'.repeat(86)}).length>4096)throw Error('Rendition envelope too large');
  const signature=b64(new Uint8Array(await crypto.subtle.sign('Ed25519',key,payload(copy))));
  return validateClipRenditionCard({...copy,signature},original.roomId,original.sourceKey,original,now);
}
/** Validate and return an immutable detached snapshot of the signed envelope. */
export function validateClipRenditionCard(value:unknown,roomId:string,sourceKey:string,parent:ClipCard,now=Date.now()):ClipRenditionCard{
  const copy=snapshotEnvelope(value,true) as ClipRenditionCard,original=snapshotCard(parent);
  const {signature,...unsigned}=copy;checked(unsigned,original,roomId,sourceKey,now);
  if(encode(copy).length>4096||!verifySourceSignature(signature,payload(unsigned),sourceKey))throw Error('Rendition signature rejected');
  return copy;
}
/** Verify the manifest bytes against the child descriptor, then apply the existing v1 rules. */
export async function validateClipRenditionManifest(bytes:Uint8Array,value:unknown,roomId:string,sourceKey:string,parent:ClipCard,now=Date.now()):Promise<ClipManifest>{
  const card=validateClipRenditionCard(value,roomId,sourceKey,parent,now);
  const copy=manifestSnapshot(bytes,card.child.manifest.lengthBytes);
  if(!await verifyObjectBytes(copy,card.child.manifest))throw Error('Rendition manifest integrity failed');
  const manifest=validateClipManifest(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(copy)),card.child);
  return Object.freeze({...manifest,objects:Object.freeze(manifest.objects.map(d=>Object.freeze({...d})))}) as unknown as ClipManifest;
}
