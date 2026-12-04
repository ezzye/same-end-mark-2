import {isGoalEventCue} from './goal-event-cue';
import {isScoreReportCue} from './score-report-cue';

/** Audio hints suggest a moment; they do not establish that an event happened. */
export type SpeechHint='goal'|'score'|'penalty'|'red card'|'final whistle'|'chance';

/** An affirmative chance in live play, rather than pressure, a hypothetical shot or a replay. */
export function isFootballChanceCue(text:string):boolean{
 return text.split(/[.!?;]+/u).some(clause=>
  !/\b(?:if|would|might|perhaps|could have|no|not|never|replay|earlier|last (?:week|season|match|game))\b/iu.test(clause)&&
  /\b(?:one[ -]on[ -]one|through on goal|with only (?:the )?(?:keeper|goalkeeper) to beat|off (?:the )?(?:post|crossbar|woodwork)|(?:hits?|strikes?|clips?) (?:the )?(?:post|crossbar|woodwork)|(?:just|inches) (?:wide|over)|(?:great|brilliant|point[ -]blank|superb|fine) save|(?:shot|header|effort|strike) (?:is |was )?(?:saved|blocked)|(?:saved|blocked) (?:the |his |her )?(?:shot|header|effort|strike))\b/iu.test(clause));
}

/** A decision or ending the programme is watched for: a penalty given, a player sent off, the final whistle. */
export function isFootballDecisionCue(text:string):boolean{
 return text.split(/[.!?;]+/u).some(clause=>
  !/\b(?:if|maybe|might|could|would|should|no|not|never|n(?:'|’)t|replay|earlier|last (?:week|season|match|game)|appeals? for|wants? a|claims? for|shouts? for)\b/iu.test(clause)&&
  (/\bfinal\s+whistle\b/iu.test(clause)||
   /\b(?:red\s+card|second\s+yellow|sent\s+off|sending[- ]off|sends?\s+(?:him|her|them)\s+off|(?:is|has been|gets?|been)\s+dismissed|(?:shown|shows|given)\s+(?:a\s+)?(?:straight\s+)?red|down\s+to\s+ten(?:\s+men)?)\b/iu.test(clause)||
   /\b(?:referee|ref)\b[^.!?]{0,35}\bpoints?\s+to\s+(?:the\s+)?(?:penalty\s+)?spot\b/iu.test(clause)||
   /\b(?:penalty\s+(?:to|for|given|awarded|it\s+is)|(?:it(?:'|’)?s|that(?:'|’)?s|it\s+is|that\s+is|gives?|given|awards?|awarded|wins?|won|concedes?|conceded)\s+(?:a\s+|the\s+)?penalty|scores?\s+(?:from\s+)?the\s+penalty|(?:converts?|misses?|saves?|saved)\s+(?:the\s+|a\s+)?penalty|penalty\s+(?:is\s+)?(?:saved|missed|scored|converted|overturned|rescinded))\b/iu.test(clause)));
}

export function isFootballMomentCue(text:string):boolean{
 return isFootballChanceCue(text)||isFootballDecisionCue(text)||text.split(/[.!?;]+/u).some(clause=>
  !/\b(?:if|maybe|might|could|no|not|never|replay|earlier|last (?:week|season|match|game))\b/iu.test(clause)&&
  (isGoalEventCue(clause)||/^\s*goal\s*$/iu.test(clause)||/\b(?:scores (?:for|to (?:put|give|make))|scores!|fires? (?:it )?into the net)\b/iu.test(clause)));
}
export function momentSpeechHint(text:string):SpeechHint|undefined {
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
