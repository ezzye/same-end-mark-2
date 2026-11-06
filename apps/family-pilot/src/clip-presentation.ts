import type {ClipCard} from './clip-contract';

export function sharedClipTime(value:number){
 const date=new Date(value);
 if(!Number.isFinite(value)||!Number.isFinite(date.getTime()))return 'time unavailable';
 return date.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit',second:'2-digit'});
}

/** Recognise only captions emitted by the legacy or current moment producer. */
function hasGeneratedCaptionFormat(caption:string){
 const match=/^Recorded moment · (?:about )?(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z)(?: · audio hint: (?:goal|score|penalty|red card|final whistle))?(?: · partial (?:clip|context))?$/.exec(caption);
 if(!match)return false;
 const parsed=new Date(match[1]);
 return Number.isFinite(parsed.getTime())&&parsed.toISOString().replace('.000Z','Z')===match[1].replace('.000Z','Z');
}

export function displayClipCaption(caption:string){
 return hasGeneratedCaptionFormat(caption)?'From the shared screen':caption;
}

type ClipMoment=Pick<ClipCard,'caption'|'issuedAtMs'>;

/** A shared reference across media cards, not a capture time or match clock. */
export function clipMomentTitle(card:ClipMoment){
 return hasGeneratedCaptionFormat(card.caption)?`Screen clip · first shared ${sharedClipTime(card.issuedAtMs)}`:card.caption;
}

/** Manual captions stay literal in headings; controls also identify their clip. */
export function clipMomentReference(card:ClipMoment){
 return hasGeneratedCaptionFormat(card.caption)?clipMomentTitle(card):`${card.caption} · first shared ${sharedClipTime(card.issuedAtMs)}`;
}

/** Publication time is known; a caption's reported capture time is not inferred. */
export function clipPresentation(card:ClipCard,description?:string,replay=false){
 return {
  heading:replay?'Replay · earlier highlight':'Recorded highlight',
  caption:description||displayClipCaption(card.caption),
  timing:`First shared ${sharedClipTime(card.issuedAtMs)} · times supplied by the sharer`,
  provenance:description?'AI description of sampled clip audio · may be wrong; does not verify the picture.':'Caption supplied by the sharer.',
  original:card.caption,
 };
}
