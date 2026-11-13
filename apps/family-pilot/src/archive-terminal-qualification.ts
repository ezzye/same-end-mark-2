import canonicalize from 'canonicalize';
import {archiveRecordDescriptors} from './audio-archive-contract';
import type {ArchiveGroup,ArchiveScope} from './audio-archive-contract';
import type {AudioArchiveStore} from './audio-archive-store';
const same=(a:unknown,b:unknown)=>canonicalize(a)===canonicalize(b);
/** Test-only evidence for an exact group's stored terminal and final verified bytes. */
export async function archiveTerminalQualification(store:AudioArchiveStore,scope:ArchiveScope,expiresAtMs:number,group:ArchiveGroup,expectedGeneration:number,current:()=>boolean){
 const empty=(status:string)=>({status,profile:group.profile,finalSequence:null,sourceEndSeconds:null,verifiedFinalBytes:0});
 const abort=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
 const valid=()=>{try{return !abort.signal.aborted&&current()}catch{return false}};
 const work=async()=>{
  const check=()=>{if(!valid())throw Error('closed')};
  check();const generation=await store.currentGeneration(scope);check();if(!Number.isSafeInteger(expectedGeneration)||generation!==expectedGeneration)return empty('changed');
  let after:ArchiveGroup|null=null,seen=0,revision:number|undefined,entry:{group:ArchiveGroup;firstSequence:number;lastSequence:number}|undefined;
  do{
   const page=await store.discoverPage(scope,after,4);check();
   if(revision!==undefined&&page.inventoryRevision!==revision)return empty('changed');revision=page.inventoryRevision;
   for(const candidate of page.groups){if(++seen>6)return empty('limit');if(same(candidate.group,group))entry=candidate}
   after=page.next;
  }while(after&&!entry);
  if(!entry)return empty('missing');
  let next:number|null=entry.firstSequence,pages=0;let terminalDigest:string|undefined;
  while(next!==null){
   if(++pages>48)return empty('limit');
   const page=await store.coverage(scope,group,next,8);check();if(page.inventoryRevision!==revision)return empty('changed');
   const terminal=page.items.find(item=>item.kind==='terminal');if(terminal)terminalDigest=terminal.proofDigest;
   if(page.nextSequence!==null&&page.nextSequence<=next)return empty('unavailable');next=page.nextSequence;
  }
  if(!terminalDigest)return empty('missing');
  const record=await store.getVerifiedRecord(scope,terminalDigest,generation,abort.signal);check();
  if(!record||record.type!=='same-end-audio-archive-terminal'||record.state!=='ended'||!record.final||!same(record.group,group)||record.policy.roomExpiresAtMs!==expiresAtMs||record.policy.forward!=='members-until-expiry')return empty('unavailable');
  const final=archiveRecordDescriptors(record).media;if(!final)return empty('unavailable');
  const object=await store.loadVerified(scope,group,final.sequence,generation,abort.signal);check();
  if(!object||!same(object.object.descriptor,final)||!same(object.record.group,group)||!same(object.record.map,record.map)||object.record.policy.roomExpiresAtMs!==expiresAtMs||object.record.policy.forward!=='members-until-expiry')return empty('unavailable');
  const map=record.map,sourceEndSeconds=map.firstCommonTicks/map.commonTimescale+(final.startTicks+final.durationTicks-map.firstPtsTicks)/map.timescale;
  if(!Number.isFinite(sourceEndSeconds))return empty('unavailable');
  if(await store.currentGeneration(scope)!==generation)return empty('changed');check();
  return {status:'ready',profile:group.profile,finalSequence:final.sequence,sourceEndSeconds,verifiedFinalBytes:object.object.bytes.byteLength};
 };
 try{return await Promise.race([work().catch(()=>empty(valid()?'unavailable':'closed')),new Promise<ReturnType<typeof empty>>(resolve=>{timer=setTimeout(()=>{abort.abort();resolve(empty('timeout'))},15000)})])}finally{abort.abort();if(timer!==undefined)clearTimeout(timer)}
}
