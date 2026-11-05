import {isScoreReportCue} from './score-report-cue';
import type {MomentTranscript} from './clip-moments';

/** Pair only consecutive, fresh transcript entries. Returned cues are fallible audio hints. */
export function createAdjacentScoreCue(){
 let previous:MomentTranscript|undefined, qualifier:MomentTranscript|undefined;
 const adjacent=(prior:MomentTranscript,entry:MomentTranscript,offset:number)=>
  offset-prior.endMs<=30000 && entry.id!==prior.id && entry.startMs>=prior.endMs &&
  entry.startMs-prior.endMs<=250 && entry.endMs-prior.startMs<=30000 && prior.text.length+entry.text.length+1<=1000;
 const unfinishedQuote=(text:string)=>(text.match(/"/g)||[]).length%2===1 || (text.match(/“/g)||[]).length>(text.match(/”/g)||[]).length;
 const complete=(text:string)=>!unfinishedQuote(text)&&/[.!?]["”’]?\s*$/.test(text);
 const qualified=(text:string)=>unfinishedQuote(text)||/["“”‘’]/.test(text)||/\b(?:no|not|never|without|disallowed|ruled out|denied|if|unless|could|would|might|may|should|will|predict|prediction|forecast|reported|reportedly|said|says|quoted|earlier|previously|yesterday|last (?:match|game|week|month|season|year)|years? ago|career|this season|previous seasons?|history)\b/i.test(text);
 const explicitReplay=(text:string)=>/\breplay\b.{0,60}\bgoal\b|\bgoal\b.{0,60}\breplay\b/i.test(text);
 const replayBlocking=(text:string)=>/\b(?:no|not|never|without|disallowed|ruled out|denied|if|unless|could|would|might|may|should|will|predict|prediction|forecast)\b/i.test(text);
 const historicalReport=(text:string)=>/\b(?:reported|reportedly|said|says|quoted|earlier|previously|yesterday|last (?:match|game|week|month|season|year)|years? ago|career|this season|previous seasons?|history)\b/i.test(text);
 return {
  reset(){previous=qualifier=undefined},
  /** Replay can override explicit history/report context, but not other qualifiers. */
  suppressIndividual(entry:MomentTranscript,offset:number):boolean{
   return !!qualifier && adjacent(qualifier,entry,offset) &&
    !(explicitReplay(entry.text)&&historicalReport(qualifier.text)&&!replayBlocking(qualifier.text));
  },
  observe(entry:MomentTranscript,offset:number,hasIndividualHint:boolean):MomentTranscript|undefined{
   const prior=previous;previous=undefined;
   if(qualifier && adjacent(qualifier,entry,offset)){
    qualifier={id:entry.id,startMs:qualifier.startMs,endMs:entry.endMs,text:qualifier.text+' '+entry.text};
    if(complete(qualifier.text))qualifier=undefined;
   }else qualifier=!complete(entry.text)&&qualified(entry.text)?{...entry}:undefined;
   if(hasIndividualHint)return;
   if(prior && (entry.startMs<prior.endMs || entry.id===prior.id))return;
   if(prior && adjacent(prior,entry,offset)){
    // Remove only a likely ASR chunk-final period before lowercase continuation.
    const text=(/\.$/.test(prior.text) && /^(?:[a-z])/.test(entry.text) ? prior.text.slice(0,-1) : prior.text)+' '+entry.text;
    if(!isScoreReportCue(prior.text) && !isScoreReportCue(entry.text) && isScoreReportCue(text))return {id:entry.id,startMs:prior.startMs,endMs:entry.endMs,text};
   }
   previous={...entry};
  }
 };
}
