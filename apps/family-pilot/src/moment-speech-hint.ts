import {isGoalEventCue} from './goal-event-cue';
import {isScoreReportCue} from './score-report-cue';

/** Audio hints suggest a moment; they do not establish that an event happened. */
export type SpeechHint='goal'|'score'|'penalty'|'red card'|'final whistle';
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
