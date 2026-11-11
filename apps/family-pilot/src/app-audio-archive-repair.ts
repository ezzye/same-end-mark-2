import type {ArchiveCursor, ArchiveGroup, ArchiveRecord} from './audio-archive-contract';

type Port = {
 discover(peer:string,cursor?:string|null):Promise<{items:{group:ArchiveGroup;firstSequence:number;lastSequence:number}[];next:string|null}>;
 coverage(peer:string,group:ArchiveGroup,from:number):Promise<{items:readonly ({kind:'media';sequence:number;proofDigest:string}|{kind:'terminal';proofDigest:string})[];nextSequence:number|null}>;
 getProof(peer:string,digest:string):Promise<ArchiveRecord>;
 fetchObject(peer:string,digest:string,kind:'init'|'media'):Promise<unknown>;
};
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
/** A bounded lookup of one already-selected group. Inventory is only a search hint. */
export async function repairArchiveCursor(port:Port,peer:string,cursor:ArchiveCursor,current:()=>boolean,deadline:number,acceptProof:(record:ArchiveRecord)=>void):Promise<boolean>{
 const check=()=>{if(!current()||performance.now()>=deadline)throw Error('Archive repair expired')};
 try{
  check();let next:string|null=null,range:{firstSequence:number;lastSequence:number}|undefined;
  for(let page=0;page<8;page++){
   const found=await port.discover(peer,next);check();
   range=found.items.find(item=>same(item.group,cursor.group));
   if(range||!found.next)break;next=found.next;
  }
  if(!range||range.lastSequence-range.firstSequence>65535)return false;
  const get=async(sequence:number)=>{
   const page=await port.coverage(peer,cursor.group,sequence);check();
   const item=page.items.find(x=>x.kind==='media'&&x.sequence>=sequence);
   if(!item||item.kind!=='media')return undefined;
   const record=await port.getProof(peer,item.proofDigest);check();
   if(record.type!=='same-end-audio-archive'||!same(record.group,cursor.group)||record.media[0][0]!==item.sequence)throw Error('Archive proof does not match search');
   return {record,digest:item.proofDigest,sequence:item.sequence};
  };
  let low=range.firstSequence,high=range.lastSequence,selected:Awaited<ReturnType<typeof get>>;
  for(let n=0;n<17&&low<=high;n++){
   const item=await get(Math.floor((low+high)/2));check();
   if(!item||item.sequence>high){high=Math.floor((low+high)/2)-1;continue}
   const m=item.record.media[0],map=item.record.map;
   const at=(ticks:number)=>map.firstCommonTicks/map.commonTimescale+(ticks-map.firstPtsTicks)/map.timescale;
   const start=at(m[1]),end=at(m[1]+m[2]);
   if(cursor.sourceSeconds<start)high=item.sequence-1;
   else if(cursor.sourceSeconds>=end)low=item.sequence+1;
   else {selected=item;break}
  }
  let terminal:ArchiveRecord|undefined;
  if(!selected){
   // An exact end position needs a separately signed terminal, never an inferred end.
   const last=await get(range.lastSequence);check();
   if(last){
    const m=last.record.media[0],map=last.record.map;
    const end=map.firstCommonTicks/map.commonTimescale+(m[1]+m[2]-map.firstPtsTicks)/map.timescale;
    if(cursor.sourceSeconds===end){
     const page=await port.coverage(peer,cursor.group,range.lastSequence);check();
     const seal=page.items.find(item=>item.kind==='terminal');
     if(seal){const proof=await port.getProof(peer,seal.proofDigest);check();
      if(proof.type==='same-end-audio-archive-terminal'&&same(proof.group,cursor.group)&&same(proof.map,map)&&same(proof.final,m)){selected=last;terminal=proof}}
    }
   }
  }
  if(!selected)return false;
  // Short final fragments are only playable with their matching signed seal,
  // including when the selected cursor is strictly inside the fragment.
  const tuple=selected.record.media[0],mapping=selected.record.map;
  if(tuple[2]/mapping.timescale<0.5&&!terminal){
   const page=await port.coverage(peer,cursor.group,selected.sequence);check();
   const seal=page.items.find(item=>item.kind==='terminal');if(!seal)return false;
   const proof=await port.getProof(peer,seal.proofDigest);check();
   if(proof.type!=='same-end-audio-archive-terminal'||!same(proof.group,cursor.group)||!same(proof.map,mapping)||!same(proof.final,tuple))return false;
   terminal=proof;
  }
  const previous=selected.sequence>1?await get(selected.sequence-1):undefined;check();
  if(selected.sequence>1&&(!previous||previous.sequence!==selected.sequence-1||!same(previous.record.map,selected.record.map)||previous.record.media[0][1]+previous.record.media[0][2]!==selected.record.media[0][1]))return false;
  acceptProof(selected.record);if(previous)acceptProof(previous.record);if(terminal)acceptProof(terminal);
  await port.fetchObject(peer,selected.digest,'init');check();
  if(previous){await port.fetchObject(peer,previous.digest,'media');check()}
  await port.fetchObject(peer,selected.digest,'media');check();
  return true;
 }catch{return false}
}
