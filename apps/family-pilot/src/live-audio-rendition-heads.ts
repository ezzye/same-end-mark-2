import {verifyAudioRenditionHead} from './live-audio-rendition-contract';
import type {AudioRenditionHead,AudioRenditionProfile} from './live-audio-rendition-contract';

type Stored={head:AudioRenditionHead;expired:boolean};
type Options={roomId:string;sourceKey:string;now?:()=>number};
const LIMIT=128;
const copy=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const sameMap=(a:AudioRenditionHead['map'],b:AudioRenditionHead['map'])=>(['timescale','movieTimescale','editMediaTimeTicks','firstPtsTicks','firstCommonTicks','commonTimescale'] as const).every(k=>a[k]===b[k]);
const end=(h:AudioRenditionHead)=>{const d=h.media[h.media.length-1];return {sequence:d[0],ticks:d[1]+d[2]};};
/** Verified metadata only; authorization hints do not establish object possession or playback. */
export function createLiveAudioRenditionHeads(options:Options){
 const roomId=options.roomId,sourceKey=options.sourceKey,nowFn=options.now??Date.now;
 if(typeof roomId!=='string'||!roomId||new TextEncoder().encode(roomId).length>256||typeof sourceKey!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(sourceKey)||typeof nowFn!=='function')throw Error('Invalid rendition head book options');
 let closed=false,generation=0,recordingId:string|undefined,latestIssued=0;
 let heads:Partial<Record<AudioRenditionProfile,Stored>>={};
 const retiredRecordings=new Set<string>(),retiredEpochs:Record<AudioRenditionProfile,Set<string>>={aac96:new Set(),aac48mono:new Set()};
 // Valid clock observations advance expiry independently of whether an incoming update is accepted.
 const time=()=>{const n=nowFn();if(!Number.isSafeInteger(n)||n<0)throw Error('Invalid rendition clock');for(const entry of Object.values(heads))if(entry&&entry.head.expiresAtMs<=n)entry.expired=true;return n;};
 const usable=(entry:Stored|undefined,n:number)=>{if(!entry)return false;if(entry.head.expiresAtMs<=n)entry.expired=true;return !entry.expired;};
 const profile=(p:AudioRenditionProfile)=>{if(p!=='aac96'&&p!=='aac48mono')throw Error('Invalid audio profile');};
 const accept=(input:unknown):{result:'accepted'|'ignored';generation:number}=>{
  if(closed)throw Error('Rendition head book closed');const n=time();const h=verifyAudioRenditionHead(input,roomId,sourceKey,n);
  const changing=recordingId!==undefined&&h.recordingId!==recordingId;
  if(changing&&(retiredRecordings.has(h.recordingId)||h.issuedAtMs<=latestIssued))throw Error('Retired or older recording');
  const old=changing?undefined:heads[h.profile];
  if(!changing&&old&&h.epochId===old.head.epochId&&h.sequence<=old.head.sequence)return {result:'ignored',generation};
  if(!changing&&old&&h.epochId===old.head.epochId){
   const p=old.head;if(h.issuedAtMs<p.issuedAtMs||p.state!=='running'||!sameMap(h.map,p.map)||!same(h.init,p.init))throw Error('Audio rendition epoch changed');
   // Compare the previously retained window, not an unbounded history or other profiles.
   const previous=new Map(p.media.map(d=>[d[0],d]));for(const d of h.media){const prior=previous.get(d[0]);if(prior&&!same(prior,d))throw Error('Conflicting audio object');for(const earlier of p.media)if((d[4]===earlier[4]||d[5]===earlier[5])&&!same(d,earlier))throw Error('Conflicting audio object hash');}
   const before=end(p),after=end(h);if(after.sequence<before.sequence||after.ticks<before.ticks)throw Error('Audio rendition edge moved backward');
  }else if(old){if(h.issuedAtMs<=old.head.issuedAtMs||retiredEpochs[h.profile].has(h.epochId))throw Error('Retired or older rendition epoch');}
  else if(retiredEpochs[h.profile].has(h.epochId))throw Error('Retired rendition epoch');
  // Plan all retirement updates before committing anything.
  const retire:Record<AudioRenditionProfile,string[]>={aac96:[],aac48mono:[]};
  if(changing){for(const p of ['aac96','aac48mono'] as const){const e=heads[p]?.head.epochId;if(e)retire[p].push(e);}if(retiredRecordings.size>=LIMIT)throw Error('Recording retirement limit');}
  else if(old&&h.epochId!==old.head.epochId)retire[h.profile].push(old.head.epochId);
  if(retire[h.profile].includes(h.epochId))throw Error('Candidate rendition epoch is being retired');
  for(const p of ['aac96','aac48mono'] as const){const additional=retire[p].filter(x=>!retiredEpochs[p].has(x)).length;if(retiredEpochs[p].size+additional>LIMIT)throw Error('Rendition retirement limit');}
  if(changing){retiredRecordings.add(recordingId!);heads={};generation++;latestIssued=0;}
  if(recordingId===undefined){recordingId=h.recordingId;generation++;}else if(changing)recordingId=h.recordingId;
  for(const p of ['aac96','aac48mono'] as const)for(const e of retire[p])retiredEpochs[p].add(e);
  heads[h.profile]={head:h,expired:false};latestIssued=Math.max(latestIssued,h.issuedAtMs);
  return {result:'accepted',generation};
 };
 const current=(p:AudioRenditionProfile):AudioRenditionHead|undefined=>{profile(p);if(closed)return undefined;const n=time(),entry=heads[p];return usable(entry,n)?copy(entry!.head):undefined;};
 const authorizedHashes=():string[]=>{if(closed)return [];const n=time(),out=new Set<string>();for(const p of ['aac96','aac48mono'] as const){const entry=heads[p];if(!usable(entry,n))continue;out.add(entry!.head.init[1]);for(const d of entry!.head.media)out.add(d[4]);}return [...out];};
 const metadata=(p:AudioRenditionProfile)=>{const h=current(p);if(!h)return undefined;return {recordingId:h.recordingId,epochId:h.epochId,profile:h.profile,sequence:h.sequence,serializedHeadBytes:new TextEncoder().encode(JSON.stringify(h)).length,advertisedWindowBytes:h.init[0]+h.media.reduce((sum,d)=>sum+d[3],0),advertisedWindowDurationSeconds:(end(h).ticks-h.media[0][1])/h.map.timescale};};
 const close=()=>{if(closed)return;closed=true;heads={};recordingId=undefined;latestIssued=0;retiredRecordings.clear();retiredEpochs.aac96.clear();retiredEpochs.aac48mono.clear();generation++;};
 return {accept,current,authorizedHashes,metadata,close};
}
