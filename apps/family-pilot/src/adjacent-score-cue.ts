import {isScoreReportCue} from './score-report-cue';
import type {MomentTranscript} from './clip-moments';

/** Pair only consecutive, fresh transcript entries. Returned cue remains a fallible audio hint. */
export function createAdjacentScoreCue(){
 let previous:MomentTranscript|undefined;
 return {
  reset(){previous=undefined},
  observe(entry:MomentTranscript,offset:number,hasIndividualHint:boolean):MomentTranscript|undefined{
   const prior=previous;previous=undefined;
   if(hasIndividualHint)return;
   if(prior && (entry.startMs<prior.endMs || entry.id===prior.id))return;
   if(prior && offset-prior.endMs<=30000 && entry.id!==prior.id && entry.startMs>=prior.endMs && entry.startMs-prior.endMs<=250 && entry.endMs-prior.startMs<=30000){
    // ASR often inserts a terminal full stop at a chunk boundary mid-sentence.
    // Keep all other punctuation and both texts so qualifiers still veto a hint.
    const text=(/\.$/.test(prior.text) && /^(?:[a-z])/.test(entry.text) ? prior.text.slice(0,-1) : prior.text)+' '+entry.text;
    if(text.length<=1000 && !isScoreReportCue(prior.text) && !isScoreReportCue(entry.text) && isScoreReportCue(text))return {id:entry.id,startMs:prior.startMs,endMs:entry.endMs,text};
   }
   previous={id:entry.id,startMs:entry.startMs,endMs:entry.endMs,text:entry.text};
  }
 };
}
