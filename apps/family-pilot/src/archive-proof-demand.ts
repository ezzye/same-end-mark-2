import type {ArchiveGroup,ArchiveRecord} from './audio-archive-contract';
type Transport={coverage:(peer:string,group:ArchiveGroup,from:number)=>Promise<{items:readonly ({kind:'media';sequence:number;proofDigest:string}|{kind:'terminal';proofDigest:string})[]}>;getProof:(peer:string,digest:string)=>Promise<ArchiveRecord>};
// Bounded recovery for proof hints coalesced or lost while verified media arrives.
export function createArchiveProofDemand(options:{current:()=>boolean;transport:()=>Transport|undefined;peers:()=>readonly string[];accept:(proof:ArchiveRecord)=>void}){
 const jobs=new Map<string,{group:ArchiveGroup;sequence:number;expires:number;phase:'waiting'|'coverage'|'proof'}>();let timer:ReturnType<typeof setTimeout>|undefined,running=false,closed=false;
 const current=()=>{try{return !closed&&options.current()}catch{return false}};
 const schedule=(ms:number)=>{if(current()&&timer===undefined)timer=setTimeout(()=>{timer=undefined;void pump()},ms)};
 async function pump(){
  if(running||!current())return;running=true;
  try{
   const first=jobs.entries().next().value as [string,{group:ArchiveGroup;sequence:number;expires:number;phase:'waiting'|'coverage'|'proof'}]|undefined;
   if(!first)return;const [key,job]=first;if(job.expires<=Date.now()){jobs.delete(key);return}
   const transport=options.transport();if(!transport)return;
   for(const peer of options.peers()){
    if(!current()||job.expires<=Date.now())break;
    try{
     job.phase='coverage';const page=await transport.coverage(peer,job.group,Math.max(1,job.sequence));if(!current()||job.expires<=Date.now())break;
     const item=page.items.find(item=>item.kind==='media'&&(job.sequence===0||item.sequence===job.sequence));
     if(!item)continue;
     job.phase='proof';const proof=await transport.getProof(peer,item.proofDigest);if(!current()||job.expires<=Date.now())break;
     if(proof.type==='same-end-audio-archive'&&(job.sequence===0||proof.media[0][0]===job.sequence)&&proof.group.recordingId===job.group.recordingId&&proof.group.epochId===job.group.epochId&&proof.group.profile===job.group.profile){
      options.accept(proof);
      // One signed media record proves both its init and its media object.
      for(const [pendingKey,pending] of jobs){
       if(pending.group.recordingId===proof.group.recordingId&&pending.group.epochId===proof.group.epochId&&pending.group.profile===proof.group.profile&&(pending.sequence===0||pending.sequence===proof.media[0][0]))jobs.delete(pendingKey);
      }
      break
     }
    }catch{/* A later attempt can use the same bounded admission. */}finally{job.phase='waiting'}
   }
  }finally{
   // Rotate an unavailable proof so another pending object gets a chance.
   const first=jobs.entries().next().value as [string,{group:ArchiveGroup;sequence:number;expires:number;phase:'waiting'|'coverage'|'proof'}]|undefined;
   if(first&&jobs.size>1){jobs.delete(first[0]);jobs.set(first[0],first[1])}
   running=false;if(jobs.size)schedule(200)
  }
 }
 return {request(group:ArchiveGroup,sequence:number){if(!current()||!Number.isSafeInteger(sequence)||sequence<0)return;const n=sequence,key=JSON.stringify([group.recordingId,group.profile,group.epochId,n]);if(jobs.has(key)||jobs.size>=2)return;jobs.set(key,{group:{...group},sequence:n,expires:Date.now()+4500,phase:'waiting'});schedule(0)},snapshot(){const now=Date.now();return {jobs:[...jobs.values()].slice(0,2).map(job=>({profile:job.group.profile,sequence:job.sequence,ageMs:Math.max(0,now-(job.expires-4500)),remainingMs:Math.max(0,job.expires-now),phase:job.phase}))}},close(){closed=true;jobs.clear();if(timer!==undefined)clearTimeout(timer);timer=undefined}};
}
