import {clipReadingExcerpt,completeRecognition,qualifiedClipSample,supportsClipCaption} from './clip-source-reading';
import type {ClipCard} from './clip-contract';
import type {ClipCaptionEntry,ClipAudioPassages} from './clip-caption-room';
import type {ClipAudioProof} from './clip-caption-contract';
import {readsAsSourceWords} from './editor-own-words';
export type ClipDescription=ClipCaptionEntry | (Omit<ClipCaptionEntry,'type'|'version'|'model'> & {type:'clip-audio-transcript';version:'semk2-clip-audio/1';kind:'speech-recognition'});
export function recognitionDescription(p:ClipAudioProof):ClipDescription{
 const text=clipReadingExcerpt(p.text);
 return {...p,text,kind:'speech-recognition',evidence:[{transcript:p,quote:p.text}]};
}
export const isRecognition=(e:ClipDescription):boolean=>e.type==='clip-audio-transcript';

export function reportingClipDescription(description:ClipDescription|undefined):ClipDescription|undefined {
 return description&&!isRecognition(description)&&!readsAsSourceWords(description.text,description.evidence.flatMap(proof=>[proof.transcript.text,proof.quote]))?description:undefined;
}

type Binding={roomId:string;sourceKey:string;clipId:string;manifestSha256:string;durationMs:number};
export const captionBindingKey=(value:Binding)=>JSON.stringify([value.roomId,value.sourceKey,value.clipId,value.manifestSha256,value.durationMs]);
export const cardCaptionKey=(card:ClipCard)=>captionBindingKey({roomId:card.roomId,sourceKey:card.sourceKey,clipId:card.clipId,manifestSha256:card.manifest.sha256,durationMs:card.durationMs});
/** Entries are authenticated by their source room; this checks they belong to the displayed card. */
export function boundClipCaption(card:ClipCard|undefined,entry:ClipDescription|undefined):ClipDescription|undefined {
 return card?.manifest&&entry?.signature&&entry.text.trim()&&entry.evidence.length&&cardCaptionKey(card)===captionBindingKey(entry)?entry:undefined;
}

/** Prefer the signed words when a source qualifies an event or identifies a replay. */
export function chooseClipDescription(card:ClipCard|undefined,ai:ClipCaptionEntry|undefined,proofs:readonly ClipAudioProof[],passages:readonly ClipAudioPassages[]=[]):ClipDescription|undefined {
 if(!card?.manifest)return;
 const key=cardCaptionKey(card);
 const selected=boundClipCaption(card,ai);
 const proof=proofs.find(p=>key===captionBindingKey(p));
 const pair=proof && passages.find(p=>p.primary.signature===proof.signature && key===captionBindingKey(p.primary) && key===captionBindingKey(p.secondary));
 const samples:ClipAudioProof[]=[];
 if(proof)samples.push(proof);
 if(pair)samples.push(pair.secondary);
 if(selected)for(const entry of selected.evidence)samples.push(entry.transcript);
 const qualified=qualifiedClipSample(samples);
 if(qualified){
   if(pair && (qualified.signature===pair.primary.signature || qualified.signature===pair.secondary.signature))return passageDescription(pair);
   if(completeRecognition(qualified.text))return boundClipCaption(card,recognitionDescription(qualified));
   return;
 }
 if(selected){
   const cited=selected.evidence.map(entry=>entry.transcript);
   if(supportsClipCaption(selected.text,selected.evidence))return selected;
   if(pair)return passageDescription(pair);
   const standalone=[...cited].sort((a,b)=>a.sampleStartMs-b.sampleStartMs).find(p=>completeRecognition(p.text));
   if(standalone)return boundClipCaption(card,recognitionDescription(standalone));
 }
 if(pair)return passageDescription(pair);
 if(proof)return boundClipCaption(card,recognitionDescription(proof));
}

function passageDescription(pair:ClipAudioPassages):ClipDescription {
 const {primary,secondary}=pair;
 return {...recognitionDescription(primary),text:primary.text+' '+secondary.text[0].toLocaleUpperCase('en')+secondary.text.slice(1),
   evidence:[{transcript:primary,quote:primary.text},{transcript:secondary,quote:secondary.text}]};
}
