import type {ClipCard} from './clip-contract';
import type {ClipCaptionEntry,ClipAudioPassages} from './clip-caption-room';
import type {ClipAudioProof} from './clip-caption-contract';
export type ClipDescription=ClipCaptionEntry | (Omit<ClipCaptionEntry,'type'|'version'|'model'> & {type:'clip-audio-transcript';version:'semk2-clip-audio/1';kind:'speech-recognition'});
export function recognitionDescription(p:ClipAudioProof):ClipDescription{return {...p,kind:'speech-recognition',evidence:[{transcript:p,quote:p.text}]}}
export const isRecognition=(e:ClipDescription):boolean=>e.type==='clip-audio-transcript';

type Binding={roomId:string;sourceKey:string;clipId:string;manifestSha256:string;durationMs:number};
export const captionBindingKey=(value:Binding)=>JSON.stringify([value.roomId,value.sourceKey,value.clipId,value.manifestSha256,value.durationMs]);
export const cardCaptionKey=(card:ClipCard)=>captionBindingKey({roomId:card.roomId,sourceKey:card.sourceKey,clipId:card.clipId,manifestSha256:card.manifest.sha256,durationMs:card.durationMs});
/** Entries are authenticated by their source room; this checks they belong to the displayed card. */
export function boundClipCaption(card:ClipCard|undefined,entry:ClipDescription|undefined):ClipDescription|undefined {
 return card?.manifest&&entry?.signature&&entry.text.trim()&&entry.evidence.length&&cardCaptionKey(card)===captionBindingKey(entry)?entry:undefined;
}

/** A validated AI description takes precedence over a matching source proof. */
export function chooseClipDescription(card:ClipCard|undefined,ai:ClipCaptionEntry|undefined,proofs:readonly ClipAudioProof[],passages:readonly ClipAudioPassages[]=[]):ClipDescription|undefined {
 const selected=boundClipCaption(card,ai);if(selected||!card?.manifest)return selected;
 const proof=proofs.find(p=>cardCaptionKey(card)===captionBindingKey(p));if(!proof)return;
 const pair=passages.find(p=>JSON.stringify(p.primary)===JSON.stringify(proof)&&cardCaptionKey(card)===captionBindingKey(p.secondary));
 if(pair)return boundClipCaption(card,{...recognitionDescription(proof),text:proof.text+' '+pair.secondary.text[0].toLocaleUpperCase('en')+pair.secondary.text.slice(1),evidence:[{transcript:proof,quote:proof.text},{transcript:pair.secondary,quote:pair.secondary.text}]});
 return boundClipCaption(card,recognitionDescription(proof));
}
