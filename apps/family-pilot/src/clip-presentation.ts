import type {ClipCard} from './clip-contract';

const sharedTimeOptions={hour:'2-digit',minute:'2-digit',second:'2-digit'} as const;
export function createClipClock(){return new Intl.DateTimeFormat(undefined,sharedTimeOptions)}
export function sharedClipTime(value:number,clock?:Intl.DateTimeFormat){
 const date=new Date(value);
 if(!Number.isFinite(value)||!Number.isFinite(date.getTime()))return 'time unavailable';
 return (clock??createClipClock()).format(date);
}

/** Recognise producer-shaped text, without claiming who created the caption. */
function recordedCaptionInfo(caption:string){
 const match=/^Recorded moment · (?:about )?(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z)(?:( · Audio suggests a possible moment)| · audio hint: (?:goal|score|penalty|red card|final whistle))?( · partial (?:clip|context))?$/.exec(caption);
 if(!match)return;
 const parsed=new Date(match[1]);
 if(!Number.isFinite(parsed.getTime())||parsed.toISOString().replace('.000Z','Z')!==match[1].replace('.000Z','Z'))return;
 return {possible:!!match[2],partial:!!match[3]};
}

/** The dated marker is produced only for automatic clips with a sharer note. */
function sourceNoteInfo(caption:string){
 const match=/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z)( · partial)?( · possible)? · Source: (.+)$/.exec(caption);
 if(!match || !Number.isFinite(Date.parse(match[1])) || new Date(match[1]).toISOString().slice(0,16)+'Z'!==match[1])return;
 return {note:match[4],partial:!!match[2],possible:!!match[3]};
}
export function clipSourceNote(card:Pick<ClipCard,'caption'>){return sourceNoteInfo(card.caption)?.note}

export function displayClipCaption(caption:string){
 const info=recordedCaptionInfo(caption);
 return sourceNoteInfo(caption)?.note ?? (info?.possible?'Audio suggests a possible moment':info?'From the shared screen':caption);
}

type ClipMoment=Pick<ClipCard,'caption'|'issuedAtMs'>;

/** A shared reference across media cards, not a capture time or match clock. */
export function clipMomentTitle(card:ClipMoment,clock?:Intl.DateTimeFormat){
 const info=recordedCaptionInfo(card.caption)||sourceNoteInfo(card.caption);
 return info?`${info.possible?'Possible moment':'Screen clip'} · first shared ${sharedClipTime(card.issuedAtMs,clock)}`:card.caption;
}

/** Manual captions stay literal in headings; controls also identify their clip. */
export function clipMomentReference(card:ClipMoment,clock?:Intl.DateTimeFormat){
 return (recordedCaptionInfo(card.caption)||sourceNoteInfo(card.caption))?clipMomentTitle(card,clock):`${card.caption} · first shared ${sharedClipTime(card.issuedAtMs,clock)}`;
}

/** Keep context loss visible even when a later AI description adds useful words. */
export function clipContextNote(card:Pick<ClipCard,'caption'>){
 return recordedCaptionInfo(card.caption)?.partial||sourceNoteInfo(card.caption)?.partial?'Partial context':'';
}

/** Publication time is known; a caption's reported capture time is not inferred. */
export function clipPresentation(card:ClipCard,description?:string,replay=false,recognition=false){
 const context=clipContextNote(card),suffix=context?` · ${context}`:'';
 return {
  heading:replay?'Replay · earlier highlight':'Recorded highlight',
  caption:description||displayClipCaption(card.caption),
  timing:`First shared ${sharedClipTime(card.issuedAtMs)} · times supplied by the sharer${suffix}`,
  provenance:(description?(recognition?'From the clip\'s sound.':'Written from the clip\'s sound.'):'Caption supplied by the sharer.')+suffix,
  original:clipSourceNote(card) ?? card.caption,
 };
}
