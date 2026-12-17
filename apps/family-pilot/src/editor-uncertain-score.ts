import {isAffirmativeGoalRuling,isGoalEventCue} from './goal-event-cue';
import {doubledLead,levelResult} from '../clip-caption-evidence.mjs';
import {isFootballChanceOutcome} from '../football-chance-outcome.mjs';
import {isCorrectionCue,MAX_COMMENTARY_WINDOW_MS} from './commentary-window';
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

// Recover a complete action only when the signed utterance consists of a
// direct scoring call followed by the damaged tally. A keyword somewhere in
// a question, a replay, or a longer discussion is insufficient.
const scoringCall = /^(?:goal\s*[-–—!:,]\s*)?(the (home|away) (?:team|side) (?:has|have) (?:just )?scored)(?:\s*[,;]\s*the ball is in the net)?\s*[,;]\s*(?:the (?:home|away) (?:team|side)|they) (?:needs?|leads?) (?:one|two|three|four|five|[1-5]) mill[.!]?$/iu;
// A bare need for another goal does not say whether the side was behind.
const oneMoreCall = /^(?:goal\s*[-–—!:,]\s*)?(the (home|away) (?:team|side) (?:has|have) (?:just )?scored)(?:\s*[,;.]?\s*the ball is in the net)?\s*[,;.]\s*(?:the (?:home|away) (?:team|side)|they) needs? one more[.!]?$/iu;
const relativeScore = /\b(?:pull(?:s|ed)? one back|pull(?:s|ed)? a goal back|reduc(?:e|es|ed) (?:the )?(?:deficit|arrears)|halv(?:e|es|ed) the deficit|equalis(?:e|es|ed)|equaliz(?:e|es|ed)|level(?:s|led)? (?:the score|the match)|draw(?:s|n)? level|trail(?:s|ed|ing)?|(?:is|are|were|was|fell|falls?) behind|come(?:s)? from behind|takes? the lead|took the lead|cut(?:s)? the deficit)\b/iu;
const celebration = /^(?:(the referee points to the cent(?:re|er) circle)[.,;]\s*)?(the (home|away) (?:team|side) celebrates? (?:its|their) goal)[.!]?$/iu;
const retrospective = /\b(?:replay|flashback|yesterday|last (?:season|week|match)|if|unless)\b/iu;
export const goalDecisionPending = (text:string) =>
 deniedGoal.test(text)||/\b(?:VAR|offside|under review|checking|flag (?:is )?up|does(?:n['’]t| not) count)\b/iu.test(text);

const clauses=(s:string)=>(s.match(/[^.!?]+[.!?]+|[^.!?]+$/gu)??[]).map(x=>x.trim());
const normalized=(s:string)=>s.replace(/[.!?]+$/u,'').trim().toLowerCase();

// An attempt to equalise can be a real chance without changing the score.
// Require the result in the cited words AND their full signed context.
export const EQUALISER_NOTE='A chance or a save does not establish an equaliser. Describe the supported play without a goal or score change unless the cited commentary clearly confirms it.';
const levelNoun=/\bequali[sz]er\b/iu;
const scoringNoun=/\b(?:(?:scor(?:e|es|ed)|grabs?|gets?|got|finds?|found|nets?|strikes?|hits?|heads? in|it's|it’s|it is) (?:an?|the) (?:\w+ )?equali[sz]er|equali[sz]er (?:arrives|comes|stands|counts))\b/iu;
const notLevel=/\b(?:chance (?:for|of|to)|opportunity (?:for|to)|almost|nearly|close to|looking for|searching for|trying to|needs?|wants?|seeks?|hopes?|aims?|den(?:y|ies|ied)|prevent(?:s|ed)?|stop(?:s|ped)?|keeps? out|kept out|no|not|never|without|would|might|could|if|unless|should|may|will|earlier|elsewhere|another game|other match|last (?:game|week|season)|replay|on points|on aggregate)\b|n['’]t\b|\?/iu;
const levelDisputed=(line:string)=>goalDecisionPending(line)||/\b(?:disallowed|ruled out|chalked off|overturned)\b/iu.test(line);
function announcesLevel(line:string) {
 return !notLevel.test(line)&&!levelDisputed(line)&&!retrospective.test(line)&&
   (levelResult.test(line)||scoringNoun.test(line)||/\b(?:it['’]s|it is|that['’]s|that is|makes? it|now) (?:one|two|three|four|five)[ -]all\b/iu.test(line));
}
type ResultPost=Pick<EditorPost,'headline'|'text'|'evidence'>;
export function unsupportedEqualiser(post:ResultPost,snapshot:readonly TranscriptEntry[],freshIds?:ReadonlySet<string>){
 if(![post.headline,...clauses(post.text)].some(s=>(levelResult.test(s)||levelNoun.test(s))&&!notLevel.test(s)&&!levelDisputed(s)))return false;
 return !citedResult(post,snapshot,freshIds,announcesLevel);
}

export const GOAL_CHANGE_NOTE='Report the current play. A save or an earlier goal cannot support a new goal. Only say the lead doubled if the cited words confirm that change.';
const recap=/\b(?:previously|before the break|in the (?:first|second) half|looking back|(?:minutes?|hours?|days?|weeks?) ago|back then|had doubled|earlier|elsewhere|yesterday|last (?:\w+day|game|match|week|season|night)|replays?)\b/iu;
const hypothetical=/\b(?:almost|nearly|could|chance (?:of|to)|opportunity to|trying to|seeks? to|fail(?:s|ed)? to|hopes? to|needs? to|looking to|would|might|may|should|can|will|if|unless|no|not|never|den(?:y|ies|ied)|prevent(?:s|ed)?|keeps? out)\b|n['’]t\b|\?/iu;
const liveFinish=/\b(?:scores(?! (?:are|were|remain|stand))|scored|goal for|nets|finds the net|opens? the scoring|takes? the lead|pulls? one back)\b/iu;
const positive=(line:string)=>!hypothetical.test(line)&&!levelDisputed(line);
const announcesDouble=(line:string)=>positive(line)&&doubledLead.test(line);
// Accept a save followed by a genuine finish. A new goal claim cannot be
// smuggled into the retry by dropping the words "doubled the lead".
export function unsupportedGoalChange(post:ResultPost,snapshot:readonly TranscriptEntry[],freshIds?:ReadonlySet<string>){
 const copy=[post.headline,...clauses(post.text)];
 const double=copy.some(announcesDouble);
 if(!double&&(!freshIds||!copy.some(s=>positive(s)&&liveFinish.test(s))))return false;
 // A writer may cite just the first half of a sample. Check the rest of
 // the play even when the save isn't included in the selected words.
 const chance=freshIds&&snapshot.filter(t=>freshIds.has(t.id)&&clauses(t.text).some(isFootballChanceOutcome))
   .sort((a,b)=>b.startMs-a.startMs)[0];
 if(!double&&!chance)return false;
 return !citedResult(post,snapshot,freshIds,s=>positive(s)&&(!freshIds||!recap.test(s))&&
   (doubledLead.test(s)||!double&&(liveFinish.test(s)||isGoalEventCue(s)||announcesLevel(s)||isAffirmativeGoalRuling(s))),chance);
}

function citedResult(post:ResultPost,snapshot:readonly TranscriptEntry[],freshIds:ReadonlySet<string>|undefined,
 announces:(line:string)=>boolean,chance?:TranscriptEntry){
 // A live call must concern the current play. A round-up can cite earlier passages.
 return post.evidence.some(e=>{
  if(freshIds&&!freshIds.has(e.id))return false;
  const entry=snapshot.find(t=>t.id===e.id&&t.revision===e.revision);
  if(!entry||!e.quote||!entry.text.includes(e.quote)||levelDisputed(entry.text))return false;
  if(chance&&entry.endMs<=chance.startMs)return false;
  const signed=clauses(entry.text);
  // Save then finish is a rebound. Finish then save needs a new call.
  const current=entry===chance?signed.slice(signed.map(isFootballChanceOutcome).lastIndexOf(true)):signed;
  // Compare the decision to the cited call, not the writer's batch boundary.
  // A later or simultaneous flag still prevents publishing a live result.
  if(freshIds&&snapshot.some(t=>freshIds.has(t.id)&&levelDisputed(t.text)&&
    !(t.startMs<entry.startMs&&t.endMs<=entry.startMs)))return false;
  const recentFlag=snapshot.some(t=>t!==entry&&t.startMs<entry.startMs&&
    entry.startMs-t.endMs<=MAX_COMMENTARY_WINDOW_MS&&levelDisputed(t.text));
  if(recentFlag&&!signed.some(s=>isAffirmativeGoalRuling(s)&&e.quote.includes(s)))return false;
  return clauses(e.quote).some(q=>announces(q)&&current.some(s=>s.includes(q)&&announces(s)));
 });
}

function infersScorePosition(post:EditorPost) {
 const quoted=post.evidence.flatMap(e=>clauses(e.quote)).map(normalized);
 return [post.headline,...clauses(post.text)].some(s=>relativeScore.test(s)&&!quoted.includes(normalized(s)));
}

function groundedScoringCall(post: EditorPost, snapshot: TranscriptEntry[], freshIds: Set<string>, callPattern = scoringCall) {
 if (post.kind !== 'key-moment' || snapshot.some(t => retrospective.test(t.text) || goalDecisionPending(t.text))) return;
 const latest = snapshot.at(-1);
 if (!latest || !freshIds.has(latest.id)) return;
 const citation = (t: TranscriptEntry) => post.evidence.find(e => e.id === t.id && e.revision === t.revision)?.quote;

 // Treat a celebration as follow-up only to the immediately preceding call
 // from this source. An old scoring call cannot turn an unrelated post into news.
 const reaction = celebration.exec(latest.text);
 const call = reaction ? snapshot.at(-2) : latest;
 if (!call || (reaction && (latest.startMs < call.endMs || latest.startMs - call.endMs > MAX_COMMENTARY_WINDOW_MS))) return;
 const scored = callPattern.exec(call.text);
 if (!scored || !citation(call)?.includes(scored[1])) return;
 const side = scored[2].toLowerCase();
 const team = side === 'home' ? 'Home team' : 'Away team';
 if (!reaction) return {headline: team + ' scores', text: 'The ' + team.toLowerCase() + ' has scored.'};

 const words = citation(latest);
 if (reaction[3].toLowerCase() !== side || !words?.includes(reaction[2])) return;
 const restart = reaction[1] && words.includes(reaction[1]) ? ' The referee points to the centre circle.' : '';
 return {headline: team + ' celebrates its goal', text: 'The ' + team.toLowerCase() + ' celebrates its goal.' + restart};
}

/** Protect reader-facing copy; signed source transcript remains untouched. */
export function protectUncertainScore(post:EditorPost,profile:EditorProfile,snapshot:TranscriptEntry[],freshIds:Set<string>):{post:EditorPost;guarded:boolean;recoveredGoal?:boolean} {
 const cited=post.evidence.map(e=>snapshot.find(t=>t.id===e.id&&t.revision===e.revision)?.text??e.quote);
 if(profile!=='football'||!post.text)return {post,guarded:false};
 // Restrict recovery to an unsupported relationship in reader-facing copy.
 // Literal 'needs one more' and signed score relationships remain intact.
 const ambiguous = cited.some(s=>oneMoreCall.test(s));
 // Only complete, cited sentences can support a score relationship. A word
 // elsewhere in a full transcript may describe a different side or action.
 if(ambiguous && infersScorePosition(post)){
  const confirmed=groundedScoringCall(post,snapshot,freshIds,oneMoreCall);
  if(confirmed)return {guarded:true,recoveredGoal:true,post:{...post,...confirmed}};
  // Without a cited direct call, do not manufacture a goal to replace it.
  const pending=snapshot.some(t=>goalDecisionPending(t.text));
  const citedScorers=new Set(post.evidence.flatMap(e=>{
   const entry=snapshot.find(t=>t.id===e.id&&t.revision===e.revision);
   const call=entry&&oneMoreCall.exec(entry.text);
   return call&&e.quote.includes(call[1])?[call[2].toLowerCase()]:[];
  }));
  const unsafeSentence=(sentence:string)=>{
   if(relativeScore.test(sentence))return true;
   if(!goalClaim.test(sentence))return false;
   if(confirmedDenial(sentence)&&post.evidence.some(e=>sentences(e.quote).includes(sentence)))return false;
   const side=/^(?:the )?(home|away) (?:team|side) (?:has |have )?scored[.!]?$/iu.exec(sentence)?.[1].toLowerCase();
   return pending||!side||!citedScorers.has(side);
  };
  // Never splice a quotation: omit it whole when a pending decision makes
  // its affirmative goal unsafe, otherwise keep its exact contiguous text.
  const text=post.kind==='quote' ? (pending&&goalClaim.test(post.text)?'':post.text) : clauses(post.text).filter(s=>!unsafeSentence(s)).join(' ');
  return {guarded:true,post:{...post,headline:unsafeSentence(post.headline)?'From the commentary':post.headline,text}};
 }
 if(!cited.some(s=>uncertainScore.test(s)))return {post,guarded:false};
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
 // This exact class of compound recognition has a usable outcome but no
 // reliable tally. Keep only what its signed clauses support on both surfaces.
 const confirmed=groundedScoringCall(post,snapshot,freshIds);
 if(confirmed)return {guarded:true,recoveredGoal:true,post:{...post,...confirmed}};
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

// A transcription can split one surname into two people's names. A goal
// said to matter to both of them doesn't identify the player who scored.
// Check the full cited passage for that ambiguity, even when the quote
// selected by the writer stops just before the conjunction.
export const SCORER_NOTE='The call mentions two names together. Omit the scorer and personal statistics unless a separate cited clause identifies the finisher.';
const jointCredit=/\bgoal\s+for\s+([\p{L}’'-]+)\s+(?:[\p{L}’'-]+\s+)?and\s+([\p{L}’'-]+)/giu;
const commonWord=/^(?:a|an|the|their|this|that|in|it|it['’]s|there|then|what|now|i|we|you|she|he|they|both|his|her|him|them|us|so|here|one|another|two)$/iu;
const keyWord=(word:string)=>word.toLowerCase().replace(/['’]s$/u,'');
const subject=/\b([\p{Lu}][\p{L}’'-]+(?:\s+[\p{Lu}][\p{L}’'-]+)?)\s+(?:(?:has |just |has just )?(?:scores?|scored|finishes|finished|nets|netted|taps in|tapped in)|(?:getting|gets|got) on the end)\b/gu;
// A name in a report can belong to the player who crossed or celebrated.
// Require a scoring construction before treating it as individual credit.
const personalClaims=[
 /\b(?:[Gg]oals? (?:for|by)|[Ss]corer (?:was|is)|[Cc]redited to)\s+([\p{Lu}][\p{L}’'-]+(?:\s+[\p{Lu}][\p{L}’'-]+)?)/gu,
 /\b([\p{Lu}][\p{L}’'-]+(?:\s+[\p{Lu}][\p{L}’'-]+)?)(?:['’]s|\s+(?:has|gets|got|claims|claimed|bags|bagged|adds|added))\s+(?:(?:his|her|their|a|another|the|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|only|opening|winning|equalising|equalizing|late|early|\d+(?:st|nd|rd|th)?)\s+){0,3}(?:goals?|brace|hat-trick|equaliser|equalizer|winner|opener|finish|tap-in)\b/gu,
 /\b([\p{Lu}][\p{L}’'-]+(?:\s+[\p{Lu}][\p{L}’'-]+)?)\s+(?:ends?|ended|breaks?|broke)\s+(?:(?:his|her|their|a|the)\s+)?(?:goal|scoring) drought\b/gu,
];
const namedFinish=/\b([\p{L}’'-]+(?:\s+(?!(?:has|just|then)\b)[\p{L}’'-]+)?)\s+(?:has )?(?:(?:just|then) )?(scores|scored|nets|netted|taps in|tapped in|finishes|finished)\b/giu;
// “Finished off” could introduce either “the move” or “target”. Require a
// complete scoring phrase in both the full clause and the quoted passage.
const scoringFinish=/^ (?:(?:off )?(?:the move|the chance)|(?:from (?:the|a) (?:cross|corner|pass|cut-?back))|(?:into (?:the )?(?:(?:top|bottom|far|near) )?(?:corner|net))|past the (?:goal)?keeper)(?=[.!]*$)/iu;
const unsuccessfulAttempt=/\b(?:off[ -]target|side[ -]netting|over the bar|wide of|miss(?:es|ed)?|denied|sav(?:es|ed)|blocked|cleared|ruled out|doesn['’]t count)\b/iu;
export function unsupportedJointScorer(post:{headline:string;text:string;evidence:readonly {id:string;revision:number;quote:string}[]},snapshot:readonly TranscriptEntry[]):boolean{
 const paired=new Set<string>();
 for(const e of post.evidence){
  const full=snapshot.find(t=>t.id===e.id&&t.revision===e.revision)?.text??e.quote;
  for(const [,left,right] of full.matchAll(jointCredit)){
   if(commonWord.test(left)||commonWord.test(right))continue;
   paired.add(keyWord(left));paired.add(keyWord(right));
  }
 }
 if(!paired.size)return false;
 const copy=post.headline+'\n'+post.text;
 const claimed=new Set<string>();
 for(const pattern of [subject,...personalClaims])for(const [,who] of copy.matchAll(pattern)){
  if(pattern!==subject&&!who.split(/\s+/u).some(word=>paired.has(keyWord(word))))continue;
  if(!/^(?:the |home |away |visitors|hosts|they\b|we\b|he\b|she\b|it\b)/iu.test(who)){
   const words=who.split(/\s+/u).map(keyWord);
   claimed.add(words.at(-1)!);
   for(const name of words)if(paired.has(name))claimed.add(name);
  }
 }
 if(!claimed.size)return false;
 for(const e of post.evidence){
  const full=snapshot.find(t=>t.id===e.id&&t.revision===e.revision)?.text??e.quote;
  for(const clause of clauses(full)){
   if(conditional.test(clause)||retrospective.test(clause)||goalDecisionPending(clause)||clause.includes('?'))continue;
   if(unsuccessfulAttempt.test(clause))continue;
   for(const match of clause.matchAll(namedFinish)){
    const [call,who,verb]=match;
    const detail=/^finish/iu.test(verb)?scoringFinish.exec(clause.slice(match.index+call.length))?.[0]:'';
    if(detail===undefined||!e.quote.includes(call+detail))continue;
    for(const word of who.split(/\s+/u))claimed.delete(keyWord(word));
   }
  }
 }
 return claimed.size>0;
}
