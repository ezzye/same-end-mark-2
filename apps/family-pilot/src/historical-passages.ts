import type {TimelineItem} from './room-timeline';
import type {TranscriptEntry} from './transcript-room';
import {canAppendTranscript, correctionLead, PASSAGE_MAX_GAP_MS, unresolvedEditorialLead} from './transcript-passage';

type TranscriptRow = Extract<TimelineItem,{type:'transcript'}>;
type Position = (entry:TranscriptEntry)=>number|undefined;

/** Regroup recovered excerpts after mixed rows are placed by publication time. */
export function createHistoricalPassages(){
  let previousKeys=new Set<string>();

  function assemble(rows:readonly TimelineItem[],position:Position,focusedKey?:string):TimelineItem[]{
    const result:TimelineItem[]=[];
    let run:TranscriptRow[]=[];
    let members:TranscriptEntry[]=[];

    function flush(){
      if(!run.length)return;
      if(run.length===1)result.push(run[0]);
      else{
        // A newly arrived lead can extend a row the reader is already using.
        const retained=run.find(row=>row.key===focusedKey)??run.find(row=>previousKeys.has(row.key))??run[0];
        result.push({...retained,value:{members}});
      }
      run=[];members=[];
    }

    for(const row of rows){
      if(row.type!=='transcript'){
        flush();result.push(row);continue;
      }
      if(run.length){
        const first=row.value.members[0],last=members.at(-1)!;
        const before=position(last),after=position(first);
        // Signed source offsets can reset; never infer continuation from them
        // alone, or bridge an explicit source gap or a separate posted item.
        const continuation=(row.historical||run.some(candidate=>candidate.historical))&&
          !run[0].value.uncertainStart&&!row.value.uncertainStart&&
          before!==undefined&&after!==undefined&&after>before&&
          after-before<=first.endMs-last.endMs+PASSAGE_MAX_GAP_MS&&
          first.startMs===last.endMs&&!unresolvedEditorialLead(first.text)&&!correctionLead(first.text);
        if(continuation){
          const joined=[...members];
          const compatible=row.value.members.every(member=>{
            if(!canAppendTranscript({members:joined},member))return false;
            joined.push(member);return true;
          });
          if(compatible){run.push(row);members=joined;continue}
        }
        flush();
      }
      run=[row];members=[...row.value.members];
    }
    flush();
    previousKeys=new Set(result.flatMap(row=>row.type==='transcript'?[row.key]:[]));
    return result;
  }

  return {assemble,clear(){previousKeys.clear()}};
}
