import canonicalize from 'canonicalize';
import {verifySourceSignature} from './source-signature.mjs';
const enc=new TextEncoder();
const exact=(v,keys)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys.sort().join(',');
const key=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s)&&'AEIMQUYcgkosw048'.includes(s[42]);
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
export const clipAudioPayload=entry=>enc.encode(canonicalize({domain:'same-end.clip-audio-transcript.v1',entry})||'');
/** Signatures prove the sharer attested to these words and clip binding, not that ASR was accurate or audio was decoded. */
export function validateClipAudioProof(value,roomId,sourceKey,binding){
 const e=value;
 if(!exact(e,['type','version','roomId','sourceKey','clipId','manifestSha256','durationMs','sampleStartMs','sampleEndMs','id','revision','text','signature'])||e.type!=='clip-audio-transcript'||e.version!=='semk2-clip-audio/1'||e.roomId!==roomId||e.sourceKey!==sourceKey||!key(sourceKey)||!key(e.clipId)||!key(e.id)||typeof e.manifestSha256!=='string'||!/^[a-f0-9]{64}$/.test(e.manifestSha256)||!integer(e.durationMs,1,180000)||!integer(e.sampleStartMs,0,e.durationMs-1)||!integer(e.sampleEndMs,e.sampleStartMs+1,Math.min(e.durationMs,e.sampleStartMs+10000))||!integer(e.revision,0,99)||typeof e.text!=='string'||!e.text.trim()||e.text.length>500||enc.encode(JSON.stringify(e)).length>1200)throw Error('Invalid clip audio proof');
 if(binding&&(e.clipId!==binding.clipId||e.manifestSha256!==binding.manifestSha256||e.durationMs!==binding.durationMs))throw Error('Clip binding mismatch');
 const {signature,...unsigned}=e;if(!verifySourceSignature(signature,clipAudioPayload(unsigned),sourceKey))throw Error('Clip audio signature rejected');return e;
}
export function validateClipCaptionInput(value,roomId,sourceKey){
 if(!Array.isArray(value)||value.length<1||value.length>2)throw Error('Invalid clip audio proofs');const seen=new Set();let binding;
 const proofs=value.map(v=>{const e=validateClipAudioProof(v,roomId,sourceKey,binding);if(seen.has(e.id))throw Error('Duplicate clip audio proof');seen.add(e.id);binding={clipId:e.clipId,manifestSha256:e.manifestSha256,durationMs:e.durationMs};return e});if(proofs.length===2&&proofs[0].sampleStartMs<proofs[1].sampleEndMs&&proofs[1].sampleStartMs<proofs[0].sampleEndMs)throw Error('Overlapping clip audio proofs');return proofs;
}
