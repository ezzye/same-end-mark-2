import type { AudioArchiveStore } from './audio-archive-store';
import type { ArchiveGroup, ArchiveScope } from './audio-archive-contract';

// Qualification-only: each payload and its signed record is loaded through the real store.
export async function archiveRangeQualification(store:AudioArchiveStore,scope:ArchiveScope,recordingId:string,fromSeconds:number,toSeconds:number,current:()=>boolean) {
 const empty=(status:string)=>({status,fromSeconds,toSeconds,contiguousThrough:fromSeconds,covered:false,verifiedMedia:0,verifiedBytes:0,profiles:[] as string[]});
 if(!Number.isFinite(fromSeconds)||!Number.isFinite(toSeconds)||fromSeconds<0||toSeconds<=fromSeconds||toSeconds-fromSeconds>180||!recordingId)return empty('invalid');
 const abort=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
 const work=async()=>{
  const check=()=>{if(abort.signal.aborted||!current())throw Error('closed')};
  check();const generation=await store.currentGeneration(scope);check();
  let after:ArchiveGroup|null=null,revision:number|undefined,groups=0,pages=0,mediaCount=0,verifiedBytes=0;const profiles=new Set<string>(),intervals:Array<[number,number]>=[];
  const sameRevision=(n:number)=>{if(revision!==undefined&&revision!==n)throw Error('changed');revision=n};
  do {
   check();const page=await store.discoverPage(scope,after,4);check();sameRevision(page.inventoryRevision);
   for(const entry of page.groups){
    if(++groups>6)return empty('limit');
    if(entry.group.recordingId!==recordingId)continue;
    const init=await store.loadVerified(scope,entry.group,0,generation,abort.signal);check();if(!init)return empty('unavailable');
    let next:number|null=entry.firstSequence;
    while(next!==null){
     if(++pages>48)return empty('limit');
     const coverage=await store.coverage(scope,entry.group,next,8);check();sameRevision(coverage.inventoryRevision);
     for(const item of coverage.items){
      if(item.kind!=='media')continue;
      if(++mediaCount>384)return empty('limit');
      const loaded=await store.loadVerified(scope,entry.group,item.sequence,generation,abort.signal);check();if(!loaded)return empty('unavailable');
      const m=loaded.record.map,d=loaded.object.descriptor;
      const start=m.firstCommonTicks/m.commonTimescale+(d.startTicks-m.firstPtsTicks)/m.timescale,end=start+d.durationTicks/m.timescale;
      if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return empty('unavailable');
      if(end>fromSeconds&&start<toSeconds){intervals.push([start,end]);verifiedBytes+=loaded.object.bytes.byteLength;profiles.add(entry.group.profile)}
     }
     if(coverage.nextSequence!==null&&coverage.nextSequence<=next)return empty('unavailable');
     next=coverage.nextSequence;
    }
   }
   after=page.next;
  }while(after);
  check();const finalPage=await store.discoverPage(scope,null,1);check();sameRevision(finalPage.inventoryRevision);
  if(await store.currentGeneration(scope)!==generation)return empty('changed');check();
  intervals.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);let edge=fromSeconds;
  for(const [start,end] of intervals){if(start>edge+1e-9)break;if(end>edge)edge=end}
  return {status:'complete',fromSeconds,toSeconds,contiguousThrough:Math.min(edge,toSeconds),covered:edge>=toSeconds-1e-9,verifiedMedia:intervals.length,verifiedBytes,profiles:[...profiles].sort()};
 };
 try{return await Promise.race([work().catch(e=>empty(e?.message==='changed'?'changed':'unavailable')),new Promise<ReturnType<typeof empty>>(resolve=>{timer=setTimeout(()=>{abort.abort();resolve(empty('timeout'))},15000)})])}finally{abort.abort();if(timer!==undefined)clearTimeout(timer)}
}
