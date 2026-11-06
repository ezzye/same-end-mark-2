import type {SpeechWindowEvidence} from './local-transcriber';

/** Protect adjacent cues without deleting valid displayed transcript text. */
export function createTranscriptCueContext(){
 let previous:SpeechWindowEvidence|undefined;
 return {
  reset(){previous=undefined},
  observe(value:SpeechWindowEvidence|undefined):{reset:boolean;usable:boolean}{
   if(value?.concern){previous=undefined;return {reset:true,usable:false}}
   if(!value||!Number.isSafeInteger(value.continuity)||value.continuity<0||!Number.isSafeInteger(value.startMs)||value.startMs<0||!Number.isSafeInteger(value.endMs)||value.endMs<=value.startMs||value.endMs-value.startMs>10000||!Number.isSafeInteger(value.omittedSegments)||value.omittedSegments<0||value.omittedSegments>64||value.omittedSegments){previous=undefined;return {reset:true,usable:false}}
   const old=previous;
   const same=!!old&&old.continuity===value.continuity&&old.startMs===value.startMs&&old.endMs===value.endMs;
   // Different windows must not travel backwards or overlap. A repeated segment
   // from the same window keeps its own context until that batch is complete.
   if(old&&!same&&value.startMs<old.endMs-1){previous=undefined;return {reset:true,usable:false}}
   const reset=!old||old.continuity!==value.continuity||!same&&Math.abs(value.startMs-old.endMs)>1;
   previous={...value};
   return {reset,usable:true};
  }
 };
}
