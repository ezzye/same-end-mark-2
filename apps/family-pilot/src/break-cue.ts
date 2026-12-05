// Hears the speakers announce a break or the end (ADR-130). The page keeps only the moments, so these two points are
// when its summaries are written. It is a hint from recognised speech and can be wrong either way: the desk asks for
// each summary at most once, and a summary with nothing to tell is given up, not padded.
export type BreakCue='half'|'full';

// "Before half-time", "since full-time last week": talk about the point, not its arrival.
const ABOUT=/\b(?:until|till|before|by|after|since|towards?|approach(?:ing|es)?|ahead of|coming up to|close to|near(?:ing)?|minutes? (?:to|from|until|before|of)|seconds? (?:to|from|until|before)|at|last|next|every|if|when|would|could|might|no)\s+(?:the\s+)?$/iu;
const LEAD=String.raw`(?:it(?:'|’)?s|it is|that(?:'|’)?s|that is|there(?:'|’)?s|there is|there goes|here(?:'|’)?s|we(?:'|’)?ve reached|we have reached|we reach|blows? (?:up |his whistle |the whistle )?for|blown (?:up )?for|whistle (?:goes|blows|sounds|has gone) for|and)`;
const HALF=new RegExp(String.raw`\b${LEAD}\s+(?:the\s+)?(?:half[- ]?time|interval)\b|\bhalf[- ]?time\s+(?:here|whistle|it is|score)\b|\b(?:end of the first half|first half (?:comes to an end|is over|ends|has ended)|that(?:'|’)?s the (?:end of the )?first half)\b`,'iu');
const FULL=new RegExp(String.raw`\b${LEAD}\s+(?:the\s+)?(?:full[- ]?time|final whistle)\b|\bfull[- ]?time\s+(?:here|whistle|it is|score)\b|\b(?:final whistle (?:goes|blows|sounds|has gone|has blown)|it(?:'|’)?s all over|it is all over|(?:match|game|fight|contest) (?:is over|has ended|is finished)|end of the (?:match|game|second half)|second half (?:comes to an end|is over|has ended))\b`,'iu');

function announced(text:string,pattern:RegExp):boolean{
 for(const sentence of text.split(/[.!?;]+/u)){
  const match=pattern.exec(sentence);
  if(!match||/^\s*(?:if|unless|imagine|suppose)\b/iu.test(sentence))continue;
  // "and half-time" alone is too loose: "and" must open the clause.
  if(/^and\b/iu.test(match[0])&&sentence.slice(0,match.index).trim())continue;
  if(ABOUT.test(sentence.slice(0,match.index)))continue;
  if(/\b(?:not|never|n(?:'|’)t|yesterday|last (?:week|season|time|match|game)|earlier)\b/iu.test(sentence))continue;
  return true;
 }
 return false;
}

/** The break or ending these recognised words announce as happening now, if any. The end wins over a break. */
export function breakCue(text:string):BreakCue|undefined{
 if(typeof text!=='string'||!text.trim()||text.length>2000)return;
 if(/^full[- ]?time[.!]?$/iu.test(text.trim())||announced(text,FULL))return 'full';
 if(/^half[- ]?time[.!]?$/iu.test(text.trim())||announced(text,HALF))return 'half';
}

type SpeechExcerpt={text:string;startMs:number;endMs:number};

/** Speech can be split mid-announcement. Join adjacent excerpts only when their source intervals line up. */
export function breakCueIn(current:SpeechExcerpt,previous?:SpeechExcerpt):{kind:BreakCue;split:boolean}|undefined{
 const close=previous&&current.startMs>=previous.startMs&&current.startMs<=previous.endMs+4_000;
 const kind=close?breakCue(previous.text+' '+current.text):breakCue(current.text);
 if(!kind||close&&breakCue(previous.text)===kind&&!breakCue(current.text))return;
 return {kind,split:!!close&&!breakCue(current.text)};
}
