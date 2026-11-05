import type {TimelineItem} from './room-timeline';

/** Withdrawn or unverified commentary and removed notes are not presentation targets. */
export function directorEntryEligible(item:TimelineItem,commentaryState:'current'|'unknown'|'stale'):boolean {
 if(item.type==='commentary')return !item.value.withdrawn&&commentaryState==='current';
 if(item.type==='match')return !item.value.editorial?.removed;
 return true;
}

export function directorWordCount(body:string,heading=''):number {
 const text=`${heading} ${body}`.trim();return text?text.split(/\s+/).length:0;
}

/** A visible picture is eligible only while its decoded-cache owner retains the same URL. */
export function directorStillCurrent(domUrl:string|null,cacheUrl:string|undefined):boolean {
 return !!domUrl&&!!cacheUrl&&domUrl===cacheUrl;
}

/** Existing signed transcript members may grow by appending, never by revision or removal. */
export function directorVersionMatches(choice:DirectorChoice,candidate:DirectorCandidate):boolean {
 if(choice.version===candidate.version)return true;
 return choice.kind==='transcript'&&candidate.kind==='transcript'&&!!choice.version&&!!candidate.version&&candidate.version.startsWith(`${choice.version}:`);
}

/** A snapshot of an already rendered, readable card; this never requests media. */
export type DirectorCandidate = { key:string; kind:'image'|'transcript'|'commentary'|'score'|'editorial'|'chat'; words:number; readable:boolean; version?:string };
export type DirectorChoice = { key:string; kind:DirectorCandidate['kind']; dwellMs:number; version?:string };

/** Choose at most two different kinds within a fixed 32-second presentation window. */
export function selectDirectorCards(candidates:readonly DirectorCandidate[]):DirectorChoice[] {
 const selected:DirectorChoice[]=[];
 let remaining=32000;
 for(const candidate of candidates){
  if(!candidate.readable||selected.some(choice=>choice.kind===candidate.kind))continue;
  const estimated=candidate.kind==='image'?8000:Math.ceil(candidate.words*60000/180);
  if(!Number.isFinite(estimated)||estimated<0||estimated>24000)continue;
  const dwellMs=candidate.kind==='image'?8000:Math.max(12000,estimated);
  if(dwellMs>remaining)continue;
  selected.push({key:candidate.key,kind:candidate.kind,dwellMs,version:candidate.version});remaining-=dwellMs;
  if(selected.length===2)break;
 }
 return selected;
}
