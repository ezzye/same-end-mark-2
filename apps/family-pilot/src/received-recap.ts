import {backgroundSource} from '../background-card.mjs';
import {isHotTake} from '../hot-take.mjs';
import {screenScoreObservationText} from './score-line';
import {readableNarrative,publicCommentary} from './public-narrative';
import type {TimelineItem} from './room-timeline';
import {boundClipCaption,isRecognition,type ClipDescription} from './clip-caption-binding';
import type {CommentaryEntry} from './commentary-room';
import type {ProgrammePosition} from './programme-position';
import {completeTextEnd,correctionLead} from './transcript-passage';
import {transcriptNeedsReview} from '../speech-concern.mjs';
import {isDeskVersion} from './desk-version';

/** Presentation of already admitted data, not signature verification or proof of coverage. */
export type RecapExcerpt = {
  key:string; kind:'transcript'|'clip-transcript'|'ai'|'sharer-report'|'screen-score'; text:string; sourceKey:string; sourceId:string;
  captureSession:string|null; sourceStartMs?:number; sourceEndMs?:number; position?:ProgrammePosition;
  sharedAtMs?:number; matchMinute?:number; earlierScreenReading?:boolean; reportType?:'score'|'editorial'; edited?:boolean; revised?:boolean; correction?:boolean;
};
export type ReceivedRecap = {items:RecapExcerpt[]; candidates:RecapExcerpt[]; limitation:string};
export type RecapContext={readableOnly?:boolean; description?:(id:string)=>ClipDescription|undefined; commentaryState?:(entry:CommentaryEntry)=>'current'|'unknown'|'stale'; fragmentPosition?:(kind:'clip'|'transcript',id:string)=>ProgrammePosition|undefined; discoveryOrder?:(kind:'transcript'|'clip'|'commentary'|'match',id:string)=>number|undefined};
const limitation='Up to five updates in the order they reached this feed. There may be gaps between posts.';
const identity=(room:string,source:string,id:string)=>JSON.stringify([room,source,id]);
const complete=(text:string)=>!!text.trim()&&completeTextEnd(text.trim())===text.trim().length;

