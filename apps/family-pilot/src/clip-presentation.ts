import type {ClipCard} from './clip-contract';

export function sharedClipTime(value:number){
 if(!Number.isFinite(value))return 'time unavailable';
 return new Date(value).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit',second:'2-digit'});
}

/** Publication time is known; a caption's reported capture time is not inferred. */
export function clipPresentation(card:ClipCard,description?:string,replay=false){
 return {
  heading:replay?'Replay · earlier highlight':'Recorded highlight',
  caption:description||card.caption,
  timing:`First shared ${sharedClipTime(card.issuedAtMs)} · times supplied by the sharer`,
  provenance:description?'AI description of sampled clip audio · may be wrong; does not verify the picture.':'Caption supplied by the sharer.',
  original:card.caption,
 };
}
