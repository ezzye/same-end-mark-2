import canonicalize from 'canonicalize';
import {b64,verifySourceSignature} from './authority';
import {validateClipCard,type ClipCard} from './clip-contract';
import type {ObjectDescriptor} from './contracts';

export const CLIP_AUDIO_ASSET_MAX_BYTES=3*1024*1024;
export const CLIP_AUDIO_ASSET_MIME='audio/mp4; codecs="mp4a.40.2"';
export const CLIP_AUDIO_ASSET_CONFIG='semk2-audio-asset/1';
export type ClipAudioAssetCard={
  type:'clip-audio-asset-card';version:'semk2-audio-asset/1';roomId:string;sourceKey:string;
  clipId:string;manifestSha256:string;issuedAtMs:number;expiresAtMs:number;durationMs:number;
  audioDescriptor:ObjectDescriptor;signature:string;
};
type Unsigned=Omit<ClipAudioAssetCard,'signature'>;
const encode=(value:unknown)=>new TextEncoder().encode(canonicalize(value)||'');
const payload=(card:Unsigned)=>encode({domain:'same-end.clip-audio-asset-card.v1',card});
const exact=(value:any,keys:string[])=>!!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
const int=(value:unknown,min:number,max:number)=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=min&&value<=max;
export async function signClipAudioAssetCard(card:Unsigned,key:CryptoKey):Promise<ClipAudioAssetCard>{
  return {...card,signature:b64(new Uint8Array(await crypto.subtle.sign('Ed25519',key,payload(card))))};
}
/** The signature authenticates the sharer's binding, not the sound's semantic content. */
export function validateClipAudioAssetCard(value:unknown,roomId:string,sourceKey:string,parent:ClipCard,now=Date.now()):ClipAudioAssetCard{
  validateClipCard(parent,roomId,sourceKey,now);
  const c=value as ClipAudioAssetCard;
  if(!exact(c,['type','version','roomId','sourceKey','clipId','manifestSha256','issuedAtMs','expiresAtMs','durationMs','audioDescriptor','signature'])||
    c.type!=='clip-audio-asset-card'||c.version!=='semk2-audio-asset/1'||c.roomId!==roomId||c.sourceKey!==sourceKey||
    c.clipId!==parent.clipId||c.manifestSha256!==parent.manifest.sha256||
    !int(c.issuedAtMs,parent.issuedAtMs,parent.expiresAtMs)||c.issuedAtMs>now+60000||c.expiresAtMs!==parent.expiresAtMs||c.expiresAtMs<=now||
    !int(c.durationMs,1,Math.min(180000,parent.durationMs+250))||new TextEncoder().encode(JSON.stringify(c)).length>4096)throw Error('Invalid audio asset card');
  const d=c.audioDescriptor;
  if(!exact(d,['kind','track','sequence','mediaStartMs','durationMs','mime','codecConfigId','lengthBytes','infoHash','sha256'])||
    d.kind!=='init'||d.track!=='muxed'||d.sequence!==0||d.mediaStartMs!==0||d.durationMs!==0||d.mime!==CLIP_AUDIO_ASSET_MIME||d.codecConfigId!==CLIP_AUDIO_ASSET_CONFIG||
    !int(d.lengthBytes,1,CLIP_AUDIO_ASSET_MAX_BYTES)||typeof d.infoHash!=='string'||!/^[a-f0-9]{40}$/.test(d.infoHash)||typeof d.sha256!=='string'||!/^[a-f0-9]{64}$/.test(d.sha256))throw Error('Invalid audio asset descriptor');
  const {signature,...unsigned}=c;
  if(!verifySourceSignature(signature,payload(unsigned),sourceKey))throw Error('Audio asset signature rejected');
  return c;
}
