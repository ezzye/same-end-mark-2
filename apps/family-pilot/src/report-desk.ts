import {REPORT_LIMITS,REPORT_PLACEHOLDER,anchorQuote,cleanAnswer,cleanQuestion,validateReportContext,validateReportInput,validateReportResult} from '../report-contract.mjs';
import {transcriptNeedsReview} from '../speech-concern.mjs';
import {breakCue,breakCueIn,type BreakCue} from './break-cue';
import {randomKey} from './authority';
import type {EditorPost,EditorProfile} from './commentary-contract';
import {isSharerEditorAdvertising} from './editor-ad-policy';
import {SCORER_NOTE,unsupportedJointScorer,EQUALISER_NOTE,unsupportedEqualiser,GOAL_CHANGE_NOTE,unsupportedGoalChange} from './editor-uncertain-score';
import {isVerbatimPost} from './editor-own-words';
import {readableReport} from './public-narrative';
import type {TranscriptEntry} from './transcript-room';

/** When the room files a report, and how long it may take. Times are in milliseconds. */
export const REPORT_PACING=Object.freeze({
 /** Spoken words a report needs before it is worth writing. */
 minWords:220,
 /** The first report follows the start of speech by at least this long. */
 firstAfterMs:90_000,
 /** Later reports are at least this far apart. */
 everyMs:240_000,
 /** One attempt may take this long; a report gets two attempts. */
 attemptMs:22_000,
 /** A held place is given up after this long, whatever happened. */
 giveUpMs:75_000,
 /** The room asks its viewers a question at most this often. */
 questionEveryMs:300_000,
 /** A summary is asked for this long after the break or the end is announced, so the summing-up is heard (ADR-130). */
 summarySettleMs:35_000,
 /** Spoken words a summary needs in its closing minutes. The moments already reported carry the rest. */
 summaryMinWords:40,
 /** An announced break with too little said around it is forgotten after this long. */
 summaryGiveUpMs:150_000,
 summaryRetryMs:15_000,
 /** With no break or ending announced, a round-up of the moments so far is written after this long. 0: never (ADR-130). */
 summaryAfterMs:0,
 /** With no moments to round up, the timed check comes round again after this long. */
 summaryRecheckMs:300_000,
 /** A break announced this soon after a timed round-up is the same period: it is confirmed, not summarised again. */
 summaryConfirmMs:900_000,
});
/** half and full are announced by the speakers. so-far is the timed round-up when nothing was announced. */
export type SummaryKind=BreakCue|'so-far';
/** paced: a report every few minutes (ADR-114). breaks: one summary when a break is announced and one at the end (ADR-130). never: none. */
export type ReportTiming='paced'|'breaks'|'never';

type Evidence={id:string;revision:number;quote:string};
type Report={headline:string;text:string;evidence:Evidence[];model:EditorPost['model'];question?:string};
export type ReportBackground={title?:string;profile:EditorProfile;names:readonly string[];story:readonly {headline:string;text:string}[]};
export type ReportDeskContext={
 roomId:string;sourceKey:string;
 current:()=>boolean;
 /** True while the programme's speech is being written up. */
 active:()=>boolean;
 transcripts:()=>TranscriptEntry[];
 transcriptVersion?:()=>number;
 request:(body:unknown,signal:AbortSignal,current:()=>boolean)=>Promise<unknown>;
 /** Sign and send the post that keeps the report's place. Resolves to its id, or nothing if it could not be placed. */
 hold:(post:EditorPost,snapshot:TranscriptEntry[],current:()=>boolean)=>Promise<string|undefined>;
 /** Replace the held place with the finished report. */
 fill:(id:string,post:EditorPost,snapshot:TranscriptEntry[],current:()=>boolean)=>Promise<boolean>;
 /** Give the place up: nothing will be written there. */
 abandon:(id:string)=>Promise<unknown>;
 /** Places held by an earlier session of this room that were never filled. */
 orphans:()=>string[];
 /** With a summary kind: the moments reported since the last summary, oldest first, in place of the latest posts. */
 background:(summary?:SummaryKind)=>ReportBackground;
 /** When reports are written. Left out: paced. */
 timing?:()=>ReportTiming;
 /** True when the writer accepts `summary` (the coordinator says so). Without it a summary is asked for as an ordinary report. */
 summaries?:()=>boolean;
 publishedSummaries?:()=>Iterable<BreakCue>;
 football?:()=>boolean;
 /** What viewers said in reply to the room's questions, newest last. */
 answers:()=>{question:string;answer:string}[];
 /** Put a question to the room's chat. */
 ask:(question:string)=>void;
 status?:(text:string)=>void;
 now?:()=>number;
 /** Checks may shorten the waits. */
 pacing?:Partial<typeof REPORT_PACING>;
};

