/**
 * Session transcript: a bounded, in-memory log of the signed transcript
 * excerpts for the current shared source, so an AI Editor can look back over
 * the whole event. It holds data only (no signing, signature checks, network
 * or DOM work) and stays on the sharer's laptop; nothing here is persisted
 * or transmitted.
 */
import type {TranscriptEntry} from './transcript-room';

export const SESSION_TRANSCRIPT_LIMIT=2000;
export type SessionTranscript=ReturnType<typeof createSessionTranscript>;

const order=(a:TranscriptEntry,b:TranscriptEntry)=>a.startMs-b.startMs||a.endMs-b.endMs||(a.id<b.id?-1:a.id>b.id?1:0);
const usable=(e:unknown,scope:{roomId:string;sourceKey:string}):e is TranscriptEntry=>{
  if(typeof e!=='object'||e===null)return false;
  const t=e as Partial<TranscriptEntry>;
  return t.roomId===scope.roomId&&t.sourceKey===scope.sourceKey&&typeof t.id==='string'&&t.id!==''
    &&Number.isSafeInteger(t.revision)&&(t.revision as number)>=0&&typeof t.text==='string'
    &&Number.isFinite(t.startMs)&&Number.isFinite(t.endMs)&&(t.endMs as number)>=(t.startMs as number);
};

export function createSessionTranscript(limit=SESSION_TRANSCRIPT_LIMIT){
  if(!Number.isSafeInteger(limit)||limit<1||limit>20000)throw new Error('Invalid session transcript limit');
  const entries=new Map<string,TranscriptEntry>();
  let scope:{roomId:string;sourceKey:string}|null=null;
  const sorted=()=>[...entries.values()].sort(order);
  return {
    reset(roomId:string,sourceKey:string):void{entries.clear();scope={roomId,sourceKey}},
    observe(incoming:readonly TranscriptEntry[]):{added:number;revised:string[]}{
      const revised:string[]=[];
      let added=0;
      if(!scope)return {added,revised};
      for(const e of incoming){
        if(!usable(e,scope))continue;
        const old=entries.get(e.id);
        if(!old){entries.set(e.id,{...e});added++}
        else if(e.revision>old.revision){entries.set(e.id,{...e});if(!revised.includes(e.id))revised.push(e.id)}
      }
      if(entries.size>limit)for(const e of sorted().slice(0,entries.size-limit))entries.delete(e.id);
      return {added,revised};
    },
    list():TranscriptEntry[]{return sorted().map(e=>({...e}))},
    range(fromMs:number,toMs:number):TranscriptEntry[]{
      if(!Number.isFinite(fromMs)||!Number.isFinite(toMs)||toMs<fromMs)return [];
      return sorted().filter(e=>e.endMs>=fromMs&&e.startMs<=toMs).map(e=>({...e}));
    },
    get(id:string):TranscriptEntry|undefined{const e=entries.get(id);return e&&{...e}},
    get size():number{return entries.size},
    clear():void{entries.clear();scope=null},
  };
}
