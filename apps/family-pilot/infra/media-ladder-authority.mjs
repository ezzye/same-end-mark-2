import canonicalize from 'canonicalize';
import {createHash} from 'node:crypto';
import {verifySourceSignature} from '../source-signature.mjs';
import {publisherMayPublish} from '../publisher-contract.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
/** The caller supplies fresh authoritative room state, never a browser snapshot. */
export function makeMediaLadderAuthority({getRoom,clock=()=>Date.now()}){
 async function current(ctx){
  if(!ctx||typeof ctx.roomId!=='string'||typeof ctx.peerId!=='string'||typeof ctx.sourceKey!=='string')return null;
  const room=await getRoom(ctx.roomId),now=clock();if(!room||room.expiresAtMs<=now||room.profile!=='semk2-room/1')return null;
  const members=room.members instanceof Map?[...room.members.values()]:Object.values(room.members??{}),peer=members.find(p=>p.id===ctx.peerId&&p.ready!==false);if(!peer)return null;
  if(peer.role==='host'&&ctx.sourceKey===room.sourceKey)return {room,peer,now};
  const grant=room.publisherRegistry?.records?.[peer.sessionHash];
  if(peer.role!=='viewer'||!publisherMayPublish(grant,{roomId:room.roomId,ownerKey:room.sourceKey,roomExpiresAtMs:room.expiresAtMs,member:peer.sessionHash,sourceKey:ctx.sourceKey,generation:grant?.generation,peerMember:peer.sessionHash,now}))return null;
  return {room,peer,now,grant};
 }
 return {
  async authorizePublisher({publisherContext,roomId,publisherId}){const c=await current(publisherContext);return !!c&&c.room.roomId===roomId&&publisherContext.sourceKey===publisherId},
  async verifySignedParent({publisherContext,signedParent:card,manifest,inputSha256,inputBytes}){
   const c=await current(publisherContext);if(!c)throw Error('Publisher unavailable');const {room,peer,now}=c;
   const keys=['type','version','roomId','sourceKey','clipId','caption','issuedAtMs','expiresAtMs','durationMs','totalBytes','objectCount','manifest','signature'];
   if(!card||Object.keys(card).length!==keys.length||!keys.every(k=>Object.hasOwn(card,k))||card.type!=='clip-card'||card.version!=='semk2-clip/1'||card.roomId!==room.roomId||card.sourceKey!==publisherContext.sourceKey||typeof card.clipId!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(card.clipId)||typeof card.caption!=='string'||!card.caption.trim()||card.caption.length>120||!integer(card.issuedAtMs,0,now+60000)||!integer(card.expiresAtMs,now+1,Math.min(room.expiresAtMs,card.issuedAtMs+172800000))||!integer(card.durationMs,1,180000)||!integer(card.totalBytes,1,32*1024*1024)||card.totalBytes!==inputBytes||!integer(card.objectCount,2,96)||!card.manifest||!/^[a-f0-9]{64}$/.test(card.manifest.sha256??'')||!integer(card.manifest.lengthBytes,1,65536)||card.totalBytes+card.manifest.lengthBytes>32*1024*1024||!/^[a-f0-9]{64}$/.test(inputSha256??''))throw Error('Invalid original');
   if(typeof manifest!=='string'||Buffer.byteLength(manifest)!==card.manifest.lengthBytes||hash(manifest)!==card.manifest.sha256)throw Error('Original manifest integrity rejected');
   const parsed=JSON.parse(manifest);if(!parsed||parsed.version!=='semk2-clip-manifest/1'||parsed.roomId!==card.roomId||parsed.sourceKey!==card.sourceKey||parsed.clipId!==card.clipId||!Array.isArray(parsed.objects)||parsed.objects.length!==card.objectCount)throw Error('Invalid original manifest');
   let total=0;const inputObjects=parsed.objects.map((o,i)=>{if(!o||!integer(o.lengthBytes,1,8*1024*1024)||typeof o.sha256!=='string'||!/^[a-f0-9]{64}$/.test(o.sha256)||o.sequence!==i||o.kind!==(i?'media':'init'))throw Error('Invalid original object');total+=o.lengthBytes;return {lengthBytes:o.lengthBytes,sha256:o.sha256}});if(total!==inputBytes)throw Error('Original size differs');
   const {signature,...unsigned}=card;if(!verifySourceSignature(signature,new TextEncoder().encode(canonicalize({domain:'same-end.clip-card.v1',card:unsigned})||''),card.sourceKey))throw Error('Invalid original signature');
   if(peer.role==='viewer'){const parent=room.publisherPostIndex?.entries?.find(e=>e.clipId===card.clipId);if(!parent||parent.sourceKey!==card.sourceKey||parent.member!==peer.sessionHash||parent.generation!==c.grant.generation||parent.cardSha256!==hash(canonicalize(card))||parent.expiresAtMs!==card.expiresAtMs)throw Error('Committed original required')}
   return {roomId:room.roomId,publisherId:card.sourceKey,parentId:card.clipId,manifestDigest:card.manifest.sha256,inputSha256,inputBytes,inputObjects,expiresAtMs:card.expiresAtMs};
  }
 };
}
export function validMediaLadderRequest(m){return !!m&&Object.keys(m).sort().join(',')==='body,operation,requestId,sourceKey,type'&&m.type==='media-ladder-request'&&typeof m.requestId==='string'&&/^[a-f0-9-]{36}$/.test(m.requestId)&&typeof m.sourceKey==='string'&&/^[A-Za-z0-9_-]{43}$/.test(m.sourceKey)&&['create','complete','poll'].includes(m.operation)&&m.body&&typeof m.body==='object'&&!Array.isArray(m.body)&&Buffer.byteLength(JSON.stringify(m))<=30*1024}
export async function answerMediaLadderRequest(broker,m,publisherContext){
 if(!broker||!validMediaLadderRequest(m))throw Error('Invalid smaller-video request');
 try{const method={create:'createTicket',complete:'completeTicket',poll:'pollResult'}[m.operation];const result=await broker[method]({...m.body,publisherContext});return {type:'media-ladder-result',requestId:m.requestId,result}}
 catch{return {type:'media-ladder-result',requestId:m.requestId,error:'Smaller video unavailable'}}
}
