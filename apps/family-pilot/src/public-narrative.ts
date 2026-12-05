import {isHotTake} from '../hot-take.mjs';
import type {CommentaryEntry} from './commentary-room';
import {splitScoreLine} from './score-line';
import {isVerbatimPost} from './editor-own-words';
/** Conservative presentation checks, not a grammar or source-fidelity proof.
 * Words that fail remain available as signed source; never alter quotations. */
const goalCall = /^\s*goal\s*!+\s*$/iu;
const markers = /\[(?:BLANK_AUDIO|NOISE|MUSIC|APPLAUSE|INAUDIBLE|SILENCE)\]|>>|\b(?:undefined|null)\b/iu;
const fragmentStart = /^(?:and|but|or|where|which|who|whose)\b/iu;
const dependentStart = /^(?:because|although|while|when|if|unless)\b/iu;
// Narrow patterns for common ASR noun phrases, not a general grammar parser.
const nounPhrase = /^(?:the|a|an)\s+(?:(?:near|far|home|away|loose|long|high|low|new|first|last|next|quick)\s+){0,3}(?:ball|cross|shot|pass|chance|save|kick|header|player|team|side)\s+(?:from|into|towards?|at|on|in|near|over|through|behind|across|down|up|with|for)\b/iu;
const finiteCue = /\b(?:is|are|was|were|has|have|had|does|did|can|will|would|could|may|might|must|comes?|came|goes|went|reaches?|reached|finds?|found|arrives?|arrived|falls?|fell|runs?|ran|moves?|moved|gets?|got|leads?|led|wins?|won|scores?|scored|clears?|cleared|heads?|headed|sends?|sent|takes?|took|puts?|put|bounces?|bounced|rolls?|rolled|flies|flew|passes|passed|lands?|landed)\b/iu;
const fragmentEnd = /\b(?:and|or|but|because|with|from|to|the|a|an|of|for|in|on|at|who|which|that)\s*[.!?]+["'”’)]*$/iu;
const repeated = /\b([\p{L}]{2,})(?:\s+\1){2,}\b/iu;

/** An isolated unequivocal call can be shown immediately. Other material needs
 * a complete paragraph with at least two substantive sentences. */
export function readableNarrative(text:string):boolean {
 return readablePassage(text,2);
}

/** A clip supplies the surrounding action; one complete recognised sentence can accompany it. */
export function readableProgrammeExcerpt(text:string):boolean {
 return readablePassage(text,1);
}

/** A correction may begin with the speaker's standalone label. Keep its
 * signed wording and check the actual correction for a complete sentence. */
export function readableCorrection(text:string):boolean {
 return readableProgrammeExcerpt(text.replace(/^(?:Correction|Clarification|Retraction)[.!]\s+/iu,''));
}


/** A report is several paragraphs of written prose, not repaired recognition, so ordinary English that the fragment
 * checks would refuse (a sentence opening with Where, or ending on a preposition) is allowed. It still has to be
 * whole: paragraphs of two or more finished sentences, with no recognition markers or stuck words (ADR-114). */
export function readableReport(text:string,minimumSentences=2):boolean {
 const value=typeof text==='string'?text.trim():'';
 if(!value||markers.test(value)||repeated.test(value))return false;
 return value.split(/\n\s*\n/u).every(paragraph=>{
  const p=paragraph.trim().replace(/\b(?:Mr|Mrs|Ms|Dr|Prof|St|vs)\./giu,m=>m.slice(0,-1)+'\uE000');
  const sentences=p.match(/[^.!?]+[.!?]+["'”’)]*(?=\s|$)/gu)??[];
  if(sentences.length<minimumSentences||sentences.join('').replace(/\s+/gu,'')!==p.replace(/\s+/gu,''))return false;
  return sentences.every(sentence=>{const s=sentence.trim();return (s.match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu)??[]).length>=3&&/^["'“‘(]?[\p{Lu}\p{N}]/u.test(s)});
 });
}

function readablePassage(text:string,minimumSentences:number):boolean {
 const value=typeof text==='string'?text.trim():'';
 if(goalCall.test(value))return true;
 if(!value||markers.test(value)||repeated.test(value)||!/[.!?]["'”’)]*$/u.test(value))return false;
 const paragraphs=value.split(/\n\s*\n/u).map(p=>p.replace(/\b(?:Mr|Mrs|Ms|Dr|Prof|St|vs)\./giu,m=>m.slice(0,-1)+'\uE000'));
 return paragraphs.every(paragraph=>{
  const sentences=paragraph.match(/[^.!?]+[.!?]+["'”’)]*(?=\s|$)/gu)??[];
  if(sentences.length<minimumSentences||sentences.join('').replace(/\s+/gu,'')!==paragraph.replace(/\s+/gu,''))return false;
  return sentences.every(sentence=>{
   const s=sentence.trim(), words=s.match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu)??[];
   const dependentWithoutMain=dependentStart.test(s)&&(!s.includes(',')||(s.slice(s.indexOf(',')+1).match(/[\p{L}\p{N}]+/gu)??[]).length<3);
   return words.length>=4&&!fragmentStart.test(s)&&!dependentWithoutMain&&!(nounPhrase.test(s)&&!finiteCue.test(s))&&!fragmentEnd.test(s)&&!/^\p{Ll}/u.test(s);
  });
 });
}

/** Compatible peers may still send signed quote posts or extractive updates. */
const reportingCache=new WeakMap<CommentaryEntry,boolean>();
export function reportingCommentary(entry:CommentaryEntry):boolean {
 if(entry.withdrawn)return true;
 const cached=reportingCache.get(entry);if(cached!==undefined)return cached;
 const evidence=entry.evidence.map(({transcript,quote})=>({id:transcript.id,revision:transcript.revision,quote}));
 const reporting=!isVerbatimPost({...entry,evidence},entry.evidence.map(({transcript})=>transcript));
 reportingCache.set(entry,reporting);
 return reporting;
}

/** Keep older signed posts and their proof, but do not promote thin copy. */
export function publicCommentary(e:CommentaryEntry):boolean {
 if(e.edited||e.kind==='explainer'||e.withdrawn)return true;
 if(isHotTake(e))return readableProgrammeExcerpt(e.text);
 // Dialogue may be a short question, or one transport piece of a longer
 // exchange. Its signed source, rather than a sports prose heuristic, is the check.
 if(e.kind==='quote'&&(e.version==='semk2-commentary/4'||e.headline==='From the scene'))return e.evidence.some(p=>p.transcript.text.includes(e.text));
 const body=splitScoreLine(e.text).body;
 if(e.kind==='correction')return readableCorrection(body);
 const singleSentence=e.version==='semk2-commentary/4'&&e.profile==='drama';
 // The Editor's own long form: a report that has replaced its held place, or a recap.
 if(e.kind==='recap'&&readableReport(body,e.updated?1:2))return true;
 if(!(singleSentence?readableProgrammeExcerpt(body):readableNarrative(body)))return false;
 if(!/^\s*goal\s*!+\s*$/iu.test(body))return true;
 return e.evidence.some(p=>/^\s*goal\s*!+\s*$/iu.test(p.quote))&&!e.evidence.some(p=>/\b(?:replay|replayed|earlier|if|would|could|might|no goal|not a goal|disallowed|offside|under review)\b/iu.test(p.transcript.text));
}

export function commentaryPublishable(entry:CommentaryEntry,state:'current'|'unknown'|'stale', reportingOnly=false):boolean {
 return !entry.withdrawn&&state!=='stale'&&(!reportingOnly||reportingCommentary(entry))&&publicCommentary(entry);
}
