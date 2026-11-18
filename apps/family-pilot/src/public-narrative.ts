import type {CommentaryEntry} from './commentary-room';
import {splitScoreLine} from './score-line';
/** Conservative presentation checks, not a grammar or source-fidelity proof.
 * Words that fail remain available as signed source; never alter quotations. */
const goalCall = /^\s*goal\s*!+\s*$/iu;
const markers = /\[(?:BLANK_AUDIO|NOISE|MUSIC|APPLAUSE|INAUDIBLE|SILENCE)\]|>>|\b(?:undefined|null)\b/iu;
const fragmentStart = /^(?:and|but|or|because|although|while|when|where|which|who|whose|if|unless)\b/iu;
const fragmentEnd = /\b(?:and|or|but|because|with|from|to|the|a|an|of|for|in|on|at|who|which|that)\s*[.!?]+["'”’)]*$/iu;
const repeated = /\b([\p{L}]{2,})(?:\s+\1){2,}\b/iu;

/** An isolated unequivocal call can be shown immediately. Other material needs
 * a complete paragraph with at least two substantive sentences. */
export function readableNarrative(text:string):boolean {
 const value=typeof text==='string'?text.trim():'';
 if(goalCall.test(value))return true;
 if(!value||markers.test(value)||repeated.test(value)||!/[.!?]["'”’)]*$/u.test(value))return false;
 const paragraphs=value.split(/\n\s*\n/u);
 return paragraphs.every(paragraph=>{
  const sentences=paragraph.match(/[^.!?]+[.!?]+["'”’)]*(?=\s|$)/gu)??[];
  if(sentences.length<2||sentences.join('').replace(/\s+/gu,'')!==paragraph.replace(/\s+/gu,''))return false;
  return sentences.every(sentence=>{
   const s=sentence.trim(), words=s.match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu)??[];
   return words.length>=4&&!fragmentStart.test(s)&&!fragmentEnd.test(s)&&!/^\p{Ll}/u.test(s);
  });
 });
}

/** Keep older signed posts and their proof, but do not promote thin copy. */
export function publicCommentary(e:CommentaryEntry):boolean {
 if(e.edited||e.kind==='explainer'||e.withdrawn)return true;
 const body=splitScoreLine(e.text).body;
 if(!readableNarrative(body))return false;
 if(!/^\s*goal\s*!+\s*$/iu.test(body))return true;
 return e.evidence.some(p=>/^\s*goal\s*!+\s*$/iu.test(p.quote))&&!e.evidence.some(p=>/\b(?:replay|replayed|earlier|if|would|could|might|no goal|not a goal|disallowed|offside|under review)\b/iu.test(p.transcript.text));
}
