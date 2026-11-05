import canonicalize from 'canonicalize';
import {b64,verifySourceSignature} from './authority';
import {validateClipCard,type ClipCard} from './clip-contract';
import type {ObjectDescriptor} from './contracts';

export const CLIP_STILL_MAX_BYTES=48*1024;
export type ClipStillCard={type:'clip-still-card'|'clip-still-v2-card';version:'semk2-clip-still/1'|'semk2-clip-still/2';roomId:string;sourceKey:string;clipId:string;manifestSha256:string;issuedAtMs:number;expiresAtMs:number;atMs:number;width:number;height:number;imageDescriptor:ObjectDescriptor;signature:string};
type Unsigned=Omit<ClipStillCard,'signature'>;
const encode=(v:unknown)=>new TextEncoder().encode(canonicalize(v)||'');
export const stillId=(card:Pick<ClipStillCard,'clipId'|'version'|'atMs'|'imageDescriptor'>)=>card.version==='semk2-clip-still/2'?`extra:${card.clipId}:${card.atMs}:${card.imageDescriptor.sha256}`:card.clipId;
export const stillParentId=(id:string)=>/^extra:([A-Za-z0-9_-]{43}):(0|[1-9][0-9]{0,5}):([a-f0-9]{64})$/.exec(id)?.[1]??id;
const payload=(card:Unsigned)=>encode({domain:card.version==='semk2-clip-still/2'?'same-end.clip-still-card.v2':'same-end.clip-still-card.v1',card});
const exact=(v:any,keys:string[])=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const int=(v:unknown,min:number,max:number)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
export async function signClipStillCard(card:Unsigned,key:CryptoKey):Promise<ClipStillCard>{return {...card,signature:b64(new Uint8Array(await crypto.subtle.sign('Ed25519',key,payload(card))))}}
/** The signature authenticates the issuer and binding, not what the picture depicts. */
export function validateClipStillCard(value:unknown,roomId:string,sourceKey:string,clip:ClipCard,now=Date.now()):ClipStillCard{
 validateClipCard(clip,roomId,sourceKey,now);const c=value as ClipStillCard;
 if(!exact(c,['type','version','roomId','sourceKey','clipId','manifestSha256','issuedAtMs','expiresAtMs','atMs','width','height','imageDescriptor','signature'])||!((c.type==='clip-still-card'&&c.version==='semk2-clip-still/1')||(c.type==='clip-still-v2-card'&&c.version==='semk2-clip-still/2'))||c.roomId!==roomId||c.sourceKey!==sourceKey||c.clipId!==clip.clipId||c.manifestSha256!==clip.manifest.sha256||!int(c.issuedAtMs,clip.issuedAtMs,clip.expiresAtMs)||c.issuedAtMs>now+60000||!int(c.expiresAtMs,c.issuedAtMs,clip.expiresAtMs)||c.expiresAtMs<=now||!int(c.atMs,0,clip.durationMs-1)||!int(c.width,1,640)||!int(c.height,1,360)||new TextEncoder().encode(JSON.stringify(c)).length>4096)throw Error('Invalid clip still card');
 const d=c.imageDescriptor;if(!exact(d,['kind','track','sequence','mediaStartMs','durationMs','mime','codecConfigId','lengthBytes','infoHash','sha256'])||d.kind!=='init'||d.track!=='muxed'||d.sequence!==0||d.mediaStartMs!==0||d.durationMs!==0||d.mime!=='image/jpeg'||d.codecConfigId!=='semk2-still/1'||!int(d.lengthBytes,1,CLIP_STILL_MAX_BYTES)||typeof d.infoHash!=='string'||!/^[a-f0-9]{40}$/.test(d.infoHash)||typeof d.sha256!=='string'||!/^[a-f0-9]{64}$/.test(d.sha256))throw Error('Invalid still descriptor');
 const {signature,...unsigned}=c;if(!verifySourceSignature(signature,payload(unsigned),sourceKey))throw Error('Still signature rejected');return c;
}
