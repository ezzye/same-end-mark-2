import canonicalize from 'canonicalize';
import {archiveRecordDescriptors} from './audio-archive-contract';
import type {ArchiveGroup,ArchiveRecord} from './audio-archive-contract';
import type {AudioTimebase} from './audio-mp4-timing';
import type {ObjectDescriptorV2} from './contracts-v2';
type Transport={coverage:(peer:string,group:ArchiveGroup,from:number)=>Promise<{items:readonly ({kind:'media';sequence:number;proofDigest:string}|{kind:'terminal';proofDigest:string})[]}>;getProof:(peer:string,digest:string)=>Promise<ArchiveRecord>};
type Job={group:ArchiveGroup;sequence:number;map:AudioTimebase;descriptor:ObjectDescriptorV2;expires:number;phase:'waiting'|'coverage'|'proof';retired:Promise<void>;retire:()=>void};
const same=(a:unknown,b:unknown)=>canonicalize(a)===canonicalize(b);
function matches(record:ArchiveRecord,job:Job){
 if(record.type!=='same-end-audio-archive'||!same(record.group,job.group)||!same(record.map,job.map))return false;
 const descriptors=archiveRecordDescriptors(record);
 return same(job.descriptor,job.sequence===0?descriptors.init:descriptors.media);
}
// Proof metadata mirrors at most the controller's 16 accepted records. No object bytes are retained.
export function createArchiveProofDemand(options:{current:()=>boolean;transport:()=>Transport|undefined;peers:()=>readonly string[];accept:(proof:ArchiveRecord)=>boolean}){
 const jobs=new Map<string,Job>(),proofs:ArchiveRecord[]=[];let timer:ReturnType<typeof setTimeout>|undefined,running=false,closed=false;
 const current=()=>{try{return !closed&&options.current()}catch{return false}};
 const schedule=(ms:number)=>{if(current()&&timer===undefined)timer=setTimeout(()=>{timer=undefined;void pump()},ms)};
 function satisfy(proof:ArchiveRecord){
  if(!current())return;
  if(!proofs.some(p=>same(p,proof))){if(proofs.length>=16)proofs.shift();proofs.push(JSON.parse(JSON.stringify(proof)) as ArchiveRecord)}
  for(const [key,job] of jobs)if(matches(proof,job)){jobs.delete(key);job.retire()}
 }
 async function wait<T>(job:Job,promise:Promise<T>):Promise<T|undefined>{
  let timeout:ReturnType<typeof setTimeout>|undefined;
  try{return await Promise.race([promise,job.retired.then(()=>undefined),new Promise<undefined>(resolve=>{timeout=setTimeout(()=>resolve(undefined),Math.max(0,job.expires-Date.now()))})])}
  finally{if(timeout!==undefined)clearTimeout(timeout)}
 }
 async function pump(){
  if(running||!current())return;running=true;
  try{
   const first=jobs.entries().next().value as [string,Job]|undefined;
   if(!first)return;const [key,job]=first;if(job.expires<=Date.now()){jobs.delete(key);job.retire();return}
   const transport=options.transport();if(!transport)return;
   for(const peer of options.peers()){
    if(!current()||job.expires<=Date.now()||jobs.get(key)!==job)break;
    try{
     job.phase='coverage';const page=await wait(job,transport.coverage(peer,job.group,Math.max(1,job.sequence)));
     if(!page||!current()||job.expires<=Date.now()||jobs.get(key)!==job)break;
     const item=page.items.find(item=>item.kind==='media'&&(job.sequence===0||item.sequence===job.sequence));if(!item)continue;
     job.phase='proof';const proof=await wait(job,transport.getProof(peer,item.proofDigest));
     if(!proof||!current()||job.expires<=Date.now()||jobs.get(key)!==job)break;
     if(matches(proof,job)&&options.accept(proof)){satisfy(proof);break}
    }catch{/* Retry within the original admission deadline. */}finally{job.phase='waiting'}
   }
  }finally{
   const first=jobs.entries().next().value as [string,Job]|undefined;
   if(first&&jobs.size>1){jobs.delete(first[0]);jobs.set(first[0],first[1])}
   running=false;if(jobs.size)schedule(200)
  }
 }
 return {
  request(group:ArchiveGroup,sequence:number,map:AudioTimebase,descriptor:ObjectDescriptorV2){
   if(!current()||!Number.isSafeInteger(sequence)||sequence<0||descriptor.sequence!==sequence)return;
   const key=JSON.stringify([group.recordingId,group.profile,group.epochId,sequence]);
   if(jobs.has(key)||jobs.size>=2)return;
   let retire!:()=>void;const retired=new Promise<void>(resolve=>{retire=resolve});
   const job:Job={group:{...group},sequence,map:{...map},descriptor:{...descriptor},expires:Date.now()+4500,phase:'waiting',retired,retire};
   if(proofs.some(proof=>matches(proof,job)))return;
   jobs.set(key,job);schedule(0)
  },
  // Caller must first receive an accepted result from the archive controller.
  satisfy,
  snapshot(){const now=Date.now();return {jobs:[...jobs.values()].slice(0,2).map(job=>({profile:job.group.profile,sequence:job.sequence,ageMs:Math.max(0,now-(job.expires-4500)),remainingMs:Math.max(0,job.expires-now),phase:job.phase}))}},
  close(){closed=true;for(const job of jobs.values())job.retire();jobs.clear();proofs.length=0;if(timer!==undefined)clearTimeout(timer);timer=undefined}
 };
}