const words=(text:string)=>text.trim().split(/\s+/u).filter(Boolean).length;
const clip=(text:string,max:number)=>{const value=text.replace(/\s+/gu,' ').trim();return value.length<=max?value:value.slice(0,max-1).trimEnd()+'…'};
const cleanLine=(text:unknown,max:number)=>typeof text==='string'&&text.trim()&&!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(text)?clip(text,max):'';

/** The most recent excerpts that fit one report: in order, within the span, and small enough to send. */
export function reportWindow(fresh:readonly TranscriptEntry[]):TranscriptEntry[] {
 const sorted=[...fresh].sort((a,b)=>a.startMs-b.startMs||a.endMs-b.endMs),latest=sorted.at(-1);
 if(!latest)return [];
 const kept:TranscriptEntry[]=[];let text=0,body=0;
 for(let i=sorted.length-1;i>=0&&kept.length<REPORT_LIMITS.excerpts;i--){
  const t=sorted[i],size=new TextEncoder().encode(t.text).length,frame=new TextEncoder().encode(JSON.stringify(t)).length;
  if(latest.endMs-t.startMs>REPORT_LIMITS.windowMs||text+size>REPORT_LIMITS.textBytes||body+frame>REPORT_LIMITS.bodyBytes-REPORT_LIMITS.contextBytes-600)break;
  kept.unshift(t);text+=size;body+=frame;
 }
 return kept;
}

/** The context sent with one report: bounded, and never anything the contract would refuse. */
export function reportContext(background:ReportBackground,answers:readonly {question:string;answer:string}[],asked:readonly string[],revise?:readonly string[],summary?:SummaryKind){
 const title=cleanLine(background.title,REPORT_LIMITS.titleChars);
 const names=[...new Set(background.names.map(n=>cleanLine(n,REPORT_LIMITS.nameChars)).filter(Boolean))].slice(0,REPORT_LIMITS.names);
 const story=background.story.slice(-(summary?REPORT_LIMITS.summaryStory:REPORT_LIMITS.story)).map(p=>({headline:cleanLine(p.headline,REPORT_LIMITS.headlineChars),text:clip(p.text,REPORT_LIMITS.storyChars)}));
 const context={profile:background.profile,...(summary?{summary}:{}),...(title?{title}:{}),names,story,
  answers:answers.filter(a=>cleanQuestion(a.question)===a.question&&!!a.answer&&cleanAnswer(a.answer)===a.answer).slice(-REPORT_LIMITS.answers),
  asked:asked.filter(q=>cleanQuestion(q)===q).slice(-REPORT_LIMITS.asked),...(revise?.length?{revise:revise.slice(0,REPORT_LIMITS.revise).map(n=>clip(n,REPORT_LIMITS.reviseChars))}:{})};
 for(;;){
  try{return validateReportContext(context)}catch(error){
   // A summary is written from the story, so its names give way first.
   if(summary&&context.names.length)context.names.pop();
   else if(context.story.length)context.story.shift();
   else if(context.names.length)context.names.pop();
   else throw error;
  }
 }
}

