import {REPORT_LIMITS,REPORT_PLACEHOLDER,anchorQuote,cleanAnswer,cleanQuestion,validateReportContext,validateReportInput,validateReportResult} from '../report-contract.mjs';
import {transcriptNeedsReview} from '../speech-concern.mjs';
import {breakCue,type BreakCue} from './break-cue';
import {randomKey} from './authority';
import type {EditorPost,EditorProfile} from './commentary-contract';
import {isSharerEditorAdvertising} from './editor-ad-policy';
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
});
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
 background:(summary?:BreakCue)=>ReportBackground;
 /** When reports are written. Left out: paced. */
 timing?:()=>ReportTiming;
 /** True when the writer accepts `summary` (the coordinator says so). Without it a summary is asked for as an ordinary report. */
 summaries?:()=>boolean;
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
export function reportContext(background:ReportBackground,answers:readonly {question:string;answer:string}[],asked:readonly string[],revise?:readonly string[],summary?:BreakCue){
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

/** Why a returned report cannot go to the room as it stands, as notes for one more attempt. */
export function reportFaults(report:{headline:string;text:string;evidence:readonly Evidence[]},snapshot:readonly TranscriptEntry[]):string[] {
 const faults:string[]=[];
 if(report.text.length<REPORT_LIMITS.minChars)faults.push('Too short: write three or four full paragraphs about these minutes.');
 if(!readableReport(report.text))faults.push('Each paragraph needs two or more finished sentences, each starting with a capital letter and ending with a full stop.');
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
 // An announced break or ending waiting for its summary, and the ones already written for this source.
 let cue:{kind:BreakCue;at:number}|undefined;const summarised=new Set<BreakCue>();
 const timing=():ReportTiming=>{try{return ctx?.timing?.()??'paced'}catch{return 'never'}};
 const now=()=>ctx?.now?.()??performance.now();
 const pace=()=>({...REPORT_PACING,...ctx?.pacing});
 const status=(text:string)=>{try{ctx?.status?.(text)}catch{}};
 const stop=()=>{if(timer)clearTimeout(timer);timer=undefined};
 function reset(){stop();generation++;abort?.abort();abort=undefined;busy=false;observedVersion=undefined;observedActive=undefined;observed.clear();fresh.clear();firstHeardAt=undefined;lastOpenedAt=undefined;cue=undefined;summarised.clear()}
 function active(c:ReportDeskContext){try{return c.current()&&c.active()}catch{return false}}
 function dueIn(){
  const {minWords,firstAfterMs,everyMs,summarySettleMs,summaryMinWords,summaryGiveUpMs}=pace();
  const queued=[...fresh.values()],mode=timing();
  if(mode==='never')return Infinity;
  if(mode==='breaks'){
   if(!cue)return Infinity;
   const settle=cue.at+summarySettleMs-now();
   if(settle>0)return settle;
   if(reportWindow(queued).reduce((n,t)=>n+words(t.text),0)>=summaryMinWords)return 0;
   if(now()-cue.at>=summaryGiveUpMs){cue=undefined;return Infinity}
   return 5_000;
  }
  if(firstHeardAt===undefined||queued.reduce((n,t)=>n+words(t.text),0)<minWords)return Infinity;
  const due=lastOpenedAt===undefined?firstHeardAt+firstAfterMs:lastOpenedAt+everyMs;
  const delay=due-now();
  if(delay>0)return delay;
  return reportWindow(queued).reduce((n,t)=>n+words(t.text),0)>=minWords?0:Infinity;
 }
 function schedule(){
  const c=ctx;stop();if(!c||!enabled||busy||!active(c))return;
  const wait=dueIn();if(!Number.isFinite(wait))return;
  timer=setTimeout(()=>{timer=undefined;void open()},wait);
 }
 async function open(){
  const c=ctx,v=generation;if(!c||!enabled||busy)return;
  const live=()=>ctx===c&&enabled&&v===generation;
  const valid=()=>live()&&active(c);
  if(!valid())return;
  if(dueIn()>0){schedule();return}
  const present=new Map(c.transcripts().map(t=>[t.id,JSON.stringify(t)]));
  for(const [id,t] of fresh)if(present.get(id)!==JSON.stringify(t))fresh.delete(id);
  const snapshot=reportWindow([...fresh.values()]);
  try{validateReportInput(snapshot,c.roomId,c.sourceKey)}catch{for(const t of snapshot)fresh.delete(t.id);schedule();return}
  const summary=timing()==='breaks'?cue?.kind:undefined;
  if(timing()==='breaks'&&!summary)return;
  if(snapshot.reduce((n,t)=>n+words(t.text),0)<(summary?pace().summaryMinWords:pace().minWords))return;
  busy=true;lastOpenedAt=now();
  if(summary){cue=undefined;summarised.add(summary);if(summary==='full')summarised.add('half')}
  let asSummary=false;try{asSummary=!!summary&&c.summaries?.()===true}catch{asSummary=false}
  // These minutes now belong to this report, whether or not it is written.
  for(const t of [...fresh.values()])if(t.startMs<=snapshot.at(-1)!.startMs)fresh.delete(t.id);
  const anchor=snapshot.at(-1)!,prior:Evidence={id:anchor.id,revision:anchor.revision,quote:anchorQuote(anchor.text)};
  const a=abort=new AbortController(),giveUp=setTimeout(()=>a.abort(),pace().giveUpMs);
  const writing=()=>valid()&&!a.signal.aborted;
  let place:string|undefined,filled=false;
  const unchanged=()=>{const list=c.transcripts();return snapshot.every(t=>{const n=list.find(x=>x.id===t.id);return !n||JSON.stringify(n)===JSON.stringify(t)})};
  try{
   status('Report: holding a place');
   place=await c.hold({...REPORT_PLACEHOLDER,significance:2,kind:'recap',evidence:[prior],model:'deepseek-flash'},snapshot,writing);
   if(!place||!writing())return;
   let notes:string[]|undefined;
   for(let attempt=0;attempt<2&&writing()&&unchanged();attempt++){
    status('Report: writing');
    let report:Report;
    const attemptAbort=new AbortController(),onAbort=()=>attemptAbort.abort();a.signal.addEventListener('abort',onAbort,{once:true});
    const limit=setTimeout(()=>attemptAbort.abort(),pace().attemptMs);
    try{
     const requestId=randomKey(),body={roomId:c.roomId,sourceKey:c.sourceKey,requestId,transcripts:snapshot,purpose:'report' as const,context:reportContext(c.background(asSummary?summary:undefined),c.answers(),asked,notes,asSummary?summary:undefined)};
     const data=await c.request(body,attemptAbort.signal,writing) as {requestId?:unknown;result?:unknown};
     if(!data||Object.keys(data).sort().join(',')!=='requestId,result'||data.requestId!==requestId)throw Error('Invalid response');
     report=validateReportResult(data.result,snapshot) as Report;
    }catch{continue}finally{clearTimeout(limit);a.signal.removeEventListener('abort',onAbort)}
    if(!writing())return;
    if(attemptAbort.signal.aborted)continue;
    const question=cleanQuestion(report.question??'');
    if(question&&!asked.includes(question)&&now()-lastQuestionAt>=pace().questionEveryMs){
     lastQuestionAt=now();asked.push(question);if(asked.length>REPORT_LIMITS.asked)asked.shift();
     try{c.ask(question)}catch{/* The report does not depend on the question. */}
    }
    // Nothing worth a report in these minutes: the place is given up, not padded.
    if(!report.text)break;
    const faults=reportFaults(report,snapshot);
    if(faults.length){notes=faults;continue}
    // The place was held with one citation; the report keeps it and may add one more from another excerpt.
    const extra=report.evidence.find(e=>e.id!==prior.id);
    const post:EditorPost={kind:'recap',headline:report.headline,significance:2,text:report.text,evidence:extra?[prior,extra]:[prior],model:report.model};
    if(!unchanged())break;
    filled=await c.fill(place,post,snapshot,writing);
    break;
   }
  }catch{/* Given up below. */}
  finally{
   clearTimeout(giveUp);if(abort===a)abort=undefined;
   if(place&&!filled)try{await c.abandon(place)}catch{/* A reader drops an unfilled place after a few minutes anyway. */}
   if(live()){busy=false;status(filled?'Report: published':'Report: waiting');schedule()}
  }
 }
 return {
  attach(c:ReportDeskContext){reset();ctx=c;enabled=false;asked.length=0;lastQuestionAt=-Infinity},
  detach(){reset();ctx=undefined;enabled=false},
  enable(on:boolean){
   reset();enabled=on&&!!ctx;const c=ctx;if(!c||!enabled)return;
   // What was said before the desk started is not reported, and a place left by an earlier session is cleared.
   for(const t of c.transcripts())observed.set(t.id,JSON.stringify(t));
   for(const id of c.orphans())void c.abandon(id).catch(()=>{});
   status('Report: waiting');
  },
  resetSource(){const on=enabled;reset();enabled=on;for(const t of ctx?.transcripts()??[])observed.set(t.id,JSON.stringify(t))},
  observe(){
   const c=ctx;if(!c||!enabled)return;
   const version=c.transcriptVersion?.(),isActive=active(c);
   if(version!==undefined&&version===observedVersion&&isActive===observedActive)return;
   observedVersion=version;observedActive=isActive;
   const entries=c.transcripts();
   for(const t of entries){
    const raw=JSON.stringify(t),old=observed.get(t.id);if(old===raw)continue;
    observed.set(t.id,raw);
    if(old!==undefined){fresh.delete(t.id);continue}
    if(!isActive||transcriptNeedsReview(t)||isSharerEditorAdvertising(t.text)||!t.text.trim())continue;
    firstHeardAt??=now();fresh.set(t.id,t);
    if(timing()==='breaks'){const kind=breakCue(t.text);if(kind&&!summarised.has(kind)&&(!cue||kind==='full'&&cue.kind==='half'))cue={kind,at:now()}}
    if(fresh.size>REPORT_LIMITS.excerpts*4)fresh.delete(fresh.keys().next().value!);
   }
   if(observed.size>2000){const keep=new Set(entries.map(t=>t.id));for(const id of observed.keys())if(!keep.has(id))observed.delete(id)}
   schedule();
  },
  /** For checks: what the desk is doing. */
  state(){return {enabled,busy,fresh:fresh.size,asked:[...asked],cue:cue?.kind,summarised:[...summarised]}},
 };
}
