import {footballChanceCommentary} from '../football-chance-commentary.mjs';
import {isFootballChanceOutcome} from '../football-chance-outcome.mjs';
import {isGoalEventCue} from './goal-event-cue';
import {isScoreReportCue} from './score-report-cue';

/** Audio hints suggest a moment; they do not establish that an event happened. */
export type SpeechHint='goal'|'score'|'penalty'|'red card'|'final whistle'|'chance';

/** An affirmative chance in live play, rather than pressure, a hypothetical shot or a replay. */
export function isFootballChanceCue(text:string):boolean{
 if(/\b(?:replay(?:ed|ing)?|looking back|previously|yesterday|last (?:time|night|week|month|season|match|game|year)|back then|\d+ (?:minutes?|days?|years?) ago)\b/iu.test(text))return false;
 return isFootballChanceOutcome(text)||(text.match(/[^.!?;]+[.!?;]?/gu)??[]).some(clause=>
  !/\b(?:if|unless|would|might|may|should|perhaps|could|no|not|never|earlier)\b|n['’]t\b|\?/iu.test(clause)&&
  /\b(?:one[ -]on[ -]one|through on goal|with only (?:the )?(?:keeper|goalkeeper) to beat)\b/iu.test(clause));
}

/** A decision or ending the programme is watched for: a penalty given, a player sent off, the final whistle. */
function footballDecisionHint(clause:string):SpeechHint|undefined{
 // A time since a decision often accompanies a substitution. Keep any new decision in the same sentence.
 clause=clause.replace(/\b(?:since|after|following|before|until|ahead of)\s+(?:(?:that|the|his|her|their|a|an|first|second|straight)\s+)*(?:red card|yellow card|sending[- ]off|dismissal|penalty|final whistle)\b/giu,' ');
 if(/\b(?:if|maybe|might|could|would|should|no|not|never|replay|earlier|last (?:week|season|match|game)|appeals? for|wants? a|claims? for|shouts? for)\b/iu.test(clause)||/n['’]t\b|\b(?:looking back|during the replay|last time|last night|back then)\b/iu.test(clause))return;
 if(/\bfinal\s+whistle\b/iu.test(clause)){
   if(/\b(?:after|before|following|since|until|awaiting|waiting for|ahead of)\s+(?:the\s+)?final\s+whistle\b/iu.test(clause))return;
   return 'final whistle';
 }
 if(/\b(?:red\s+card|second\s+yellow|sent\s+off|sending[- ]off|sends?\s+(?:him|her|them)\s+off|(?:is|has been|gets?|been)\s+dismissed|(?:shown|shows|given)\s+(?:a\s+)?(?:straight\s+)?red|down\s+to\s+ten(?:\s+men)?)\b/iu.test(clause))return 'red card';
 if(/\b(?:referee|ref)\b[^.!?]{0,35}\bpoints?\s+to\s+(?:the\s+)?(?:penalty\s+)?spot\b/iu.test(clause)||/\b(?:penalty\s+(?:to|for|given|awarded|it\s+is)|(?:it(?:'|’)?s|that(?:'|’)?s|it\s+is|that\s+is|gives?|given|awards?|awarded|wins?|won|concedes?|conceded)\s+(?:a\s+|the\s+)?penalty|scores?\s+(?:from\s+)?the\s+penalty|(?:converts?|misses?|saves?|saved)\s+(?:the\s+|a\s+)?penalty|penalty\s+(?:is\s+)?(?:saved|missed|scored|converted|overturned|rescinded))\b/iu.test(clause))return 'penalty';
}
export function isFootballDecisionCue(text:string):boolean{
 return text.split(/[.!?;]+/u).some(clause=>footballDecisionHint(clause)!==undefined);
}

export function isFootballMomentCue(text:string):boolean{
 return isFootballChanceCue(text)||isFootballDecisionCue(text)||text.split(/[.!?;]+/u).some(clause=>
  !/\b(?:if|maybe|might|could|no|not|never|replay|earlier|last (?:week|season|match|game))\b/iu.test(clause)&&
  (isGoalEventCue(clause)||/^\s*goal\s*$/iu.test(clause)||/\b(?:scores (?:for|to (?:put|give|make))|scores!|fires? (?:it )?into the net)\b/iu.test(clause)));
}
/** A run can announce a chance before the same play's result is spoken. */
export function isFootballChanceSetupOnly(text:string):boolean {
 return isFootballChanceCue(text)&&!isFootballMomentCue(text.replace(
  /\b(?:one[ -]on[ -]one|through on goal|with only (?:the )?(?:keeper|goalkeeper) to beat)\b/giu,' '));
}

export type SpokenLine={startMs:number;endMs:number;text:string};
/** A save or a near miss called in live commentary, read with the line before it when that ran straight into this one. */
export function footballSaveOrNearMiss(line:SpokenLine,previous?:SpokenLine):'save'|'near miss'|undefined{
 const cue=(l:SpokenLine)=>({start:l.startMs/1000,end:l.endMs/1000,body:l.text});
 const outcome=footballChanceCommentary(cue(line),previous&&cue(previous))?.outcome;
 return outcome==='save'?'save':outcome==='near-miss'?'near miss':undefined;
}

export function momentSpeechHint(text:string,sparseFootball=false,line?:SpokenLine,previous?:SpokenLine):SpeechHint|undefined {
 if(sparseFootball){
   for(const clause of text.split(/[.!?;]+/u)){
     const decision=footballDecisionHint(clause);
     if(decision)return decision;
   }
   if(isFootballChanceCue(text))return 'chance';
   if(isGoalEventCue(text))return 'goal';
   if(isScoreReportCue(text))return 'score';
   // Footage only: the room is told nothing on the strength of this (ADR-131).
   if(line&&footballSaveOrNearMiss(line,previous))return 'chance';
   return;
 }
 if(/\bfinal\s+whistle\b/i.test(text))return 'final whistle';
 if(/\bred\s+card\b/i.test(text))return 'red card';
 // The penalty area, box, arc and spot are locations. Their mention alone is
 // not evidence that a penalty was given. Another occurrence can still be a
 // real decision, including in the same sentence as a location.
 if(/\b(?:referee|ref)\b[^.!?]{0,35}\bpoints?\s+to\s+(?:the\s+)?(?:penalty\s+)?spot\b/i.test(text))return 'penalty';
 if(/\bpenalt(?:y|ies)\b(?![\s-]+(?:areas?|box(?:es)?|spots?|arcs?)\b)/i.test(text))return 'penalty';
 if(isGoalEventCue(text))return 'goal';
 if(isScoreReportCue(text))return 'score';
}
