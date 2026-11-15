import {ROOM_LIFETIME_MS} from './room-lifetime.mjs';
// A snapshot is authority only on its nonce-correlated authenticated connection.
const key=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s)&&'AEIMQUYcgkosw048'.includes(s[42]);
const integer=n=>Number.isSafeInteger(n)&&n>=0;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function createPublisherPostRegistry({roomExpiresAtMs,now=Date.now,monotonic=()=>performance.now(),maxAgeMs=30000,maxPerSource=8,includeCaptions=false}){
 if(!integer(roomExpiresAtMs)||!Number.isFinite(maxAgeMs)||maxAgeMs<=0||maxAgeMs>30000||![8,32].includes(maxPerSource))throw Error('Invalid post registry');
 let snapshot,anchor,pending,poisoned=false,lastAsOf=-1,revision=-1;
 function clocks(){const wall=now(),mono=monotonic();if(!Number.isFinite(wall)||!Number.isFinite(mono)||anchor&&(wall<anchor.lastWall||mono<anchor.lastMono)){poisoned=true;snapshot=undefined;return}if(anchor){anchor.lastWall=wall;anchor.lastMono=mono}return {wall,mono}}
 const elapsed=c=>Math.max(c.wall-anchor.wall,c.mono-anchor.mono);
 function current(){const c=clocks();if(!c||poisoned||!anchor||!snapshot||elapsed(c)>=maxAgeMs)return;const serverNow=anchor.serverAt+elapsed(c);if(serverNow>=roomExpiresAtMs)return;return {snapshot,serverNow}}
 function beginSync(){const c=clocks();if(!c||poisoned)throw Error('Clock rollback');const nonce=btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/=+$/,'').replace(/\+/g,'-').replace(/\//g,'_');pending={nonce,...c};return {type:'publisher-post-sync',nonce}}
 function reconcile(value){
  const c=clocks();if(!c||poisoned||!pending||!value||value.type!=='publisher-post-snapshot'||value.nonce!==pending.nonce||!integer(value.revision)||!integer(value.asOfMs)||value.roomExpiresAtMs!==roomExpiresAtMs||value.asOfMs>=roomExpiresAtMs||!Array.isArray(value.entries)||value.entries.length>64)throw Error('Invalid post index snapshot');
  const elapsedRound=Math.max(c.wall-pending.wall,c.mono-pending.mono);if(c.wall<pending.wall||c.mono<pending.mono||elapsedRound>=maxAgeMs)throw Error('Post index sync timed out');
  if(value.revision<revision||value.asOfMs<lastAsOf)throw Error('Stale post index');
  const ids=new Set(),counts=new Map(),byMember=new Map(),bySource=new Map();for(const e of value.entries){
   if(!e||Object.keys(e).sort().join(',')!=='cardSha256,clipId,committedAtMs,expiresAtMs,generation,member,sourceKey'||typeof e.member!=='string'||!/^[a-f0-9]{64}$/.test(e.member)||!key(e.sourceKey)||!key(e.clipId)||!integer(e.generation)||e.generation<1||e.generation>1000000||typeof e.cardSha256!=='string'||!/^[a-f0-9]{64}$/.test(e.cardSha256)||!integer(e.committedAtMs)||!integer(e.expiresAtMs)||e.committedAtMs>value.asOfMs||e.expiresAtMs<=value.asOfMs||e.expiresAtMs>roomExpiresAtMs||e.expiresAtMs-e.committedAtMs>ROOM_LIFETIME_MS||ids.has(e.clipId))throw Error('Invalid post index entry');if(byMember.has(e.member)&&byMember.get(e.member)!==e.sourceKey||bySource.has(e.sourceKey)&&bySource.get(e.sourceKey)!==e.member)throw Error('Conflicting post index source');byMember.set(e.member,e.sourceKey);bySource.set(e.sourceKey,e.member);ids.add(e.clipId);counts.set(e.member,(counts.get(e.member)||0)+1);if(counts.get(e.member)>maxPerSource)throw Error('Invalid post index capacity');
  }
  if(includeCaptions){if(!Array.isArray(value.captions)||value.captions.length>value.entries.length)throw Error('Invalid caption index');const captionIds=new Set();for(const caption of value.captions){if(!caption||Object.keys(caption).sort().join(',')!=='captionSha256,clipId'||!ids.has(caption.clipId)||captionIds.has(caption.clipId)||typeof caption.captionSha256!=='string'||!/^[a-f0-9]{64}$/.test(caption.captionSha256))throw Error('Invalid caption index entry');captionIds.add(caption.clipId)}}
  if(snapshot&&value.revision===revision&&(!same(value.entries,snapshot.entries)||includeCaptions&&!same(value.captions,snapshot.captions)))throw Error('Conflicting post index');
  const estimated=anchor?anchor.serverAt+elapsed(c):value.asOfMs,serverNow=Math.max(value.asOfMs+elapsedRound,estimated);if(serverNow>=roomExpiresAtMs)throw Error('Room expired');
  anchor={wall:c.wall-elapsedRound,mono:c.mono-elapsedRound,lastWall:c.wall,lastMono:c.mono,serverAt:serverNow-elapsedRound};pending=undefined;lastAsOf=value.asOfMs;revision=value.revision;snapshot=structuredClone(value);return true;
 }
 return {beginSync,reconcile,caption(id){const state=current();const parent=state?.snapshot.entries.find(x=>x.clipId===id&&x.expiresAtMs>state.serverNow);const caption=includeCaptions&&state?.snapshot.captions.find(x=>x.clipId===id);return parent&&caption?{entry:{...parent},captionSha256:caption.captionSha256,now:Math.ceil(state.serverNow)}:undefined},entries(){const state=current();return state?state.snapshot.entries.filter(e=>e.expiresAtMs>state.serverNow).map(e=>({...e})):[]},find(id){const state=current();const e=state?.snapshot.entries.find(x=>x.clipId===id&&x.expiresAtMs>state.serverNow);return e?{entry:{...e},now:Math.ceil(state.serverNow)}:undefined},clear(){snapshot=undefined;pending=undefined}};
}