type Candidate={value:RecapExcerpt; order?:number; evidence?:string[]; scoreSequence?:number};
export function buildReceivedRecap(items:readonly TimelineItem[], context:RecapContext={}):ReceivedRecap {
  const candidatesWithEvidence:Candidate[]=[];
  const transcriptById=new Map<string,Candidate>();
  const scores=new Map<string,Candidate>();
  const screenReadings=new Map<string,{excerpt:RecapExcerpt;sequence:number;firstGoals:number;secondGoals:number}[]>();
  const position=(kind:'clip'|'transcript',subject:{roomId:string;sourceKey:string;id:string;signature:string})=>{
    const p=context.fragmentPosition?.(kind,subject.id);
    if(!p||p.roomId!==subject.roomId||p.sourceKey!==subject.sourceKey||p.subject.kind!==kind||p.subject.id!==subject.id||p.subject.signature!==subject.signature)return undefined;
    return {...p,subject:{...p.subject}};
  };
  for(const item of items){
    if(item.type==='transcript'){
      if(item.value.uncertainStart)continue;
      // The visible paragraph can span separately signed excerpts. Preserve its
      // row target and latest discovery order without inventing a shared recording.
      const members=item.value.members, joined=members.map(entry=>entry.text).join(' '), first=members[0], last=members.at(-1);
      if(context.readableOnly&&members.length>1&&first&&last&&readableNarrative(joined)&&members.every(entry=>entry.roomId===first.roomId&&entry.sourceKey===first.sourceKey&&!!entry.id&&Number.isSafeInteger(entry.startMs)&&Number.isSafeInteger(entry.endMs)&&entry.startMs>=0&&entry.endMs>entry.startMs&&!transcriptNeedsReview(entry)&&!correctionLead(entry.text))){
        const value:RecapExcerpt={key:item.key,kind:'transcript',text:joined,sourceKey:first.sourceKey,sourceId:last.id,captureSession:null,sourceStartMs:first.startMs,sourceEndMs:last.endMs,revised:members.some(entry=>entry.revision>0)};
        const candidate={value,order:context.discoveryOrder?.('transcript',last.id)};
        for(const entry of members)transcriptById.set(identity(entry.roomId,entry.sourceKey,entry.id),candidate);
        candidatesWithEvidence.push(candidate);continue;
      }
      for(const entry of item.value.members){
        if((context.readableOnly&&!readableNarrative(entry.text)&&!correctionLead(entry.text))||!entry.roomId||!entry.sourceKey||!entry.id||!Number.isSafeInteger(entry.startMs)||!Number.isSafeInteger(entry.endMs)||entry.startMs<0||entry.endMs<=entry.startMs||transcriptNeedsReview(entry)||!complete(entry.text)||entry.text.trim().split(/\s+/u).length<4)continue;
        const p=position('transcript',entry);
        const value:RecapExcerpt={key:item.key,kind:'transcript',correction:correctionLead(entry.text),revised:entry.revision>0,text:!context.readableOnly||readableNarrative(entry.text)?entry.text.trim():'Correction · open the signed source words',sourceKey:entry.sourceKey,sourceId:entry.id,captureSession:p?.recordingId??null,sourceStartMs:entry.startMs,sourceEndMs:entry.endMs,...(p?{position:p}:{})};
        const candidate={value,order:context.discoveryOrder?.('transcript',entry.id)};
        transcriptById.set(identity(entry.roomId,entry.sourceKey,entry.id),candidate);
        candidatesWithEvidence.push(candidate);
      }
    }else if(item.type==='clip'){
      const card=item.value;
      const description=boundClipCaption(card,context.description?.(card.clipId));
      if(!description||!complete(description.text)||(context.readableOnly&&!readableNarrative(description.text)))continue;
      const p=position('clip',{...card,id:card.clipId});
      const value:RecapExcerpt={key:item.key,kind:isRecognition(description)?'clip-transcript':'ai',text:description.text.trim(),sourceKey:card.sourceKey,sourceId:card.clipId,captureSession:p?.recordingId??null,sharedAtMs:card.issuedAtMs,...(p?{position:p}:{})};
      candidatesWithEvidence.push({value,order:context.discoveryOrder?.('clip',card.clipId)});
    }else if(item.type==='commentary'){
      const e=item.value;
      if(e.withdrawn||isHotTake(e)||e.kind==='explainer'&&backgroundSource(e.text)||context.commentaryState?.(e)!=='current'||!complete(e.text)||!e.evidence.length||e.evidence.some(p=>p.transcript.roomId!==e.roomId||p.transcript.sourceKey!==e.sourceKey))continue;
      // Match the main feed: an edited post no longer carries its original
      // signed Editor classification, even though its text remains usable.
      const correction=isDeskVersion(e.version)&&!e.edited&&e.kind==='correction';
      const value:RecapExcerpt={key:item.key,kind:'ai',text:!context.readableOnly||publicCommentary(e)?e.text.trim():(correction?'Correction · open the held words':'Earlier words · open the source'),sourceKey:e.sourceKey,sourceId:e.id,captureSession:null,edited:e.edited,correction};
      candidatesWithEvidence.push({value,order:context.discoveryOrder?.('commentary',e.id),evidence:e.edited?undefined:e.evidence.map(p=>identity(p.transcript.roomId,p.transcript.sourceKey,p.transcript.id))});
    }else if(item.type==='match'){
      const e=item.value;
      if(e.kind==='programme-event'||!e.signature||!e.sourceKey||!e.roomId||!e.id)continue;
      let text='';
      if(e.kind==='editorial'){
        if(e.editorial&&!e.editorial.removed)text=[e.editorial.title,e.editorial.text].filter(Boolean).join(' — ');
      }else if(e.score){
        const s=e.score;
        if(e.kind==='screen-score'){
          text=screenScoreObservationText(s);
        }else{
          text=`${s.home} ${s.homeGoals}–${s.awayGoals} ${s.away}${s.minute===null?'':` (${s.minute}′)`}`;
        }
      }
      if(!text.trim())continue;
      const source=e.kind==='screen-score'?{kind:'screen-score' as const}:{kind:'sharer-report' as const,reportType:e.kind};
      const value:RecapExcerpt={...source,key:item.key,revised:e.revision>0,text,sourceKey:e.sourceKey,sourceId:e.id,captureSession:null,sharedAtMs:e.issuedAtMs,...(e.score?.minute!=null?{matchMinute:e.score.minute}:{})};
      const candidate:Candidate={value,order:context.discoveryOrder?.('match',e.id),scoreSequence:e.sequence};
      if(e.kind==='screen-score'&&e.score){
        // Compare each team's tally even when the shared screen swaps the sides.
        const s=e.score,homeFirst=s.home<s.away;
        const pair=JSON.stringify([e.roomId,e.sourceKey,...[s.home,s.away].sort()]);
        const readings=screenReadings.get(pair)??[];
        readings.push({excerpt:value,sequence:e.sequence,firstGoals:homeFirst?s.homeGoals:s.awayGoals,secondGoals:homeFirst?s.awayGoals:s.homeGoals});
        screenReadings.set(pair,readings);
      }else if(e.kind==='score'){
        const scoreKey=identity(e.roomId,e.sourceKey,e.kind);
        const old=scores.get(scoreKey);
        if(!old||(candidate.scoreSequence??-1)>=(old.scoreSequence??-1))scores.set(scoreKey,candidate);
      }
      candidatesWithEvidence.push(candidate);
    }
  }
  // All subjects in the live timeline have an observation. Preserve the input
  // order for callers without that complete local context rather than inventing one.
  if(candidatesWithEvidence.every(candidate=>candidate.order!==undefined))candidatesWithEvidence.sort((a,b)=>a.order!-b.order!);
  const currentScores=new Set(scores.values());
  const previousReading=new Map<RecapExcerpt,RecapExcerpt>();
  for(const readings of screenReadings.values()){
    const [latest,...earlier]=readings.sort((a,b)=>b.sequence-a.sequence);
    for(const reading of earlier)reading.excerpt.earlierScreenReading=true;
    const different=earlier.find(reading=>reading.firstGoals!==latest.firstGoals||reading.secondGoals!==latest.secondGoals);
    if(different&&(latest.firstGoals<different.firstGoals||latest.secondGoals<different.secondGoals)){
      previousReading.set(latest.excerpt,different.excerpt);
    }
  }
  const linkedTranscripts=new Set<Candidate>();
  for(const candidate of candidatesWithEvidence){
    for(const ref of candidate.evidence??[]){
      const transcript=transcriptById.get(ref);
      if(transcript&&!transcript.value.correction)linkedTranscripts.add(transcript);
    }
  }
  const candidates=candidatesWithEvidence.filter(candidate=>
    (candidate.value.reportType!=='score'||currentScores.has(candidate))&&!linkedTranscripts.has(candidate)
  ).map(candidate=>candidate.value);
  const chosen=new Set<RecapExcerpt>();
  const recent=candidates.filter(item=>!item.earlierScreenReading).reverse();
  const correction=recent.find(item=>item.correction);
  if(correction)chosen.add(correction);
  const latestScore=recent.find(item=>item.reportType==='score');
  if(latestScore)chosen.add(latestScore);
  const screenScore=recent.find(item=>item.kind==='screen-score');
  if(screenScore)chosen.add(screenScore);
  const account=recent.find(item=>!item.correction&&item.reportType!=='score'&&item.kind!=='screen-score');
  if(account)chosen.add(account);
  const sources=new Set([...chosen].map(x=>x.sourceKey));
  for(const item of recent)if(sources.size<2&&!sources.has(item.sourceKey)&&chosen.size<5){chosen.add(item);sources.add(item.sourceKey)}
  const earlier=screenScore&&previousReading.get(screenScore);
  if(earlier&&chosen.size<5)chosen.add(earlier);
  for(const item of recent)if(chosen.size<5)chosen.add(item);
  return {items:candidates.filter(x=>chosen.has(x)),candidates,limitation};
}
