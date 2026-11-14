import type {ClipCard} from './clip-contract';
import type {ClipCaptionEntry} from './clip-caption-room';

type Binding={roomId:string;sourceKey:string;clipId:string;manifestSha256:string;durationMs:number};
export const captionBindingKey=(value:Binding)=>JSON.stringify([value.roomId,value.sourceKey,value.clipId,value.manifestSha256,value.durationMs]);
export const cardCaptionKey=(card:ClipCard)=>captionBindingKey({roomId:card.roomId,sourceKey:card.sourceKey,clipId:card.clipId,manifestSha256:card.manifest.sha256,durationMs:card.durationMs});
/** Entries are authenticated by their source room; this checks they belong to the displayed card. */
export function boundClipCaption(card:ClipCard|undefined,entry:ClipCaptionEntry|undefined):ClipCaptionEntry|undefined {
 return card?.manifest&&entry?.signature&&entry.text.trim()&&entry.evidence.length&&cardCaptionKey(card)===captionBindingKey(entry)?entry:undefined;
}
