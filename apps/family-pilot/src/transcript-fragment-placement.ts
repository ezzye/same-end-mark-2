import type {ClipCard} from './clip-contract';
import type {TranscriptEntry} from './transcript-room';
import type {ProgrammePosition} from './programme-position';

/** Conservative placement only: a position describes shared recording time,
 * not semantic agreement or the target of a correction. */
export function fragmentClip(entry:TranscriptEntry,clips:readonly ClipCard[],position:(kind:'clip'|'transcript',id:string)=>ProgrammePosition|undefined):string|undefined {
 if(!clips.length)return;
 const transcript=position('transcript',entry.id);
 if(!transcript||transcript.roomId!==entry.roomId||transcript.sourceKey!==entry.sourceKey||transcript.subject.kind!=='transcript'||transcript.subject.id!==entry.id||transcript.subject.signature!==entry.signature)return;
 const matches=clips.filter(card=>{
  if(card.roomId!==entry.roomId||card.sourceKey!==entry.sourceKey)return false;
  const clip=position('clip',card.clipId);
  if(!clip||clip.roomId!==entry.roomId||clip.sourceKey!==entry.sourceKey||clip.subject.kind!=='clip'||clip.subject.id!==card.clipId||clip.subject.signature!==card.signature||clip.recordingId!==transcript.recordingId)return false;
  return transcript.startMs-transcript.uncertaintyMs>=clip.startMs+clip.uncertaintyMs&&transcript.endMs+transcript.uncertaintyMs<=clip.endMs-clip.uncertaintyMs;
 });
 // The renderer addresses clip rows by ID. A second sharer with the same ID
 // makes that address ambiguous even when only one signed interval matches.
 return matches.length===1&&clips.filter(card=>card.clipId===matches[0].clipId).length===1?matches[0].clipId:undefined;
}
