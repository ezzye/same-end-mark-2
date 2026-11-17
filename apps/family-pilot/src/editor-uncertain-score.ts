import {isGoalEventCue} from './goal-event-cue';
import {isCorrectionCue} from './commentary-window';
import type {EditorPost,EditorProfile} from './commentary-contract';
import type {TranscriptEntry} from './transcript-room';

// A narrow score-shaped recognition error. Case matters for the name Mill.
const uncertainScore = /\b(?:needs?|leads?)\s+(?:one|two|three|four|five|1|2|3|4|5)\s+mill\b/u;
const damagedCopy = /\b(?:needs?|leads?)\s+(?:(?:a|one|two|three|four|five|1|2|3|4|5)\s+)?mill\b/u;
const scoreClaim = /\b\d+\s*[-–:]\s*\d+\b|\b(?:one|two|three|four|five)\s*[-– ]\s*(?:nil|zero|one|two|three|four|five)\b/iu;
const deniedGoal = /\b(?:no goal|not a goal)\b|\b(?:the )?goal\s+(?:is |was |has been )?(?:disallowed|overturned|chalked off|ruled out)\b|\b(?:disallowed|overturned|chalked off|ruled out)\s+(?:the )?goal\b|\b(?:not|never|did not|didn't)\s+(?:actually\s+)?scor(?:e|ed)\b/iu;
const conditional = /\b(?:if|unless|could|would|might|may)\b/iu;
const confirmedDenial=(s:string)=>deniedGoal.test(s)&&!conditional.test(s);
const goalClaim = /\b(?:goal|scor(?:e|es|ed)|ball (?:is |in )?(?:in )?the net)\b/iu;
const unsafe=(s:string)=>damagedCopy.test(s)||scoreClaim.test(s);
const sentences=(s:string)=>(s.match(/[^.!?]+[.!?]+/gu)??[]).map(x=>x.trim());

/** Protect reader-facing copy; signed source transcript remains untouched. */
export function protectUncertainScore(post:EditorPost,profile:EditorProfile,snapshot:TranscriptEntry[],freshIds:Set<string>):{post:EditorPost;guarded:boolean} {
 const cited=post.evidence.map(e=>snapshot.find(t=>t.id===e.id&&t.revision===e.revision)?.text??e.quote);
 if(profile!=='football'||!post.text||!cited.some(s=>uncertainScore.test(s)))return {post,guarded:false};
 const denied=post.kind==='correction'||cited.some(s=>sentences(s).some(confirmedDenial)||isCorrectionCue(s));
 const fresh=post.evidence.filter(e=>freshIds.has(e.id));
 const quoted=fresh.flatMap(e=>sentences(e.quote));
 const goal=quoted.find(s=>!unsafe(s)&&!conditional.test(s)&&!/\breplay\b/iu.test(s)&&isGoalEventCue(s));
 if(denied){
  // Cite an exact, complete correction from the same signed source, even if
  // the provider selected only an earlier fragment of that source.
  for(const e of fresh){
   const source=snapshot.find(t=>t.id===e.id&&t.revision===e.revision);
   const correction=sentences(source?.text??e.quote).find(s=>
    confirmedDenial(s)&&!unsafe(s)&&s.length<=120&&new TextEncoder().encode(s).length<=160);
   if(correction){
    const evidence=post.evidence.map(x=>x===e?{...x,quote:correction}:x);
    return {guarded:true,post:{...post,kind:'correction',headline:'Correction',significance:3,text:correction,evidence}};
   }
  }
  return {guarded:true,post:{...post,text:''}};
 }
 const unsupportedGoal=!goal&&(goalClaim.test(post.text)||goalClaim.test(post.headline));
 if(!unsafe(post.text)&&!unsafe(post.headline)&&!unsupportedGoal)return {post,guarded:false};
 const safeCopy=post.text.split(/\n\s*\n/u).map(paragraph=>{
  const parts=paragraph.match(/[^.!?]+[.!?]+|[^.!?]+$/gu)??[];
  return parts.map(s=>s.trim()).filter(s=>s&&!unsafe(s)&&!(unsupportedGoal&&goalClaim.test(s))).join(' ');
 }).filter(Boolean).join('\n\n');
 // A quote must remain one contiguous verbatim passage from its source.
 // Joining safe sentences across a removed clause would fabricate a quote.
 const text=post.kind==='quote'
  ? quoted.find(s=>post.text.includes(s)&&!unsafe(s)&&!(unsupportedGoal&&goalClaim.test(s)))??''
  : safeCopy||goal||'';
 return {guarded:true,post:{...post,headline:unsafe(post.headline)||unsupportedGoal?'From the commentary':post.headline,text}};
}
