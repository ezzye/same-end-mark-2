export type SourceInterval = {startMs:number;endMs:number};
// Match the planner's millisecond/fragment-boundary allowance. This does not
// remove capture-clock uncertainty or establish word/visual-event accuracy.
export const WINDOW_TIME_ALLOWANCE_MS = 5;
export function sourceWindowContains(actual:SourceInterval,required:SourceInterval){
 if(![actual.startMs,actual.endMs,required.startMs,required.endMs].every(Number.isFinite)||
    actual.endMs<=actual.startMs||required.endMs<=required.startMs)return false;
 return actual.startMs<=required.startMs+WINDOW_TIME_ALLOWANCE_MS&&
  actual.endMs>=required.endMs-WINDOW_TIME_ALLOWANCE_MS;
}
