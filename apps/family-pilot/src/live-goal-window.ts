import type {MediaInput,ObjectDescriptor} from './contracts';
import {CAPTURE_CLOCK_MAX_SPAN_MS,planPublishedWindow,type CaptureMediaClock} from './clip-window-plan';
import {sourceWindowContains,type SourceInterval} from './clip-window-coverage';

export type LiveGoalClock={
  codecConfigId:string;
  originEarliestMonoMs:number;
  originLatestMonoMs:number;
  current:()=>boolean;
};
export type LiveGoalSource=LiveGoalClock & {
  parts:readonly ObjectDescriptor[];
  read:(part:ObjectDescriptor)=>Uint8Array|undefined;
};
type Request={
  source:LiveGoalSource;
  original:CaptureMediaClock;
  originalId:string;
  cue:SourceInterval;
  requested:SourceInterval;
  available:SourceInterval;
  now:number;
  historyMs:number;
  blocked:(start:number,end:number)=>boolean;
};
export type LiveCut={
  clock:CaptureMediaClock;
  cueStart:number;
  cueEnd:number;
  requested:SourceInterval;
  protected:SourceInterval;
  current:()=>boolean;
};

const end=(item:ObjectDescriptor)=>item.mediaStartMs+item.durationMs;

/** A live fragment and a saved fragment can have different boundaries, byte
 * rates and media zeros. Never combine the encodings. Translate the selection
 * through the shared monotonic capture clock, including both error bounds. */
export function planLiveGoal(request:Request){
  const {source,original,available,cue,requested,now,historyMs,blocked}=request;
  const {originEarliestMonoMs:early,originLatestMonoMs:late,codecConfigId,parts}=source;
  if(!source.current()||!codecConfigId||codecConfigId===request.originalId||
      ![now,early,late,historyMs].every(Number.isFinite)||early<original.sourceMonoMs||late<early||
      late>now||late-early>CAPTURE_CLOCK_MAX_SPAN_MS||parts.length<2||parts.length>65||
      parts[0].codecConfigId!==codecConfigId)return;
  const clock={sourceMonoMs:original.sourceMonoMs,originEarliestMonoMs:early,originLatestMonoMs:late};
  const before=late-clock.sourceMonoMs,after=early-clock.sourceMonoMs;
  // The earlier of the possible play times and the later of the possible
  // end times must both fit. A shorter cut cannot eat into the action.
  const protect={
    startMs:Math.min(cue.startMs,Math.max(available.startMs,cue.startMs-4000))-before,
    endMs:Math.max(cue.endMs,Math.min(available.endMs,cue.endMs+4000))-after,
  };
  if(protect.startMs<0||!Number.isFinite(protect.endMs)||protect.endMs<=protect.startMs)return;
  const accepted=[parts[0],...parts.slice(1).filter(d=>
    early+d.mediaStartMs>=now-historyMs && late+end(d)<=now+CAPTURE_CLOCK_MAX_SPAN_MS &&
    !blocked(d.mediaStartMs+after,end(d)+before))];
  const padding={beforeMs:Math.max(0,cue.startMs-requested.startMs),afterMs:Math.max(0,requested.endMs-cue.endMs)};
  const planned=planPublishedWindow(accepted,cue,clock,padding,protect);
  if(planned.state!=='ready')return;
  const selected=planned.objects;
  const span={startMs:selected[1].mediaStartMs,endMs:end(selected.at(-1)!)};
  if(!sourceWindowContains(span,protect)||blocked(span.startMs+after,span.endMs+before))return;
  const cut:LiveCut={clock,cueStart:planned.cueMediaStartMs,cueEnd:planned.cueMediaEndMs,
    protected:protect,requested:{startMs:planned.requestedStartMs,endMs:planned.requestedEndMs},current:source.current};
  return {
    cut,
    bytes:selected.reduce((n,d)=>n+d.lengthBytes,0),
    read(){
      if(!source.current())return;
      const objects:MediaInput[]=[];
      for(const d of selected){
        const bytes=source.read(d);
        if(!(bytes instanceof Uint8Array)||bytes.length!==d.lengthBytes)return;
        const {kind,track,sequence,mediaStartMs,durationMs,mime,codecConfigId}=d;
        objects.push({kind,track,sequence,mediaStartMs,durationMs,mime,codecConfigId,bytes});
      }
      return source.current()?objects:undefined;
    }
  };
}
