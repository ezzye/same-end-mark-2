import {clipContextNote,displayClipCaption,matchClipLabel} from './clip-presentation';
import type {TimelineItem} from './room-timeline';
import type {FeedEntry} from './room-feed';
import {REPORT_PLACEHOLDER} from '../report-contract.mjs';
import {stillId} from './clip-still-contract';
import {reportingPhotoCaption} from './programme-still-caption';

export type PageMedia = 'image/jpeg' | 'audio/mp4' | 'video/mp4';
export type PageStory = {
  title:string; text:string; by:string; session:string;
  parent?:string; mime?:PageMedia; role?:'host'|'viewer'; editor?:'question'|'answer';
};
export type SourcePost = {
  id:string; kind:string; revision:string; at?:number; story:Omit<PageStory,'session'>;
  media?:{mime:PageMedia; read:(signal:AbortSignal)=>Promise<Uint8Array[]>};
  withdrawn?:boolean;
};
export type StoryAccess = {
  clipText:(id:string)=>string;
  /** Keep recognised speech as 'Transcript' posts. Off in the app since ADR-111. */
  transcripts?:boolean;
  isPublished:(row:Extract<TimelineItem,{type:'commentary'}>)=>boolean;
  /** A live post that holds a place while the report is written (ADR-114). */
  isWaiting?:(row:TimelineItem)=>boolean;
  reportPosition?:(row:Extract<TimelineItem,{type:'commentary'}>)=>number|undefined;
  read:(row:TimelineItem,signal:AbortSignal)=>Promise<Uint8Array[]>;
};
export function textPost(e:FeedEntry):SourcePost {
  const parent=e.parent;
  return {id:'text:'+ (e.author||'room')+':'+e.id,kind:'text',revision:e.text,at:e.issuedAtMs??e.arrivedAtMs,
    story:{title:'',text:e.text,by:e.name|| (e.role==='host'?'Host':'Guest'),role:e.role,...(e.editor?{editor:e.editor}:{}),
      ...(parent?{parent:parent.kind+':'+(parent.kind==='text'?(parent.author||'room')+':':'')+parent.id}:{})}};
}
export function timelinePost(row:TimelineItem,access:StoryAccess):SourcePost|null {
  function media(mime:PageMedia){return {mime,read:(signal:AbortSignal)=>access.read(row,signal)};}
  switch(row.type){
    case 'text':return textPost(row.value);
    case 'commentary': {
      const p=row.value,published=access.isPublished(row);
      return {id:'commentary:'+p.id,kind:'commentary',revision:p.signature+String(published),
        at:p.kind==='recap'?access.reportPosition?.(row):undefined,
        withdrawn:p.withdrawn||!published,story:{by:'Room editor',title:p.headline||'',text:p.text}};
    }
    case 'transcript': {
      // Recognised speech is not a post on the lasting page unless the caller asks for it (ADR-111).
      if(!access.transcripts)return null;
      const members=row.value.members.filter(m=>m.text.trim()&&m.text!=='[BLANK_AUDIO]');
      if(!members.length)return null;
      return {id:'transcript:'+members[0].id,kind:'transcript',revision:members.map(m=>m.signature).join('.'),
        story:{by:'Transcript',title:'',text:members.map(m=>m.text).join(' ')}};
    }
    case 'match': {
      const p=row.value,s=p.score,editorial=p.editorial;
      const text=editorial?.text??(s?`${s.home} ${s.homeGoals}–${s.awayGoals} ${s.away}`:'');
      if(!text)return null;
      return {id:'match:'+p.id,kind:'match',revision:p.signature,at:p.issuedAtMs,withdrawn:editorial?.removed,
        story:{by:s?'Score':'Host',title:editorial?.title||'',text}};
    }
    case 'programme-still': {
      const p=row.value;
      return {id:'photo:'+p.stillId,kind:'photo',revision:p.signature,at:p.issuedAtMs,
        story:{by:'Room photo',title:'',text:reportingPhotoCaption(p.caption)},media:media('image/jpeg')};
    }
    case 'image': {
      const p=row.value,text=access.clipText(p.clipId);
      return {id:'image:'+stillId(p),kind:'image',revision:p.signature+text,at:p.issuedAtMs,
        story:{by:'Clip photo',title:'',text},media:media('image/jpeg')};
    }
    case 'clip': case 'audio': {
      const p=row.value,text=access.clipText(p.clipId);
      return {id:row.type+':'+p.clipId,kind:row.type,revision:p.signature+text,at:p.issuedAtMs,
        story:{by:row.type==='clip'?'Video':'Audio',title:row.type==='clip'?matchClipLabel(row.value.caption)??'':'',text},media:media(row.type==='clip'?'video/mp4':'audio/mp4')};
    }
    case 'replay': {
      const p=row.value;
      return {id:'replay:'+p.id,kind:'replay',revision:p.signature,at:p.issuedAtMs,
        story:{by:'Replay',title:'Earlier highlight',text:access.clipText(p.clipId),parent:'clip:'+p.clipId}};
    }
  }
}
export const encodeStory=(story:PageStory)=>new TextEncoder().encode(JSON.stringify(story));
export function decodeStory(bytes:Uint8Array):PageStory {
  if(!bytes.length||bytes.length>65536)throw Error('Invalid saved post');
  const s=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(!s||['title','text','by','session'].some(k=>typeof s[k]!=='string')||
    s.parent!==undefined&&typeof s.parent!=='string'||s.role!==undefined&&!['host','viewer'].includes(s.role)||s.editor!==undefined&&!['question','answer'].includes(s.editor)||s.mime!==undefined&&!['image/jpeg','audio/mp4','video/mp4'].includes(s.mime))throw Error('Invalid saved post');
  return s;
}

export function isKeptReportReservation(kind:string,story:PageStory):boolean {
  return kind==='commentary'&&story.title===REPORT_PLACEHOLDER.headline&&story.text===REPORT_PLACEHOLDER.text;
}

/** Old page entries lack the Editor kind and source proof. Filter known
 * transcript and dialogue entries when reading, preserving the signed archive. */
export function reportingKeptStory(kind:string,story:PageStory):PageStory|null {
  if(isKeptReportReservation(kind,story)||kind==='transcript'||kind==='commentary'&&
    ['From the scene','From the commentary'].includes(story.title))return null;
  // Older saved videos used their machine timestamp and raw trigger as the
  // body. Present them readably, leaving their signed bytes and links intact.
  if(['clip','audio','image','replay'].includes(kind)){
    const text=displayClipCaption(story.text);
    if(text!==story.text){
      const title=story.title||(kind==='clip'?matchClipLabel(story.text):undefined)||'';
      return {...story,title,text:[text,clipContextNote({caption:story.text})].filter(Boolean).join(' · ')};
    }
  }
  return kind==='photo'?{...story,text:reportingPhotoCaption(story.text)}:story;
}

/** Existing signed text is immutable: repeated renders must not create a pending save. */
export function shouldCapturePageText(id:string,listed:ReadonlySet<string>,observed:ReadonlySet<string>,removed:boolean){
  return !removed&&!listed.has(id)&&!observed.has(id);
}
