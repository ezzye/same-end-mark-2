import type {ClipCard} from './clip-contract';

export function sharedClipTime(value:number){
 if(!Number.isFinite(value))return 'time unavailable';
 return new Date(value).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit',second:'2-digit'});
}

/** Recognise only captions emitted by the legacy or current moment producer. */
export function displayClipCaption(caption:string){
 const match=/^Recorded moment · (?:about )?(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z)(?: · audio hint: (?:goal|score|penalty|red card|final whistle))?(?: · partial (?:clip|context))?$/.exec(caption);
 if(!match)return caption;
 const parsed=new Date(match[1]);
 if(!Number.isFinite(parsed.getTime())||parsed.toISOString().replace('.000Z','Z')!==match[1].replace('.000Z','Z'))return caption;
 return 'From the shared screen';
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