// The title may say “replay” even during the first half. Wall-clock offsets,
// listing text, previous summaries and questions do not establish match time.
export function footballTimingFaults(copy:string,quotes:readonly string[],summary?:SummaryKind){
 const faults:string[]=[];
 const finalClaim=/\b(?:the (?:result|win|draw|defeat) (?:leaves|puts|moves|takes|means|lifted|left)|(?:the )?(?:game|match) (?:ended|finished|ends|finishes|is over|has (?:ended|finished))|final (?:score|result)|full[- ]?time (?:result|score|summary|report)|at (?:the )?final whistle|ran out \w+ winners|secured (?:a|the) (?:win|victory))\b/i;
 const phaseClaim=/\b(?:second[- ]half|after (?:the )?(?:interval|break|restart)|since half[- ]?time)\b/i;
 // A quoted preview, a negation and a different match are not announcements.
 const elsewhere=/\b(?:another|other|previous|last|earlier|reverse) (?:match|game|fixture|ground|season|meeting|week|time|stadium)\b|\b(?:yesterday|replay|elsewhere|tomorrow)\b/i;
 const prospective=/\b(?:would|might|could|if|will|should|can|must|need(?:s)? to|have to|has to|looking (?:ahead|forward)|to come|coming up|still to play)\b/i;
 const uncertain=/\b(?:before|until|never|not|yet|nearly)\b|n['’]t\b/i;
 const speech=quotes.flatMap(q=>q.match(/[^.!?;\n]+\??/gu)??[]).filter(s=>!elsewhere.test(s)&&!s.endsWith('?'));
 const relevant=speech.filter(s=>!prospective.test(s)&&!uncertain.test(s));
 const underway=/\b(?:in(?:to)? (?:the |this )?second[- ]half|second[- ]half (?:(?:is |has |now )?(?:under ?way|started|begun)|goal|equaliser|winner)|(?:scored|scores|struck|equalised|equalises|took the lead) (?:after (?:the )?(?:interval|break|restart)|since half[- ]?time))\b/i;
 // A prediction can support another prediction, never an announcement. Check
 // headline and clauses separately so a preview cannot excuse a later claim.
 const preview=(s:string)=>{
  if(!phaseClaim.test(s)||!prospective.test(s)||uncertain.test(s))return false;
  if(/\b(?:would|might|could|should|must) have (?:had|been|done|got|won|lost|seen|made|taken|put|gone|[a-z]+ed)\b/i.test(s))return false;
  if(/\b(?:since half[- ]?time|scored|struck|equalised|took|arrived|already|was|were|began|started|begun|under ?way|has been|have been|came|followed|witnessed|meant)\b/i.test(s))return false;
  return s.search(prospective)<s.search(phaseClaim)||
   /^\s*(?:after (?:the )?(?:interval|break|restart)|in (?:the )?second[- ]half)\b/i.test(s)||
   /\bsecond[- ]half (?:\w+ )?(?:would|might|could|will|should|can|must)\b/i.test(s);
 };
 const previewCited=speech.some(preview);
 const assertsPlay=copy.split(/[.!?;\n]+|\b(?:but|and|yet|while)\b/i).some(part=>
  phaseClaim.test(part)&&!(previewCited&&preview(part)));
 if(assertsPlay&&(summary==='half'||!relevant.some(s=>underway.test(s))))
  faults.push('The cited speech does not establish the second half. Remove that timing and describe just the supported play.');
 // The summary itself tells the room that play ended, even if the writer
 // supplies a headline without a result and retells only early chances.
 if(summary==='full'||finalClaim.test(copy)){
  const standings=/\b(?:on points|in the table|in the league|(?:top|bottom) of the table|points (?:clear|behind|ahead)|relegation (?:zone|places))\b/i;
  const tied=/\b(?:level|tied|equal) on points\b/i;
  const draw=/\b(?:ended|finished|ends|finishes) (?:all square|level|in a draw)\b/i;
  const levelScore=/\b(?:all square|(?:finished|ended) level|(?:one|two|three|four|five|a|[1-9]) goals? each|([0-9]+)[-–]\1|(?:ended|ends|finished|finishes) in a draw|(?:it['’]s|it is|that['’]s|that is) a draw)\b|^\s*(?:a )?draw(?: here)?\s*$/i;
  const earlierOrUnsettled=/\b(?:at (?:the )?break|half[- ]?time|first half|earlier|possible|possibly|likely|predicted|perhaps|chance of|hoping|wanted|was|were|looked)\b/i;
  const stillOpen=/\b(?:could|might|may|can) (?:still )?(?:draw|win|lose) (?:this|it|the (?:game|match))\b|\b(?:a draw|victory|a win) (?:is|remains) (?:still )?possible\b/i;
  if(summary==='half'||!speech.some(s=>breakCue(s,true)==='full'))
   faults.push('No final whistle is established. Do not claim a result or the effect of that result on the table.');
  else if(summary==='full'&&stillOpen.test(copy))
   faults.push('The closing report still forecasts an outcome. Remove the prediction.');
  else if(draw.test(copy)&&!relevant.some(s=>!earlierOrUnsettled.test(s.replace(/\bfinal score was\b/i,'final score'))&&levelScore.test(s)))
   faults.push('A whistle alone does not establish a draw. Remove the unsupported result.');
  else if(standings.test(copy)&&!relevant.some(s=>tied.test(copy)?tied.test(s):standings.test(s)))
   faults.push('The cited speech does not give the effect of the result on the table. Remove that claim.');
 }
 return faults;
}

/** Why a returned report cannot go to the room as it stands, as notes for one more attempt. */
export function reportFaults(report:{headline:string;text:string;evidence:readonly Evidence[]},snapshot:readonly TranscriptEntry[],summary?:SummaryKind):string[] {
 const faults:string[]=[];
 if(!summary&&report.text.length<REPORT_LIMITS.minChars)faults.push('Too short: write three or four full paragraphs about these minutes.');
 if(!readableReport(report.text,summary?1:2))faults.push(summary?'Use complete sentences.':'Each paragraph needs two or more finished sentences, each starting with a capital letter and ending with a full stop.');
 if(isVerbatimPost({kind:'recap',headline:report.headline,text:report.text,evidence:report.evidence},snapshot))faults.push('Do not copy the speakers’ words: tell it in your own words.');
 return faults;
}

/** The report desk. It runs beside the live desk and never waits for it: when enough has been said it puts a
 * signed place-holder in the feed at once, asks for the report in the background, and replaces the place-holder
 * when the report arrives. Media and short posts carry on meanwhile. A place that cannot be filled is given up. */
export function createReportDesk(){
 let ctx:ReportDeskContext|undefined,enabled=false,generation=0,timer:ReturnType<typeof setTimeout>|undefined;
 let observedVersion:number|undefined,observedActive:boolean|undefined;
 let busy=false,firstHeardAt:number|undefined,lastOpenedAt:number|undefined,lastQuestionAt=-Infinity,abort:AbortController|undefined;
 const observed=new Map<string,string>(),fresh=new Map<string,TranscriptEntry>(),asked:string[]=[];
 type PendingSummary={at:number;notBefore:number;proofs:TranscriptEntry[];attempts:number};
 const cues=new Map<SummaryKind,PendingSummary>(),summarised=new Set<BreakCue>();
 const beforeProgramme=new Set<string>();
 let scope='',previous:TranscriptEntry|undefined;
 // The period a timed round-up would cover began here: at the first speech, or at the last summary.
 let periodAt:number|undefined,timed:{at:number;last:string}|undefined;
 const nextCue=():SummaryKind|undefined=>cues.has('half')?'half':cues.has('full')?'full':cues.has('so-far')?'so-far':undefined;
 const moments=(c:ReportDeskContext,kind:SummaryKind)=>{try{return c.background(kind).story}catch{return []}};
 const lastMoment=(c:ReportDeskContext)=>{const last=moments(c,'full').at(-1);return last?last.headline+'\n'+last.text:''};
 /** Nothing was announced for a whole period: round up the moments already posted, once, if there are any. */
 function timedCue(c:ReportDeskContext){
  const {summaryAfterMs,summaryRecheckMs}=pace();
  if(!(summaryAfterMs>0)||periodAt===undefined||cues.size||busy||summarised.has('full')||now()-periodAt<summaryAfterMs)return;
  const anchor=[...c.transcripts()].reverse().find(t=>!beforeProgramme.has(t.id)&&usable(t));
  if(!anchor||!moments(c,'so-far').length){periodAt=now()-summaryAfterMs+summaryRecheckMs;return}
  const at=now();
  cues.set('so-far',{at,notBefore:at,attempts:0,proofs:[anchor]});
 }
 const timing=():ReportTiming=>{try{return ctx?.timing?.()??'paced'}catch{return 'never'}};
 const now=()=>ctx?.now?.()??performance.now();
 const pace=()=>({...REPORT_PACING,...ctx?.pacing});
 const status=(text:string)=>{try{ctx?.status?.(text)}catch{}};
 const stop=()=>{if(timer)clearTimeout(timer);timer=undefined};
 function reset(){stop();generation++;abort?.abort();abort=undefined;busy=false;observedVersion=undefined;observedActive=undefined;observed.clear();fresh.clear();firstHeardAt=undefined;lastOpenedAt=undefined;previous=undefined;periodAt=undefined;cues.delete('so-far')}
 function active(c:ReportDeskContext){try{return c.current()&&c.active()}catch{return false}}
 const usable=(t:TranscriptEntry)=>!transcriptNeedsReview(t)&&!isSharerEditorAdvertising(t.text)&&!!t.text.trim();
 function summaryWindow(c:ReportDeskContext,pending:PendingSummary){
  const entries=c.transcripts(),anchor=pending.proofs.at(-1)!;
  const at=entries.findIndex(t=>t.signature===anchor.signature);
  if(at<0||pending.proofs.some(proof=>!entries.some(t=>t.signature===proof.signature)))return [];
  const start=anchor.startMs-REPORT_LIMITS.windowMs,end=anchor.endMs+pace().summarySettleMs;
  // Bound the window at the announcement even if a retry runs during later play.
  return reportWindow(entries.slice(Math.max(0,at-REPORT_LIMITS.excerpts),at+REPORT_LIMITS.excerpts)
   .filter(t=>!beforeProgramme.has(t.id)&&t.startMs>=start&&t.startMs<=end&&usable(t)));
 }
 function dueIn(c:ReportDeskContext){
  const {minWords,firstAfterMs,everyMs,summarySettleMs,summaryGiveUpMs}=pace();
  const queued=[...fresh.values()],mode=timing();
  if(mode==='never')return Infinity;
  if(mode==='breaks'){
   timedCue(c);
   const kind=nextCue();
   if(!kind){
    const {summaryAfterMs}=pace();
    return summaryAfterMs>0&&periodAt!==undefined&&!summarised.has('full')?Math.max(1_000,periodAt+summaryAfterMs-now()):Infinity;
   }
   const cue=cues.get(kind)!;
   const age=now()-cue.at;
   if(age>=summaryGiveUpMs){cues.delete(kind);return dueIn(c)}
   const wait=Math.max(cue.notBefore-now(),kind==='so-far'?0:summarySettleMs-age);
   if(wait>0)return wait;
   const snapshot=summaryWindow(c,cue);
   if(cue.proofs.every(proof=>snapshot.some(t=>t.signature===proof.signature))&&enoughFor(c,kind,snapshot))return 0;
   return Math.min(5_000,summaryGiveUpMs-age);
  }
  if(firstHeardAt===undefined||queued.reduce((n,t)=>n+words(t.text),0)<minWords)return Infinity;
  const due=lastOpenedAt===undefined?firstHeardAt+firstAfterMs:lastOpenedAt+everyMs;
  const delay=due-now();
  if(delay>0)return delay;
  return reportWindow(queued).reduce((n,t)=>n+words(t.text),0)>=minWords?0:Infinity;
 }
 /** A summary is written from the moments the room already has, so a quiet closing minute does not cost it: the
  * closing speech needs its usual words only when there are no moments to retell. */
 function enoughFor(c:ReportDeskContext,kind:SummaryKind,snapshot:readonly TranscriptEntry[]){
  return snapshot.length>0&&(snapshot.reduce((n,t)=>n+words(t.text),0)>=pace().summaryMinWords||moments(c,kind).length>0);
 }
 function schedule(){
  const c=ctx;stop();if(!c||!enabled||busy||!c.current()||!active(c)&&!nextCue())return;
  const wait=dueIn(c);if(!Number.isFinite(wait))return;
  timer=setTimeout(()=>{timer=undefined;void open()},wait);
 }
 async function open(){
  const c=ctx,v=generation;if(!c||!enabled||busy)return;
  const live=()=>ctx===c&&enabled&&v===generation;
  if(dueIn(c)>0){schedule();return}
  const summary=timing()==='breaks'?nextCue():undefined;
  const pending=summary?cues.get(summary):undefined;
  const valid=()=>live()&&c.current()&&(pending?cues.get(summary!)===pending:active(c));
  if(!valid())return;
  const present=new Map(c.transcripts().map(t=>[t.id,JSON.stringify(t)]));
  for(const [id,t] of fresh)if(present.get(id)!==JSON.stringify(t))fresh.delete(id);
  const snapshot=pending?summaryWindow(c,pending):reportWindow([...fresh.values()]);
  try{validateReportInput(snapshot,c.roomId,c.sourceKey)}catch{
   if(pending)pending.notBefore=now()+pace().summaryRetryMs;
   else for(const t of snapshot)fresh.delete(t.id);
   schedule();return;
  }
  if(summary?!enoughFor(c,summary,snapshot):snapshot.reduce((n,t)=>n+words(t.text),0)<pace().minWords){schedule();return}
  busy=true;lastOpenedAt=now();
  let asSummary=false;try{asSummary=!!summary&&c.summaries?.()===true}catch{asSummary=false}
  // These minutes now belong to this report, whether or not it is written.
  for(const t of [...fresh.values()])if(t.startMs<=snapshot.at(-1)!.startMs)fresh.delete(t.id);
  const prior:Evidence[]=(pending?.proofs??[snapshot.at(-1)!]).map(anchor=>({id:anchor.id,revision:anchor.revision,quote:anchorQuote(anchor.text)}));
  const a=abort=new AbortController(),giveUp=setTimeout(()=>a.abort(),pace().giveUpMs);
  const writing=()=>valid()&&!a.signal.aborted;
  let place:string|undefined,filled=false,empty=false,timedMoment='';
  const unchanged=()=>{const list=c.transcripts();return snapshot.every(t=>{const n=list.find(x=>x.id===t.id);return !n||JSON.stringify(n)===JSON.stringify(t)})};
  try{
   status('Report: holding a place');
   place=await c.hold({...REPORT_PLACEHOLDER,significance:2,kind:'recap',evidence:prior,model:'deepseek-flash'},snapshot,writing);
   if(!place||!writing())return;
   let notes:string[]|undefined;
   for(let attempt=0;attempt<2&&writing()&&unchanged();attempt++){
    status('Report: writing');
    let report:Report,football=false;
    const attemptAbort=new AbortController(),onAbort=()=>attemptAbort.abort();a.signal.addEventListener('abort',onAbort,{once:true});
    const limit=setTimeout(()=>attemptAbort.abort(),pace().attemptMs);
    try{
     if(summary==='so-far')timedMoment=lastMoment(c);
     const requestId=randomKey(),body={roomId:c.roomId,sourceKey:c.sourceKey,requestId,transcripts:snapshot,purpose:'report' as const,context:reportContext(c.background(asSummary?summary:undefined),c.answers(),asked,notes,asSummary?summary:undefined)};
     football=body.context.profile==='football';
     const data=await c.request(body,attemptAbort.signal,writing) as {requestId?:unknown;result?:unknown};
     if(!data||Object.keys(data).sort().join(',')!=='requestId,result'||data.requestId!==requestId)throw Error('Invalid response');
     report=validateReportResult(data.result,snapshot) as Report;
    }catch{continue}finally{clearTimeout(limit);a.signal.removeEventListener('abort',onAbort)}
    if(!writing())return;
    if(attemptAbort.signal.aborted)continue;
    const question=cleanQuestion(report.question??'');
    if(!summary&&question&&!asked.includes(question)&&now()-lastQuestionAt>=pace().questionEveryMs){
     lastQuestionAt=now();asked.push(question);if(asked.length>REPORT_LIMITS.asked)asked.shift();
     try{c.ask(question)}catch{/* The report does not depend on the question. */}
    }
    // Nothing worth a report in these minutes: the place is given up, not padded.
    if(!report.text){empty=true;break}
    const faults=reportFaults(report,snapshot,summary);
    if(football){
     const words=report.evidence.map(q=>q.quote);
     // A full-time cue can span two consecutive excerpts. Check the actual
     // announcement retained with this summary, not the type of summary.
     if(summary==='full'&&pending)words.push(pending.proofs.map(p=>p.text).join(' '));
     if(unsupportedJointScorer(report,snapshot))faults.unshift(SCORER_NOTE);
     if(unsupportedEqualiser(report,snapshot))faults.unshift(EQUALISER_NOTE);
     if(unsupportedGoalChange(report,snapshot))faults.unshift(GOAL_CHANGE_NOTE);
     faults.unshift(...footballTimingFaults(report.headline+'\n'+report.text,words,summary));
    }
    if(faults.length){notes=faults;continue}
    // Keep the exact announcement so a resumed desk can identify a finished summary.
    const extra=prior.length===1?report.evidence.find(e=>e.id!==prior[0].id):undefined;
    const post:EditorPost={kind:'recap',headline:report.headline,significance:2,text:report.text,evidence:extra?[...prior,extra]:prior,model:report.model};
    if(!unchanged())break;
    filled=await c.fill(place,post,snapshot,writing);
    break;
   }
  }catch{/* Given up below. */}
  finally{
   clearTimeout(giveUp);if(abort===a)abort=undefined;
   if(place&&!filled)try{await c.abandon(place)}catch{/* A reader drops an unfilled place after a few minutes anyway. */}
   if(live()){
    if(summary&&pending&&cues.get(summary)===pending){
     if(filled){
      cues.delete(summary);periodAt=now();
      if(summary==='so-far')timed={at:now(),last:timedMoment};
      else{summarised.add(summary);timed=undefined}
     }
     else if(empty||++pending.attempts>=2){
      cues.delete(summary);
      // A timed round-up that could not be written is tried again later, not at once.
      if(summary==='so-far')periodAt=now()-pace().summaryAfterMs+pace().summaryRecheckMs;
     }
     else pending.notBefore=now()+pace().summaryRetryMs;
    }
    busy=false;status(filled?'Report: published':'Report: waiting');schedule();
   }
  }
 }
 return {
  attach(c:ReportDeskContext){
   reset();const next=c.roomId+':'+c.sourceKey;
   if(scope!==next){scope=next;cues.clear();summarised.clear();beforeProgramme.clear();timed=undefined}
   ctx=c;enabled=false;asked.length=0;lastQuestionAt=-Infinity;
  },
  detach(){reset();ctx=undefined;enabled=false},
  enable(on:boolean){
   reset();enabled=on&&!!ctx;const c=ctx;if(!c||!enabled)return;
   // What was said before the desk started is not reported, and a place left by an earlier session is cleared.
   for(const t of c.transcripts())observed.set(t.id,JSON.stringify(t));
   for(const id of c.orphans())void c.abandon(id).catch(()=>{});
   for(const kind of c.publishedSummaries?.()??[]){summarised.add(kind);cues.delete(kind)}
   status('Report: waiting');schedule();
  },
  resetSource(){
   reset();cues.clear();summarised.clear();timed=undefined;
   beforeProgramme.clear();
   for(const t of ctx?.transcripts()??[]){beforeProgramme.add(t.id);observed.set(t.id,JSON.stringify(t))}
  },
  observe(){
   const c=ctx;if(!c||!enabled)return;
   const version=c.transcriptVersion?.(),isActive=active(c);
   if(version!==undefined&&version===observedVersion&&isActive===observedActive)return;
   observedVersion=version;observedActive=isActive;
   const entries=c.transcripts();
   for(const t of entries){
    const raw=JSON.stringify(t),old=observed.get(t.id);if(old===raw)continue;
    observed.set(t.id,raw);
    if(old!==undefined){
     fresh.delete(t.id);
     if(previous?.id===t.id)previous=undefined;
     for(const [kind,cue] of cues)if(cue.proofs.some(proof=>proof.id===t.id))cues.delete(kind);
    }
    if(!usable(t)){previous=undefined;continue}
    if(timing()==='breaks'&&c.current()&&(isActive||nextCue())){
     const cue=breakCueIn(t,previous,c.football?.()??false);
     if(cue&&!summarised.has(cue.kind)&&!cues.has(cue.kind)&&!summarised.has('full')){
      const at=now();
      // A break announced soon after the timed round-up is the period that round-up covered. It is confirmed, not
      // written again. An ending is confirmed the same way unless something has happened since.
      const confirms=!!timed&&at-timed.at<pace().summaryConfirmMs&&timed.last===lastMoment(c);
      if(confirms){timed=undefined;summarised.add(cue.kind);if(cue.kind==='full')summarised.add('half');periodAt=at}
      else{
       // The announced summary takes the place of a timed one that has not been written yet.
       if(cues.delete('so-far')&&busy)abort?.abort();
       cues.set(cue.kind,{at,notBefore:at,attempts:0,proofs:cue.split?[previous!,t]:[t]});
      }
     }
     previous=t;
    }
    if(old!==undefined||!isActive)continue;
    firstHeardAt??=now();periodAt??=now();fresh.set(t.id,t);
    if(fresh.size>REPORT_LIMITS.excerpts*4)fresh.delete(fresh.keys().next().value!);
   }
   if(observed.size>2000){const keep=new Set(entries.map(t=>t.id));for(const id of observed.keys())if(!keep.has(id))observed.delete(id)}
   schedule();
  },
  /** For checks: what the desk is doing. */
  state(){return {enabled,busy,fresh:fresh.size,asked:[...asked],cue:nextCue(),summarised:[...summarised],timed:!!timed}},
 };
}
